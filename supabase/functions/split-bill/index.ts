// Supabase Edge Function: split-bill (multi-currency, 24 currencies)
// Reads a photo of a restaurant/cafe receipt plus a note from the user.
// Modes: itemized (single person), even split, full itemization (multi-person).
// The receipt's ORIGINAL currency is detected and returned as `currency`; all math is deterministic in code, never converted.
// v20: supports every app currency (HKD, PHP, ... were missing and silently became IDR), `hintCurrency` (Travel mode: the country's
// currency is the default and wins over ambiguous symbols like $ and ¥), larger output budget (CJK/Korean item names used to truncate the
// JSON -> "Failed to process"), salvage of a truncated JSON, and stricter line-by-line reading.
// v26 (2026-12-18): + TWD, QAR, EGP, CAD; supermarkets / minimarkets are the "groceries" category (was "shopping").
// Also returns the place name / printed date / printed time. The date is read as printed TEXT (dr) and parsed in code (receipt_date.ts);
// when the first read misses the place or the date, a second focused header/footer pass runs. `dateRead` tells the app whether the
// date really came from the receipt. `category` (food / hangout / shopping ...) so the user never has to pick one.
// Costs one shared AI credit per SUCCESSFUL extraction (see credits.ts).
// Requires secret: GEMINI_API_KEY

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { withCredits } from "./credits.ts";
import { chooseReceiptDate } from "./receipt_date.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_MODEL = "gemini-3.5-flash-lite";
// Second model for the hedge / first retry (separate rate-limit bucket).
const GEMINI_FALLBACK = "gemini-3.5-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const GEMINI_HEDGE_MS = 4500;
const ATTEMPT_TIMEOUT_MS = 15000;

