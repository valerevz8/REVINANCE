// Supabase Edge Function: parse-voice-transactions (multi-currency)
// Reads a raw speech-to-text transcript (already converted client-side by the
// Web Speech API — this function never touches audio) and splits it into ONE
// OR MORE structured draft transactions, using Google Gemini.
// Costs one shared AI credit per SUCCESSFUL parse (see credits.ts).
// Speed: thinking minimal; a slow Gemini call is hedged with a second parallel request after GEMINI_HEDGE_MS on a DIFFERENT model
// (first success wins, the other is aborted); every attempt has a hard timeout (ATTEMPT_TIMEOUT_MS) so a hung request
// is replaced instead of setting the latency; 503/429/network errors are retried immediately on the other model.
// Dates: the default date is the CLIENT's local calendar day (body.today, validated); the server clock is UTC and would
// give the previous day between 00:00 and 07:00 in Jakarta.
// Income: type income/expense is detected by the model plus a deterministic keyword safety net; income gets an incomeCategory.
// Gojek: speech recognition often hears "gojek" as just "go" (or "go jek", "gojeg"...). The prompt knows this and a deterministic
// safety net fixes the item name and recovers a Gojek item the model dropped from a long multi-item transcript.
// Requires secret: GEMINI_API_KEY

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { withCredits } from "./credits.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_MODEL = "gemini-3.5-flash-lite";
// Second model for the hedge / first retry. Observed 2026-10-29 00:40 WIB: lite took 11-14 s while gemini-3.5-flash answered in 2-3 s;
// the two models also have separate rate-limit buckets, so a 429 on one is not a 429 on the other.
const GEMINI_FALLBACK = "gemini-3.5-flash";
const GEMINI_HEDGE_MS = 1400;
// Per-attempt hard timeout. Was 4500: during a Gemini slow spell (2026-10-21 ~02:40 WIB) every attempt exceeded it and ALL were
// aborted, so 11 voice requests failed. A normal call answers in ~1-3 s and the hedge still fires at GEMINI_HEDGE_MS, so a larger
// ceiling only matters when Gemini is slow: the request now gets time to finish instead of being killed.
const ATTEMPT_TIMEOUT_MS = 9000;

const DEFAULT_INCOME_CATS = ["salary", "freelance", "business", "remote_job", "affiliate", "content", "sponsor", "online_shop", "digital_product", "teaching", "gig", "trading", "passive", "bonus", "other_income"];

