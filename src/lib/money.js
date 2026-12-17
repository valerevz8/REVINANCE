// Currencies, rounding and number formatting that do not depend on the display currency or FX rates.

// Percent changes are capped for display: a tiny baseline must never produce "+16,000%".
export const PCT_CAP = 300;
export const fmtPctCapped = (v) => (v > PCT_CAP ? `${PCT_CAP}%+` : `${Math.round(v)}%`);
// A savings rate below -100% (spent many times a tiny income) says nothing more than "spent more than earned": shown as <-100%.
export const fmtRate = (v) => (v < -100 ? '<-100%' : `${Math.round(v)}%`);
/* =========================================================
   MULTI-CURRENCY FOUNDATION (Phase 1)
   - ONE FX engine / ONE conversion path: convertAmt(amount, from, to).
     Base/reference currency = USD. The market-prices edge function caches USD<CCY>=X
     (units of CCY per 1 USD), so any pair is  amount / perUsd[from] * perUsd[to]
     (no 11x11 pair table). from === to is a strict identity (no rounding, no drift).
   - Transactions and accounts keep their ORIGINAL currency + amount (finance_transactions.currency/amount,
     finance_accounts.currency/balance). A transaction's account impact is frozen at creation in
     finance_transactions.account_amount (account currency), so editing/deleting reverses the exact impact.
   - Everything downstream (totals, budget, health, analytics, reports, Revi) still consumes IDR-base numbers.
     The conversion happens ONCE, at the boundary (normTx / normAccount in FinanceApp), never inside those calcs.
   - Everything else that is still stored in IDR (debts, goals, budgets...) is shown in the Display Currency via fmtIDR().
   ========================================================= */
export const CURRENCY_META = {
  IDR: { name: 'Indonesian Rupiah', symbol: 'Rp', flag: '🇮🇩', dec: 0, locale: 'id-ID' },
  USD: { name: 'US Dollar', symbol: '$', flag: '🇺🇸', dec: 2, locale: 'en-US' },
  EUR: { name: 'Euro', symbol: '€', flag: '🇪🇺', dec: 2, locale: 'en-US' },
  GBP: { name: 'British Pound', symbol: '£', flag: '🇬🇧', dec: 2, locale: 'en-US' },
  CNY: { name: 'Chinese Yuan', symbol: '¥', flag: '🇨🇳', dec: 2, locale: 'en-US' },
  JPY: { name: 'Japanese Yen', symbol: '¥', flag: '🇯🇵', dec: 0, locale: 'en-US' },
  SGD: { name: 'Singapore Dollar', symbol: 'S$', flag: '🇸🇬', dec: 2, locale: 'en-US' },
  MYR: { name: 'Malaysian Ringgit', symbol: 'RM', flag: '🇲🇾', dec: 2, locale: 'en-US' },
  THB: { name: 'Thai Baht', symbol: '฿', flag: '🇹🇭', dec: 2, locale: 'en-US' },
  AED: { name: 'UAE Dirham', symbol: 'د.إ', flag: '🇦🇪', dec: 2, locale: 'en-US' },
  KRW: { name: 'South Korean Won', symbol: '₩', flag: '🇰🇷', dec: 0, locale: 'en-US' },
  CHF: { name: 'Swiss Franc', symbol: 'CHF', flag: '🇨🇭', dec: 2, locale: 'en-US' },
  TRY: { name: 'Turkish Lira', symbol: '₺', flag: '🇹🇷', dec: 2, locale: 'en-US' },
  SAR: { name: 'Saudi Riyal', symbol: 'SAR', flag: '🇸🇦', dec: 2, locale: 'en-US' },
  NZD: { name: 'New Zealand Dollar', symbol: 'NZ$', flag: '🇳🇿', dec: 2, locale: 'en-US' },
  AUD: { name: 'Australian Dollar', symbol: 'A$', flag: '🇦🇺', dec: 2, locale: 'en-US' },
  VND: { name: 'Vietnamese Dong', symbol: '₫', flag: '🇻🇳', dec: 0, locale: 'en-US' },
  INR: { name: 'Indian Rupee', symbol: '₹', flag: '🇮🇳', dec: 2, locale: 'en-US' },
  PHP: { name: 'Philippine Peso', symbol: '₱', flag: '🇵🇭', dec: 2, locale: 'en-US' },
  HKD: { name: 'Hong Kong Dollar', symbol: 'HK$', flag: '🇭🇰', dec: 2, locale: 'en-US' },
  TWD: { name: 'New Taiwan Dollar', symbol: 'NT$', flag: '🇹🇼', dec: 0, locale: 'en-US' },
  QAR: { name: 'Qatari Riyal', symbol: 'QAR', flag: '🇶🇦', dec: 2, locale: 'en-US' },
  EGP: { name: 'Egyptian Pound', symbol: 'EGP', flag: '🇪🇬', dec: 2, locale: 'en-US' },
  CAD: { name: 'Canadian Dollar', symbol: 'C$', flag: '🇨🇦', dec: 2, locale: 'en-US' },
};
export const CURRENCY_CODES = Object.keys(CURRENCY_META);
export const isCcy = (c) => Object.prototype.hasOwnProperty.call(CURRENCY_META, c);
export function roundCcy(v, code) { const f = Math.pow(10, (CURRENCY_META[code] || CURRENCY_META.IDR).dec); return Math.round((Number(v) || 0) * f + (v < 0 ? -1e-9 : 1e-9)) / f; }
export function fmtRp(n) { // always rupiah
  const v = Math.round(n || 0);
  return (v < 0 ? '-Rp' : 'Rp') + Math.abs(v).toLocaleString('id-ID'); // -Rp1.250.000 (never "Rp-1.250.000" or "Rp-0")
}
// Format an amount that is ALREADY in `code` (original transaction / account amounts). Never converts.
export function fmtMoney(v, code) {
  const c = isCcy(code) ? code : 'IDR';
  if (c === 'IDR') return fmtRp(v);
  const m = CURRENCY_META[c];
  const r = roundCcy(v, c);
  const num = new Intl.NumberFormat(m.locale, { minimumFractionDigits: m.dec, maximumFractionDigits: m.dec }).format(Math.abs(r));
  return (r < 0 ? '-' : '') + m.symbol + (c === 'AED' ? '‎' : '') + (/^[A-Z]{3}$/.test(m.symbol) ? ' ' : '') + num; // LRM keeps the digits left-to-right after the Arabic symbol
}
export function fmtNumber(n) {
  if (n === '' || n === null || n === undefined) return '';
  return Number(n).toLocaleString('id-ID');
}
export function parseFormattedNumber(str) {
  const digits = String(str).replace(/[^\d]/g, '');
  return digits === '' ? '' : Number(digits);
}
export function clamp01(x) { return Math.max(0, Math.min(1, x)); }
// Cleans free text into a decimal string with at most `dec` decimals ('' / '12' / '12.5').
export function cleanDecimalInput(text, dec) {
  let raw = String(text).replace(/[^\d.,]/g, '').replace(',', '.');
  const dot = raw.indexOf('.');
  if (dot >= 0) raw = dec === 0 ? raw.slice(0, dot) : raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, '').slice(0, dec);
  return raw;
}
