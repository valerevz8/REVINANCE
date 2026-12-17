const U = FAKE.DB.uid; const D = () => FAKE.DB.tables;
const today = T.addMonthsISO('2026-12-18', 0); // fake clock not set: use real today for recurring
const realToday = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
// statement parsing
const st = T.stmtRowsToTx([['01/12/2026', 'Transfer ke GoPay', '7781234', '50.000,00']], null, 'auto', 2026);
eq('stmt ref number not amount', st.items[0].amount, 50000);
eq('stmt apostrophe date', T.parseStmtDate("'01/12/2026"), '2026-12-01');
const yNow = Number(realToday.slice(0, 4));
eq('stmt no-year never future', T.parseStmtDate('31/12', yNow) <= realToday || T.parseStmtDate('31/12', yNow).startsWith(String(yNow)) && realToday.endsWith('12-31'), true);
eq('stmt "15 Des" no year', !!T.parseStmtDate('15 Des', yNow), true);
// trip days stop when closed
eq('trip closed day count', T.tripDayCount({ startDate: '2026-12-01', endDate: null, status: 'completed', completedAt: '2026-12-05T10:00:00Z' }, '2026-12-18'), 5);
eq('trip active day count', T.tripDayCount({ startDate: '2026-12-01', endDate: null, status: 'active' }, '2026-12-18'), 18);
// app flows
const seed = { finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_recurring: [
    { id: 'sal', user_id: U, type: 'income', category: 'salary', amount: 5000000, currency: 'IDR', account_id: 'bca', day_of_month: 25, next_due_date: '2026-06-25', active: false, reminders: [] },
    { id: 'pln', user_id: U, type: 'expense', category: 'utilities', amount: 300000, currency: 'IDR', account_id: 'bca', day_of_month: 10, next_due_date: '2026-12-10', active: true, reminders: [] }],
  finance_budgets: [{ user_id: U, category: 'kopi', limit_amount: 500000, currency: 'IDR' }, { user_id: U, category: 'food', limit_amount: 2000000, currency: 'IDR' }] };
const m = await mount(seed); const rv = () => m.rv();
const sal = rv().recurringRaw.find(r => r.id === 'sal');
await rv().updateRecurring({ ...sal, active: true }); await tick(80);
const salRow = D().finance_recurring.find(r => r.id === 'sal');
eq('resume salary skips paused months', salRow.next_due_date >= realToday, true);
eq('no back-posted salaries', (D().finance_transactions || []).filter(x => x.source_recurring_id === 'sal').length, 0);
const pln = rv().recurringRaw.find(r => r.id === 'pln');
await rv().updateRecurring({ ...pln, dayOfMonth: 15 }); await tick(80);
eq('day change keeps unpaid bill this month', D().finance_recurring.find(r => r.id === 'pln').next_due_date, '2026-12-15');
// budget removal sticks
await rv().saveBudgets({ food: { amount: 2000000, currency: 'IDR' } }); await tick(80);
eq('removed custom budget deleted', D().finance_budgets.map(b => b.category).sort(), ['food']);
// import with adjust: balance moves by net of saved rows; failure -> history rows
let ok = await rv().importStatementRows('bca', [{ date: '2026-12-02', type: 'expense', category: 'food', amount: 9000000, note: 'too big' }], true); await tick(120);
const big = D().finance_transactions.find(x => x.note === 'too big');
eq('import adjust refused -> history row, balance unchanged', [ok, Number(D().finance_accounts[0].balance), big && big.balance_applied], [false, 1000000, false]);
