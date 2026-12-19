// Card fees, instalments, saving-goal ETAs and the upcoming bills list.
import { isoAddDays, isoDayNum, addMonthsISO } from './dates.js';
import { CURRENCY_META, roundCcy } from './money.js';

// Merges recurring items + debts-with-due-date into one Upcoming list within a rolling window.
// If a debt already has an active recurring item pointing at it due in the same window, the
// debt's own due_date entry is skipped so the same obligation is never counted twice.
export function buildUpcomingList(recurringItems, debts, todayStr, windowDays) {
  const windowEndISO = isoAddDays(todayStr, windowDays - 1); // pure date math: same result in every time zone
  const items = [];
  // Recurring = income, monthly bills (electricity, subscriptions...) and investments only. Debts / instalments carry their own schedule (below).
  (recurringItems || []).forEach(r => {
    if (!r.active || r.type === 'income' || r.nextDueDate > windowEndISO) return;
    if (r.type === 'debt_payment' || r.debtId) return; // legacy rows: a debt owns its own schedule now
    items.push({ id: `r-${r.id}`, source: 'recurring', dueDate: r.nextDueDate, amount: Number(r.amount || 0), nativeAmount: r.nativeAmount, currency: r.currency, category: r.category, debtId: null, note: r.note || '', reminders: r.reminders || [] });
  });
  (debts || []).forEach(d => {
    if (!d.dueDate || d.dueDate > windowEndISO) return;
    if (Number(d.remaining) <= 0.005) return; // fully paid: nothing left to remind
    // Paylater installment: month 1 also carries the admin fee; the last bill is never more than what is left.
    const firstExtra = ((d.debtType === 'card' && Number(d.tenorMonths) > 1) || d.debtType === 'installment') && Number(d.nativeRemaining) >= Number(d.nativeTotal) - 0.005 ? Number(d.cardAdminFee) || 0 : 0;
    let nPlan = d.nativeMonthlyPlan ? Math.min(Number(d.nativeMonthlyPlan) + firstExtra, Number(d.nativeRemaining) || Infinity) : 0;
    // A month already partly paid: only what is still missing for THIS month is due (not a full month again).
    if (nPlan && Number(d.nativeTotal) > 0) {
      const plan = Number(d.nativeMonthlyPlan), adm = planAdmin(d.debtType, d.tenorMonths, d.cardAdminFee), tot = Number(d.nativeTotal), rem = Number(d.nativeRemaining);
      const k = installmentsPaid(tot, rem, plan, adm);
      const missing = (k + 1) * plan + adm - (tot - rem);
      if (missing > 0.005) nPlan = Math.min(missing, rem);
    }
    // Rounding: 1.000.000 over 3 months is 333.333 x 3 = 999.999. The last bill absorbs the leftover instead of creating a tiny 4th bill.
    if (nPlan) { const unit = Math.pow(10, -((CURRENCY_META[d.currency] || CURRENCY_META.IDR).dec)); const left = Number(d.nativeRemaining) - nPlan; if (left > 0 && left <= unit * Math.max(1, Number(d.tenorMonths) || 1) + 1e-9) nPlan = Number(d.nativeRemaining); }
    const fx = Number(d.nativeMonthlyPlan) > 0 ? Number(d.monthlyPlan) / Number(d.nativeMonthlyPlan) : 1;
    items.push({ id: `d-${d.id}`, source: 'debt', dueDate: d.dueDate, amount: nPlan ? nPlan * fx : Number(d.monthlyPlan || d.remaining || 0), nativeAmount: nPlan || Number(d.nativeMonthlyPlan || d.nativeRemaining || 0), currency: d.currency, category: null, debtId: d.id, debtName: d.name, reminders: d.reminders || [] });
  });
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return items;
}
// Active receivables with a due date inside the window — shown in Upcoming as "Tagih" items.
// Kept separate from buildUpcomingList on purpose: this is money coming IN, so it must never
// be summed into committedUpcoming / safe-to-spend (which only counts money going OUT).
export function buildUpcomingReceivables(receivables, todayStr, windowDays) {
  const windowEndISO = isoAddDays(todayStr, windowDays - 1);
  return (receivables || [])
    .filter(r => r.status !== 'paid' && r.dueDate && r.dueDate <= windowEndISO)
    .map(r => ({ id: `rc-${r.id}`, source: 'receivable', receivableId: r.id, dueDate: r.dueDate, amount: Number(r.amount || 0), nativeAmount: r.nativeAmount, currency: r.currency, name: r.name, category: null, reminders: [] }));
}
// Pace-based estimate. total = amount put in over spanDays days; remaining = still missing. Needs >= 7 days of data.
export function etaCore(total, spanDays, remaining, today) {
  if (!(remaining > 0.005)) return { state: 'done' };
  if (!(total > 0) || spanDays < 7) return { state: 'wait' };
  const days = Math.ceil(remaining / (total / spanDays));
  if (!isFinite(days) || days > 3650) return { state: 'far' };
  return { state: 'date', days, date: isoAddDays(today, days) };
}
// Saving goal / emergency fund: pace since the FIRST deposit.
export function etaFromDeposits(deposits, remaining, today) {
  const all = (deposits || []).filter(d => d && d.date && Number(d.amount));
  const ds = all.filter(d => Number(d.amount) > 0);
  if (!ds.length) return remaining > 0.005 ? { state: 'wait' } : { state: 'done' };
  const first = ds.reduce((m, d) => (d.date < m ? d.date : m), ds[0].date);
  const span = isoDayNum(today) - isoDayNum(first) + 1;
  // NET pace: withdrawals (stored as negative deposits) slow the goal down, so they count too.
  const net = all.filter(d => d.date >= first).reduce((a, d) => a + Number(d.amount), 0);
  return etaCore(net, span, remaining, today);
}
// Monthly investment plan: pace since the start of the month; "late" when the projection lands after month end.
export function etaMonthPace(total, remaining, today) {
  const dom = Number(String(today).slice(8, 10));
  const r = etaCore(total, dom, remaining, today);
  if (r.state === 'date') { const ym = String(today).slice(0, 7); if (String(r.date).slice(0, 7) !== ym) return { ...r, state: 'late' }; }
  return r;
}
// Card / paylater surcharge: interest = % of the purchase (one month, because the bill is due next cycle); admin = flat, once per NEW bill.
export function cardFeeDefaults(bills, name, cur) {
  const nm = String(name || '').trim().toLowerCase();
  if (!nm) return { interest: '', admin: '' };
  const hit = (bills || []).filter(b => b.debtType === 'card' && b.name.trim().toLowerCase() === nm && b.currency === cur && (b.cardInterestPct != null || b.cardAdminFee != null)).sort((a, b) => String(b.dueDate || '').localeCompare(String(a.dueDate || '')))[0];
  return { interest: hit && hit.cardInterestPct ? String(hit.cardInterestPct) : '', admin: hit && hit.cardAdminFee ? String(hit.cardAdminFee) : '' };
}
export const CARD_TENORS = [1, 2, 3, 4, 5, 6, 9, 12, 18, 24];
// Flat paylater maths: interest = principal x rate x months, admin once at the start. Month 1 = regular installment + admin.
export function cardFeeCalc(amount, interestStr, adminStr, mergesIntoBill, cur, tenor) {
  const a = Number(amount) || 0, pct = Math.max(0, Math.min(100, Number(interestStr) || 0)), n = Math.max(1, Math.min(60, parseInt(tenor, 10) || 1));
  const interest = roundCcy(a * pct / 100 * n, cur), admin = mergesIntoBill ? 0 : roundCcy(Math.max(0, Number(adminStr) || 0), cur);
  const monthly = roundCcy((a + interest) / n, cur);
  return { interest, admin, tenor: n, monthly, first: roundCcy(monthly + admin, cur), total: roundCcy(a + interest + admin, cur) };
}
// Installment maths. rate = % per month. 'flat' = interest on the original principal every month;
// 'reducing' = annuity (interest on the outstanding balance). Results are rounded to the currency's decimals.
// The user may enter the rate per month or per year; the maths always runs on the monthly rate (annual nominal / 12, like bank annuity quotes).
export const monthlyRatePct = (rate, period) => (period === 'year' ? Number(rate || 0) / 12 : Number(rate || 0));
export function calcInstallmentMonthly(principal, ratePct, n, type, ccy) {
  const P = Number(principal), r = Number(ratePct || 0) / 100, N = Number(n);
  if (!(P > 0) || !(N > 0)) return null;
  if (!(r > 0)) return roundCcy(P / N, ccy);
  if (type === 'reducing') return roundCcy(P * r / (1 - Math.pow(1 + r, -N)), ccy);
  return roundCcy(P / N + P * r, ccy);
}
export function calcInstallmentPrincipal(monthly, ratePct, n, type, ccy) {
  const m = Number(monthly), r = Number(ratePct || 0) / 100, N = Number(n);
  if (!(m > 0) || !(N > 0)) return null;
  if (!(r > 0)) return roundCcy(m * N, ccy);
  if (type === 'reducing') return roundCcy(m * (1 - Math.pow(1 + r, -N)) / r, ccy);
  return roundCcy(m / (1 / N + r), ccy);
}

