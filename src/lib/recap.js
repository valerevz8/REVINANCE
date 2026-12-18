// Weekly recap ("Rekap Mingguan"): the 7 days that end on a Sunday, compared with the 7 days before.
// Amounts are whatever the caller passes (the app passes display-currency amounts). Pure: no React, no Supabase.
import { isoAddDays, historyStartISO } from './dates.js';
import { isSpendTx } from './transactions.js';

// The Sunday a recap is about: today when today is Sunday, otherwise the most recent Sunday before today.
export function recapEndFor(todayISO) {
  const dow = new Date(`${todayISO}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return isoAddDays(todayISO, -dow);
}

// When the Home card is shown: Sunday from 15:00 until the end of Monday (local wall clock).
export function recapCardWindow(todayISO, hour) {
  const dow = new Date(`${todayISO}T00:00:00Z`).getUTCDay();
  return (dow === 0 && hour >= 15) || dow === 1;
}

// budgetRows: [{ key, limit, spent }] for the current budget cycle (display currency).
export function computeWeeklyRecap({ transactions = [], endISO, budgetRows = [], monthSpentSoFar = 0, daysInMonth = 30, dayOfMonth = 1 }) {
  const from = isoAddDays(endISO, -6), prevFrom = isoAddDays(endISO, -13), prevTo = isoAddDays(endISO, -7);
  const inRange = (tx, a, b) => tx && tx.date && String(tx.date).slice(0, 10) >= a && String(tx.date).slice(0, 10) <= b;
  const week = transactions.filter(tx => inRange(tx, from, endISO));
  const spendTx = week.filter(isSpendTx);
  const spent = spendTx.reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  const income = week.filter(tx => tx.type === 'income').reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  const prevSpent = transactions.filter(tx => inRange(tx, prevFrom, prevTo) && isSpendTx(tx)).reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  // a % against last week only when last week lies fully inside the user's real history (same rule as the analytics)
  const baseline = historyStartISO(transactions) <= prevFrom && prevSpent > 0;
  const pct = baseline ? ((spent - prevSpent) / prevSpent) * 100 : null;
  // per day
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = isoAddDays(from, i);
    days.push({ date: d, spent: spendTx.filter(tx => String(tx.date).slice(0, 10) === d).reduce((s, tx) => s + (Number(tx.amount) || 0), 0) });
  }
  const noSpendDays = days.filter(d => d.spent <= 0).length;
  const busiest = days.reduce((m, d) => (d.spent > (m ? m.spent : 0) ? d : m), null);
  // per category
  const byCat = {};
  spendTx.forEach(tx => { const k = tx.category || 'other_expense'; byCat[k] = (byCat[k] || 0) + (Number(tx.amount) || 0); });
  const prevByCat = {};
  transactions.filter(tx => inRange(tx, prevFrom, prevTo) && isSpendTx(tx)).forEach(tx => { const k = tx.category || 'other_expense'; prevByCat[k] = (prevByCat[k] || 0) + (Number(tx.amount) || 0); });
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const topCat = cats.length ? { key: cats[0][0], amount: cats[0][1], share: spent > 0 ? (cats[0][1] / spent) * 100 : 0 } : null;
  // budgets in the current cycle
  const over = budgetRows.filter(b => b.limit > 0 && b.spent > b.limit).map(b => b.key);
  const near = budgetRows.filter(b => b.limit > 0 && b.spent <= b.limit && b.spent >= b.limit * 0.8).map(b => b.key);
  const budgetsSet = budgetRows.filter(b => b.limit > 0).length;
  // one tip, from the user's own numbers, most useful first
  let tip = null;
  const rising = baseline ? Object.keys(byCat).map(k => ({ k, cur: byCat[k], prev: prevByCat[k] || 0 }))
    .filter(x => x.prev > 0 && x.cur - x.prev >= Math.max(spent * 0.1, 1) && (x.cur - x.prev) / x.prev >= 0.2)
    .sort((a, b) => (b.cur - b.prev) - (a.cur - a.prev))[0] : null;
  if (over.length) tip = { id: 'over', cat: over[0], n: over.length };
  else if (rising) tip = { id: 'rising', cat: rising.k, pct: ((rising.cur - rising.prev) / rising.prev) * 100, delta: rising.cur - rising.prev };
  else if (near.length) tip = { id: 'near', cat: near[0] };
  else if (noSpendDays >= 2 && spendTx.length > 0) tip = { id: 'nospend', n: noSpendDays };
  else if (spent > 0) {
    const perDay = spent / 7;
    const left = Math.max(0, daysInMonth - dayOfMonth);
    tip = { id: 'pace', perDay, monthEst: monthSpentSoFar + perDay * left };
  }
  return { from, to: endISO, prevFrom, prevTo, spent, income, txCount: week.length, spendCount: spendTx.length, prevSpent, baseline, pct, days, noSpendDays, busiest, topCat, over, near, budgetsSet, tip };
}