// The default day: the client's own calendar date when it is plausible (within ~2 days of the server clock), else Jakarta time.
function resolveToday(clientToday: unknown): string {
  const now = Date.now();
  if (typeof clientToday === "string" && /^\d{4}-\d{2}-\d{2}$/.test(clientToday)) {
    const t = Date.parse(clientToday + "T00:00:00Z");
    if (Number.isFinite(t) && Math.abs(t - now) < 2 * 86400000) return clientToday;
  }
  return new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

// Deterministic income detector (safety net on top of the model). A bare activity word such as "trading" with an amount is income,
// unless the sentence also says money went OUT (beli, bayar, rugi, modal, deposit, top up ...).
const INCOME_RE = /\b(gaji|gajian|salary|bonus|thr|cuan|profit|untung|dividen|dividend|komisi|commission|honor|fee|cashback|refund|pemasukan|income|dapat|dapet|terima|menerima|diterima|received|dibayar|transferan\s+masuk|jual|jualan|menjual|terjual|trading|freelance|endorse|sponsor|withdraw)\b/i;
const NOT_INCOME_RE = /\b(beli|membeli|bayar|membayar|rugi|loss|modal|deposit|top\s?up|topup|setor|cicil|cicilan|langganan|sewa|belanja|makan|minum|bensin|parkir|tagihan)\b/i;
function incomeCategoryFor(s: string): string | null {
  if (/\b(trading|cuan|profit|untung|withdraw|futures|spot|crypto|saham)\b/i.test(s)) return "trading";
  if (/\b(gaji|gajian|salary)\b/i.test(s)) return "salary";
  if (/\b(bonus|thr)\b/i.test(s)) return "bonus";
  if (/\b(dividen|dividend|bunga|passive|pasif)\b/i.test(s)) return "passive";
  if (/\b(endorse|sponsor|brand\s?deal)\b/i.test(s)) return "sponsor";
  if (/\b(affiliate)\b/i.test(s)) return "affiliate";
  if (/\b(konten|content|adsense|youtube)\b/i.test(s)) return "content";
  if (/\b(ngajar|mengajar|les|kursus|teaching)\b/i.test(s)) return "teaching";
  if (/\b(ojol|gig)\b/i.test(s)) return "gig";
  if (/\b(jual|jualan|menjual|terjual|toko\s?online|online\s?shop)\b/i.test(s)) return "online_shop";
  if (/\b(freelance|honor|fee|klien|client|project|proyek)\b/i.test(s)) return "freelance";
  if (/\b(bisnis|usaha)\b/i.test(s)) return "business";
  return null;
}

// Gojek as heard by speech recognition: "gojek", "go jek", "go-jek", "gojeg", "gojec", "go jack", "gojek" typos, or a lone "go".
const GOJEK_FULL_RE = /\b(go[\s-]?j[ea]c?k|go[\s-]?jeg|go[\s-]?jec|go[\s-]?jak|gojeck|go\s?check)\b/i;
// A lone "go" counts only when it is not part of a normal English phrase (go to / go ahead / let's go ...).
const GOJEK_LONE_RE = /(?<![\w'’-])go(?![\w'’-])(?!\s+(?:to|ahead|home|out|for|get|on|back|and|with|up|down|away|now))/i;
const isGojekWord = (s: string) => GOJEK_FULL_RE.test(s) || GOJEK_LONE_RE.test(s);
const AMT_AFTER_RE = /(\d[\d.,]*)\s*(k|rb|ribu|jt|juta)?\b/i;
// Only used to recover a dropped item: pull "<gojek-ish word> ... <digits>" pairs straight out of the transcript.
function gojekAmountsIn(text: string): number[] {
  const out: number[] = [];
  const re = new RegExp("(?:" + GOJEK_FULL_RE.source + "|(?<![\\w'’-])go(?![\\w'’-]))\\s*(?:[a-zA-Z]+\\s+){0,2}?(\\d[\\d.,]*)\\s*(k|rb|ribu|jt|juta)?", "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const numStr = m[m.length - 2];
    const unit = (m[m.length - 1] || "").toLowerCase();
    if (!numStr) continue;
    let n = Number(numStr.replace(/\.(?=\d{3}\b)/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) continue;
    if (unit === "k" || unit === "rb" || unit === "ribu") n *= 1000;
    else if (unit === "jt" || unit === "juta") n *= 1000000;
    out.push(n);
  }
  return out;
}

const CCY_CODES = ["IDR", "USD", "EUR", "GBP", "CNY", "JPY", "SGD", "MYR", "THB", "AED", "KRW", "CHF", "TRY", "SAR", "NZD", "AUD", "VND", "INR", "PHP", "HKD", "TWD", "QAR", "EGP", "CAD"];
const ZERO_DEC = new Set(["IDR", "JPY", "KRW", "VND", "TWD"]);
const normCcy = (c: unknown): string | null => {
  const u = typeof c === "string" ? c.trim().toUpperCase() : "";
  return CCY_CODES.includes(u) ? u : null;
};
const ccyDec = (c: string) => (ZERO_DEC.has(c) ? 0 : 2);
const roundCcy = (v: number, c: string) => {
  const f = Math.pow(10, ccyDec(c));
  return Math.round((v + Number.EPSILON) * f) / f;
};
// Bare words that several currencies share. `defCcy` = the user's Display Currency, or the travel country's currency in Travel mode.
// A BARE "dollar"/"dolar"/"$" means the default currency when that is a dollar (a Singapore user just says "dollar", a traveller in
// Hong Kong too); otherwise USD. Same for a bare "pound" (EGP in Egypt, else GBP) and a bare "riyal" (QAR in Qatar, else SAR).
const DOLLARS = ["USD", "SGD", "HKD", "AUD", "NZD", "TWD", "CAD"];
const POUNDS = ["GBP", "EGP"];
const RIYALS = ["SAR", "QAR"];
const FAMILIES = [DOLLARS, POUNDS, RIYALS];
const bareDollar = (defCcy: string) => (DOLLARS.includes(defCcy) ? defCcy : "USD");
const barePound = (defCcy: string) => (defCcy === "EGP" ? "EGP" : "GBP");
const bareRiyal = (defCcy: string) => (defCcy === "QAR" ? "QAR" : "SAR");
function detectCurrencies(text: string, defCcy = "IDR"): Set<string> {
  const out = new Set<string>();
  let s = String(text || "");
  const take = (re: RegExp, code: string) => { if (re.test(s)) { out.add(code); s = s.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), " "); } };
  // Speech recognition often mangles currency words ("yuan"->"juan", "baht"->"bath", "won"->"wan"). These variants only count
  // when they sit right after a number, so ordinary words/names ("Juan", "bath") elsewhere are never read as money.
  const NUM = "(?<=\\d[\\d.,]*\\s*(?:k|ribu|rb|juta|jt|thousand|hundred|million|ratus|puluh)?\\s*)";
  const NL = "(?<![A-Za-z])"; // a symbol prefix such as S$ must not be the tail of US$ / NZ$ ...
  // Dollars with a country word or a prefixed symbol first, so the bare "dollar" at the end only catches what is left.
  take(new RegExp("\\b(?:hkd|hk\\s?dollars?|hong\\s?kong\\s+dollars?|(?:dollar|dolar)\\s+hong\\s?kong)\\b|" + NL + "HK\\$", "i"), "HKD");
  take(new RegExp("\\b(?:nzd|nz\\s?dollars?|new\\s+zealand\\s+dollars?|kiwi\\s+dollars?|(?:dollar|dolar)\\s+(?:selandia\\s+baru|new\\s+zealand|nz))\\b|" + NL + "NZ\\$", "i"), "NZD");
  take(new RegExp("\\b(?:aud|aussie\\s+dollars?|australian?\\s+dollars?|(?:dollar|dolar)\\s+(?:australia|aussie|aus))\\b|" + NL + "AU?\\$", "i"), "AUD");
  take(new RegExp("\\b(?:twd|ntd|nt\\s?dollars?|(?:new\\s+)?taiwan(?:ese)?\\s+dollars?|(?:dollar|dolar)\\s+taiwan)\\b|" + NL + "NT\\$", "i"), "TWD");
  take(new RegExp("\\b(?:cad|canadian\\s+dollars?|(?:dollar|dolar)\\s+(?:kanada|canada))\\b|" + NL + "CA?\\$", "i"), "CAD");
  take(new RegExp("\\b(?:sgd|sg\\s?dollars?|sing(?:apore|apura)?\\s+dollars?|dollars?\\s+sing(?:apore|apura)?|dolar\\s+sing(?:apore|apura)?)\\b|" + NL + "S\\$", "i"), "SGD");
  take(/\b(?:usd|us\s?dollars?|us\s?dolar|american\s+dollars?|(?:dollar|dolar)\s+(?:amerika|as|us))\b|US\$/i, "USD");
  take(/\b(?:euro|euros|eur)\b|€/i, "EUR");
  take(/\b(?:yen|yens|jpy|japanese\s+yen|yen\s+jepang)\b|円/i, "JPY");
  if (/[¥￥]/.test(s)) { out.add(defCcy === "CNY" ? "CNY" : "JPY"); s = s.replace(/[¥￥]/g, " "); }
  take(/\b(?:renminbi|rmb|cny|chinese\s+yuan|yuan\s+(?:cina|china|tiongkok))\b/i, "CNY");
  // In Taiwan a plain "yuan"/元/"kuai" is the New Taiwan dollar.
  take(/\b(?:yuan|yuans|kuai)\b|元/i, defCcy === "TWD" ? "TWD" : "CNY");
  take(/\b(?:qar|qatari?\s+riyals?|riyal\s+qatar|rial\s+qatar)\b|\bQR\s?(?=\d)/i, "QAR");
  take(/\b(?:saudi\s+riyals?|riyal\s+saudi|rial\s+saudi|sar)\b/i, "SAR");
  take(/\b(?:riyals?|rials?|real\s+saudi)\b/i, bareRiyal(defCcy));
  take(/\b(?:egp|egyptian\s+pounds?|pound\s+mesir|pon\s+mesir|gin[ae]ih|gu?ineh)\b|E£|ج\.م/i, "EGP");
  take(/\b(?:poundsterling|pound\s+sterling|sterling|quid|gbp|british\s+pounds?|pound\s+inggris)\b|£/i, "GBP");
  take(/\b(?:pounds?)\b/i, barePound(defCcy));
  take(new RegExp(NUM + "pon\\b", "i"), barePound(defCcy));
  take(/\b(?:ringgit|ringit|myr)\b|\bRM\s?(?=\d)/i, "MYR");
  take(/\b(?:baht|bahts|thb|thai\s+baht)\b|฿|บาท/i, "THB");
  take(/\b(?:dirhams?|dirhem|aed)\b|د\.إ/i, "AED");
  take(/\b(?:won|wons|krw|korean\s+won)\b|₩|원/i, "KRW");
  take(/\b(?:chf|swiss\s+francs?|francs?|frank\s+swiss)\b/i, "CHF");
  take(/\b(?:lira|liras|turkish\s+lira|lira\s+turki)\b|₺|\bTL\s?(?=\d)|\bTRY\s?(?=\d)|(?<=\d\s?)TRY\b/, "TRY");
  take(/\b(?:lira|liras)\b/i, "TRY");
  // "dong" is also an everyday Indonesian particle ("bayarin dong"), so it only means VND with a country word, or in Vietnam.
  take(/\b(?:vnd|vietnamese\s+dong|dong\s+vietnam|vietnam\s+dong)\b|₫/i, "VND");
  if (defCcy === "VND") take(new RegExp(NUM + "(?:dong|đồng)\\b", "i"), "VND");
  take(/\b(?:inr|rupees?|indian\s+rupees?|rupee\s+india|rupi\s+india)\b|₹/i, "INR");
  take(/\b(?:php|pesos?|philippine\s+pesos?|peso\s+filipina)\b|₱/i, "PHP");
  take(new RegExp(NUM + "(?:juan|yuen|ywan|yuwan)\\b", "i"), defCcy === "TWD" ? "TWD" : "CNY");
  take(new RegExp(NUM + "(?:bath|bhat|bart)\\b", "i"), "THB");
  take(new RegExp(NUM + "(?:wan|woon|wun)\\b", "i"), "KRW");
  take(/\b(?:dollars?|dolar|bucks?)\b|\$/i, bareDollar(defCcy));
  take(/\b(?:rupiah|idr|rp)\b/i, "IDR");
  // Magnitude words alone ("ribu", "juta") mean IDR only when no other currency was named ("5 ribu yen" is yen).
  if (out.size === 0 && /\b(?:ribu|rb|juta|jt|perak)\b/i.test(s)) out.add("IDR");
  return out;
}
const CURRENCY_RULES = `Currency rules:
- Allowed ISO codes ONLY: ${CCY_CODES.join(", ")}.
- Every amount is reported in the ORIGINAL currency it was stated in. NEVER convert between currencies and never convert to IDR.
- Detect the currency from the words attached to the amount: "euro"/"eur" = EUR; "US dollar"/"usd" = USD; "dolar singapura"/"singapore dollar"/"sing dollar"/"sgd" = SGD; a BARE "dolar"/"dollar" with no country word = the bare-dollar currency given below; "yen"/"jpy" = JPY; "yuan"/"renminbi"/"rmb"/"cny" = CNY; "pound"/"poundsterling"/"gbp" = GBP; "ringgit"/"myr" = MYR; "baht"/"thb" = THB; "dirham"/"aed" = AED; "won"/"krw" = KRW; "hong kong dollar"/"dolar hong kong"/"hkd" = HKD; "australian dollar"/"dolar australia"/"aud" = AUD; "new zealand dollar"/"dolar selandia baru"/"nzd" = NZD; "taiwan dollar"/"dolar taiwan"/"nt dollar"/"twd"/"ntd" = TWD; "canadian dollar"/"dolar kanada"/"cad" = CAD; "swiss franc"/"franc"/"frank"/"chf" = CHF; "lira"/"lira turki" = TRY; "riyal saudi"/"saudi riyal"/"sar" = SAR; "riyal qatar"/"qatari riyal"/"qar" = QAR; a BARE "riyal"/"rial" = the bare-riyal currency given below; "pound mesir"/"egyptian pound"/"egp"/"geneih" = EGP; a BARE "pound"/"pon" = the bare-pound currency given below; "dong vietnam"/"vietnamese dong"/"vnd" = VND (the Indonesian particle "dong", as in "bayarin dong", is NOT money unless the default currency is VND); "rupee"/"rupee india"/"inr" = INR (rupee is NOT rupiah); "peso"/"peso filipina"/"php" = PHP; "rupiah"/"rp"/"idr" = IDR. Indonesian magnitude words alone ("ribu", "rb", "juta", "jt") with no other currency word mean IDR; "ribu yen" is yen, "juta won" is won.
- The transcript comes from speech recognition, so a currency word is often MISHEARD. When a word that sounds like a currency directly follows a number, treat it as that currency by sound: yen may appear as "yin"/"yan"/"en"/"jen"; yuan as "juan"/"yuen"/"you an"/"ywan"; won as "wan"/"one"/"woon"/"wun"; baht as "bath"/"bhat"/"bart"/"bot"/"bat"; ringgit as "ring it"/"ringit"; dirham as "durham"/"dirhem"; euro as "uro"/"yuro"; riyal as "real"/"rial"; peso as "paso"/"pesso"; lira as "lera"/"leera"; franc as "frank"/"frang"; rupee as "rupi". Never leave such an amount as the default currency.
- If NO currency is stated or implied for an amount, use the default currency given below.
- JPY, KRW, VND, TWD and IDR amounts are whole numbers. All other currencies keep up to 2 decimals (e.g. "lima koma lima euro" = 5.5, "five euros fifty" = 5.5).
- Return the currency as the "currency" field (ISO code, uppercase).`;
const CATEGORY_KEYWORD_RULES = `Category keyword rules (apply these FIRST, they override general guessing; only use a category if it exists in the allowed list):
- hangout: ngopi, ngopi santai, kopi, ngafe, nyafe, kafe, cafe, coffee, coffee shop, nongkrong, tongkrongan, hangout, hang out, kumpul, ngumpul, nongki, boba, bubble tea, matcha, kedai kopi, warkop, angkringan (when it is about hanging out), Starbucks, Kopi Kenangan, Janji Jiwa, Fore, Tomoro, Excelso, Maxx Coffee, Anomali, Djournal. A coffee or drink bought while socializing is ALWAYS "hangout", never "food".
- food: meals — makan, makan siang, makan malam, sarapan, lunch, dinner, breakfast, nasi, ayam, bakso, mie, sate, soto, GoFood, GrabFood, ShopeeFood, restoran, warteg, jajan, snack.
- groceries: daily household needs — belanja bulanan, belanja dapur, sembako, beras, minyak, telur, sayur, sabun, deterjen, tisu, galon, Indomaret, Alfamart, Alfamidi, Superindo, Hypermart, Transmart, Lotte Mart, supermarket, minimarket, pasar.
- transport: Gojek ride, Grab ride, ojek, taksi, bensin, parkir, tol, KRL, MRT, TransJakarta, bus, kereta.
- entertainment: bioskop, cinema, nonton, game, top up game, konser, karaoke.
- subscription: Netflix, Spotify, YouTube Premium, iCloud, ChatGPT, langganan.
- utilities: listrik, PLN, air, PDAM, gas, internet, wifi, pulsa, token listrik.
- health: dokter, klinik, rumah sakit, apotek, obat, vitamin.
- gym: gym, fitness, personal trainer, protein, suplemen gym.
- shopping: wants, not needs — Tokopedia, Shopee, Lazada, baju, sepatu, tas, gadget, skincare, mall, belanja (when it is not groceries).
- rent: kost, kos, sewa, kontrakan, apartemen.
- sedekah: sedekah, donasi, infaq, zakat, sumbangan.
- vacation: tiket pesawat, hotel, liburan, traveloka.
- education: kursus, sekolah, kuliah, buku, les.
- family: orang tua, mama, papa, adik, kakak, anak, keluarga.
- pets: kucing, anjing, petshop, makanan kucing, dokter hewan.
- work: kerjaan, kantor, alat kerja, software kerja.`;

