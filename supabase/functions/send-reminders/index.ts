// Supabase Edge Function: send-reminders
// Called every ~10 minutes by pg_cron (via pg_net). For each user with reminder preferences it:
//  (1) DAILY REMINDER (opt-in, prefs.habit_enabled): once the user's chosen local time (prefs.habit_time) has passed and the user has not created any
//      transaction today (local day, prefs.tz), sends ONE push "nothing logged today". One log row per user per local day.
//  (2) BILLS / PIUTANG: finds bills (debts, installments, recurring expenses) and receivables (piutang) whose due date is exactly N days away
//      (N from the user's chosen D-7 / D-3 / D-1 / D offsets), and - once the user's chosen local time
//      has passed - sends ONE Web Push per kind. A log row per (item, due date, offset) guarantees each
//      reminder is sent at most once.
//
// Multi-currency: every amount is shown in the ORIGINAL currency of the item (debts, recurring items and receivables each
// carry their own currency), so nothing is converted here and no FX rate is needed.
//
// Auth: header x-cron-secret must equal finance_push_config.cron_secret (verify_jwt is off because
// pg_cron has no user JWT). Body { dry_run: true } returns what WOULD be sent without sending/logging.

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const CCY = ["IDR", "USD", "EUR", "GBP", "CNY", "JPY", "SGD", "MYR", "THB", "AED", "KRW", "CHF", "TRY", "SAR", "NZD", "AUD", "VND", "INR", "PHP", "HKD", "TWD", "QAR", "EGP", "CAD"];
const ZERO_DEC = new Set(["IDR", "JPY", "KRW", "VND", "TWD"]);
const SYM: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", SGD: "S$", MYR: "RM", CNY: "CNY ", JPY: "JPY ", THB: "THB ", AED: "AED ", KRW: "KRW ", NZD: "NZ$", AUD: "A$", HKD: "HK$", INR: "₹", PHP: "₱", TRY: "₺", VND: "VND ", CHF: "CHF ", SAR: "SAR ", TWD: "NT$", QAR: "QAR ", EGP: "EGP ", CAD: "C$" };
function fmtOriginal(n: number, cur: unknown, lang: string) {
  const c = typeof cur === "string" && CCY.includes(cur) ? cur : "IDR";
  if (c === "IDR") return `Rp${Math.round(n).toLocaleString("id-ID")}`;
  const dec = ZERO_DEC.has(c) ? 0 : 2;
  return `${SYM[c] || c + " "}${n.toLocaleString(lang === "id" ? "id-ID" : "en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function localParts(tz: string, now: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const p: Record<string, string> = {};
  f.formatToParts(now).forEach((x) => { p[x.type] = x.value; });
  const hh = p.hour === "24" ? "00" : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${hh}:${p.minute}` };
}
function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
const offsetDays = (tok: string) => (tok === "H" || tok === "D" ? 0 : Number(tok.replace(/^[HD]-/, "")));

