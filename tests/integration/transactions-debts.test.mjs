const U = FAKE.DB.uid; const D = () => FAKE.DB.tables;
const acc = (id) => Number(D().finance_accounts.find(a => a.id === id).balance);
const debt = (id) => D().finance_debts.find(a => a.id === id);
const txs = () => D().finance_transactions || [];
const base = () => ({ finance_settings: [{ user_id: U, display_name: 'Tes', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 2000000, currency: 'IDR' }, { id: 'wise', user_id: U, name: 'Wise', type: 'multicurrency', balance: 0, currency: 'SGD' }],
  finance_debts: [
    { id: 'loan', user_id: U, name: 'Pinjaman', debt_type: 'debt', total: 500000, remaining: 500000, due_date: '2026-12-20', currency: 'IDR', reminders: [] },
    { id: 'small', user_id: U, name: 'Kecil', debt_type: 'debt', total: 50000, remaining: 50000, due_date: '2026-12-20', currency: 'IDR', reminders: [] },
    { id: 'pl', user_id: U, name: 'Paylater', debt_type: 'card', tenor_months: 3, total: 3000000, remaining: 3000000, monthly_plan: 1000000, due_date: '2027-01-31', card_due_day: 31, currency: 'IDR', reminders: [] },
    { id: 'inst', user_id: U, name: 'Cicilan', debt_type: 'installment', tenor_months: 3, total: 300000, remaining: 300000, monthly_plan: 100000, due_date: '2027-01-10', due_day: 10, currency: 'IDR', reminders: [] },
  ],
  finance_saving_goals: [{ id: 'g1', user_id: U, name: 'Liburan', target_amount: 5000000, current_amount: 0, currency: 'IDR' }] });
T.fxMerge({ IDR: 16000, SGD: 1.25 });
let m = await mount(base()); const rv = () => m.rv(); const d = '2026-12-18';

// 1 expense add/delete
let r = await rv().addTransaction({ type: 'expense', date: d, category: 'food', amount: 50000, currency: 'IDR', accountId: 'bca', debtId: null, note: 'makan' }); await tick();
eq('1 add expense', acc('bca'), 1950000);
await rv().deleteTransaction(r.id); await tick(); eq('1 delete expense', acc('bca'), 2000000);

// 2 debt payment delete restores debt
r = await rv().addTransaction({ type: 'debt_payment', date: d, category: null, amount: 500000, currency: 'IDR', accountId: 'bca', debtId: 'loan', note: '' }); await tick(80);
eq('2 pay loan', [acc('bca'), Number(debt('loan').remaining)], [1500000, 0]);
await rv().deleteTransaction(r.id); await tick(80);
eq('2 delete payment restores loan', [acc('bca'), Number(debt('loan').remaining)], [2000000, 500000]);
eq('2 loan open again', !!debt('loan').due_date, true);

// 3 overpay then edit
r = await rv().addTransaction({ type: 'debt_payment', date: d, category: null, amount: 80000, currency: 'IDR', accountId: 'bca', debtId: 'small', note: '' }); await tick(80);
eq('3 overpay', [acc('bca'), Number(debt('small').remaining), Number(txs().find(x => x.id === r.id).debt_amount)], [1920000, 0, 50000]);
let row = rv().transactions.find(x => x.id === r.id);
let u = await rv().updateTransaction({ ...row, amount: 60000 }); await tick(80);
eq('3 edit overpay no phantom debt', [acc('bca'), Number(debt('small').remaining), !!(u && u.ok)], [1940000, 0, true]);
row = rv().transactions.find(x => x.id === r.id);
await rv().deleteTransaction(r.id); await tick(80);
eq('3 delete restores only what was owed', [acc('bca'), Number(debt('small').remaining)], [2000000, 50000]);

// 4 paylater instalment mark-paid keeps next months; day 31 kept
let ok = await rv().confirmDebtMarkPaid({ id: 'd-pl', nativeAmount: 1000000, amount: 1000000, currency: 'IDR' }, 'bca'); await tick(80);
eq('4 month1', [ok, Number(debt('pl').remaining), debt('pl').due_date], [true, 2000000, '2027-02-28']);
ok = await rv().confirmDebtMarkPaid({ id: 'd-pl', nativeAmount: 1000000, amount: 1000000, currency: 'IDR' }, 'bca'); await tick(80);
eq('4 month2 back to 31', [Number(debt('pl').remaining), debt('pl').due_date], [1000000, '2027-03-31']);
const lastPay = txs().filter(x => x.debt_id === 'pl').slice(-1)[0];
eq('4 card bill tagged', lastPay.category, 'card_bill');
await rv().deleteTransaction(lastPay.id); await tick(80);
eq('4 delete month2 payment', [Number(debt('pl').remaining), debt('pl').due_date], [2000000, '2027-02-28']);
eq('4 bca', acc('bca'), 1000000);

// 4b installment schedule
ok = await rv().confirmDebtMarkPaid({ id: 'd-inst', nativeAmount: 100000, amount: 100000, currency: 'IDR' }, 'bca'); await tick(80);
eq('4b inst', [Number(debt('inst').remaining), debt('inst').due_date], [200000, '2027-02-10']);
const ip = txs().filter(x => x.debt_id === 'inst').slice(-1)[0]; await rv().deleteTransaction(ip.id); await tick(80);
eq('4b inst delete', [Number(debt('inst').remaining), debt('inst').due_date, acc('bca')], [300000, '2027-01-10', 1000000]);

