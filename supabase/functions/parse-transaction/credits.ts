// Shared AI-credit wrapper. One shared pool: Scan Receipt (scan), Split Bill (split), Voice Add (voice), Ask Revi (revi).
// Flow: reserve (atomic, per-user lock, idempotent by opId) -> run the AI handler -> commit ONLY if it truly succeeded,
// otherwise release. The database (rv_ai_* functions, service_role only) is the single source of truth.
// THIS COPY (parse-transaction) additionally charges SCAN per receipt: 1 credit per receipt that was read (amount found).
// Unreadable receipts are free; if the user has fewer credits left than receipts read, only that many are returned (limited=true).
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

    // Internal call from another of our functions (capture: Revi Snap) on behalf of a user: proven by the service key itself.
    const internal = !!key && req.headers.get("x-rv-internal") === key;
    let uid: string | undefined;
    if (internal) {
      try { const b = await req.clone().json(); uid = typeof b?.__uid === "string" && /^[0-9a-f-]{36}$/.test(b.__uid) ? b.__uid : undefined; } catch { uid = undefined; }
    } else {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: ud } = await admin.auth.getUser(token);
      uid = ud?.user?.id;
    }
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
    // Revi Snap reads are Pro-only: for a Free user the capture waits (the app shows the Pro offer), nothing is charged.
    if (internal && !pro) { await release(); return reply({ error: "pro_only" }); }
    // credits free BEFORE this operation (>= 1 because the reserve succeeded); a replay is never charged, so it is not capped
    const affordable = charge ? Math.max(1, Number(rs.remaining) || 1) : 1000;

    try {
      // The server decides the tier. Client-supplied tier / advanced data is never trusted for Free.
      const nb: any = { ...body, __tier: pro ? "pro" : "free" };
      delete nb.__uid;
      if (!pro && nb.snapshot && typeof nb.snapshot === "object") { const { advanced: _a, ...rest } = nb.snapshot; nb.snapshot = rest; }
      const h = new Headers(req.headers); h.delete("content-length");
      const res = await handler(new Request(req.url, { method: req.method, headers: h, body: JSON.stringify(nb) }));
      const text = await res.text();
      let data: any = null;
      try { data = JSON.parse(text); } catch { /* not JSON */ }

      let ok = res.status === 200 && !!data && typeof data === "object" && !data.error &&
        (opType !== "revi" || (typeof data.reply === "string" && data.reply.trim().length > 0));

      // Scan: charge per receipt that was actually read.
      let receipts = 1;
      let outText = text;
      if (ok && opType === "scan" && Array.isArray(data.items)) {
        const readable = data.items.filter((i: any) => i && Number(i.amount) > 0);
        const unreadable = data.items.filter((i: any) => !(i && Number(i.amount) > 0));
        if (readable.length === 0) {
          await release();
          return reply({ error: "not_readable", items: data.items });
        }
        const kept = readable.slice(0, affordable);
        const limited = kept.length < readable.length;
        data.items = [...kept, ...unreadable].slice(0, 10);
        data.count = kept.length; data.unreadable = unreadable.length;
        if (limited) { data.limited = true; data.dropped = readable.length - kept.length; }
        Object.assign(data, kept[0]); // keep the legacy top-level fields in sync with the first receipt
        receipts = kept.length;
        outText = JSON.stringify(data);
      }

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
          if (receipts > 1) {
            const { error: xerr } = await admin.rpc("rv_ai_charge_extra", { p_uid: uid, p_op_id: opId, p_n: receipts - 1, p_type: opType });
            if (xerr) console.error("CREDIT_EXTRA_FAILED", xerr);
          }
        }
      } else {
        await release();
      }
      const oh = new Headers(res.headers); oh.delete("content-length"); // the body may have been rewritten above
      return new Response(outText, { status: res.status, headers: oh });
    } catch (e) {
      await release();
      console.error("CREDIT_WRAPPER_UNEXPECTED", String(e));
      return reply({ error: "unexpected" });
    }
  };
}
