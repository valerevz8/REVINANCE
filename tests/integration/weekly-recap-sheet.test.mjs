// The Sunday push opens the app at /?recap=YYYY-MM-DD: the recap sheet shows that week, and the parameter is removed from the URL.
const U = FAKE.DB.uid;
const tx = (id, date, category, amount, type = 'expense') => ({ id, user_id: U, date, type, category, amount, currency: 'IDR', account_id: 'bca', account_amount: amount, balance_applied: true, created_at: date + 'T03:00:00Z' });
const seed = { finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 5000000, currency: 'IDR' }],
  finance_transactions: [tx('a', '2026-12-07', 'food', 45000), tx('b', '2026-12-09', 'transport', 25000), tx('c', '2026-12-13', 'food', 30000), tx('d', '2026-12-14', 'food', 99000)] };
window.history.replaceState({}, '', '/?recap=2026-12-13&x=1');
const m = await mount(seed); await tick(200);
const sheet = document.querySelector('[data-testid="recap-sheet"]');
eq('recap sheet opened from the link', !!sheet, true);
eq('that week only (7-13 Dec): 100.000', sheet && sheet.querySelector('[data-testid="recap-spent"]').textContent.replace(/\s/g, ''), 'Rp100.000');
eq('recap param removed, other params kept', window.location.search, '?x=1');
eq('Pro user sees the tip', !!sheet.querySelector('[data-testid="recap-tip"]'), true);
