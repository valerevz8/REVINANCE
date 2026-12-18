// First-week checklist on Home: progress follows the real data, a finished checklist says so once and never returns.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: [{ id: 't1', user_id: U, date: '2026-12-18', type: 'expense', category: 'food', amount: 20000, currency: 'IDR', account_id: 'bca', account_amount: 20000, balance_applied: true, created_at: '2026-12-18T03:00:00Z' }] };
try { localStorage.clear(); } catch (e) { /* ignore */ }
const m = await mount(seed); await tick(100);
const q = (id) => m.el.querySelector(`[data-testid="${id}"]`);
eq('checklist shown', !!q('start-checklist'), true);
eq('progress 1/3 (account done)', m.el.querySelector('.fc-start-count').textContent, '1/3');
eq('tx step counts', q('start-tx').textContent.includes('1 dari 3'), true);
const rv = () => m.rv();
for (const a of [15000, 30000]) { await rv().addTransaction({ type: 'expense', date: '2026-12-18', category: 'food', accountId: 'bca', amount: a, currency: 'IDR', note: '' }); await tick(60); }
await tick(100);
eq('progress 2/3 after 3 transactions', m.el.querySelector('.fc-start-count').textContent, '2/3');
await rv().saveBudgets({ food: { amount: 1500000, currency: 'IDR' } }); await tick(200);
eq('all done -> done message', !!q('start-checklist-done'), true);
eq('remembered for this user', localStorage.getItem(`rv_start_done_${U}`), '1');
m.root.unmount();
const m2 = await mount(seed); await tick(100);
eq('never comes back after done', !!m2.el.querySelector('[data-testid="start-checklist"]'), false);
m2.root.unmount();
// hiding it also sticks
localStorage.clear();
const m3 = await mount(seed); await tick(100);
m3.el.querySelector('[data-testid="start-hide"]').click(); await tick(60);
eq('hide works', !!m3.el.querySelector('[data-testid="start-checklist"]'), false);
eq('hide remembered', localStorage.getItem(`rv_start_done_${U}`), '1');
