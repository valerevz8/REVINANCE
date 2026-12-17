const U = FAKE.DB.uid;
const tx = []; const days = ['2026-12-01','2026-12-05','2026-12-10','2026-12-15','2026-12-17','2026-11-20','2026-10-10'];
days.forEach((dt, i) => { tx.push({ id: 't' + i, user_id: U, date: dt, type: 'expense', category: ['food','groceries','shopping','transport','hangout','pets','entertainment'][i], amount: 10000 * (i + 1), currency: 'IDR', account_id: 'bca', account_amount: 10000 * (i + 1), balance_applied: true, created_at: dt + 'T03:00:00Z' }); });
tx.push({ id: 'inc', user_id: U, date: '2026-12-01', type: 'income', category: 'salary', amount: 10000000, currency: 'IDR', account_id: 'bca', account_amount: 10000000, created_at: '2026-12-01T01:00:00Z' });
tx.push({ id: 'dp', user_id: U, date: '2026-12-02', type: 'debt_payment', category: null, debt_id: 'loan', amount: 300000, currency: 'IDR', account_id: 'bca', account_amount: 300000, debt_amount: 300000, created_at: '2026-12-02T01:00:00Z' });
const seed = { finance_settings: [{ user_id: U, display_name: 'Tes', language: 'id', currency: 'IDR', daily_budget: 50000, daily_budget_currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 5000000, currency: 'IDR' }],
  finance_debts: [{ id: 'loan', user_id: U, name: 'Pinjaman', debt_type: 'debt', total: 1000000, remaining: 700000, due_date: '2026-12-28', currency: 'IDR', reminders: [] }],
  finance_transactions: tx };
const m = await mount(seed);
const text = () => document.body.textContent;
eq('home renders', /Valere|Tes/.test(text()) || text().length > 200, true);
document.querySelector('.fc-bottomnav-btn')?.click(); await tick(200); console.log('has150', text().includes('Rp150.000'), 'has450', text().includes('Rp450.000'));
const navs = [...document.querySelectorAll('.fc-bottomnav-btn, nav button')];
console.log('nav buttons', navs.length);
for (const b of navs) { try { b.click(); await tick(200); } catch (e) { console.log('click err', e.message); } }
const bad = ERRS.filter(e => !/refreshFx|Warning|act\(/.test(e));
eq('no runtime errors across tabs', bad, []);