serve(async (req) => {
  try {
    const url = Deno.env.get("SUPABASE_URL"); const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return json({ error: "server_not_configured" }, 500);
    const db = createClient(url, key, { auth: { persistSession: false } });
    const { data: cfg } = await db.from("finance_push_config").select("*").eq("id", 1).single();
    if (!cfg) return json({ error: "no_config" }, 500);
    if (req.headers.get("x-cron-secret") !== cfg.cron_secret) return json({ error: "unauthorized" }, 401);
    const body = await req.json().catch(() => ({}));
    const dry = body?.dry_run === true;
    const onlyUser: string | null = typeof body?.user_id === "string" ? body.user_id : null;
    const ignoreTime = body?.ignore_time === true; // testing aid, only reachable with the secret
    webpush.setVapidDetails(cfg.subject, cfg.vapid_public, cfg.vapid_private);

    let q = db.from("finance_notification_prefs").select("*");
    if (onlyUser) q = q.eq("user_id", onlyUser);
    const { data: prefsRows } = await q;
    const now = new Date();
    const report: any[] = [];

    for (const pr of prefsRows || []) {
      const lang0 = pr.lang === "en" ? "en" : "id";
      // ---------- (1) DAILY REMINDER: "nothing logged today" ----------
      if (pr.habit_enabled === true) {
        try {
          const tz0 = pr.tz || "Asia/Jakarta";
          const { date: day0, hm: hm0 } = localParts(tz0, now);
          if (ignoreTime || hm0 >= String(pr.habit_time || "20:00").slice(0, 5)) {
            const hkey = `habit:${day0}`;
            const { data: already } = await db.from("finance_notification_log").select("key").eq("user_id", pr.user_id).eq("key", hkey).maybeSingle();
            if (!already) {
              const since = new Date(now.getTime() - 36 * 3600 * 1000).toISOString();
              const { data: recent } = await db.from("finance_transactions").select("created_at").eq("user_id", pr.user_id).gte("created_at", since);
              const loggedToday = (recent || []).some((r: any) => localParts(tz0, new Date(r.created_at)).date === day0);
              if (!loggedToday) {
                const { data: subs0 } = await db.from("finance_push_subscriptions").select("*").eq("user_id", pr.user_id);
                const title = "Revinance";
                const text = lang0 === "id" ? "Belum ada catatan hari ini. Catat pemasukan/pengeluaranmu sebelum tidur?" : "Nothing logged today yet. Add your income/expenses before bed?";
                const payload = JSON.stringify({ title, body: text, url: "/", tag: "rv-habit" });
                const entry: any = { user: pr.user_id, kind: "habit", title, lines: [text], subscriptions: (subs0 || []).length, sent: 0, removed: 0 };
                if (!dry) {
                  for (const s of subs0 || []) {
                    try {
                      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 6 });
                      entry.sent++;
                    } catch (e: any) {
                      const code = e?.statusCode;
                      console.error(`PUSH_FAILED habit user=${pr.user_id} status=${code} body=${String(e?.body || e)}`);
                      if (code === 404 || code === 410) { await db.from("finance_push_subscriptions").delete().eq("id", s.id); entry.removed++; }
                    }
                  }
                  if ((subs0 || []).length > 0) await db.from("finance_notification_log").upsert([{ user_id: pr.user_id, key: hkey }], { onConflict: "user_id,key", ignoreDuplicates: true });
                }
                report.push(entry);
              }
            }
          }
        } catch (e) { console.error(`HABIT_FAILED user=${pr.user_id} ${String(e)}`); }
      }

      // ---------- (2) BILLS / PIUTANG ----------
      if (!pr.bills_enabled && !pr.piutang_enabled) continue;
      const { date: today, hm } = localParts(pr.tz || "Asia/Jakarta", now);
      if (!ignoreTime && hm < String(pr.notify_time).slice(0, 5)) continue;
      const offs: number[] = (pr.offsets || []).map(offsetDays).filter((n: number) => Number.isFinite(n));
      if (offs.length === 0) continue;
      const targets = new Map<string, number>(); // dueDate -> offset (days from today)
      offs.forEach((n) => targets.set(addDays(today, n), n));
      const dueSet = Array.from(targets.keys());
      const lang = pr.lang === "en" ? "en" : "id";

      const when = (n: number) => lang === "id" ? (n === 0 ? "hari ini" : n === 1 ? "besok" : `${n} hari lagi`) : (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

      type Item = { kind: "bill" | "piutang"; id: string; name: string; due: string; amount: number; cur: string };
      const items: Item[] = [];
      if (pr.bills_enabled) {
        const { data: debts } = await db.from("finance_debts").select("id,name,remaining,monthly_plan,due_date,currency").eq("user_id", pr.user_id).gt("remaining", 0).in("due_date", dueSet);
        const { data: recs } = await db.from("finance_recurring").select("id,type,category,debt_id,amount,note,next_due_date,currency").eq("user_id", pr.user_id).eq("active", true).neq("type", "income").in("next_due_date", dueSet);
        const { data: allDebts } = await db.from("finance_debts").select("id,name").eq("user_id", pr.user_id);
        const dname = new Map((allDebts || []).map((d: any) => [d.id, d.name]));
        const seenDebt = new Set<string>();
        (recs || []).forEach((r: any) => {
          if (r.debt_id) seenDebt.add(r.debt_id);
          items.push({ kind: "bill", id: `rec:${r.id}`, name: (r.debt_id && dname.get(r.debt_id)) || r.note || r.category || (lang === "id" ? "Tagihan" : "Bill"), due: r.next_due_date, amount: Number(r.amount) || 0, cur: r.currency || "IDR" });
        });
        (debts || []).forEach((d: any) => {
          if (seenDebt.has(d.id)) return;
          items.push({ kind: "bill", id: `debt:${d.id}`, name: d.name, due: d.due_date, amount: Number(d.monthly_plan) || Number(d.remaining) || 0, cur: d.currency || "IDR" });
        });
      }
      if (pr.piutang_enabled) {
        const { data: rcv } = await db.from("finance_receivables").select("id,name,amount,due_date,currency").eq("user_id", pr.user_id).neq("status", "paid").in("due_date", dueSet);
        (rcv || []).forEach((r: any) => items.push({ kind: "piutang", id: `rcv:${r.id}`, name: r.name, due: r.due_date, amount: Number(r.amount) || 0, cur: r.currency || "IDR" }));
      }
      if (items.length === 0) continue;

      const { data: logged } = await db.from("finance_notification_log").select("key").eq("user_id", pr.user_id).in("key", items.map((i) => `${i.id}:${i.due}:${targets.get(i.due)}`));
      const done = new Set((logged || []).map((l: any) => l.key));
      const fresh = items.filter((i) => !done.has(`${i.id}:${i.due}:${targets.get(i.due)}`));
      if (fresh.length === 0) continue;

      const { data: subs } = await db.from("finance_push_subscriptions").select("*").eq("user_id", pr.user_id);
      for (const kind of ["bill", "piutang"] as const) {
        const group = fresh.filter((i) => i.kind === kind); if (group.length === 0) continue;
        const title = kind === "bill" ? (lang === "id" ? "Tagihan jatuh tempo" : "Bills due") : (lang === "id" ? "Waktunya menagih piutang" : "Receivables to collect");
        const lines = group.slice(0, 4).map((i) => `${i.name}: ${fmtOriginal(i.amount, i.cur, lang)} (${when(targets.get(i.due)!)})`);
        if (group.length > 4) lines.push(lang === "id" ? `+${group.length - 4} lainnya` : `+${group.length - 4} more`);
        const payload = JSON.stringify({ title, body: lines.join("\n"), url: "/", tag: `rv-${kind}` });
        const entry: any = { user: pr.user_id, kind, title, lines, subscriptions: (subs || []).length, sent: 0, removed: 0 };
        if (!dry) {
          for (const s of subs || []) {
            try {
              await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12 });
              entry.sent++;
            } catch (e: any) {
              const code = e?.statusCode;
              console.error(`PUSH_FAILED user=${pr.user_id} status=${code} body=${String(e?.body || e)}`);
              if (code === 404 || code === 410) { await db.from("finance_push_subscriptions").delete().eq("id", s.id); entry.removed++; }
            }
          }
          // Mark as handled only if there was a device to tell (otherwise it can still be delivered once the user subscribes).
          if ((subs || []).length > 0) {
            await db.from("finance_notification_log").upsert(group.map((i) => ({ user_id: pr.user_id, key: `${i.id}:${i.due}:${targets.get(i.due)}` })), { onConflict: "user_id,key", ignoreDuplicates: true });
          }
        }
        report.push(entry);
      }
    }
    if (!dry) await db.from("finance_notification_log").delete().lt("sent_on", addDays(new Date().toISOString().slice(0, 10), -60));
    return json({ ok: true, dry_run: dry, at: now.toISOString(), report });
  } catch (e) {
    console.error(`SEND_REMINDERS_UNEXPECTED ${String(e)}`);
    return json({ error: "unexpected", detail: String(e) }, 500);
  }
});
