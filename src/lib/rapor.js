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

export function computeRapor(transactions, monthKey) {
  const inM = (transactions || []).filter((tx) => tx && String(tx.date || '').slice(0, 7) === monthKey);
  const spend = inM.filter(isSpendTx);
  const spent = spend.reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  const income = inM.filter((tx) => tx.type === 'income').reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  const byCat = {};
  spend.forEach((tx) => { const k = tx.category || 'other_expense'; byCat[k] = (byCat[k] || 0) + (Number(tx.amount) || 0); });
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, amount]) => ({ key, amount, share: spent > 0 ? (amount / spent) * 100 : 0 }));
  const n = daysIn(monthKey);
  const spendDays = new Set(spend.map((tx) => String(tx.date).slice(0, 10)));
  const loggedDays = new Set(inM.map((tx) => String(tx.date).slice(0, 10)));
  const saved = income - spent;
  return { monthKey, spent, income, saved, savedPct: income > 0 ? (saved / income) * 100 : null, txCount: inM.length, top, noSpendDays: n - spendDays.size, loggedDays: loggedDays.size, days: n };
}
