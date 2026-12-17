// Shared AI-credit wrapper (identical copy in every credit-consuming function).
// One shared monthly pool: Scan Receipt (scan), Split Bill (split), Voice Add (voice), Ask Revi (revi).
// Flow: reserve (atomic, per-user lock, idempotent by opId) -> run the AI handler -> commit ONLY if it truly succeeded,
// otherwise release. The database (rv_ai_* functions, service_role only) is the single source of truth.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const FREE_CCY = new Set(["IDR", "USD"]);
type Handler = (req: Request) => Promise<Response> | Response;

function collectCurrencies(d: any, out: Set<string>) {
  if (!d || typeof d !== "object") return;
  if (typeof d.currency === "string") out.add(d.currency.toUpperCase());
  if (Array.isArray(d.items)) for (const it of d.items) if (it && typeof it.currency === "string") out.add(it.currency.toUpperCase());
}

export function withCredits(opType: "scan" | "split" | "voice" | "revi", handler: Handler): Handler {
  return async (req: Request) => {
    if (req.method === "OPTIONS") return handler(req);
    const reply = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply({ error: "server_not_configured" });
    const admin = createClient(url, key, { auth: { persistSession: false } });

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: ud } = await admin.auth.getUser(token);
    const uid = ud?.user?.id;
    if (!uid) return reply({ error: "unauthorized" }, 401);

    let body: any = {};
    try { body = await req.clone().json(); } catch { body = {}; }
    if (!body || typeof body !== "object") body = {};
    const opId = typeof body.opId === "string" && body.opId.length >= 8 && body.opId.length <= 80 ? body.opId : crypto.randomUUID();

    const { data: rs, error: rerr } = await admin.rpc("rv_ai_reserve", { p_uid: uid, p_op_id: opId, p_type: opType });
    if (rerr || !rs) { console.error("CREDIT_RESERVE_FAILED", rerr); return reply({ error: "credit_check_failed" }); }
    if (!rs.ok) return reply(rs); // quota_exceeded | duplicate_operation | operation_in_progress | ...

    const pro = rs.pro === true;
    const charge = rs.replay !== true; // a bounded replay of an already-charged op is never charged again
    const release = async () => { if (charge) await admin.rpc("rv_ai_release", { p_uid: uid, p_op_id: opId }); };

    try {
      // The server decides the tier. Client-supplied tier / advanced data is never trusted for Free.
      const nb: any = { ...body, __tier: pro ? "pro" : "free" };
      if (!pro && nb.snapshot && typeof nb.snapshot === "object") { const { advanced: _a, ...rest } = nb.snapshot; nb.snapshot = rest; }
      const h = new Headers(req.headers); h.delete("content-length");
      const res = await handler(new Request(req.url, { method: req.method, headers: h, body: JSON.stringify(nb) }));
      const text = await res.text();
      let data: any = null;
      try { data = JSON.parse(text); } catch { /* not JSON */ }

      const ok = res.status === 200 && !!data && typeof data === "object" && !data.error &&
        (opType !== "revi" || (typeof data.reply === "string" && data.reply.trim().length > 0));

      if (ok && !pro) {
        if (opType === "revi" && data.reply.trim().startsWith("[[PRO-ADVANCED]]")) {
          await release();
          return reply({ error: "pro_required_advanced" });
        }
        const cs = new Set<string>(); collectCurrencies(data, cs);
        const foreign = [...cs].filter((c) => !FREE_CCY.has(c));
        if (foreign.length) { await release(); return reply({ error: "pro_required_currency", currency: foreign[0] }); }
      }

      if (ok) {
        if (charge) {
          const { error: cerr } = await admin.rpc("rv_ai_commit", { p_uid: uid, p_op_id: opId });
          if (cerr) console.error("CREDIT_COMMIT_FAILED", cerr);
        }
      } else {
        await release();
      }
      return new Response(text, { status: res.status, headers: res.headers });
    } catch (e) {
      await release();
      console.error("CREDIT_WRAPPER_UNEXPECTED", String(e));
      return reply({ error: "unexpected" });
    }
  };
}
