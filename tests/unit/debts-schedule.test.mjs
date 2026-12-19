// Monthly plans: how many months a payment completes, and what is still due this month.
import { installmentsPaid, scheduleShift, buildUpcomingList, committedInPeriod } from '../../src/lib/debts.js';
eq('nothing paid', installmentsPaid(600000, 600000, 200000), 0);
eq('partial month does not complete it', installmentsPaid(600000, 500000, 200000), 0);
eq('one month', installmentsPaid(600000, 400000, 200000), 1);
eq('two months in one payment', scheduleShift(600000, 600000, 200000, 200000), 2);
eq('partial payment: due date stays', scheduleShift(600000, 600000, 500000, 200000), 0);
eq('finishing a partly paid month moves it once', scheduleShift(600000, 500000, 400000, 200000), 1);
eq('deleting a 2-month payment moves back 2', scheduleShift(600000, 200000, 600000, 200000), -2);
eq('admin fee rides on month 1', [installmentsPaid(650000, 450000, 200000, 50000), installmentsPaid(650000, 400000, 200000, 50000)], [0, 1]);
const d = (rem) => ({ id: 'x', name: 'Cicilan', debtType: 'installment', dueDate: '2026-12-28', total: 600000, remaining: rem, nativeTotal: 600000, nativeRemaining: rem, monthlyPlan: 200000, nativeMonthlyPlan: 200000, currency: 'IDR', reminders: [] });
eq('upcoming: full month', buildUpcomingList([], [d(600000)], '2026-12-19', 30)[0].amount, 200000);
eq('upcoming after a 50k partial payment: only the missing 150k', buildUpcomingList([], [d(550000)], '2026-12-19', 30)[0].amount, 150000);
const it = buildUpcomingList([], [{ ...d(600000), dueDate: '2026-11-28' }], '2026-12-19', 30)[0];
eq('overdue + next month inside period = 2 payments', committedInPeriod(it, '2026-12-31', d(600000)), 400000);
eq('next payment after the period end = 1 payment', committedInPeriod(it, '2026-12-27', d(600000)), 200000);
eq('never more than what is left', committedInPeriod({ ...it, amount: 200000 }, '2027-03-31', d(300000)), 300000);