const CATEGORY_LIST = [
  "food", "hangout", "rent", "transport", "entertainment", "bills", "utilities", "health", "gym", "groceries",
  "shopping", "vacation", "education", "family", "pets", "subscription", "work", "sedekah", "other_expense",
];
const HANGOUT_RE = /\b(ngopi|ngafe|nyafe|nongkrong|nongki|tongkrongan|hang\s?out|kopi|coffee|kafe|cafe|café|boba|bubble\s?tea|matcha|warkop|starbucks|kopi\s?kenangan|janji\s?jiwa|tomoro|excelso|maxx\s?coffee|anomali|djournal|fore|bar|lounge|pub|resto\s?bar)\b/i;
const GROCERY_RE = /\b(indomaret|indomart|alfamart|alfamidi|lawson|family\s?mart|circle\s?k|superindo|super\s?indo|hypermart|transmart|giant|carrefour|lotte\s?mart|ranch\s?market|farmers\s?market|supermarket|minimarket|grocery|groceries)\b/i;
const SHOPPING_RE = /\b(mall|department|uniqlo|zara|h&m|miniso|ikea|ace\s?hardware|informa|electronic|erafone|digimap|sports?\s?station|matahari|centro|sociolla|watsons|guardian|toko|store)\b/i;
const TRANSPORT_RE = /\b(spbu|pertamina|shell|bp|bensin|parkir|parking|tol|gojek|grab|taksi|taxi|blue\s?bird)\b/i;
const HEALTH_RE = /\b(apotek|apotik|pharmacy|kimia\s?farma|guardian\s?pharmacy|klinik|clinic|rumah\s?sakit|hospital|dokter)\b/i;
function categoryFromReceipt(model: unknown, merchant: string, itemNames: string): string {
  const m = typeof model === "string" && CATEGORY_LIST.includes(model) ? model : null;
  if (HANGOUT_RE.test(merchant)) return "hangout";
  if (GROCERY_RE.test(merchant)) return "groceries";
  if (m) return m;
  if (HEALTH_RE.test(merchant)) return "health";
  if (TRANSPORT_RE.test(merchant)) return "transport";
  if (SHOPPING_RE.test(merchant)) return "shopping";
  if (HANGOUT_RE.test(itemNames) && !/\b(nasi|ayam|mie|bakso|sate|soto|burger|pizza|rice|noodle|steak)\b/i.test(itemNames)) return "hangout";
  return "food";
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
const CURRENCY_RULES = `Currency rules:
- Allowed ISO codes ONLY: ${CCY_CODES.join(", ")}.
- Read the receipt's ORIGINAL currency from the symbol/code printed on it: Rp/IDR = IDR; $ or USD = USD; S$ or SGD = SGD; € or EUR = EUR; £ or GBP = GBP; ¥ with a Japanese receipt or JPY/円 = JPY; ¥ with a Chinese receipt or CNY/RMB/元 = CNY; RM or MYR = MYR; ฿ or THB = THB; AED = AED; ₩ or KRW/원 = KRW; CHF = CHF; ₺ or TRY/TL = TRY; SAR/ر.س = SAR; NZ$ or NZD = NZD; A$ or AUD = AUD; ₫ or VND/đ = VND; ₹ or INR/Rs = INR; ₱ or PHP/Php/P = PHP; HK$ or HKD = HKD; NT$ or TWD/NTD (or 元 on a Taiwan receipt) = TWD; QAR/QR/ر.ق = QAR; EGP/E£/LE/ج.م = EGP; C$ or CAD = CAD.
- A bare "$" is ambiguous (USD, HKD, SGD, AUD, NZD, TWD, CAD): decide from the country/language of the receipt (Traditional Chinese + Hong Kong address/Cantonese menu + 10% service charge = HKD; Taiwan address = TWD; Singapore address = SGD; Australia = AUD; Canada = CAD).
- A riyal printed in Qatar is QAR, in Saudi Arabia SAR.
- A receipt with a Korean menu printed in Hong Kong, Singapore, Indonesia or elsewhere is NOT KRW: the currency belongs to the country where it was PRINTED (look at the address, phone code, tax label), not to the language of the dish names. Only call it KRW if a won sign/원 or a Korean address is printed. Same for Japanese or Chinese dish names abroad.
- When there is no symbol at all (just "792.00"), use the receipt's country; if you still cannot tell, use the default currency given below.
- NEVER convert currencies. All amounts stay in the receipt's own currency.
- JPY, KRW, VND, TWD and IDR amounts are whole numbers; all other currencies keep up to 2 decimals. Handle separators correctly ("1,234.50" and "1.234,50" are both 1234.5; "Rp 35.000" is 35000).
- Return the currency as an ISO code, uppercase.`;
const META_RULES = `Receipt info rules (ALWAYS read these, they are on almost every receipt): 
- Place ("m"): the shop/restaurant/cafe name printed at the top (short, max 40 characters, no address). If the logo is a picture, read the name from the header text, the website/Instagram handle or the footer.
- Date text ("dr"): the transaction date EXACTLY as printed, copied character by character (e.g. "29/05/2026", "Sabtu, 24 Okt 2026", "25-10-26 14:32"). Look in the header, next to the time, next to the cashier/table/order/bill number, and in the footer before answering null. The receipt may be rotated.
- Date ("d"): the same date as YYYY-MM-DD. Indonesian receipts are DD/MM/YYYY; a 2-digit year means 20YY. NEVER use today's date as a guess.
- Time ("h"): printed transaction time as 24-hour HH:MM.
If one of these is truly NOT printed or not legible, use null for it — never guess or invent.`;
const CATEGORY_RULES = `Receipt category (field "k"): classify what the receipt is for, choosing exactly ONE from [${CATEGORY_LIST.join(", ")}]. Coffee shops, cafes, boba, bars/lounges, or anything about ngopi/nongkrong/hangout = hangout (NEVER food). Restaurants, warteg, fast food, food courts, bakeries, or meal purchases = food. Indomaret/Alfamart/supermarkets/minimarkets (daily needs, sembako) = groceries. Clothing, shoes, electronics, department stores, malls, beauty, general retail = shopping. Fuel/parking/toll = transport. Pharmacy/clinic/hospital = health. Cinema/games/karaoke = entertainment. Gym = gym. Hotel/flight = vacation. If truly unclear use other_expense.`;
const READ_RULES = `Reading rules for foreign receipts (Chinese, Japanese, Korean, Thai, Arabic and others):
- Read line by line, top to bottom. ONE printed line = ONE item. Never merge neighbouring lines into one item and never join a Latin name with the next line's native name.
- If an item is printed in both English/Latin letters and a native script, return ONLY the Latin/English name (short). If it is printed only in native script, copy that native name but keep it short (max 40 characters).
- Portion words such as "2 Person", "2인", "2位", "for 2", "Set A" are part of the dish name, NOT a quantity. The quantity is the number in the quantity column (often printed as "1", "2", "x2" or "×2") before the price.
- The price of an item is the amount on ITS line at the right-hand side. Ignore service charge, tax, rounding and payment lines when listing items (they belong in the totals).
- Also read the printed Subtotal and the printed Total/Amount/Grand total exactly (the Total includes service charge and tax).`;

function todayFrom(client: unknown): string {
  if (typeof client === "string" && /^\d{4}-\d{2}-\d{2}$/.test(client)) {
    const t = Date.parse(client + "T00:00:00Z");
    if (Number.isFinite(t) && Math.abs(t - Date.now()) < 2 * 86400000) return client;
  }
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

// Place / printed date / printed time, validated; anything malformed becomes null. dateRead = the date really came from the receipt.
function metaFrom(x: any, today: string) {
  const rawM = x?.m ?? x?.merchant;
  const merchant = typeof rawM === "string" ? rawM.trim().slice(0, 40) : "";
  const date = chooseReceiptDate(x?.d ?? x?.date, x?.dr ?? x?.dateText, today);
  const h = String(x?.h ?? x?.time ?? "");
  return {
    merchant: merchant || null,
    receiptDate: date,
    dateRead: !!date,
    receiptTime: /^([01]?\d|2[0-3]):[0-5]\d$/.test(h) ? h : null,
  };
}

// Salvage a JSON that was cut off mid-way (full mode): pull the currency, the finished item pairs and the totals out with regexes.
function salvageFull(raw: string): any | null {
  try {
    const items: any[] = [];
    const re = /\[\s*"((?:[^"\\]|\\.)*)"\s*,\s*(-?[\d.]+)\s*\]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw))) items.push([m[1].replace(/\\"/g, '"'), Number(m[2])]);
    if (!items.length) return null;
    const num = (k: string) => { const r = raw.match(new RegExp(`"${k}"\\s*:\\s*(-?[\\d.]+)`)); return r ? Number(r[1]) : null; };
    const str = (k: string) => { const r = raw.match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`)); return r ? r[1] : null; };
    const sum = items.reduce((s, it) => s + (Number(it[1]) || 0), 0);
    return { c: str("c"), i: items, s: num("s") ?? sum, t: num("t") ?? null, m: str("m"), dr: str("dr"), d: str("d"), h: str("h"), k: str("k"), _salvaged: true };
  } catch { return null; }
}

function callGeminiHedged(url: string, body: unknown, apiKey: string, hedgeMs = GEMINI_HEDGE_MS, timeoutMs = ATTEMPT_TIMEOUT_MS): Promise<{ resp: Response | null; errText: string }> {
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
      const tm = setTimeout(() => { try { c.abort(); } catch { /* ignore */ } }, timeoutMs);
      timers.push(tm);
      const attemptUrl = started % 2 === 0 ? url.replace(GEMINI_MODEL, GEMINI_FALLBACK) : url; // attempts 1,3 = lite; 2 = fallback
      fetch(attemptUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: payload,
        signal: c.signal,
      }).then(async (resp) => {
        pending--;
        if (done) return;
        if (resp.ok) {
          const i = ctrls.indexOf(c); if (i >= 0) ctrls.splice(i, 1);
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
    setTimeout(() => { if (!done) launch(); }, hedgeMs);
  });
}

const jsonRes = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Second, focused pass: header/footer only (place + printed date). Best effort; returns {} on any failure.
async function headerPass(image: string, mediaType: string, today: string, apiKey: string): Promise<any> {
  try {
    const prompt = `You look ONLY at the header and footer of this receipt/struk photo (any language; it may be rotated) and report the place and the printed date. Return ONLY raw JSON: {"m": shop/restaurant name printed at the top (short, no address; if the logo is a picture use the header text, website/Instagram handle or footer) or null, "dr": the transaction date EXACTLY as printed, character by character (e.g. "29/05/2026", "24 Okt 2026", "25-10-26 14:32") or null only if truly no date is printed anywhere (check the header, next to the time, next to the cashier/table/order/bill number, and the footer), "d": that date as "YYYY-MM-DD" (Indonesian receipts are day/month/year; 2-digit year means 20YY) or null}. NEVER guess and never use today (${today}) unless it is literally printed.`;
    const { resp } = await callGeminiHedged(GEMINI_URL, {
      systemInstruction: { parts: [{ text: prompt }] },
      contents: [{ parts: [{ inline_data: { mime_type: mediaType || "image/png", data: image } }, { text: "Report place and printed date." }] }],
      generationConfig: { maxOutputTokens: 300, responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "low" } },
    }, apiKey, 3500, 9000);
    if (!resp || !resp.ok) return {};
    const d = await resp.json();
    const t = (d?.candidates?.[0]?.content?.parts?.[0]?.text || "").replace(/```json|```/g, "").trim();
    const o = JSON.parse(t);
    return o && typeof o === "object" ? o : {};
  } catch (e) {
    console.error(`HEADER_PASS_FAILED ${String(e)}`);
    return {};
  }
}

serve(withCredits("split", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { image, mediaType, myItems, full, defaultCurrency, hintCurrency, hintCountry, today: clientToday } = await req.json();
    const hasImage = image && typeof image === "string" && image.length > 100;
    const isFullMode = full === true;
    const hasNote = myItems && typeof myItems === "string" && myItems.trim().length >= 2;
    if (!hasImage) return jsonRes({ error: "missing_image" }, 400);
    if (!isFullMode && !hasNote) return jsonRes({ error: "missing_note" }, 400);

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return jsonRes({ error: "server_not_configured" }, 500);

    const today = todayFrom(clientToday);
    const hint = normCcy(hintCurrency); // Travel mode: the currency of the country the user is in right now
    const defCcy = hint || normCcy(defaultCurrency) || "IDR";
    const country = typeof hintCountry === "string" ? hintCountry.replace(/[^\p{L}\s.'-]/gu, "").trim().slice(0, 40) : "";
    const defaultLine = hint
      ? `TRAVEL MODE: the user is travelling${country ? ` in ${country}` : ""} right now, so this receipt is almost certainly in ${hint}. Use ${hint} unless the receipt clearly prints a DIFFERENT ISO code or an unambiguous symbol of another currency. Ambiguous symbols ($, ¥, P, Rs) and receipts with no symbol at all are ${hint}. Default currency: ${hint}`
      : `Default currency (use only if none can be determined): ${defCcy}`;

    const systemPrompt = isFullMode
      ? `You read a restaurant/cafe receipt (bon/struk) photo, in any language and currency. Extract EVERY line item on it so the user can split them between several people themselves.

Do this:
1. List every purchased line item. For each, if the line covers more than one unit (e.g. "2x Beef Burisuke ... 118000"), divide that line's total by its quantity so you return ONE unit price per item (if quantity is 2 or more, list it as that many separate identical entries at the unit price — e.g. qty 2 becomes two entries — so every entry on your list is exactly one unit).
2. Read the printed "Subtotal" value (sum of all items before tax/service/discount).
3. Read the final "Total" value (grand total, what was actually paid, including tax/service/discount).
4. Read the receipt's currency.
5. Read the place name, the printed date (as printed text AND as YYYY-MM-DD) and the printed time.
6. Classify the receipt category.
Return EXACTLY this compact JSON (no extra keys, no whitespace padding): {"c": ISO currency code, "i": [["item name", price], ["item name", price]], "s": subtotal, "t": grandTotal, "m": "place name" or null, "dr": "date exactly as printed" or null, "d": "YYYY-MM-DD" or null, "h": "HH:MM" or null, "k": "category"}
All numbers are plain numbers in the receipt's own currency (digits with optional decimal point, no currency symbol, no thousands separators). Do NOT compute any splits or shares — only extract the raw list and totals.

${READ_RULES}
${CURRENCY_RULES}
${META_RULES}
${CATEGORY_RULES}
${defaultLine}

If you cannot find any receipt in the image, return exactly {"error": "not_a_receipt"}.
If you cannot find any line items at all, return exactly {"error": "items_not_found"}.`
      : `You read a restaurant/cafe receipt (bon/struk) photo, in any language and currency, and a note from the user about how to split it with people they shared the bill with.

The note is EITHER:
(A) A description of specific item(s) that belong to the user (e.g. "nasi goreng sama es teh", "1 ekor, es batu, nasi putih") — ITEMIZED mode.
(B) An instruction to just split the whole bill evenly among N people (e.g. "bagi 2", "bagi rata 3 orang", "split 4 ways", "split evenly by 2") — EVEN mode. Only use this mode if the note clearly means an even split, not a specific item.

For ITEMIZED mode, do this:
1. Find the line(s) on the receipt matching the described item(s) (match loosely/casually, Indonesian slang is fine).
2. For each matched line, if it covers more than one unit (e.g. "2x Beef Burisuke ... 118000"), divide that line's total by its quantity to get ONE unit price. Only this one simple division.
3. Read the printed "Subtotal" value (sum of all items before tax/service/discount) and the final "Total" value (grand total, what was actually paid).
Return: {"mode": "itemized", "currency": ISO code, "matchedItems": [{"name": "item name", "unitPrice": number}], "subtotal": number, "grandTotal": number, "m": "place name" or null, "dr": "date exactly as printed" or null, "d": "YYYY-MM-DD" or null, "h": "HH:MM" or null, "k": "category"}

For EVEN mode, do this:
1. Read the receipt's final "Total" value (grand total, what was actually paid).
2. Read the number of people to split between from the user's note.
Return: {"mode": "even", "currency": ISO code, "grandTotal": number, "splitCount": number, "m": "place name" or null, "dr": "date exactly as printed" or null, "d": "YYYY-MM-DD" or null, "h": "HH:MM" or null, "k": "category"}

All numbers are plain numbers in the receipt's own currency (digits with optional decimal point, no currency symbol, no thousands separators). Do NOT calculate any final shares, ratios, or divisions yourself in either mode — only extract the raw numbers above, the actual math is handled elsewhere.

${READ_RULES}
${CURRENCY_RULES}
${META_RULES}
${CATEGORY_RULES}
${defaultLine}

If you cannot find any receipt in the image, return exactly {"error": "not_a_receipt"}.
If ITEMIZED mode was intended but you can't match the described item(s) to anything on the receipt, return exactly {"error": "items_not_found"}.`;

    const parts = isFullMode
      ? [{ inline_data: { mime_type: mediaType || "image/png", data: image } }]
      : [{ inline_data: { mime_type: mediaType || "image/png", data: image } }, { text: `Catatan user: ${myItems}` }];

    const requestBody = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts }],
      generationConfig: {
        maxOutputTokens: isFullMode ? 5000 : 1800,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "low" },
      },
    };

    const { resp, errText } = await callGeminiHedged(GEMINI_URL, requestBody, apiKey);

    if (!resp || !resp.ok) {
      console.error(`GEMINI_CALL_FAILED status=${resp?.status} body=${errText}`);
      const overloaded = resp?.status === 503 || resp?.status === 429;
      return jsonRes({ error: overloaded ? "gemini_overloaded" : "gemini_error", detail: errText }, 502);
    }

    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleaned = raw.replace(/```json|```/g, "").trim();

    let extracted: any;
    try { extracted = JSON.parse(cleaned); } catch {
      extracted = isFullMode ? salvageFull(cleaned) : null;
      if (!extracted) {
        console.error(`GEMINI_PARSE_FAILED finish=${data?.candidates?.[0]?.finishReason} raw=${raw.slice(0, 800)}`);
        return jsonRes({ error: "parse_failed" });
      }
      console.error(`GEMINI_PARSE_SALVAGED items=${extracted.i.length}`);
    }
    if (!extracted || typeof extracted !== "object") return jsonRes({ error: "parse_failed" });
    if (extracted.error) return jsonRes(extracted);

    // --- Deterministic math starts here. Never trust the model for this. ---
    let currency = normCcy(extracted.c ?? extracted.currency) || defCcy;
    // Travel mode: ambiguous symbols are resolved to the travel currency ($ family, yen/yuan).
    if (hint && currency !== hint) {
      const dollar = new Set(["USD", "HKD", "SGD", "AUD", "NZD", "TWD", "CAD"]);
      const yen = new Set(["JPY", "CNY"]);
      if ((dollar.has(hint) && dollar.has(currency)) || (yen.has(hint) && yen.has(currency))) currency = hint;
    }
    const R = (v: number) => roundCcy(Number(v) || 0, currency);
    let meta = metaFrom(extracted, today);
    // The place and the printed date must be read, not defaulted: ask again (header/footer only) when either is missing.
    if (!meta.merchant || !meta.dateRead) {
      const h2 = await headerPass(image, mediaType, today, apiKey);
      const m2 = metaFrom(h2, today);
      meta = { ...meta, merchant: meta.merchant || m2.merchant, receiptDate: meta.receiptDate || m2.receiptDate, dateRead: meta.dateRead || m2.dateRead };
    }
    const rawK = extracted.k ?? extracted.category;
    let result;
    if (isFullMode) {
      const rawItems: any[] = Array.isArray(extracted.i) ? extracted.i : Array.isArray(extracted.items) ? extracted.items : [];
      const items = rawItems.map((it: any) => (Array.isArray(it) ? { name: it[0], price: it[1] } : it)).filter((it: any) => it && Number(it.price) > 0);
      const subtotal = R(extracted.s ?? extracted.subtotal);
      let grandTotal = R(extracted.t ?? extracted.grandTotal);
      const mapped = items.map((it: any, i: number) => ({ id: `it${i}`, name: String(it.name || "Item").slice(0, 60), price: R(it.price) }));
      // A salvaged (cut-off) read may be missing the grand total: fall back to the printed subtotal / the items' sum (the app shows what it has).
      if (grandTotal <= 0 && mapped.length) grandTotal = subtotal > 0 ? subtotal : R(mapped.reduce((s: number, it: any) => s + it.price, 0));
      if (mapped.length === 0 || grandTotal <= 0) return jsonRes({ error: "items_not_found" });
      result = {
        mode: "full", currency, items: mapped,
        subtotal: subtotal || R(mapped.reduce((s: number, it: any) => s + it.price, 0)),
        grandTotal,
        category: categoryFromReceipt(rawK, meta.merchant || "", mapped.map((it: any) => it.name).join(" ")),
        ...meta,
      };
    } else if (extracted.mode === "even") {
      const grandTotal = R(extracted.grandTotal);
      const splitCount = Number(extracted.splitCount) || 0;
      if (grandTotal <= 0 || splitCount <= 1) return jsonRes({ error: "items_not_found" });
      result = {
        mode: "even", currency, amount: R(grandTotal / splitCount), items: [],
        note: `Split rata ${splitCount} orang`,
        breakdown: { grandTotal, splitCount, myItemsSubtotal: null, subtotal: null, ratio: null },
        category: categoryFromReceipt(rawK, meta.merchant || "", ""),
        ...meta,
      };
    } else {
      const matchedItems = Array.isArray(extracted.matchedItems) ? extracted.matchedItems : [];
      const subtotal = R(extracted.subtotal);
      const grandTotal = R(extracted.grandTotal);
      if (matchedItems.length === 0 || subtotal <= 0 || grandTotal <= 0) return jsonRes({ error: "items_not_found" });
      const myItemsSubtotal = matchedItems.reduce((sum: number, it: any) => sum + (Number(it.unitPrice) || 0), 0);
      const ratio = grandTotal / subtotal;
      result = {
        mode: "itemized", currency, amount: R(myItemsSubtotal * ratio),
        items: matchedItems.map((it: any) => ({ name: it.name, price: R(it.unitPrice) })),
        note: matchedItems.map((it: any) => it.name).join(", ").slice(0, 40),
        breakdown: { myItemsSubtotal: R(myItemsSubtotal), subtotal, grandTotal, ratio: Math.round(ratio * 10000) / 10000, splitCount: null },
        category: categoryFromReceipt(rawK, meta.merchant || "", matchedItems.map((it: any) => String(it.name || "")).join(" ")),
        ...meta,
      };
    }
    // --- End deterministic math. ---
    return jsonRes(result);
  } catch (e) {
    console.error(`UNEXPECTED_ERROR ${String(e)}`);
    return jsonRes({ error: "unexpected", detail: String(e) }, 500);
  }
}));
