// Calendar helpers on ISO dates (YYYY-MM-DD): months, budget cycles, card cycles, day numbers.
import { toLocalISO } from './time.js';

// First day the user recorded anything. A "% vs previous period" is only honest when that previous period is fully inside the user's history
// (a period before they started using the app is not a real baseline: it makes +64.000% out of nothing).
// Regular recording starts in the first month with at least 5 entries: a few stray old receipts (a 2023 purchase logged once) are not history.
export const historyStartISO = (txs) => {
  const byM = {}; (txs || []).forEach(tx => { if (tx && tx.date) { const m = String(tx.date).slice(0, 7); byM[m] = byM[m] || { n: 0, first: '9999-12-31' }; byM[m].n++; if (tx.date < byM[m].first) byM[m].first = String(tx.date).slice(0, 10); } });
  const ms = Object.keys(byM).sort(); const reg = ms.find(m => byM[m].n >= 5);
  return reg ? byM[reg].first : (ms.length ? byM[ms[0]].first : '9999-12-31');
};
export const baselineCovered = (txs, prevFromISO) => historyStartISO(txs) <= prevFromISO;
export const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
// Calendar-week bounds (inclusive) for the week containing `date`, respecting whether the
// week starts on Sunday or Monday. JS getDay(): 0=Sun..6=Sat.
export function getWeekBounds(date, weekStart) {
  const start = new Date(date);
  const dow = start.getDay();
  const offset = weekStart === 'monday' ? (dow === 0 ? 6 : dow - 1) : dow;
  start.setDate(start.getDate() - offset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start, end };
}
// Budget cycle: budgets reset on `resetDay` (1-31, clamped to short months) instead of the 1st.
// Returns { from, to } ISO dates (inclusive) of the cycle containing `iso`. resetDay 1 === calendar month.
export function budgetCycle(iso, resetDay) {
  const rd = Math.min(31, Math.max(1, parseInt(resetDay, 10) || 1));
  const [y, m, d] = String(iso).split('-').map(Number);
  const startIn = (yy, mm0) => { const ty = yy + Math.floor(mm0 / 12); const tm = ((mm0 % 12) + 12) % 12; const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate(); return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(rd, last)).padStart(2, '0')}`; };
  const thisStart = startIn(y, m - 1);
  const from = iso >= thisStart ? thisStart : startIn(y, m - 2);
  const [fy, fm] = from.split('-').map(Number);
  const nextStart = startIn(fy, fm); // fm is 1-based => this is the following month (0-based fm)
  const nd = new Date(Date.UTC(...nextStart.split('-').map((v, i) => i === 1 ? Number(v) - 1 : Number(v))) - 86400000);
  const to = `${nd.getUTCFullYear()}-${String(nd.getUTCMonth() + 1).padStart(2, '0')}-${String(nd.getUTCDate()).padStart(2, '0')}`;
  return { from, to };
}
export function addMonthsISO(iso, n, day) { // same day next month, clamped to the month length (31 Jan + 1 -> 28/29 Feb)
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return iso;
  const t0 = m - 1 + n; const ty = y + Math.floor(t0 / 12); const tm = ((t0 % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(Number(day) > 0 ? Number(day) : d, last)).padStart(2, '0')}`;
}
export const isoDayNum = (iso) => Math.floor(Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z') / 86400000);
export const isoAddDays = (iso, n) => new Date((isoDayNum(iso) + n) * 86400000).toISOString().slice(0, 10);
// Paylater statement cycle: purchases up to the CUTOFF day close into one statement; that statement is due on the next DUE day after the cutoff.
// cutoff 31 = month end (calendar month). Days are clamped to short months.
export function cycleDueDate(purchaseISO, cutoff, dueDay) {
  const [y, m, d] = String(purchaseISO).split('-').map(Number);
  if (!y || !m || !d || !(cutoff >= 1) || !(dueDay >= 1)) return null;
  const at = (yy, mm0, day) => { const ty = yy + Math.floor(mm0 / 12); const tm = ((mm0 % 12) + 12) % 12; return Date.UTC(ty, tm, Math.min(day, new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate())); };
  let S = at(y, m - 1, cutoff); if (S < Date.UTC(y, m - 1, d)) S = at(y, m, cutoff);
  const sd = new Date(S); const sy = sd.getUTCFullYear(), sm = sd.getUTCMonth();
  let D = at(sy, sm, dueDay); if (D <= S) D = at(sy, sm + 1, dueDay);
  const dd = new Date(D); return `${dd.getUTCFullYear()}-${String(dd.getUTCMonth() + 1).padStart(2, '0')}-${String(dd.getUTCDate()).padStart(2, '0')}`;
}
export function cardCycleOf(bills, name, cur) {
  const nm = String(name || '').trim().toLowerCase(); if (!nm) return null;
  const hit = (bills || []).filter(b => b.debtType === 'card' && !(Number(b.tenorMonths) > 1) && b.name.trim().toLowerCase() === nm && b.currency === cur && b.cardCutoffDay && b.cardDueDay).sort((a, b) => String(b.dueDate || '').localeCompare(String(a.dueDate || '')))[0];
  return hit ? { cutoff: hit.cardCutoffDay, due: hit.cardDueDay } : null;
}
export function tripDayCount(trip, today) {
  if (!trip.startDate) return 0;
  let end = trip.endDate && today > trip.endDate ? trip.endDate : today;
  // A finished trip stops counting days on the day it was closed (otherwise its daily average keeps shrinking forever).
  if (trip.status === 'completed' && trip.completedAt) { const c = toLocalISO(new Date(trip.completedAt)); if (c >= trip.startDate && c < end) end = c; }
  const a = new Date(trip.startDate + 'T00:00:00Z').getTime(), b = new Date(end + 'T00:00:00Z').getTime();
  return Math.max(0, Math.round((b - a) / 86400000) + 1);
}
// ===== Advanced Analytics V2 (Pro). Deterministic: no AI, no credits. Everything is derived from the canonical `transactions` / `monthlyRows`
// views (IDR-base, already FX-converted once), with the same definitions Review/Reports use:
//   net = income - expense - debtPaid;  savingsRate = net / income.  Investments are tracked separately and never counted as expense.
// Percentages are only produced when the previous value is > 0. A partial current month is compared like-for-like with the same days of the previous month.
export function prevMonthKey(mk, n = 1) {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(y, m - 1 - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export const dayNumOf = (iso) => Math.round(Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z') / 86400000);
export const isoFromDayNum = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
