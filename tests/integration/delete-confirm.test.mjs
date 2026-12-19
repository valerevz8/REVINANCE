// Every delete asks first; "Batal" keeps the data, "Hapus" removes it.
const U = FAKE.DB.uid;
const day = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const seed = { finance_settings: [{ user_id: U, display_name: 'Tes', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_debts: [{ id: 'spl', user_id: U, name: 'Spaylater', debt_type: 'card', total: 61050, remaining: 61050, due_date: '2027-01-05', currency: 'IDR', reminders: [] }],
  finance_transactions: [{ id: 't1', user_id: U, date: day, type: 'expense', category: 'food', amount: 25000, currency: 'IDR', account_id: 'bca', account_amount: 25000, note: 'Kopi', created_at: `${day}T01:00:00Z` }] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const m = await mount(seed); await tick(300);
const trashBtns = () => [...document.querySelectorAll('button.fc-icon-btn')].filter((b) => b.querySelector('.lucide-trash2, .lucide-trash-2'));
const ask = () => document.querySelector('[data-testid="del-ask"]');
// find the transactions list
for (const b of [...document.querySelectorAll('.fc-bottomnav-btn')]) { b.click(); await tick(200); if (trashBtns().length) break; }
eq('transactions list has a delete button', trashBtns().length > 0, true);
trashBtns()[0].click(); await tick(100);
eq('tx delete asks first', !!ask() && /Hapus transaksi ini/.test(ask().textContent), true);
document.querySelector('[data-testid="del-cancel"]').click(); await tick(150);
eq('Batal: transaction kept, balance unchanged', [FAKE.DB.tables.finance_transactions.length, FAKE.DB.tables.finance_accounts[0].balance, !!ask()], [1, 1000000, false]);
trashBtns()[0].click(); await tick(100);
document.querySelector('[data-testid="del-confirm"]').click(); await tick(300);
eq('Hapus: transaction removed, red "dihapus" toast', [FAKE.DB.tables.finance_transactions.length, (document.querySelector('[data-testid="tx-toast"]') || {}).textContent, !!document.querySelector('.fc-toast-del')], [0, 'Transaksi dihapus.', true]);
// debts sub-tab
const debtsTab = document.querySelectorAll('.fc-segmented-btn')[1];
if (debtsTab) { debtsTab.click(); await tick(200); }
eq('debts list has a delete button', trashBtns().length > 0, true);
trashBtns()[0].click(); await tick(100);
eq('debt delete asks first and warns it cannot be brought back', !!ask() && /tidak bisa dikembalikan/.test(ask().textContent), true);
document.querySelector('[data-testid="del-cancel"]').click(); await tick(150);
eq('Batal: debt kept, no deleted toast', [FAKE.DB.tables.finance_debts.length, /Hutang dihapus/.test((document.querySelector('[data-testid="tx-toast"]') || {}).textContent || '')], [1, false]);
trashBtns()[0].click(); await tick(100);
document.querySelector('[data-testid="del-confirm"]').click(); await tick(300);
eq('Hapus: debt removed, toast says so', [FAKE.DB.tables.finance_debts.length, (document.querySelector('[data-testid="tx-toast"]') || {}).textContent], [0, 'Hutang dihapus.']);
m.root.unmount();
