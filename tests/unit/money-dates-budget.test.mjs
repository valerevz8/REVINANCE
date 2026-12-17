const { budgetCycle: bc, addMonthsISO, cycleDueDate: cd, cardFeeCalc, calcInstallmentMonthly: im, calcInstallmentPrincipal: ip, roundCcy, convertAmt, fxMerge, sumDisp, setCcy, fmtMoney, isSpendTx, dailySpentOf, etaCore } = T;
// budget cycle
eq('cycle rd1', bc('2026-12-17', 1), { from: '2026-12-01', to: '2026-12-31' });
eq('cycle rd25 after', bc('2026-12-26', 25), { from: '2026-12-25', to: '2027-01-24' });
eq('cycle rd25 before', bc('2026-12-17', 25), { from: '2026-11-25', to: '2026-12-24' });
eq('cycle rd25 on day', bc('2026-12-25', 25), { from: '2026-12-25', to: '2027-01-24' });
eq('cycle rd31 feb', bc('2027-02-28', 31), { from: '2027-02-28', to: '2027-03-30' });
eq('cycle rd31 mar1', bc('2027-03-01', 31), { from: '2027-02-28', to: '2027-03-30' });
eq('cycle rd31 mar31', bc('2027-03-31', 31), { from: '2027-03-31', to: '2027-04-29' });
eq('cycle rd30 jan31', bc('2027-01-31', 30), { from: '2027-01-30', to: '2027-02-27' });
eq('cycle rd1 jan1', bc('2027-01-01', 1), { from: '2027-01-01', to: '2027-01-31' });
eq('cycle rd5 jan2', bc('2027-01-02', 5), { from: '2026-12-05', to: '2027-01-04' });
eq('cycle leap', bc('2028-02-29', 29), { from: '2028-02-29', to: '2028-03-28' });
// addMonths
eq('add jan31+1', addMonthsISO('2027-01-31', 1), '2027-02-28');
eq('add dec+1', addMonthsISO('2026-12-15', 1), '2027-01-15');
eq('add day31 from feb', addMonthsISO('2027-02-28', 1, 31), '2027-03-31');
eq('add -1', addMonthsISO('2027-01-10', -1), '2026-12-10');
// paylater cycle: cutoff 25, due 5
eq('cyc before cutoff', cd('2026-12-17', 25, 5), '2027-01-05');
eq('cyc on cutoff', cd('2026-12-25', 25, 5), '2027-01-05');
eq('cyc after cutoff', cd('2026-12-26', 25, 5), '2027-02-05');
eq('cyc cutoff31 feb', cd('2027-02-10', 31, 10), '2027-03-10');
eq('cyc due after cutoff same month', cd('2026-12-03', 5, 25), '2026-12-25');
eq('cyc due==cutoff', cd('2026-12-03', 5, 5), '2027-01-05');
// card fee flat: 1.000.000, 2.95%/mo, admin 0, 3 months
eq('fee 3m', cardFeeCalc(1000000, '2.95', '0', false, 'IDR', 3), { interest: 88500, admin: 0, tenor: 3, monthly: 362833, first: 362833, total: 1088500 });
eq('fee admin', cardFeeCalc(1000000, '0', '15000', false, 'IDR', 1), { interest: 0, admin: 15000, tenor: 1, monthly: 1000000, first: 1015000, total: 1015000 });
// installments
eq('inst flat', im(12000000, 1, 12, 'flat', 'IDR'), 1120000);
eq('inst 0%', im(1000000, 0, 3, 'flat', 'IDR'), 333333);
eq('inst annuity', im(10000000, 1, 12, 'reducing', 'IDR'), 888488);
eq('inst principal flat inverse', ip(1120000, 1, 12, 'flat', 'IDR'), 12000000);
eq('inst principal annuity inverse', ip(888488, 1, 12, 'reducing', 'IDR'), 10000001);
// rounding
eq('round idr .5', roundCcy(2.5, 'IDR'), 3);
eq('round usd', roundCcy(0.1 + 0.2, 'USD'), 0.3);
eq('round usd 1.005', roundCcy(1.005, 'USD'), 1.01);
eq('round neg', roundCcy(-2.5, 'IDR'), -3);
eq('round jpy', roundCcy(1234.5, 'JPY'), 1235);
// FX
fxMerge({ IDR: 16000, EUR: 0.9, JPY: 150 });
eq('fx idr->usd', convertAmt(16000, 'IDR', 'USD'), 1);
eq('fx eur->idr', Math.round(convertAmt(90, 'EUR', 'IDR')), 1600000);
eq('fx missing', convertAmt(10, 'IDR', 'THB'), null);
setCcy('USD'); eq('sumDisp usd', sumDisp([16000, 8000, 1]), { v: 1.5, ccy: 'USD' });
setCcy('IDR'); eq('sumDisp idr', sumDisp([1000.4, 1000.4]), { v: 2001, ccy: 'IDR' });
eq('fmt idr', fmtMoney(1250000, 'IDR'), 'Rp1.250.000');
eq('fmt idr neg', fmtMoney(-1250000, 'IDR'), '-Rp1.250.000');
// spend classification
eq('spend card pay', isSpendTx({ type: 'debt_payment', category: 'card_bill' }), false);
eq('spend loan pay', isSpendTx({ type: 'debt_payment', category: null }), false);
eq('spend income', isSpendTx({ type: 'income' }), false);
eq('spend invest', isSpendTx({ type: 'investment' }), false);
// daily
const d = '2026-12-17';
eq('daily', dailySpentOf([{ type: 'expense', category: 'food', amount: 20000, date: d }, { type: 'expense', category: 'groceries', amount: 99000, date: d }, { type: 'expense', category: 'shopping', amount: 50000, date: d, tripId: 'x' }, { type: 'expense', category: 'transport', amount: 15000, date: '2026-12-16' }, { type: 'income', category: 'food', amount: 1, date: d }], d), { sum: 20000, n: 1 });
// ETA
eq('eta done', etaCore(100, 30, 0, d), { state: 'done' });
eq('eta wait', etaCore(100, 3, 50, d).state, 'wait');
