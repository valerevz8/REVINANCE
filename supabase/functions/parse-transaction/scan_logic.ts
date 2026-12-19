import { chooseReceiptDate, parseReceiptDate, readTime } from "./receipt_date.ts";
// Pure helpers for parse-transaction (no Deno / network): prompt, per-item normalisation, caps. Unit-tested outside Deno.
export const CATEGORY_LIST = [
  "food", "hangout", "rent", "transport", "entertainment", "bills", "utilities", "health", "gym",
  "shopping", "vacation", "education", "family", "pets", "subscription", "work", "sedekah", "other_expense",
];
export const INCOME_LIST = ["salary", "freelance", "business", "remote_job", "affiliate", "content", "sponsor", "online_shop", "digital_product", "teaching", "gig", "trading", "passive", "bonus", "other_income"];
export const MAX_IMAGES = 10;
export const MAX_ITEMS = 10;

export const HANGOUT_RE = /\b(ngopi|ngafe|nyafe|nongkrong|nongki|tongkrongan|hang\s?out|kopi|coffee|kafe|cafe|boba|bubble\s?tea|matcha|warkop|starbucks|kopi\s?kenangan|janji\s?jiwa|tomoro|excelso|maxx\s?coffee|anomali|djournal)\b/i;

export const RETAIL_RE = /\b(indomaret|indomart|alfamart|alfamidi|alfa\s?express|lawson|family\s?mart|circle\s?k|superindo|super\s?indo|hypermart|transmart|giant|carrefour|ranch\s?market|lotte\s?mart|farmers?\s?market|uniqlo|h&m|zara|miniso|ace\s?hardware|informa|toko|department\s?store|matahari|sogo|tokopedia|shopee|lazada)\b/i;

