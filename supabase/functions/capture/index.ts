// Supabase Edge Function: capture (verify_jwt false; authenticated by the user's personal capture key instead)
// Receives what an iPhone Shortcut read from the screen (Back Tap -> Take Screenshot -> Extract Text) and keeps it in
// finance_captures until the user opens Revinance and confirms it (the app reads it with the normal notification scan).
// Request: POST JSON { key?: "rvc_...", text: "...", lang?: "id"|"en" }; the key may also come in the x-capture-key header or as ?k= in the URL
// Response: plain text for the Shortcut to show as a notification — or "#ok" at once for users with Revinance notifications
// on (the Shortcut skips its notification when the answer contains "#ok"): the AI reads in the background and the result arrives as a Revinance push; tapping it opens the app on the Revi Snap inbox.
// The Shortcut shows its own notification only when there is a body ("If Contents of URL has any value").
// The text is read by the AI right away (parse-transaction, called internally for this user, 1 credit per transaction read), so the
// message and the app show the real transactions (a Shopee order page has many "Rp" prices but is ONE purchase). The result is kept
// in finance_captures.items; the app confirms it without reading again. If the AI cannot run (no credits, error), the text waits and
// the app reads it later; if the AI finds no transaction, the capture is dropped.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-capture-key" };
const reply = (msg: string, status = 200) => new Response(msg, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8" } });
const MAX_PER_DAY = 60;
const PUSHED = "#ok"; // answer when the result goes out as a Revinance push (an empty answer still counted as "has any value" in Shortcuts)

const M = {
  id: {
    ok: (a: string) => `✓ ${a} ditangkap. Buka Revinance untuk konfirmasi.`,
    okN: (n: number, a: string) => `✓ ${n} transaksi ditangkap (total ${a}). Buka Revinance untuk konfirmasi.`,
    ok1: (a: string, what: string) => `✓ ${a}${what ? ` · ${what}` : ""} ditangkap. Buka Revinance untuk konfirmasi.`,
    noTx: "Revi tidak menemukan transaksi di layar ini. Coba lagi saat notifikasi atau rincian pembayarannya terlihat.",
    later: "✓ Ditangkap. Revi akan membacanya saat kamu buka Revinance.",
    paper: "Ini foto struk kertas. Pakai Scan Struk di Revinance biar akurat (kredit tidak terpakai).",
    open: "Buka Revinance untuk konfirmasi.", tap: "Ketuk untuk konfirmasi.", laterTap: "✓ Ditangkap. Ketuk untuk dibaca Revi.",
    okNoAmt: "✓ Ditangkap. Nominal belum kebaca, cek di Revinance ya.",
    badKey: "Revi Snap belum tersambung. Di Revinance: Pengaturan → Catat dari notifikasi → Salin link, lalu ketuk Revi Snap sekali di app Shortcuts.",
    empty: "Tidak ada teks yang terbaca. Coba lagi saat notifikasinya masih terlihat.",
    limit: "Batas harian tercapai. Coba lagi besok.",
    fail: "Gagal menyimpan. Coba lagi sebentar lagi.",
  },
  en: {
    ok: (a: string) => `✓ ${a} captured. Open Revinance to confirm.`,
    okN: (n: number, a: string) => `✓ ${n} transactions captured (total ${a}). Open Revinance to confirm.`,
    ok1: (a: string, what: string) => `✓ ${a}${what ? ` · ${what}` : ""} captured. Open Revinance to confirm.`,
    noTx: "Revi found no transaction on this screen. Try again while the notification or payment details are visible.",
    later: "✓ Captured. Revi will read it when you open Revinance.",
    paper: "This is a photo of a paper receipt. Use Scan Receipt in Revinance for accuracy (no credit used).",
    open: "Open Revinance to confirm.", tap: "Tap to confirm.", laterTap: "✓ Captured. Tap to let Revi read it.",
    okNoAmt: "✓ Captured. The amount could not be read, check it in Revinance.",
    badKey: "Revi Snap is not connected. In Revinance: Settings → Log from notifications → Copy link, then tap Revi Snap once in the Shortcuts app.",
    empty: "No text was read. Try again while the notification is still on screen.",
    limit: "Daily limit reached. Try again tomorrow.",
    fail: "Could not save. Please try again shortly.",
  },
};

const rp = (n: number) => "Rp" + Math.round(n).toLocaleString("id-ID");
async function sha256hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Sends the result as a Revinance push; returns how many devices got it (0 = no push: the Shortcut shows the text instead).
async function pushTo(db: any, uid: string, body: string, url: string, tag: string): Promise<number> {
  try {
    const { data: subs } = await db.from("finance_push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", uid);
    if (!subs || !subs.length) return 0;
    const { data: cfg } = await db.from("finance_push_config").select("subject, vapid_public, vapid_private").eq("id", 1).single();
    if (!cfg?.vapid_public || !cfg?.vapid_private) return 0;
    webpush.setVapidDetails(cfg.subject, cfg.vapid_public, cfg.vapid_private);
    const payload = JSON.stringify({ title: "Revi Snap", body, url, tag });
    let sent = 0;
    await Promise.all(subs.map(async (s: any) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12, urgency: "high" }); sent++; }
      catch (e: any) {
        const code = e?.statusCode;
        if (code === 404 || code === 410) await db.from("finance_push_subscriptions").delete().eq("id", s.id);
        else console.error(`SNAP_PUSH_FAILED status=${code} body=${String(e?.body || e)}`);
      }
    }));
    return sent;
  } catch (e) { console.error(`SNAP_PUSH_ERROR ${String(e)}`); return 0; }
}

