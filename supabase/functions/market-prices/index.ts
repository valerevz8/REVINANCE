// Supabase Edge Function: market-prices
// Server-side market data for REVINANCE: Investment Portfolio assets AND the FX rates used by multi-currency.
// - Keeps a shared cache in finance_market_prices so upstream is hit at most ~once per hour
//   (no polling; a manual refresh is still rate-limited to once per 5 minutes).
// - Never overwrites a good cached price/rate when an upstream call fails.
// - No API key is needed (Yahoo Finance public chart endpoint, CoinGecko as BTC fallback),
//   so nothing secret ever reaches the frontend.
// - History: ~5 years of closes. Daily for the last ~400 days, one close per week before that.
// - FX architecture: ONE base currency (USD). Every FX symbol is USD<CCY>=X = units of CCY per 1 USD.
//   Any pair is derived client-side as  amount / perUsd(from) * perUsd(to)  (no 20x20 pair table).
// - Plans: FX rates are served to everyone (Free uses IDR/USD). Investment Portfolio prices and history are Pro only.

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const FX_SYMBOLS = [
  "USDIDR=X", "USDEUR=X", "USDGBP=X", "USDCNY=X", "USDJPY=X",
  "USDSGD=X", "USDMYR=X", "USDTHB=X", "USDAED=X", "USDKRW=X",
  "USDCHF=X", "USDTRY=X", "USDSAR=X", "USDNZD=X", "USDAUD=X",
  "USDVND=X", "USDINR=X", "USDPHP=X", "USDHKD=X",
  "USDTWD=X", "USDQAR=X", "USDEGP=X", "USDCAD=X",
];
// Adding an asset later = add its Yahoo symbol here and one entry in the app's PF_ASSETS.
const SYMBOLS = [
  "BTC-USD", "GC=F", "SI=F",
  "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL",
  "BBCA.JK", "BBRI.JK", "BMRI.JK", "TLKM.JK", "ASII.JK",
  ...FX_SYMBOLS,
];
const STALE_MS = 55 * 60 * 1000;      // ~hourly refresh
const FORCE_MIN_MS = 5 * 60 * 1000;   // manual refresh can't hammer upstream
const DAILY_DAYS = 400;               // daily resolution window; older history is weekly

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function weekKey(d: string): string {
  const dt = new Date(`${d}T00:00:00Z`);
  const day = (dt.getUTCDay() + 6) % 7; // Monday = 0
  dt.setUTCDate(dt.getUTCDate() - day);
  return dt.toISOString().slice(0, 10);
}

