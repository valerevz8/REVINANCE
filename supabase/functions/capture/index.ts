// Supabase Edge Function: capture (verify_jwt false; authenticated by the user's personal capture key instead)
// Receives what an iPhone Shortcut read from the screen (Back Tap -> Take Screenshot -> Extract Text) and keeps it in
// finance_captures until the user opens Revinance and confirms it (the app reads it with the normal notification scan).
// Request: POST JSON { key: "rvc_...", text: "...", lang?: "id"|"en" }   (the key may also come in the x-capture-key header)
// Response: plain text for the Shortcut to show as a notification.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-capture-key" };
const reply = (msg: string, status = 200) => new Response(msg, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8" } });
const MAX_PER_DAY = 60;

const M = {
  id: {
    ok: (a: string) => `✓ ${a} ditangkap. Buka Revinance untuk konfirmasi.`,
    okNoAmt: "✓ Ditangkap. Nominal belum kebaca, cek di Revinance ya.",
    badKey: "Kunci Shortcut tidak valid. Buat kunci baru di Revinance: Pengaturan → Catat dari notifikasi.",
    empty: "Tidak ada teks yang terbaca. Coba lagi saat notifikasinya masih terlihat.",
    limit: "Batas harian tercapai. Coba lagi besok.",
    fail: "Gagal menyimpan. Coba lagi sebentar lagi.",
  },
  en: {
    ok: (a: string) => `✓ ${a} captured. Open Revinance to confirm.`,
    okNoAmt: "✓ Captured. The amount could not be read, check it in Revinance.",
    badKey: "Invalid Shortcut key. Create a new key in Revinance: Settings → Log from notifications.",
    empty: "No text was read. Try again while the notification is still on screen.",
    limit: "Daily limit reached. Try again tomorrow.",
    fail: "Could not save. Please try again shortly.",
  },
};

// First "Rp 45.000" / "IDR 45,000.00" / "Rp45000" on screen (the notification banner is at the top, so it comes first).
export function firstAmount(text: string): number | null {
  const m = text.match(/(?:Rp|IDR)\s*\.?\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]+)(?:[.,][0-9]{1,2}(?![0-9]))?/i);
  if (!m) return null;
  const n = Number(m[1].replace(/[.,]/g, ""));
  return Number.isFinite(n) && n > 0 && n < 1e12 ? n : null;
}
const rp = (n: number) => "Rp" + Math.round(n).toLocaleString("id-ID");
async function sha256hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply("POST only", 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { body = {}; }
  const L = M[body.lang === "en" ? "en" : "id"];
  const key = String(body.key || req.headers.get("x-capture-key") || "").trim();
  const text = String(body.text || "").replace(/\u0000/g, "").trim().slice(0, 4000);
  if (!/^rvc_[0-9a-f]{64}$/.test(key)) return reply(L.badKey, 401);
  if (!text) return reply(L.empty, 400);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: tok } = await db.from("finance_capture_tokens").select("user_id").eq("token_hash", await sha256hex(key)).maybeSingle();
  if (!tok) return reply(L.badKey, 401);
  const uid = tok.user_id as string;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await db.from("finance_captures").select("id", { count: "exact", head: true }).eq("user_id", uid).gte("created_at", since);
  if ((count || 0) >= MAX_PER_DAY) return reply(L.limit, 429);
  const amount = firstAmount(text);
  const { error } = await db.from("finance_captures").insert({ user_id: uid, text, amount });
  if (error) return reply(L.fail, 500);
  await db.from("finance_capture_tokens").update({ last_used_at: new Date().toISOString() }).eq("user_id", uid);
  await db.from("finance_captures").delete().eq("user_id", uid).lt("created_at", new Date(Date.now() - 30 * 86400000).toISOString()); // never kept past 30 days
  return reply(amount ? L.ok(rp(amount)) : L.okNoAmt);
});
