// Amounts on a captured screen (Revi Snap): every "Rp 45.000" / "IDR 24,000.00" / "Rp45000", in reading order. One per transaction
// in a stack of bank notifications; used to say "4 transaksi" before the AI reads the text. Same rule as the capture edge function.
const AMT_RE = /(?:Rp|IDR)\s*\.?\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]+)(?:[.,][0-9]{1,2}(?![0-9]))?/gi;
export function captureAmounts(text) {
  const out = [];
  for (const m of String(text || '').matchAll(AMT_RE)) { const n = Number(m[1].replace(/[.,]/g, '')); if (Number.isFinite(n) && n > 0 && n < 1e12) out.push(n); }
  return out;
}
// How many transactions a capture probably holds (at least 1: the AI may still find one without a printed Rp).
export const captureCount = (text) => Math.max(1, captureAmounts(text).length);
