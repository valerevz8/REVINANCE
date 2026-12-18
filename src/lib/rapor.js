// Monthly "Rapor": the numbers behind the shareable month card. Pure. Amounts in whatever unit the caller passes (the app passes IDR-base).
import { isSpendTx } from './transactions.js';

// The month a rapor shown today is about: the month before today's.
export function raporMonthFor(todayISO) {
  const [y, m] = todayISO.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
export const daysIn = (monthKey) => { const [y, m] = monthKey.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
// Home card: the first 7 days of a month, about the month before.
export const raporCardWindow = (todayISO) => Number(todayISO.slice(8, 10)) <= 7;

// Financial score 0-100 for the month, from up to three parts (a part with no data is left out and the rest scaled to 100):
//   save (40): money left as a share of income; 20% or more left = full, 0% or overspent = 0.   Needs income.
//   log  (30): days with an entry out of the days of the month so far.
//   ctrl (30): spending vs last month (this month projected to a full month while it is running); same or lower = full,
//              30% or more above = 0.   Needs spending last month.
export const SCORE_PARTS = { save: 40, log: 30, ctrl: 30 };
export function raporScore(r, prevSpent) {
  if (!r || !r.txCount) return null;
  const parts = [];
  if (r.income > 0) parts.push({ key: 'save', max: 40, pts: 40 * Math.min(1, Math.max(0, r.savedPct / 20)) });
  parts.push({ key: 'log', max: 30, pts: 30 * Math.min(1, r.loggedDays / Math.max(1, r.elapsed)) });
  if (prevSpent > 0) {
    const proj = r.spent * (r.days / Math.max(1, r.elapsed)); const ratio = proj / prevSpent;
    parts.push({ key: 'ctrl', max: 30, pts: ratio <= 1 ? 30 : ratio >= 1.3 ? 0 : 30 * (1 - (ratio - 1) / 0.3) });
  }
  const max = parts.reduce((a, p) => a + p.max, 0), pts = parts.reduce((a, p) => a + p.pts, 0);
  const score = Math.round((pts / max) * 100);
  return { score, grade: score >= 90 ? 'great' : score >= 75 ? 'good' : score >= 60 ? 'fair' : 'low', parts: parts.map((p) => ({ ...p, pts: Math.round(p.pts) })) };
}
const prevMonthKey = (mk) => { const [y, m] = mk.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

// todayISO (optional): when the month is still running, day counts stop at today.
export function computeRapor(transactions, monthKey, todayISO) {
  const inM = (transactions || []).filter((tx) => tx && String(tx.date || '').slice(0, 7) === monthKey);
  const spend = inM.filter(isSpendTx);
  const spent = spend.reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  const income = inM.filter((tx) => tx.type === 'income').reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  const byCat = {};
  spend.forEach((tx) => { const k = tx.category || 'other_expense'; byCat[k] = (byCat[k] || 0) + (Number(tx.amount) || 0); });
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, amount]) => ({ key, amount, share: spent > 0 ? (amount / spent) * 100 : 0 }));
  const n = daysIn(monthKey);
  const elapsed = todayISO && todayISO.slice(0, 7) === monthKey ? Number(todayISO.slice(8, 10)) : n;
  const spendDays = new Set(spend.map((tx) => String(tx.date).slice(0, 10)));
  const loggedDays = new Set(inM.map((tx) => String(tx.date).slice(0, 10)));
  const saved = income - spent;
  const r = { monthKey, spent, income, saved, savedPct: income > 0 ? (saved / income) * 100 : null, txCount: inM.length, top, noSpendDays: Math.max(0, elapsed - spendDays.size), loggedDays: loggedDays.size, days: n, elapsed };
  const pk = prevMonthKey(monthKey);
  const prevSpent = (transactions || []).filter((tx) => tx && String(tx.date || '').slice(0, 7) === pk && isSpendTx(tx)).reduce((a, tx) => a + (Number(tx.amount) || 0), 0);
  r.score = raporScore(r, prevSpent);
  return r;
}