// 5 history import
ok = await rv().importStatementRows('bca', [{ date: '2026-12-01', type: 'expense', category: 'food', amount: 70000, note: 'hist' }, { date: '2026-12-02', type: 'income', category: 'salary', amount: 5000000, note: 'gaji' }], false); await tick(80);
eq('5 import no balance change', [ok, acc('bca')], [true, 1000000]);
const h1 = txs().find(x => x.note === 'hist'), h2 = txs().find(x => x.note === 'gaji');
eq('5 flagged', [h1.balance_applied, h2.balance_applied], [false, false]);
await rv().deleteTransaction(h1.id); await tick(80); eq('5 delete hist expense', acc('bca'), 1000000);
const h2row = rv().transactions.find(x => x.id === h2.id);
u = await rv().updateTransaction({ ...h2row, amount: 6000000 }); await tick(80); eq('5 edit hist income', [acc('bca'), !!(u && u.ok)], [1000000, true]);
await rv().deleteTransaction(h2.id); await tick(80); eq('5 delete hist income (bigger than balance) allowed', [acc('bca'), txs().some(x => x.id === h2.id)], [1000000, false]);
ok = await rv().importStatementRows('bca', [{ date: '2026-12-03', type: 'expense', category: 'food', amount: 10000, note: 'adj' }], true); await tick(80);
eq('5 import with adjust', acc('bca'), 990000);
const a1 = txs().find(x => x.note === 'adj'); await rv().deleteTransaction(a1.id); await tick(80); eq('5 delete adjusted', acc('bca'), 1000000);

// 6 race: two saves at once
FAKE.DB.delays.rpc = 40;
const p1 = rv().addTransaction({ type: 'expense', date: d, category: 'food', amount: 20000, currency: 'IDR', accountId: 'bca', debtId: null, note: 'r1' });
const p2 = rv().addTransaction({ type: 'expense', date: d, category: 'food', amount: 30000, currency: 'IDR', accountId: 'bca', debtId: null, note: 'r2' });
await Promise.all([p1, p2]); await tick(150); FAKE.DB.delays.rpc = 0;
eq('6 concurrent saves', [acc('bca'), Number(rv().accountsRaw.find(a => a.id === 'bca').balance)], [950000, 950000]);

// 7 scan transfer cross-currency (SGD 100 from BCA IDR to Wise SGD)
r = await rv().saveScanItem({ transfer: { toId: 'wise', amount: 100, fee: 0 }, currency: 'SGD', accountId: 'bca', date: d }); await tick(80);
eq('7 xccy transfer', [acc('bca'), acc('wise')], [950000 - 1280000 < 0 ? 950000 : 950000 - 1280000, 950000 - 1280000 < 0 ? 0 : 100]);
r = await rv().saveScanItem({ transfer: { toId: 'wise', amount: 500000, fee: 0 }, currency: 'IDR', accountId: 'bca', date: d }); await tick(80);
eq('7b idr->sgd transfer', [acc('bca'), acc('wise')], [450000, 39.06]);

// 8 transfer fee removed with transfer
r = await rv().addTransfer({ fromId: 'bca', toId: 'wise', amount: 100000, toAmount: 7.81, fee: 6500, date: d, note: '' }); await tick(120);
eq('8 transfer+fee', [acc('bca'), acc('wise')], [343500, 46.87]);
await rv().deleteTransfer(r.id); await tick(150);
eq('8 delete transfer drops fee', [acc('bca'), acc('wise'), txs().some(x => x.note === 'Biaya transfer')], [450000, 39.06, false]);

// 9 goal deposit beyond balance refused & goal unchanged
r = await rv().addGoalContribution('g1', 9000000, 'bca'); await tick(80);
eq('9 goal refused', [Number(D().finance_saving_goals[0].current_amount), acc('bca')], [0, 450000]);
r = await rv().addGoalContribution('g1', 100000, 'bca'); await tick(80);
eq('9 goal ok', [Number(D().finance_saving_goals[0].current_amount), acc('bca')], [100000, 350000]);
r = await rv().withdrawGoal('g1', 40000, 'bca'); await tick(80);
eq('9 withdraw', [Number(D().finance_saving_goals[0].current_amount), acc('bca')], [60000, 390000]);

// 10 rename account keeps balance that moved meanwhile
const stale = { ...rv().accountsRaw.find(a => a.id === 'bca') };
await rv().addTransaction({ type: 'expense', date: d, category: 'food', amount: 10000, currency: 'IDR', accountId: 'bca', debtId: null, note: 'mid' }); await tick(80);
await rv().updateAccount({ id: 'bca', name: 'BCA Utama', type: 'bank', balance: stale.balance, currency: 'IDR', balanceEdited: false }); await tick(80);
eq('10 rename keeps balance', [acc('bca'), D().finance_accounts.find(a => a.id === 'bca').name], [380000, 'BCA Utama']);

// 11 update returns error on insufficient funds
const big = rv().transactions.find(x => x.note === 'mid');
u = await rv().updateTransaction({ ...big, amount: 99000000 }); await tick(40);
eq('11 edit refused reports error', [!!(u && u.error && u.error.insufficient), acc('bca')], [true, 380000]);
console.log('errors logged:', ERRS.filter(e => !/refreshFx|Warning/.test(e)).slice(0, 6).join(' | '));