// Up to 3 attempts plus one hedge: if no answer after GEMINI_HEDGE_MS a parallel request is started.
// Attempts 1 and 3 use the primary model; attempt 2 (the hedge or the first retry) uses the fallback model.
// Every attempt also has a hard per-attempt timeout (ATTEMPT_TIMEOUT_MS): a request that hangs is aborted and replaced,
// so one stuck Gemini call can no longer set the latency (previously unbounded: observed 16-80 s outliers).
// 503/429/network errors/timeouts are retried. The first successful response wins and the others are aborted.
// The winning Response body is returned unread; its timer stays armed so a stalled body read is also bounded.
function callGeminiHedged(url: string, body: unknown, apiKey: string): Promise<{ resp: Response | null; errText: string }> {
  const payload = JSON.stringify(body);
  const ctrls: AbortController[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  return new Promise((resolve) => {
    let started = 0, pending = 0, done = false;
    let last: { resp: Response | null; errText: string } = { resp: null, errText: "" };
    const finish = (r: { resp: Response | null; errText: string }) => {
      if (done) return;
      done = true;
      ctrls.forEach((c) => { try { c.abort(); } catch { /* ignore */ } });
      resolve(r);
    };
    const launch = () => {
      if (done || started >= 3) return;
      started++; pending++;
      const c = new AbortController();
      ctrls.push(c);
      const tm = setTimeout(() => { try { c.abort(); } catch { /* ignore */ } }, ATTEMPT_TIMEOUT_MS);
      timers.push(tm);
      const attemptUrl = started % 2 === 0 ? url.replace(GEMINI_MODEL, GEMINI_FALLBACK) : url;
      fetch(attemptUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: payload,
        signal: c.signal,
      }).then(async (resp) => {
        pending--;
        if (done) return;
        if (resp.ok) {
          const i = ctrls.indexOf(c); if (i >= 0) ctrls.splice(i, 1); // keep the winner's stream alive
          timers.forEach((t) => { if (t !== tm) clearTimeout(t); });
          finish({ resp, errText: "" });
          return;
        }
        clearTimeout(tm);
        const errText = await resp.text();
        last = { resp, errText };
        if ((resp.status === 503 || resp.status === 429) && started < 3) setTimeout(launch, 120);
        else if (pending === 0) finish(last);
      }).catch((e) => {
        pending--;
        clearTimeout(tm);
        if (done) return;
        last = { resp: null, errText: String(e) };
        if (started < 3) setTimeout(launch, 150);
        else if (pending === 0) finish(last);
      });
    };
    launch();
    setTimeout(() => { if (!done) launch(); }, GEMINI_HEDGE_MS);
  });
}