// SHA-256 of the screenshot's bytes (same as the app computes for a scanned photo), hex.
async function imageHash(b64: string): Promise<string | null> {
  try {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const buf = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}
type Item = { amount?: number; currency?: string; note?: string; merchant?: string };
// Reads the captured text with the same AI as the app's notification scan, on behalf of the user (internal call, service key).
async function readWithAi(db: any, uid: string, id: string, text: string, image: string): Promise<{ kind: "ok"; data: any; items: Item[] } | { kind: "none" } | { kind: "paper" } | { kind: "later" }> {
  try {
    const url = Deno.env.get("SUPABASE_URL")!, svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const { data: st } = await db.from("finance_settings").select("currency, timezone, bank_name").eq("user_id", uid).maybeSingle();
    let today = new Date().toISOString().slice(0, 10);
    try { today = new Intl.DateTimeFormat("en-CA", { timeZone: st?.timezone || "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); } catch { /* bad tz: UTC day */ }
    const c = new AbortController(); const tm = setTimeout(() => c.abort(), image ? 40000 : 25000);
    const r = await fetch(`${url}/functions/v1/parse-transaction`, {
      method: "POST", signal: c.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}`, apikey: svc, "x-rv-internal": svc },
      // With the screenshot the AI reads the screen itself, exactly like Scan Struk: the iOS text recognition is NOT sent along,
      // because its misread digits (7 -> 1, 656.100 -> 666) pulled the AI off the right number.
      body: JSON.stringify({ ...(image ? { images: [{ data: image, mediaType: "image/jpeg" }], snap: true } : { text }), today, defaultCurrency: st?.currency || "IDR", holderName: st?.bank_name || undefined, opId: `cap_${id}`, __uid: uid }),
    }).finally(() => clearTimeout(tm));
    const data = await r.json().catch(() => null);
    if (!data) return { kind: "later" };
    if (data.error === "not_a_transaction" || data.error === "not_readable") return { kind: "none" };
    if (data.error === "snap_paper") return { kind: "paper" };
    if (data.error || data.ok === false || !r.ok) return { kind: "later" }; // Free, no credits left, AI down...: the app reads it later
    const items: Item[] = Array.isArray(data.items) && data.items.length ? data.items : [data];
    if (!items.some((i) => Number(i.amount) > 0)) return { kind: "none" };
    delete data.ms;
    return { kind: "ok", data, items };
  } catch { return { kind: "later" }; }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply("Revi Snap perlu dipasang ulang: Revinance → Pengaturan → Catat dari notifikasi.", 405); // a GET means a broken Shortcut
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { body = {}; }
  const L = M[body.lang === "en" ? "en" : "id"];
  // The key can come in the body, a header, or the link itself (?k=...): the shared Shortcut asks for the personal link on install.
  const valid = (v: unknown) => /^rvc_[0-9a-f]{64}$/.test(String(v || "").trim());
  const key = [body.key, req.headers.get("x-capture-key"), new URL(req.url).searchParams.get("k")].map((v) => String(v || "").trim()).find(valid) || "";
  const text = String(body.text || "").replace(/\u0000/g, "").trim().slice(0, 4000);
  // Optional screenshot (JPEG, base64) from newer Shortcuts; read by the AI, never stored.
  const image = typeof body.image === "string" && body.image.length > 1000 && body.image.length < 6_000_000 ? body.image.replace(/^data:[^,]*,/, "").replace(/\s+/g, "") : "";
  if (!key) return reply(L.badKey, 401);
  if (!text) return reply(L.empty, 400);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: tok } = await db.from("finance_capture_tokens").select("user_id").eq("token_hash", await sha256hex(key)).maybeSingle();
  if (!tok) return reply(L.badKey, 401);
  const uid = tok.user_id as string;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await db.from("finance_captures").select("id", { count: "exact", head: true }).eq("user_id", uid).gte("created_at", since);
  if ((count || 0) >= MAX_PER_DAY) return reply(L.limit, 429);
  const { data: row, error } = await db.from("finance_captures").insert({ user_id: uid, text, amount: null }).select("id").single();
  if (error || !row) return reply(L.fail, 500);
  await db.from("finance_capture_tokens").update({ last_used_at: new Date().toISOString() }).eq("user_id", uid);
  await db.from("finance_captures").delete().eq("user_id", uid).lt("created_at", new Date(Date.now() - 30 * 86400000).toISOString()); // never kept past 30 days
  // Users with Revinance notifications: answer the Shortcut at once ("#ok" = nothing to show) and send the result as a push when the
  // AI is done, so the Shortcut never sits waiting on screen. Without notifications: wait and answer with the text as before.
  const { count: devices } = await db.from("finance_push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", uid);
  const work = async (): Promise<{ msg: string; pushMsg: string; url: string }> => {
    const read = await readWithAi(db, uid, row.id as string, text, image);
    if (read.kind === "none") { await db.from("finance_captures").delete().eq("id", row.id); return { msg: L.noTx, pushMsg: L.noTx, url: "/" }; }
    if (read.kind === "paper") { await db.from("finance_captures").delete().eq("id", row.id); return { msg: L.paper, pushMsg: L.paper, url: "/" }; }
    if (read.kind === "later") return { msg: L.later, pushMsg: L.laterTap, url: "/?snap=1" };
    const ok = read.items.filter((i) => Number(i.amount) > 0);
    if (image) { const h = await imageHash(image); if (h) read.data.imgHash = h; } // the app spots the same screenshot sent twice
    await db.from("finance_captures").update({ items: read.data, amount: ok.length ? Number(ok[0].amount) : null }).eq("id", row.id);
    let msg: string;
    if (ok.length > 1) msg = L.okN(ok.length, rp(ok.reduce((a, i) => a + Number(i.amount), 0)));
    else {
      const it = ok[0]; const what = String(it.note || it.merchant || "").slice(0, 40);
      msg = it.currency && it.currency !== "IDR" ? L.ok1(`${it.currency} ${Number(it.amount).toLocaleString("en-US")}`, what) : L.ok1(rp(Number(it.amount)), what);
    }
    return { msg, pushMsg: msg.replace(L.open, L.tap), url: "/?snap=1" };
  };
  if ((devices || 0) > 0) {
    const bg = (async () => {
      try { const r = await work(); const n = await pushTo(db, uid, r.pushMsg, r.url, `rv-snap-${row.id}`); if (!n) console.error(`SNAP_PUSH_NONE user=${uid}`); }
      catch (e) { console.error(`SNAP_BG_FAILED ${String(e)}`); }
    })();
    try { (globalThis as any).EdgeRuntime.waitUntil(bg); } catch { await bg; }
    return reply(PUSHED); // the Shortcut shows its own notification only when the answer does not contain this marker
  }
  const r = await work();
  return reply(r.msg);
});