async function fetchYahoo(sym: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5y&interval=1d&includePrePost=false`;
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", "Accept": "application/json" } });
  if (!r.ok) throw new Error(`yahoo_http_${r.status}`);
  const j = await r.json();
  const res = j?.chart?.result?.[0];
  if (!res?.meta || typeof res.meta.regularMarketPrice !== "number") throw new Error("yahoo_bad_payload");
  const meta = res.meta;
  const ts: number[] = res.timestamp || [];
  const closes: (number | null)[] = res.indicators?.quote?.[0]?.close || [];
  const off = meta.gmtoffset || 0;
  const bars: [string, number][] = [];
  for (let i = 0; i < ts.length; i++) {
    if (closes[i] == null) continue;
    bars.push([new Date((ts[i] + off) * 1000).toISOString().slice(0, 10), Number(closes[i])]);
  }
  const mktTime: number = meta.regularMarketTime || Math.floor(Date.now() / 1000);
  const mktDate = new Date((mktTime + off) * 1000).toISOString().slice(0, 10);
  const n = bars.length;
  // Previous close = last bar BEFORE today's session (today's bar may be partial/in-progress).
  let prev: number | null = null;
  if (n >= 2 && bars[n - 1][0] === mktDate) prev = bars[n - 2][1];
  else if (n >= 1) prev = bars[n - 1][1];
  let state = "closed";
  if (sym === "BTC-USD") state = "24_7";
  else {
    const p = meta.currentTradingPeriod?.regular;
    const now = Math.floor(Date.now() / 1000);
    if (p && now >= p.start && now <= p.end && now - mktTime < 3600) state = "open";
  }
  // Thin old history: daily inside the window, last close of each week before it.
  const cutoff = new Date(Date.now() - DAILY_DAYS * 86400000).toISOString().slice(0, 10);
  const history: [string, number][] = [];
  for (let i = 0; i < bars.length; i++) {
    const [d, v] = bars[i];
    if (d >= cutoff) { history.push([d, v]); continue; }
    const next = bars[i + 1];
    if (!next || next[0] >= cutoff || weekKey(next[0]) !== weekKey(d)) history.push([d, v]);
  }
  return {
    symbol: sym, price: meta.regularMarketPrice as number, currency: (meta.currency as string) || null,
    prev_close: prev, market_state: state, price_time: new Date(mktTime * 1000).toISOString(),
    history, updated_at: new Date().toISOString(),
  };
}

// BTC-only fallback if Yahoo is unavailable. Price fields only — cached history is left untouched.
async function fetchBtcFallback() {
  const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true");
  if (!r.ok) throw new Error(`coingecko_http_${r.status}`);
  const j = await r.json();
  const price = Number(j?.bitcoin?.usd); const chg = Number(j?.bitcoin?.usd_24h_change);
  if (!isFinite(price) || price <= 0) throw new Error("coingecko_bad_payload");
  return {
    symbol: "BTC-USD", price, currency: "USD", prev_close: isFinite(chg) ? price / (1 + chg / 100) : null,
    market_state: "24_7", price_time: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const force = body?.force === true;
    let wanted: string[] = Array.isArray(body?.historySymbols) ? body.historySymbols.filter((s: unknown) => typeof s === "string" && SYMBOLS.includes(s as string)) : [];

    const url = Deno.env.get("SUPABASE_URL"); const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return json({ error: "server_not_configured" }, 500);
    const db = createClient(url, key, { auth: { persistSession: false } });

    // Plan check (server side): only Pro receives Investment Portfolio prices/history. FX rates stay open to everyone.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: ud } = await db.auth.getUser(token);
    let isPro = false;
    if (ud?.user?.id) {
      const { data: pro } = await db.rpc("rv_pro_uid", { p_uid: ud.user.id });
      isPro = pro === true;
    }
    if (!isPro) wanted = wanted.filter((s) => FX_SYMBOLS.includes(s));

    const { data: cached, error: cerr } = await db.from("finance_market_prices").select("symbol, price, currency, prev_close, market_state, price_time, updated_at");
    if (cerr) { console.error("CACHE_READ_FAILED", cerr); return json({ error: "cache_read_failed" }, 500); }
    const byAge = new Map<string, any>((cached || []).map((r: any) => [r.symbol, r]));

    const now = Date.now();
    const due = SYMBOLS.filter((s) => {
      const row = byAge.get(s);
      if (!row || row.price == null) return true;
      const age = now - new Date(row.updated_at).getTime();
      return age > STALE_MS || (force && age > FORCE_MIN_MS);
    });

    const failed: { symbol: string; reason: string }[] = [];
    const results = await Promise.allSettled(due.map((s) => fetchYahoo(s)));
    const rowsToSave: any[] = [];
    for (let i = 0; i < due.length; i++) {
      const r = results[i];
      if (r.status === "fulfilled") rowsToSave.push(r.value);
      else {
        const reason = String((r as PromiseRejectedResult).reason?.message || (r as PromiseRejectedResult).reason);
        console.error(`UPSTREAM_FAILED symbol=${due[i]} reason=${reason}`);
        if (due[i] === "BTC-USD") {
          try { rowsToSave.push(await fetchBtcFallback()); continue; } catch (e) { console.error(`BTC_FALLBACK_FAILED ${String(e)}`); }
        }
        failed.push({ symbol: due[i], reason });
      }
    }
    if (rowsToSave.length > 0) {
      const { error: werr } = await db.from("finance_market_prices").upsert(rowsToSave, { onConflict: "symbol" });
      if (werr) console.error("CACHE_WRITE_FAILED", werr);
    }

    // Always answer from the cache table so a failed refresh still returns the last good data.
    const { data: fresh } = await db.from("finance_market_prices").select("symbol, price, currency, prev_close, market_state, price_time, updated_at");
    const history: Record<string, [string, number][]> = {};
    const hSyms = new Set(wanted);
    if (wanted.length > 0 && wanted.some((s) => !FX_SYMBOLS.includes(s))) hSyms.add("USDIDR=X");
    if (hSyms.size > 0) {
      const { data: hrows } = await db.from("finance_market_prices").select("symbol, history").in("symbol", Array.from(hSyms));
      (hrows || []).forEach((h: any) => { if (Array.isArray(h.history)) history[h.symbol] = h.history; });
    }
    const prices = isPro ? (fresh || []) : (fresh || []).filter((r: any) => FX_SYMBOLS.includes(r.symbol));
    return json({ prices, history, failed: isPro ? failed : failed.filter((f) => FX_SYMBOLS.includes(f.symbol)), refreshed: rowsToSave.map((r) => r.symbol), server_time: new Date().toISOString(), plan: isPro ? "pro" : "free" });
  } catch (e) {
    console.error(`UNEXPECTED_ERROR ${String(e)}`);
    return json({ error: "unexpected", detail: String(e) }, 500);
  }
});