// How many monthly payments of an Upcoming item fall due on or before `endISO` (the end of the budget period): an overdue
// monthly bill / instalment plus the next one inside the same period are BOTH owed this period. Card bills without a monthly plan
// (the whole balance is due once) count once. Capped at what is left on a debt.
export function committedInPeriod(item, endISO, debt) {
  const amt = Number(item.amount || 0);
  if (!(amt > 0) || !item.dueDate || item.dueDate > endISO) return 0;
  const monthly = item.source === 'recurring' || (item.source === 'debt' && debt && Number(debt.monthlyPlan) > 0);
  if (!monthly) return amt;
  let n = 0, d = item.dueDate;
  const day = Number(String(item.dueDate).slice(8, 10));
  while (d <= endISO && n < 24) { n++; d = addMonthsISO(item.dueDate, n, day); }
  const total = amt * n;
  // `debt.remaining` is in the same base as `item.amount` (the app passes IDR-base debts; amounts in Upcoming are IDR-base too).
  return item.source === 'debt' && debt && Number(debt.remaining) > 0 ? Math.min(total, Number(debt.remaining)) : total;
}

// Monthly plans (instalments, paylater in N months): how many monthly payments are fully covered by what has been paid so far.
// Month 1 also carries the admin fee. Partial payments do not complete a month; one big payment can complete several.
export function installmentsPaid(total, remaining, plan, admin = 0) {
  const p = Number(plan); if (!(p > 0)) return 0;
  const paid = Math.max(0, Number(total) - Number(remaining)), a = Number(admin) || 0;
  if (paid + 1e-6 < p + a) return 0;
  return 1 + Math.floor((paid - p - a) / p + 1e-6);
}
// The admin fee rides on month 1 for paylater-in-N-months and instalments (same rule as the Upcoming amount).
export const planAdmin = (debtType, tenorMonths, adminFee) => ((debtType === 'card' && Number(tenorMonths) > 1) || debtType === 'installment' ? Number(adminFee) || 0 : 0);
// How many months the due date moves when `remaining` goes from `before` to `after` (negative = back, e.g. a payment deleted).
export function scheduleShift(total, before, after, plan, admin = 0) {
  return installmentsPaid(total, after, plan, admin) - installmentsPaid(total, before, plan, admin);
}
