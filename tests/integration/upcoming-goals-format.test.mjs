const { buildUpcomingList: bu, etaFromDeposits: ef, fmtRp, parseStmtDate: pd, isSpendTx } = T;
// rounding absorbed in last paylater bill
const pl = { id: 'x', dueDate: '2027-03-31', remaining: 333334, nativeRemaining: 333334, total: 1000000, nativeTotal: 1000000, monthlyPlan: 333333, nativeMonthlyPlan: 333333, debtType: 'card', tenorMonths: 3, currency: 'IDR', reminders: [] };
eq('last bill absorbs rounding', bu([], [pl], '2027-03-20', 30)[0].nativeAmount, 333334);
eq('normal bill', bu([], [{ ...pl, remaining: 666667, nativeRemaining: 666667 }], '2027-03-20', 30)[0].nativeAmount, 333333);
eq('window end tz-safe', bu([], [{ ...pl, dueDate: '2027-04-02' }], '2027-03-20', 14).length, 1);
eq('window end exclusive', bu([], [{ ...pl, dueDate: '2027-04-03' }], '2027-03-20', 14).length, 0);
// ETA with withdrawal
const e1 = ef([{ date: '2026-12-01', amount: 1000000 }, { date: '2026-12-10', amount: -900000 }], 4900000, '2026-12-30');
eq('eta net pace', [e1.state, e1.days], ['date', 1470]);
const e2 = ef([{ date: '2026-12-01', amount: 1000000 }], 1000000, '2026-12-30');
eq('eta normal', [e2.state, e2.days], ['date', 30]);
eq('fmtRp neg', fmtRp(-1250000), '-Rp1.250.000');
eq('fmtRp -0', fmtRp(-0.4), 'Rp0');
eq('date 31 feb rejected', pd('31/02/2026'), null);
eq('date 29 feb leap ok', pd('29/02/2028'), '2028-02-29');
eq('spend: loan payment not expense', isSpendTx({ type: 'debt_payment', category: null }), false);
eq('spend: expense', isSpendTx({ type: 'expense' }), true);
