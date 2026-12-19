// Supabase Edge Function: feedback-notify (verify_jwt false; called by the database trigger on finance_feedback, x-cron-secret).
// Emails each new in-app review / feature request to support@revinance.app (Cloudflare Email Routing forwards it to the owner).
// Subject always starts with "[Revinance Feedback]" so a Gmail filter can label it and skip the inbox. Reply-To = the user.
import { createClient } from "npm:@supabase/supabase-js@2";

const FROM = "Revinance Feedback <feedback@updates.revinance.app>";
const TO = "support@revinance.app";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cfg } = await db.from("finance_push_config").select("cron_secret").eq("id", 1).single();
  if (!cfg?.cron_secret || req.headers.get("x-cron-secret") !== cfg.cron_secret) return json({ error: "unauthorized" }, 401);
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return json({ error: "email_not_configured" }, 503);
  let body: any = {}; try { body = await req.json(); } catch { /* empty */ }
  const id = typeof body.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "bad_id" }, 400);

  const { data: f } = await db.from("finance_feedback").select("*").eq("id", id).single();
  if (!f) return json({ error: "not_found" }, 404);
  const { data: au } = await db.auth.admin.getUserById(f.user_id);
  const email = au?.user?.email || "";
  const { data: s } = await db.from("finance_settings").select("display_name").eq("user_id", f.user_id).maybeSingle();
  const name = s?.display_name || (email ? email.split("@")[0] : "User");

  const isReview = f.kind === "review";
  const stars = isReview && f.rating ? "★".repeat(Number(f.rating)) + "☆".repeat(Math.max(0, 5 - Number(f.rating))) : "";
  const when = new Date(f.created_at).toLocaleString("id-ID", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
  // Plain-text subject (no star symbols, which spam filters dislike), unique per message so Gmail never folds two into one thread.
  const snippet = String(f.message || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const subject = `[Revinance Feedback] ${isReview ? `Review ${f.rating || "-"}/5` : "Request fitur"} dari ${name}${snippet ? `: ${snippet}` : ""}`;
  const ctx = f.app_ctx && typeof f.app_ctx === "object" ? Object.entries(f.app_ctx).map(([k, v]) => `${esc(k)}: ${esc(typeof v === "string" ? v : JSON.stringify(v))}`).join("<br>") : "";
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:20px;color:#1a1a1a">
<h2 style="margin:0 0 6px">${isReview ? "Review baru" : "Request fitur baru"}</h2>
${stars ? `<div style="font-size:22px;color:#b8893a;margin-bottom:10px">${stars}</div>` : ""}
<div style="white-space:pre-wrap;font-size:15px;line-height:1.5;background:#f6f3ee;border-radius:12px;padding:14px 16px">${esc(f.message || "(tanpa pesan)")}</div>
<p style="font-size:13px;color:#555;margin-top:14px">Dari: <b>${esc(name)}</b>${email ? ` &lt;${esc(email)}&gt;` : ""}<br>Waktu: ${esc(when)} WIB<br>Bahasa app: ${esc(f.lang || "-")}${ctx ? `<br>${ctx}` : ""}</p>
<p style="font-size:12px;color:#888">Balas email ini untuk langsung membalas ke user.</p></div>`;

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [TO], ...(email ? { reply_to: email } : {}), subject, html }),
  });
  if (!resp.ok) { const t = (await resp.text()).slice(0, 300); console.error(`FEEDBACK_EMAIL_FAILED ${resp.status} ${t}`); return json({ ok: false, status: resp.status }, 502); }
  return json({ ok: true });
});
