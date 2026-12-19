// Safe-to-spend logic, case by case. Rules: commitments by due date (this budget period only); unspent budget is reserved;
// a card/paylater bill due in a LATER period is that period's responsibility (the user's choice: per-month, paid from that month's income).
const U = FAKE.DB.uid;
const today = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = iso(today);
const nextPeriod = iso(new Date(today.getFullYear(), today.getMonth() + 1, 2)); // after this month's cycle (reset day 1)
const thisPeriod = iso(new Date(today.getFullYear(), today.getMonth() + 1, 0)); // last day of this month
const set = [{ user_id: U, display_name: 'Tes', language: 'id', currency: 'IDR' }];
const budgets = [{ user_id: U, category: 'hangout', limit_amount: 100000, currency: 'IDR' }];
const card = (due, rem) => ({ id: 'spl', user_id: U, name: 'Spaylater', debt_type: 'card', total: rem, remaining: rem, due_date: due, currency: 'IDR', reminders: [] });
const cash = { id: 'c1', user_id: U, date: day, type: 'expense', category: 'hangout', amount: 58950, currency: 'IDR', account_id: 'bca', account_amount: 58950, created_at: `${day}T01:00:00Z` };
const onCard = { id: 'p1', user_id: U, date: day, type: 'expense', category: 'hangout', amount: 61050, currency: 'IDR', account_id: null, debt_id: 'spl', debt_amount: 61050, created_at: `${day}T02:00:00Z` };
const safe = async ({ balance = 1000000, debts = [], txs = [] }) => {
  const m = await mount({ finance_settings: set, finance_budgets: budgets, finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance, currency: 'IDR' }], finance_debts: debts, finance_transactions: txs });
  await tick(200); const v = Number((m.el.querySelector('[data-testid="safe-amount"]') || {}).textContent.replace(/[^\d-]/g, '')); m.root.unmount(); return v;
};
// 1) cash spending inside the budget: the money was already reserved -> unchanged
eq('no spending: balance - full budget', await safe({}), 900000);
eq('cash spend inside budget (balance already lower): unchanged', await safe({ balance: 941050, txs: [cash] }), 900000);
// 2) paylater purchase, bill due NEXT period: it uses this period's budget, the bill is next period's commitment (no cash leaves now)
eq('paylater bill next period: not a commitment this period', await safe({ balance: 941050, txs: [cash, onCard], debts: [card(nextPeriod, 61050)] }), 941050);
{
  const m = await mount({ finance_settings: set, finance_budgets: budgets, finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 941050, currency: 'IDR' }], finance_debts: [card(nextPeriod, 61050)], finance_transactions: [cash, onCard] });
  await tick(200);
  const note = m.el.querySelector('[data-testid="safe-later-note"]');
  eq('card shows how much of Safe-to-spend comes from paylater (budget 100k: 58.950 cash, 61.050 paylater -> 41.050 freed)', !!note && /41\.050/.test(note.textContent) && /paylater/.test(note.textContent), true);
  m.el.querySelector('[data-testid="safe-info-safe"]').click(); await tick(80);
  const later = document.querySelector('[data-testid="safe-info-later"]');
  eq('Safe-to-spend explains the paylater billed next period', !!later && /61\.050/.test(later.textContent) && /41\.050 lebih besar/.test(later.textContent), true);
  m.root.unmount();
}
// 3) paylater purchase, bill due THIS period: the whole bill is committed now; the budget it used is no longer reserved
eq('paylater bill this period: committed now', await safe({ balance: 941050, txs: [cash, onCard], debts: [card(thisPeriod, 61050)] }), 880000);
// 4) cash spending over the budget: everything beyond the budget comes off
eq('cash over budget', await safe({ balance: 880000, txs: [cash, { ...onCard, id: 'c2', debt_id: null, account_id: 'bca' }] }), 880000);
// 5) unbudgeted category: straight off the balance
eq('unbudgeted spend', await safe({ balance: 990000, txs: [{ ...cash, id: 'c3', category: 'transport', amount: 10000 }] }), 890000);
// 6) instalment that is OVERDUE plus this month's instalment inside the same period: both are owed now
{
  const inst = (dueDate) => ({ id: 'bali', user_id: U, name: 'Cicilan Bali', debt_type: 'installment', total: 700000, remaining: 700000, monthly_plan: 200000, tenor_months: 3, due_date: dueDate, currency: 'IDR', reminders: [] });
  // due on the last day of LAST month (late) -> this month's instalment is due inside this period too: 2 x 200.000
  const lastOfPrev = iso(new Date(today.getFullYear(), today.getMonth(), 0));
  eq('overdue instalment + this period\'s instalment both committed', await safe({ debts: [inst(lastOfPrev)] }), 900000 - 400000);
  eq('instalment due later this period: 1 payment', await safe({ debts: [inst(thisPeriod)] }), 900000 - 200000);
}
// 7) Home "Bulan Ini" = the budget period the user picked (pay-day reset), not the calendar month
if (today.getDate() <= 28 && today.getDate() > 1) {
  const yest = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));
  const m = await mount({ finance_settings: [{ ...set[0], budget_reset_day: today.getDate() }], finance_budgets: budgets, finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }], finance_debts: [],
    finance_transactions: [{ ...cash, id: 'm1', date: yest, amount: 70000 }, { ...cash, id: 'm2', amount: 30000 }] });
  await tick(200);
  const card = [...m.el.querySelectorAll('.fc-period-card')].find((c) => /Bulan Ini/.test(c.textContent));
  eq('"Bulan Ini" counts only the current budget period', card && card.querySelector('.fc-period-amount').textContent.replace(/\D/g, ''), '30000');
  m.root.unmount();
}

// no paylater: no note
{
  const m = await mount({ finance_settings: set, finance_budgets: budgets, finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 941050, currency: 'IDR' }], finance_transactions: [cash] });
  await tick(200);
  eq('no paylater: no note on the card', !!m.el.querySelector('[data-testid="safe-later-note"]'), false);
  m.root.unmount();
}
