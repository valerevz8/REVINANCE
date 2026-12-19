// Pure receipt-date helpers (no Deno / network). Shared by parse-transaction and split-bill (identical copy in both).
// The model returns the date TEXT exactly as printed ("dr") plus its own ISO guess ("d"); the text is parsed here, deterministically,
// so Indonesian months, 2-digit years, DD/MM order and separators never depend on the model's arithmetic.
const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, pebruari: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, ags: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, november: 11, nop: 11, des: 12, dec: 12, desember: 12, december: 12,
};
const pad = (n: number) => String(n).padStart(2, "0");
const validYMD = (y: number, m: number, d: number) => {
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);
const dayNum = (s: string) => Date.parse(s + "T00:00:00Z") / 86400000;

// today: "YYYY-MM-DD". Plausible = not after tomorrow (timezone slack) and not older than ~3 years.
export function plausibleDate(s: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  if (!validYMD(y, m, d)) return false;
  const diff = dayNum(today) - dayNum(s);
  return diff >= -1 && diff <= 366 * 3;
}

// Returns a YYYY-MM-DD string or null. Day-first by default (Indonesia); if that is impossible or in the future, month-first is tried.
export function parseReceiptDate(raw: unknown, today: string): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.toLowerCase().replace(/\b(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|mon|tue|wed|thu|fri|sat|sun)[a-z]*[,.]?/g, " ");
  s = s.replace(/\b\d{1,2}:\d{2}(:\d{2})?\s*(am|pm|wib|wita|wit)?\b/g, " ").replace(/[,]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const cands: string[] = [];
  let m: RegExpMatchArray | null;
  // 2026-05-29 | 2026/05/29 | 2026.05.29
  if ((m = s.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/))) cands.push(iso(+m[1], +m[2], +m[3]));
  // 29 mei 2026 | 29-mei-26 | 29/Mei/2026
  else if ((m = s.match(/\b(\d{1,2})[\s\-/.]*([a-z]{3,9})[\s\-/.']*(\d{2,4})\b/)) && MONTHS[m[2]]) cands.push(iso(fullYear(+m[3]), MONTHS[m[2]], +m[1]));
  // mei 29 2026 | may 29, 2026
  else if ((m = s.match(/\b([a-z]{3,9})[\s\-/.]*(\d{1,2})(?:st|nd|rd|th)?[\s\-/.']*(\d{2,4})\b/)) && MONTHS[m[1]]) cands.push(iso(fullYear(+m[3]), MONTHS[m[1]], +m[2]));
  // 29/05/2026 | 29-05-26 | 29.05.2026  (day-first, then month-first)
  else if ((m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) {
    const a = +m[1], b = +m[2], y = fullYear(+m[3]);
    cands.push(iso(y, b, a), iso(y, a, b));
  }
  // 29052026 | 20260529
  else if ((m = s.match(/\b(\d{4})(\d{2})(\d{2})\b/))) cands.push(iso(+m[1], +m[2], +m[3]));
  else if ((m = s.match(/\b(\d{2})(\d{2})(\d{4})\b/))) cands.push(iso(+m[3], +m[2], +m[1]), iso(+m[3], +m[1], +m[2]));
  for (const c of cands) if (plausibleDate(c, today)) return c;
  return null;
}

// Best date from the model's two answers: the printed text (parsed here) wins; the model's own ISO is the fallback; otherwise null.
export function chooseReceiptDate(isoGuess: unknown, rawText: unknown, today: string): string | null {
  const fromText = parseReceiptDate(rawText, today);
  if (fromText) return fromText;
  if (typeof isoGuess === "string" && plausibleDate(isoGuess, today)) return isoGuess;
  // the model sometimes puts the printed text in the ISO field
  return parseReceiptDate(isoGuess, today);
}

// Clock time printed next to the date ("30 Okt 2025 19:08:33", "Kemarin 19.55", "Yesterday, 7.55 PM", "25-10-26 14:32") as "HH:MM",
// or null. Dates are never read as times: "29.05.2026" and "12.05.26" have more digits after the second part, so they do not match.
export function readTime(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.toLowerCase();
  const re = /(?<![\d.\/:-])(\d{1,2})(?::(\d{2})(?::\d{2})?|\.(\d{2}))(?![\d])(?!\s?[.\/:-]\s?\d)\s*(am|pm|a\.m\.|p\.m\.)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    let h = Number(m[1]); const min = Number(m[2] ?? m[3]); const ap = m[4] ? m[4][0] : "";
    if (min > 59) continue;
    if (ap) { if (h < 1 || h > 12) continue; if (ap === "p" && h !== 12) h += 12; if (ap === "a" && h === 12) h = 0; }
    else if (h > 23) continue;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  return null;
}