// ---- Which bank / e-wallet a notification or receipt belongs to (the account the money moved through) ----
// Canonical bank keys. The app (client) has an identical copy and uses it to pick the matching account.
export const BANK_KEYS: [string, RegExp][] = [
  ["blu", /\bblu\b/i],
  ["bca", /\b(bca|m-?bca|klikbca|mybca)\b/i],
  ["mandiri", /\b(mandiri|livin'?)\b/i],
  ["bri", /\b(bri|brimo)\b/i],
  ["bni", /\b(bni|wondr)\b/i],
  ["permata", /\bpermata\w*/i],
  ["cimb", /\b(cimb|octo)\b/i],
  ["danamon", /\bdanamon\b/i],
  ["btn", /\bbtn\b/i],
  ["ocbc", /\bocbc\b/i],
  ["maybank", /\bmaybank\b/i],
  ["bsi", /\bbsi\b/i],
  ["jago", /\bjago\b/i],
  ["seabank", /\bsea\s?bank\b/i],
  ["jenius", /\bjenius\b/i],
  ["gopay", /\bgo-?\s?pay\b|\bgojek\b/i],
  ["ovo", /\bovo\b/i],
  ["dana", /\bdana\b/i],
  ["shopeepay", /\bshopee\s?pay\b|\bspay\b/i],
  ["linkaja", /\blink\s?aja\b/i],
  ["paypal", /\bpaypal\b/i],
  ["wise", /\bwise\b/i],
];
export function bankKey(s: unknown): string | null {
  const t = typeof s === "string" ? s : "";
  if (!t) return null;
  for (const [k, re] of BANK_KEYS) if (re.test(t)) return k;
  return null;
}
// A bank / wallet / banking-app name on its own is never a merchant ("BCA mobile", "m-BCA", "Livin' by Mandiri", "Financial Diary").
export const APP_NAME_RE = /^\s*(?:(?:bca|mandiri|bri|bni|permata|cimb|danamon|btn|ocbc|maybank|bsi|jago|seabank|sea\s?bank|blu|jenius|gopay|go-?\s?pay|ovo|dana|shopee\s?pay|shopeepay|linkaja|link\s?aja|m-?bca|klikbca|mybca|brimo|livin'?(?:\s+by\s+mandiri)?|wondr(?:\s+by\s+bni)?|octo(?:\s+mobile)?|financial\s?diary|(?:bca|bni|bri|mandiri|permata|cimb)\s*(?:mobile|bank|app|id|digital|syariah|mobile\s?banking)|permata\w*(?:\s*(?:mobile|x|bank))?|(?:mobile|internet|digital)\s+banking|notifikasi|notification|transaksi|transaction)\s*[:\-–]?\s*)+$/i;
export const cleanSource = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim().slice(0, 30);
  return s.length >= 2 ? s : null;
};
const KINDS = ["notification", "receipt", "transfer"];

// Account holder name ("Nama di bank", typed by the user in Settings). Names print differently per bank (UPPERCASE, shortened, titles),
// so two names are the same person when their first words match and the second words agree on a prefix. Identical copy in the app.
export function cleanHolder(v: unknown): string {
  return typeof v === "string" ? v.replace(/[^\p{L}\s.'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "";
}
export function sameHolder(a: unknown, b: unknown): boolean {
  const tok = (x: unknown) => String(x || "").toLowerCase().replace(/\b(bpk|bapak|ibu|ibu\.|sdr|sdri|tn|ny|nn|mr|mrs|ms|mrs\.)\b\.?/g, " ").replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  const A = tok(a), B = tok(b);
  if (!A.length || !B.length || A[0].length < 3 || A[0] !== B[0]) return false;
  if (A[1] && B[1]) return A[1].startsWith(B[1]) || B[1].startsWith(A[1]);
  return true;
}

export function resolveToday(clientToday: unknown, now = Date.now()): string {
  if (typeof clientToday === "string" && /^\d{4}-\d{2}-\d{2}$/.test(clientToday)) {
    const t = Date.parse(clientToday + "T00:00:00Z");
    // a day up to 31 days back is allowed: a notification captured earlier (Revi Snap) is read against the day it was captured
    if (Number.isFinite(t) && t - now < 2 * 86400000 && now - t < 32 * 86400000) return clientToday;
  }
  return new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
}
export function incomeCategoryFor(s: string): string | null {
  if (/\b(trading|cuan|profit|untung|withdraw|futures|crypto|saham)\b/i.test(s)) return "trading";
  if (/\b(gaji|gajian|salary|payroll)\b/i.test(s)) return "salary";
  if (/\b(bonus|thr)\b/i.test(s)) return "bonus";
  if (/\b(dividen|dividend|bunga|interest)\b/i.test(s)) return "passive";
  if (/\b(endorse|sponsor)\b/i.test(s)) return "sponsor";
  if (/\b(affiliate)\b/i.test(s)) return "affiliate";
  if (/\b(adsense|youtube|konten|content)\b/i.test(s)) return "content";
  if (/\b(freelance|honor|fee|invoice|project|proyek)\b/i.test(s)) return "freelance";
  if (/\b(jual|jualan|terjual|penjualan|tokopedia|shopee|order)\b/i.test(s)) return "online_shop";
  return null;
}
export const CCY_CODES = ["IDR", "USD", "EUR", "GBP", "CNY", "JPY", "SGD", "MYR", "THB", "AED", "KRW", "CHF", "TRY", "SAR", "NZD", "AUD", "VND", "INR", "PHP", "HKD", "TWD", "QAR", "EGP", "CAD"];
const ZERO_DEC = new Set(["IDR", "JPY", "KRW", "VND", "TWD"]);
export const normCcy = (c: unknown): string | null => {
  const u = typeof c === "string" ? c.trim().toUpperCase() : "";
  return CCY_CODES.includes(u) ? u : null;
};
export const roundCcy = (v: number, c: string) => {
  const f = Math.pow(10, ZERO_DEC.has(c) ? 0 : 2);
  return Math.round((v + Number.EPSILON) * f) / f;
};
export function detectCurrencies(text: string): Set<string> {
  const out = new Set<string>();
  let s = String(text || "");
  const take = (re: RegExp, code: string) => { if (re.test(s)) { out.add(code); s = s.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), " "); } };
  take(/\b(nzd|nz\$|new\s+zealand\s+dollars?)\b|NZ\$/i, "NZD");
  take(/\b(aud|a\$|australian\s+dollars?)\b|A\$/i, "AUD");
  take(/\b(hkd|hk\$|hong\s+kong\s+dollars?)\b|HK\$/i, "HKD");
  take(/\b(twd|ntd|nt\$|new\s+taiwan\s+dollars?|taiwan\s+dollars?)\b|NT\$/i, "TWD");
  take(/\b(cad|c\$|canadian\s+dollars?)\b|C\$/i, "CAD");
  take(/\b(qar|qatari\s+riyals?)\b|\bQR\s?\d/i, "QAR");
  take(/\b(egp|egyptian\s+pounds?)\b|E£|ج\.م/i, "EGP");
  take(/\b(chf|swiss\s+francs?|franc)\b/i, "CHF");
  take(/\b(turkish\s+lira|lira)\b|₺|\bTRY\s?\d|\d\s?TRY\b/, "TRY");
  take(/\b(saudi\s+riyals?|riyal)\b|\bSAR\s?\d|\d\s?SAR\b/i, "SAR");
  take(/\b(vnd|vietnamese\s+dong)\b|₫/i, "VND");
  take(/\b(inr|indian\s+rupees?)\b|₹/i, "INR");
  take(/\b(php|philippine\s+pesos?|peso)\b|₱/i, "PHP");
  take(/\b(sgd|singapore\s+dollars?|dolar\s+singapura|s\$)\b|S\$/i, "SGD");
  take(/\b(euro|euros|eur)\b|€/i, "EUR");
  take(/\b(yen|jpy)\b|円/i, "JPY");
  take(/\b(yuan|renminbi|rmb|cny)\b/i, "CNY");
  take(/\b(pounds?|poundsterling|pound\s+sterling|sterling|gbp)\b|£/i, "GBP");
  take(/\b(ringgit|myr)\b/i, "MYR");
  take(/\b(baht|thb)\b|฿/i, "THB");
  take(/\b(dirhams?|aed)\b/i, "AED");
  take(/\b(won|krw)\b|₩/i, "KRW");
  take(/\b(usd|us\s?dollars?|dollars?|dolar|us\$)\b|\$/i, "USD");
  take(/\b(rupiah|idr|rp|ribu|rb|juta|jt|perak)\b/i, "IDR");
  return out;
}
export const CURRENCY_RULES = `Currency rules:
- Allowed ISO codes ONLY: IDR, USD, EUR, GBP, CNY, JPY, SGD, MYR, THB, AED, KRW, CHF, TRY, SAR, NZD, AUD, VND, INR, PHP, HKD, TWD, QAR, EGP, CAD.
- Extra codes: NT$ or TWD/NTD/元 on a Taiwan receipt = TWD; QAR/QR/ر.ق = QAR (a riyal printed in Qatar is QAR, in Saudi Arabia SAR); EGP/E£/LE/ج.م = EGP; C$ or CAD = CAD.
- The amount is reported in the ORIGINAL currency shown in the notification/screenshot. NEVER convert between currencies and never convert to IDR.
- Read the currency from the symbol or code next to the amount: Rp/IDR = IDR; $ or USD = USD; S$ or SGD = SGD; € or EUR = EUR; £ or GBP = GBP; ¥ with a Japanese context or JPY/円 = JPY; ¥ with a Chinese context or CNY/RMB/元 = CNY; RM or MYR = MYR; ฿ or THB = THB; AED or د.إ = AED; ₩ or KRW = KRW; CHF = CHF; ₺ or TRY = TRY; SAR = SAR; NZ$ or NZD = NZD; A$ or AUD = AUD; ₫ or VND = VND; ₹ or INR = INR; ₱ or PHP = PHP; HK$ or HKD = HKD.
- If no currency can be determined at all, use the default currency given below.
- JPY, KRW, VND, TWD and IDR amounts are whole numbers. All other currencies keep up to 2 decimals. Handle separators correctly: "1,234.50" and "1.234,50" are both 1234.5; "Rp 35.000" is 35000; "¥1,200" is 1200; "IDR 25,000.00" is 25000.
- Return the currency as the "currency" field (ISO code, uppercase).`;

export function buildSystemPrompt(today: string, defCcy: string, nImages: number, holder = ""): string {
  return `You extract structured data from bank/e-wallet/card transaction notifications and receipts/struk (Indonesian or international), given as pasted text and/or as ${nImages > 1 ? nImages + " photos/screenshots (numbered in the order given)" : "a screenshot/photo"} (SMS, email, phone lock-screen / banner notifications, app screens, bank transfer receipts, printed receipts, e.g. from BCA, Mandiri, BRI, BNI, Permata, GoPay, OVO, Dana, ShopeePay, Wise, Revolut, Apple Pay, card alerts).

ONE INPUT CAN CONTAIN SEVERAL RECEIPTS OR NOTIFICATIONS. A single photo may show up to 10 separate receipts or a stack of several notifications, and the photo may be rotated (sideways or upside down) — read it in whatever orientation the text is. Return ONE item per distinct receipt / notification / transaction, in reading order (photos in the order given, then top-to-bottom, left-to-right). Rules:
- Never merge two different receipts into one item, and never split one receipt's line items into several items: one receipt = one item for its GRAND TOTAL actually paid (including tax, service charge and fees; not the subtotal, not the cash handed over, not the change).
- If the same receipt appears more than once (same merchant, date/time and total, e.g. photographed twice), return it only once.
- ACCURACY OVER COVERAGE: read each receipt carefully, digit by digit. If a receipt's grand total is cut off, blurred or ambiguous, still return the item but set "amount" to null — NEVER guess or compute a number you cannot read. Do not invent receipts that are not there.
- At most ${MAX_ITEMS} items in total.

Return ONLY a raw JSON object, no markdown fences, no explanation, with exactly this shape:
{"items": [{"image": number (1-based number of the photo this item is on, or 1 for text), "kind": "notification" | "receipt" | "transfer", "source": string or null, "type": "income" or "expense", "amount": number or null (in the ORIGINAL currency shown, digits only with optional decimal point, no currency symbol, no thousands separators), "currency": ISO code, "destination": string or null, "topUp": true or false, "fee": number or null, "senderName": string or null, "recipientName": string or null, "merchant": string or null, "dateText": string or null, "date": "YYYY-MM-DD" or null, "category": one of [${CATEGORY_LIST.join(", ")}] when type is "expense", otherwise null, "incomeCategory": one of [${INCOME_LIST.join(", ")}] when type is "income", otherwise null, "note": string or null (max 40 characters)}]}

Field rules:
- "kind": "notification" = a push/banner/SMS/email alert from a bank or wallet app; "receipt" = a printed/photographed store, restaurant or service receipt; "transfer" = a bank transfer / top-up / bill-payment proof or e-receipt (e.g. "RESI", "Bukti Transfer", "Isi Ulang", "Top Up", "Pembayaran").
- "source": the bank or e-wallet THE MONEY MOVED THROUGH, i.e. the user's own account: for a notification, the app that posted it (the app name in the banner header, e.g. "BCA mobile" -> "BCA", "m-BCA" -> "BCA", "Livin' by Mandiri" -> "Mandiri", "BRImo" -> "BRI", "GoPay" -> "GoPay"); for a transfer/top-up receipt, the bank or wallet on the "Dari" / "From" / "Sumber dana" side (e.g. "PermataBank 0098-XXXX" -> "Permata"); for a store receipt, the payment method printed on it (e.g. "QRIS GoPay" -> "GoPay", "Debit BCA" -> "BCA") or null when cash / not shown. Use only the short brand name. NEVER use the destination, the merchant or the recipient here. null when truly not visible.
- Transfer / top-up receipts only (kind "transfer"; null / false for everything else): "destination" = the short brand name of the bank or e-wallet that RECEIVED the money, from the "Ke" / "To" / "Tujuan" side (e.g. "Isi Ulang DANA" or "Dana Cust" -> "DANA", "GoPay" -> "GoPay", "Bank Mandiri 123" -> "Mandiri"); "topUp" = true when the receipt is an e-wallet top-up ("Isi Ulang", "Top Up"); "fee" = the fee printed on it ("Biaya Transaksi", "Admin"), digits only, null if none (the fee is ALREADY INCLUDED in "amount"); "senderName" = the account holder name printed on the "Dari" / "From" side; "recipientName" = the account holder name printed on the "Ke" / "To" side. Copy names as printed.
- "merchant": the real shop / restaurant / service / recipient the money went to or came from (short, no address), or null when none is named. For a transfer or top-up it is what was paid (e.g. "Isi Ulang DANA", "Transfer ke Budi", "Token Listrik"). NEVER put the banking app, the bank or the wallet itself in "merchant" or "note" ("BCA mobile", "m-BCA", "BRImo", "Livin'", "Permata Mobile", "Financial Diary", "Notifikasi", "Transaksi" are NOT merchants). A spending-summary notification such as "Pengeluaran sebesar IDR 25,000.00 di kategori Makanan" names a CATEGORY, not a merchant: merchant = null and note = null, and the category is taken from that label (Makanan -> food, Transportasi -> transport, Belanja -> shopping, Hiburan -> entertainment, Tagihan -> bills, Kesehatan -> health, Pendidikan -> education, Keluarga -> family, Lainnya -> other_expense; "Pemasukan"/"Pendapatan" = income).
- "dateText": the transaction date EXACTLY as printed on THAT item, copied character by character (e.g. "29/05/2026", "Sabtu, 24 Okt 2026", "30 Okt 2025 19:08:33") or null if none is printed. Notification banners usually print a RELATIVE day/time instead ("now", "5m ago", "2 jam lalu", "Yesterday, 7.55 PM", "Kemarin 19.55", "Thu 9.54 PM", "Kamis"): copy that relative text EXACTLY into dateText too (each notification has its own, usually next to the app name) and set "date" to null for it — the app converts it. "date": "YYYY-MM-DD" parsed from dateText (Indonesian receipts are day/month/year; a 2-digit year means 20YY) or null — NEVER use today's date as a guess; for a printed receipt look in the header, near the time, near the cashier/table/order number and in the footer before answering null.
- "note": the merchant name (same as merchant) or a short description; null when there is no merchant.
- Transfer / top-up / bill-payment receipts: "amount" is the TOTAL debited from the sender = the transferred amount PLUS any fee ("Biaya Transaksi", "Admin") printed on the receipt. A top-up of an e-wallet or a transfer out is type "expense" with category "other_expense" unless the receipt clearly says otherwise (PLN/listrik/pulsa/internet = utilities, BPJS/tagihan = bills).

${CURRENCY_RULES}
Default currency (use only if none can be determined): ${defCcy}
Today's date is ${today}.${holder ? `\nTHE USER'S NAME ON THEIR BANK ACCOUNTS: "${holder}" (names may print in CAPITALS, shortened or with a title). Use it to tell direction: a transfer / receipt whose RECIPIENT ("Ke" / "To" / "Penerima") is this person and whose sender is someone else = money RECEIVED by the user (type "income"; "source" = the bank or wallet that received it, i.e. the destination side). A transfer sent BY this person to someone else = "expense". Always copy "senderName" and "recipientName" as printed.` : ""}
If a notification shows both a foreign-currency amount and a converted/settled amount in another currency, report the amount the user actually paid or received in their account (the settled/charged amount) together with ITS currency.

Category rules for expenses (choose the best category PER RECEIPT; these rules override general guessing). Decide by WHAT KIND OF PLACE the merchant is:
1) STORES = shopping, NEVER food: Indomaret, Alfamart, Alfamidi, Lawson, FamilyMart, Circle K, supermarkets/hypermarkets (Superindo, Hypermart, Transmart, Giant, Carrefour, Ranch Market, Lotte Mart, Farmers Market), department stores, mall/retail/fashion/electronics/beauty/book/hardware stores (Uniqlo, H&M, Miniso, ACE, Informa, Watsons, Guardian, etc.), Tokopedia/Shopee/Lazada, and any other shop whose name is a store/toko, even if the receipt lists snacks or drinks. Exception: a pharmacy/apotek/clinic/hospital = health.
2) COFFEE SHOPS / CAFES / hangout places = hangout, NEVER food: Starbucks, Kopi Kenangan, Janji Jiwa, Fore, Tomoro, Excelso, Maxx Coffee, Anomali, Djournal, warkop, any name containing kopi/coffee/cafe/kafe/boba/tea house, bars, lounges, and anything about ngopi/ngafe/nongkrong/hangout.
3) RESTAURANTS and eateries = food: restaurants, warteg, warung makan, fast food (KFC, McDonald's, Burger King, Pizza Hut), bakso/mie/nasi/ayam/sate places, food courts, bakeries, GoFood/GrabFood/ShopeeFood orders.
Other categories: Gojek/Grab ride, parking, fuel, toll, e-toll, KRL/MRT = transport. Netflix/Spotify/YouTube Premium/iCloud/ChatGPT = subscription. Cinema/games/concert/karaoke = entertainment. Gym/fitness names = gym. Hospital/clinic/pharmacy/apotek = health. PLN/listrik/PDAM/pulsa/wifi/internet = utilities. Insurance/tagihan/credit card bill = bills. Rent/kost/sewa = rent. Donation/zakat/infaq = sedekah. Flights/hotels/travel = vacation. School/course/books = education. Pet shop/vet = pets. If truly unclear, use "other_expense".
If a notification describes a debit, purchase, payment, or transfer out, type is "expense". If it describes a credit, incoming transfer, refund, cashback, salary, trading profit/withdrawal, dividend or any money received, type is "income", category must be null and incomeCategory must be the best match (salary, bonus, trading, freelance, passive, online_shop, other_income ...).
If NOTHING in the input looks like a transaction notification or receipt at all, return exactly {"error": "not_a_transaction"} and nothing else.`;
}

export type ScanItem = {
  type: "income" | "expense"; amount: number | null; currency: string; date: string; dateRead: boolean;
  time: string | null; // "HH:MM" printed on the item (used to spot the same transaction recorded twice), null when none is printed
  category: string | null; incomeCategory: string | null; note: string; image: number | null;
  kind: "notification" | "receipt" | "transfer"; source: string | null; sourceKey: string | null;
  // transfer / top-up receipts only: where the money went, the fee inside `amount`, and names used to tell own-account transfers apart
  destination: string | null; destKey: string | null; topUp: boolean; fee: number | null; senderName: string | null; recipientName: string | null;
};

// The model is told to return a plain number, but if it returns a printed string ("12.500", "1,234.50", "Rp 35.000") read it
// the way the receipt prints it instead of letting JS turn "12.500" into 12.5.
export function parseAmount(v: unknown, currency: string): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/[^\d.,]/g, "");
  if (!s) return null;
  const dec = ZERO_DEC.has(currency) ? 0 : 2;
  const lastDot = s.lastIndexOf("."), lastComma = s.lastIndexOf(",");
  if (dec === 0) {
    // "25,000.00" / "25.000,00" on a zero-decimal currency: a trailing 1-2 digit fraction after the last separator is cents, drop it
    const d = Math.max(lastDot, lastComma);
    if (d >= 0 && lastDot >= 0 && lastComma >= 0 && s.length - d - 1 <= 2) s = s.slice(0, d);
    s = s.replace(/[.,]/g, "");
  }
  else if (lastDot >= 0 && lastComma >= 0) { const d = Math.max(lastDot, lastComma); s = s.slice(0, d).replace(/[.,]/g, "") + "." + s.slice(d + 1); }
  else if (lastDot >= 0 || lastComma >= 0) {
    // one kind of separator: exactly 3 digits after the last one (or several separators) = thousands; 1-2 digits = decimals
    const d = Math.max(lastDot, lastComma); const frac = s.length - d - 1; const many = s.split(s[d]).length > 2;
    s = !many && frac <= 2 ? s.slice(0, d) + "." + s.slice(d + 1) : s.replace(/[.,]/g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Accepts the model's parsed JSON (new {items:[...]} shape or the old single-object shape) and returns clean items.
// Notification banners show a relative day instead of a date ("Yesterday, 7.55 PM", "Kemarin", "Thu 9.54 PM", "2 hari lalu", "5m ago").
// Resolved against `today` (the day the screen was captured): yesterday = -1, a weekday name = the last such day within the past week.
const WEEKDAYS: Record<string, number> = { sun: 0, sunday: 0, minggu: 0, ahad: 0, mon: 1, monday: 1, senin: 1, tue: 2, tues: 2, tuesday: 2, selasa: 2, wed: 3, wednesday: 3, rabu: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, kamis: 4, fri: 5, friday: 5, jumat: 5, sat: 6, saturday: 6, sabtu: 6 };
export function relativeNotificationDate(raw: unknown, today: string): string | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const s = raw.toLowerCase().replace(/'/g, "");
  const t = Date.parse(today + "T00:00:00Z");
  const back = (n: number) => new Date(t - n * 86400000).toISOString().slice(0, 10);
  if (/\b(yesterday|kemarin)\b/.test(s)) return back(1);
  let m = s.match(/\b(\d{1,2})\s*(d|days?|hari)\s*(ago|lalu|yang lalu)\b/);
  if (m && +m[1] >= 1 && +m[1] <= 31) return back(+m[1]);
  if (/\b(today|hari ini|now|sekarang|baru saja|just now)\b/.test(s) || /\b\d+\s*(m|min|mins|minutes?|menit|h|hr|hrs|hours?|jam)\s*(ago|lalu|yang lalu)\b/.test(s)) return today;
  m = s.match(/\b(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|minggu|ahad|senin|selasa|rabu|kamis|jumat|sabtu)\b/);
  if (m && WEEKDAYS[m[1]] !== undefined) { const diff = (new Date(t).getUTCDay() - WEEKDAYS[m[1]] + 7) % 7; return back(diff === 0 ? 7 : diff); }
  return null;
}

export function normalizeScanItems(parsed: any, o: { today: string; defCcy: string; text?: string; hasImage: boolean; nImages: number; holder?: string }): ScanItem[] {
  let raw: any[] = [];
  if (parsed && Array.isArray(parsed.items)) raw = parsed.items;
  else if (parsed && typeof parsed === "object" && !parsed.error && (parsed.amount !== undefined || parsed.type)) raw = [parsed];
  raw = raw.filter((x) => x && typeof x === "object").slice(0, MAX_ITEMS);
  const textOnly = !o.hasImage && !!o.text;
  const out: ScanItem[] = [];
  for (const it of raw) {
    let type: "income" | "expense" = it.type === "income" ? "income" : "expense";
    // The banking app / bank / wallet is never the merchant. A notification with only a category label has NO title: the app shows the category.
    const clean = (x: unknown) => { const s = typeof x === "string" ? x.trim() : ""; return s && !APP_NAME_RE.test(s) ? s.slice(0, 40) : ""; };
    const mer = clean(it.merchant);
    const note = (clean(it.note) || mer).slice(0, 40);
    const kind = KINDS.includes(it.kind) ? it.kind : (textOnly ? "notification" : "receipt");
    let source = cleanSource(it.source);
    let sourceKey = bankKey(source) || bankKey(typeof it.merchant === "string" && APP_NAME_RE.test(it.merchant.trim()) ? it.merchant : "");
    const destination = cleanSource(it.destination);
    // The user's own name decides the direction of a transfer receipt: addressed TO the user (from someone else) = income into the
    // destination account; sent BY the user to someone else = expense. Both names the user's = own-account transfer (kept as is).
    let incoming = false;
    if (o.holder && kind === "transfer") {
      const toMe = sameHolder(it.recipientName, o.holder), fromMe = sameHolder(it.senderName, o.holder);
      if (toMe && !fromMe && typeof it.senderName === "string" && it.senderName.trim()) { type = "income"; incoming = true; }
      else if (fromMe && !toMe && typeof it.recipientName === "string" && it.recipientName.trim()) type = "expense";
    }
    if (incoming) { const dk = bankKey(destination); if (dk) { source = destination; sourceKey = dk; } }
    const destKey = kind === "transfer" && !incoming ? bankKey(destination) : null;
    const topUp = kind === "transfer" && (it.topUp === true || /\b(isi\s?ulang|top\s?-?up)\b/i.test(`${it.merchant || ""} ${it.note || ""}`));
    const feeN = parseAmount(it.fee, normCcy(it.currency) || o.defCcy);
    const nameOf = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 50) : null);
    let category: string | null = null, incomeCategory: string | null = null;
    if (type === "expense") {
      category = CATEGORY_LIST.includes(it.category) ? it.category : "other_expense";
      // Deterministic safety net: coffee/hangout keywords in the merchant note always map to hangout.
      if (HANGOUT_RE.test(note)) category = "hangout";
      else if (RETAIL_RE.test(note) && category !== "health") category = "shopping";
    } else {
      const byWords = incomeCategoryFor(`${note} ${o.text || ""}`);
      incomeCategory = byWords || (INCOME_LIST.includes(it.incomeCategory) ? it.incomeCategory : "other_income");
    }
    // printed date first; then a notification's relative day ("Yesterday") before the model's own ISO guess (it tends to answer today)
    const readDate = parseReceiptDate(it.dateText, o.today) || (kind === "notification" ? relativeNotificationDate(it.dateText, o.today) : null) || chooseReceiptDate(it.date, it.dateText, o.today);
    const date = readDate || o.today;
    const dateRead = !!readDate;
    let currency = normCcy(it.currency);
    // Text (notification / OCR of a screen): the currency is what the text shows; nothing shown = the default currency (an OCR
    // "799,400" with no symbol is never a guess at USD).
    if (textOnly) { const det = detectCurrencies(o.text as string); if (det.size === 1) currency = [...det][0]; else if (det.size === 0) currency = o.defCcy; }
    if (!currency) currency = o.defCcy;
    const n = parseAmount(it.amount, currency);
    const amount = n !== null && n > 0 ? roundCcy(n, currency) : null;
    let image: number | null = null;
    const im = Number(it.image);
    if (Number.isInteger(im) && im >= 1 && im <= Math.max(1, o.nImages)) image = im;
    const fee = kind === "transfer" && !incoming && feeN !== null && feeN > 0 && amount !== null && feeN < amount ? roundCcy(feeN, currency) : null;
    out.push({ type, amount, currency, date, dateRead, time: readTime(it.dateText), category, incomeCategory, note, image, kind, source, sourceKey, destination: kind === "transfer" ? destination : null, destKey, topUp, fee, senderName: kind === "transfer" ? nameOf(it.senderName) : null, recipientName: kind === "transfer" ? nameOf(it.recipientName) : null });
  }
  return out;
}

// Final response: new shape + the first item's fields at top level so an older app build (single receipt) keeps working.
export function buildScanResponse(items: ScanItem[]) {
  const first = items.find((i) => i.amount) || items[0];
  const unreadable = items.filter((i) => !i.amount).length;
  return { items, unreadable, count: items.length - unreadable, ...(first || {}) };
}

// ---- Second, focused pass: only the header facts (place + printed date) of PRINTED RECEIPTS whose first read missed them. ----
// Notifications and transfer receipts are never sent here: a banner has no printed date and no shop, so the extra Gemini call
// would only add seconds (it used to run on every notification screenshot).
export function needsHeaderPass(items: ScanItem[], hasImage: boolean): boolean {
  return hasImage && items.some((i) => i.image !== null && i.type === "expense" && i.kind === "receipt" && i.amount !== null && (!i.dateRead || !i.note));
}
export function buildHeaderPrompt(today: string, nImages: number): string {
  return `You look ONLY at the header and footer of each receipt/struk in ${nImages > 1 ? "these " + nImages + " photos (numbered in the order given)" : "this photo"} and report the place and the printed date. A photo may show up to 10 separate receipts and may be rotated; list every receipt in reading order (top-to-bottom, left-to-right).
For each receipt return: "image" (1-based photo number), "merchant" (the shop/restaurant/app name printed at the top, short, no address, or null), "dateText" (the transaction date EXACTLY as printed, character by character, e.g. "29/05/2026", "24 Okt 2026", "25-10-26 14:32", or null only if truly no date is printed anywhere on that receipt — check the header, next to the time, next to the cashier/table/order/invoice number, and the footer), "date" ("YYYY-MM-DD" parsed from dateText; Indonesian receipts are day/month/year; a 2-digit year means 20YY; or null). NEVER guess and never use today (${today}) unless it is literally printed.
Return ONLY raw JSON: {"r": [{"image": number, "destination": string or null, "topUp": true or false, "fee": number or null, "senderName": string or null, "recipientName": string or null, "merchant": string or null, "dateText": string or null, "date": string or null}]}`;
}
export function mergeHeaderPass(items: ScanItem[], parsed: any, today: string): ScanItem[] {
  const rows: any[] = parsed && Array.isArray(parsed.r) ? parsed.r.filter((x: any) => x && typeof x === "object") : [];
  if (!rows.length) return items;
  const byImage = new Map<number, any[]>();
  for (const r of rows) { const k = Number(r.image) || 1; if (!byImage.has(k)) byImage.set(k, []); byImage.get(k)!.push(r); }
  const seen = new Map<number, number>();
  return items.map((it) => {
    if (it.image === null) return it;
    const k = seen.get(it.image) || 0; seen.set(it.image, k + 1);
    const row = byImage.get(it.image)?.[k];
    if (!row) return it;
    const out = { ...it };
    if (!out.dateRead) { const d = chooseReceiptDate(row.date, row.dateText, today); if (d) { out.date = d; out.dateRead = true; } }
    if (!out.time) out.time = readTime(row.dateText);
    if (!out.note && typeof row.merchant === "string" && row.merchant.trim() && !APP_NAME_RE.test(row.merchant.trim())) out.note = row.merchant.trim().slice(0, 40);
    return out;
  });
}