serve(withCredits("voice", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { text, lang, categories, incomeCategories, accounts, defaultCurrency, today: clientToday } = await req.json();
    const hasText = text && typeof text === "string" && text.trim().length >= 3;
    if (!hasText) {
      return new Response(JSON.stringify({ error: "missing_input" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "server_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const defCcy = normCcy(defaultCurrency) || "IDR";
    const bare = bareDollar(defCcy);
    const categoryList: string[] = Array.isArray(categories) && categories.length ? categories : [
      "food", "hangout", "rent", "transport", "entertainment", "bills", "utilities", "health", "gym",
      "shopping", "vacation", "education", "family", "pets", "subscription", "work", "sedekah", "other_expense",
    ];
    const incomeList: string[] = Array.isArray(incomeCategories) && incomeCategories.length ? incomeCategories.filter((c: unknown) => typeof c === "string") : DEFAULT_INCOME_CATS;
    const accountList: string[] = Array.isArray(accounts) ? accounts.filter((a) => typeof a === "string" && a.trim()) : [];
    const today = resolveToday(clientToday);
    const speechLang = lang === "id" ? "Indonesian" : "English";

    const systemPrompt = `You read a raw speech-to-text transcript (${speechLang}) of someone speaking one or more financial transactions out loud in a single breath, and split it into a list of separate transaction items.

The transcript may contain MULTIPLE items in one recording. Detect item boundaries using:
- conjunctions like "dan", "sama", "terus", "kemudian", "and", "then"
- natural pauses (commas, ellipses "...", periods in the transcript)
- a clear semantic change to a new item/amount

EVERY amount spoken in the transcript belongs to exactly one item. Before answering, count the amounts in the transcript and make sure the list has one item per amount — never drop an item, even when the transcript is long or has many items.

Speech recognition often mishears "Gojek": it may appear as just "go", or as "go jek", "go-jek", "gojeg", "gojec", "go jack". A lone "go" followed by an amount (or by words like "ke", "pulang", "kantor", "food") in an Indonesian transcript means Gojek. Treat all of these as the brand "Gojek" and keep that item (name "Gojek", usually category transport; "gofood" / "go food" is Gojek food delivery → category food, name "GoFood").

Do NOT require a rigid template — natural, casual spoken language must work. A transcript can also contain just ONE item; that's fine, return a list with one entry.

Spoken numbers (including Indonesian number words like "tiga puluh tiga ribu" = 33000, "sepuluh ribu" = 10000, "dua juta" = 2000000, "lima euro" = 5) must be converted to plain numeric amounts, digits only.

${CURRENCY_RULES}
Default currency (use only when the speaker states no currency): ${defCcy}
Bare-dollar currency (what a lone "dollar"/"dolar" means for this user): ${bare}
Bare-pound currency (what a lone "pound" means): ${barePound(defCcy)}
Bare-riyal currency (what a lone "riyal"/"rial" means): ${bareRiyal(defCcy)}

For EACH item, extract:
- "name": a short item/merchant/activity name capturing what the transcript actually said for that item, max 40 characters. NEVER truncate or abbreviate a recognizable word or brand name — write it out in full exactly as spoken. For example, if someone says "gojek sepuluh ribu" the name is "Gojek" (or "Ojek/Gojek" — never just "Go"); "makan siang tiga puluh ribu" → "Makan Siang", not "Makan". Never put the currency word or the amount in the name. The name field and the account field are independent — a ride-hailing/e-wallet brand mentioned as the THING being paid for (e.g. a Gojek ride) still becomes the item's name in full, separately from whichever existing account (see below) that same word might also match as the payment method.
- "spoken": the exact words from the transcript that belong to this item, INCLUDING its amount and currency words, copied verbatim (e.g. "makan siang 20 yuan"). Max 80 characters.
- "type": "expense" or "income". INCOME is money coming IN to the speaker: salary/gaji, bonus/THR, trading profit or just "trading" / "cuan" / "profit" / "untung", dividen, selling something (jual/jualan/terjual), freelance/honor/fee/komisi, refund/cashback, endorse/sponsor payment, "dapat"/"terima"/"masuk" money, someone paying or transferring to them. A bare activity word such as "trading", "jualan" or "freelance" followed by an amount, with no word saying money went out (beli, bayar, rugi, modal, deposit, top up), is INCOME. EXPENSE is money going OUT (buying, paying, spending, losing). When unsure, use "expense".
- "amount": number in the item's ORIGINAL currency, digits only (decimal point allowed for non-zero-decimal currencies), no currency symbol, no thousands separators. If genuinely not stated for an item, use null — never invent a number.
- "currency": ISO code of the currency the amount was stated in.
- "category": if type is "expense", pick the single best match from this exact list: [${categoryList.join(", ")}]. ${CATEGORY_KEYWORD_RULES}
Only return null if truly ambiguous — do not guess wildly. If type is "income", category must be null.
- "incomeCategory": if type is "income", pick the single best match from this exact list: [${incomeList.join(", ")}] (trading/cuan/profit trading = trading; gaji = salary; bonus/THR = bonus; jualan = online_shop; freelance/honor = freelance; dividen/bunga = passive; endorse = sponsor). Use "other_income" if none fits. If type is "expense", incomeCategory must be null.
- "account": ONLY if the speech explicitly names a payment account/method (e.g. "pakai BCA", "with Gopay", "bayar pake gojek"), match it to the single best entry from this exact list of the user's real accounts: [${accountList.join(", ")}]. Match loosely and with common sense — the spoken word is often a colloquial/brand term rather than the exact account label, so map it to whichever existing account it clearly refers to. Well-known Indonesian examples: "gojek" or "go-pay" almost always mean the e-wallet "Gopay"; "dana" means "DANA"; "ovo" means "OVO"; "seabank" means "SeaBank"; a bank name spoken alone ("BCA", "mandiri", "permata") should match an account containing that bank name even if the account is labeled slightly differently (e.g. "BCA Utama"). Only return null if genuinely no listed account is a reasonable match — do not invent an account that has no reasonable counterpart in the list.
- "note": empty string unless the speaker adds extra descriptive detail beyond the name/amount.

Today's date is "${today}". Use "${today}" for every item unless the speech explicitly states a different relative (kemarin, lusa, yesterday...) or absolute date; resolve relative dates from ${today}.

Return ONLY a raw JSON object, no markdown fences, no explanation, with exactly this shape:
{"items": [{"name": string, "spoken": string, "type": "expense"|"income", "amount": number|null, "currency": string, "category": string|null, "incomeCategory": string|null, "account": string|null, "date": "YYYY-MM-DD", "note": string}]}

If the transcript does not describe any financial transaction at all, return exactly {"error": "not_a_transaction"} and nothing else.`;

    const requestBody = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        maxOutputTokens: 1500,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "minimal" },
      },
    };

    const { resp, errText } = await callGeminiHedged(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      requestBody,
      apiKey,
    );

    if (!resp || !resp.ok) {
      console.error(`GEMINI_CALL_FAILED status=${resp?.status} body=${errText}`);
      return new Response(JSON.stringify({ error: "gemini_error", detail: errText }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleaned = raw.replace(/```json|```/g, "").trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      console.error(`GEMINI_PARSE_FAILED raw=${raw}`);
      return new Response(JSON.stringify({ error: "parse_failed" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (parsed.error) {
      return new Response(JSON.stringify(parsed), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const findAccount = (name: string) => accountList.find((a) => a.toLowerCase() === name.toLowerCase());

    const HANGOUT_RE = /\b(ngopi|ngafe|nyafe|nongkrong|nongki|tongkrongan|hang\s?out|ngumpul|kumpul|kopi|coffee|kafe|cafe|boba|bubble\s?tea|matcha|warkop|starbucks|kopi\s?kenangan|janji\s?jiwa|tomoro|excelso|maxx\s?coffee)\b/i;
    const hasHangout = categoryList.includes("hangout");

    // Deterministic currency safety net, based on what was literally said (whole transcript + this item's own words).
    const detected = detectCurrencies(text, defCcy);
    const rawItems: any[] = Array.isArray(parsed.items) ? parsed.items : [];

    const items = rawItems.map((it: any) => {
      let cleanName = typeof it?.name === "string" && it.name.trim() ? it.name.trim().slice(0, 40) : "";
      const spokenRaw = typeof it?.spoken === "string" ? it.spoken : "";
      // Gojek: a name that is only "go" / "go jek" / "gojeg"... is the brand; an empty name whose own words say gojek is too.
      if (/^(go|go[\s-]?j[ea]c?k|go[\s-]?jeg|go[\s-]?jec|go[\s-]?jak|gojeck|go\s?check)$/i.test(cleanName)) cleanName = "Gojek";
      else if (!cleanName && spokenRaw && isGojekWord(spokenRaw)) cleanName = "Gojek";
      const note = typeof it?.note === "string" ? it.note.slice(0, 120) : "";
      const spoken = spokenRaw;
      // Income vs expense: the model's call, upgraded to income when the words clearly say money came in.
      const says = `${cleanName} ${spoken}`;
      let type = it?.type === "income" ? "income" : "expense";
      if (type === "expense" && INCOME_RE.test(says) && !NOT_INCOME_RE.test(says)) type = "income";
      let category = type === "expense" && typeof it?.category === "string" && categoryList.includes(it.category) ? it.category : null;
      if (type === "expense" && hasHangout && HANGOUT_RE.test(`${cleanName} ${note}`)) category = "hangout";
      if (type === "expense" && !category && /^gojek$/i.test(cleanName) && categoryList.includes("transport")) category = "transport";
      let incomeCategory: string | null = null;
      if (type === "income") {
        const byWords = incomeCategoryFor(says);
        const byModel = typeof it?.incomeCategory === "string" && incomeList.includes(it.incomeCategory) ? it.incomeCategory : null;
        incomeCategory = (byWords && incomeList.includes(byWords) ? byWords : null) || byModel || (incomeList.includes("other_income") ? "other_income" : incomeList[0] || null);
      }

      // Currency resolution, strongest evidence first:
      // 1) a single currency literally present in THIS item's own spoken words,
      // 2) one item + one currency in the whole transcript,
      // 3) the model's valid code, 4) the single currency in the transcript, 5) the default.
      const own = spoken ? detectCurrencies(spoken, defCcy) : new Set<string>();
      let currency = normCcy(it?.currency);
      if (own.size === 1) currency = [...own][0];
      else if (rawItems.length === 1 && detected.size === 1) currency = [...detected][0];
      else if (!currency) currency = detected.size === 1 ? [...detected][0] : defCcy;
      // A bare "dollar" in the transcript is the user's own dollar (SGD users just say "dollar"); the model often guesses USD.
      // Same for a bare "pound" (EGP in Egypt) and a bare "riyal" (QAR in Qatar): when the transcript names exactly one member of the
      // family, a model guess of a sibling is corrected to it.
      for (const fam of FAMILIES) {
        if (!fam.includes(currency)) continue;
        const said = fam.filter((c) => detected.has(c));
        if (said.length === 1 && own.size === 0) currency = said[0];
      }

      const n = Number(it?.amount);
      const amount = Number.isFinite(n) && n > 0 ? roundCcy(n, currency) : null;
      return {
        name: cleanName,
        type,
        amount: amount && amount > 0 ? amount : null,
        currency,
        category,
        incomeCategory,
        account: typeof it?.account === "string" && findAccount(it.account) ? findAccount(it.account) : null,
        date: typeof it?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(it.date) ? it.date : today,
        note,
      };
    }).filter((it: any) => it.name);

    // Recovery: a long multi-item transcript sometimes loses the Gojek item entirely. If the transcript says gojek next to a plain
    // number, and no returned item already carries that amount, add it back as a Gojek expense (IDR-style digits only; never guessed).
    if (defCcy === "IDR" || detected.size === 0 || detected.has("IDR")) {
      const have = new Set(items.filter((i: any) => i.amount).map((i: any) => Math.round(i.amount)));
      for (const amt of gojekAmountsIn(text)) {
        if (amt >= 1000 && !have.has(Math.round(amt))) {
          items.push({
            name: "Gojek", type: "expense", amount: Math.round(amt), currency: "IDR",
            category: categoryList.includes("transport") ? "transport" : null, incomeCategory: null,
            account: null, date: today, note: "",
          });
          have.add(Math.round(amt));
        }
      }
    }

    if (items.length === 0) {
      return new Response(JSON.stringify({ error: "not_a_transaction" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ items }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error(`UNEXPECTED_ERROR ${String(e)}`);
    return new Response(JSON.stringify({ error: "unexpected", detail: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
