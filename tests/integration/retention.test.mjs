// Retention features end to end: "Samakan saldo", one-tap logging with Undo, the split bill public page.
const U = FAKE.DB.uid;
const tx = (id, date, note, amount) => ({ id, user_id: U, date, type: 'expense', category: 'food', note, amount, currency: 'IDR', account_id: 'bca', account_amount: amount, balance_applied: true, created_at: date + 'T03:00:00Z' });
const seed = { finance_settings: [{ user_id: U, display_name: 'Vaza', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: [tx('k1', '2026-12-12', 'Kopi', 25000), tx('k2', '2026-12-14', 'Kopi', 25000), tx('k3', '2026-12-15', 'Kopi', 25000), tx('k4', '2026-12-17', 'Kopi', 25000)] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const m = await mount(seed); await tick(150);
const bal = () => Number(FAKE.DB.tables.finance_accounts[0].balance);
const q = (id) => document.querySelector(`[data-testid="${id}"]`);
const typeInto = (el, v) => { const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new window.Event('input', { bubbles: true })); };

// --- Samakan saldo: real balance lower -> one expense for the difference
m.rv().openReconcile(m.rv().accounts[0]); await tick(100);
eq('reconcile shows the app balance', q('recon-inapp').textContent.replace(/\s/g, ''), 'Rp1.000.000');
typeInto(q('recon-modal').querySelector('input'), '880.000'); await tick(50);
eq('difference explained before saving', /Rp120\.000.*pengeluaran/.test(q('recon-diff').textContent), true);
q('recon-modal').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await tick(250);
const diffTx = FAKE.DB.tables.finance_transactions.find(x => x.note === 'Selisih saldo (tidak tercatat)');
eq('one expense recorded', diffTx && [diffTx.type, Number(diffTx.amount), diffTx.category], ['expense', 120000, 'other_expense']);
eq('balance now equals the real one', bal(), 880000);
eq('modal closed', !!q('recon-modal'), false);
// higher -> income
m.rv().openReconcile(m.rv().accounts[0]); await tick(100);
typeInto(q('recon-modal').querySelector('input'), '900.000'); await tick(50);
q('recon-modal').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await tick(250);
eq('higher real balance -> income', [bal(), FAKE.DB.tables.finance_transactions.filter(x => x.note === 'Selisih saldo (tidak tercatat)').map(x => x.type).sort()], [900000, ['expense', 'income']]);
// same -> nothing
const before = FAKE.DB.tables.finance_transactions.length;
m.rv().openReconcile(m.rv().accounts[0]); await tick(100);
typeInto(q('recon-modal').querySelector('input'), '900.000'); await tick(50);
eq('same balance says so', /sudah sama/i.test(q('recon-diff').textContent), true);
q('recon-modal').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await tick(150);
eq('nothing recorded when equal', FAKE.DB.tables.finance_transactions.length, before);

// --- one tap: Kopi on 4 days this week -> chip; tap = saved today; Undo removes it and gives the money back
m.rv().openFab(); await tick(100);
const chips = [...document.querySelectorAll('[data-testid="quick-chip"]')];
eq('chip for the repeat transaction', chips.map(c => c.textContent), ['Kopi25rb']);
chips[0].click(); await tick(250);
const today = FAKE.DB.tables.finance_transactions.filter(x => x.note === 'Kopi' && x.date === '2026-12-18');
eq('saved for today, same account/category/amount', today.map(x => [x.account_id, x.category, Number(x.amount)]), [['bca', 'food', 25000]]);
eq('balance down 25k', bal(), 875000);
eq('toast offers Undo', !!q('toast-action'), true);
q('toast-action').click(); await tick(300);
eq('undo removes it', FAKE.DB.tables.finance_transactions.filter(x => x.note === 'Kopi' && x.date === '2026-12-18').length, 0);
eq('undo restores the balance', bal(), 900000);
m.root.unmount();

// --- split bill public page: no login, highlights the recipient
const { encodeSplit } = await import('../../src/lib/splitlink.js');
const code = encodeSplit({ lang: 'id', by: 'Vaza', date: '2026-12-18', currency: 'IDR', total: 150000, subtotal: 125000, merchant: 'WARUNG', people: [{ name: 'Vaza', amount: 50000, subtotal: 41667 }, { name: 'Budi', amount: 100000, subtotal: 83333 }], items: [{ name: 'Nasi goreng', price: 35000, who: [0] }, { name: 'Steak', price: 80000, who: [1] }, { name: 'Es teh', price: 10000, who: [0, 1] }] });
const app = await import('../.build/app.mjs');
window.history.replaceState({}, '', `/#split=${code}&to=Budi`);
const el = document.createElement('div'); document.body.appendChild(el);
const root = app.__createRoot(el); root.render(app.__React.createElement(app.__App)); await tick(100);
eq('public split page renders without login', !!el.querySelector('[data-testid="split-page"]'), true);
eq('recipient share shown', el.querySelector('[data-testid="split-me"]').textContent.replace(/\s/g, '').includes('Rp100.000'), true);
eq('their items with price, shared item shows the division', /Steak.*Rp80\.000.*Es teh.*Rp10\.000 ÷ 2.*Rp5\.000/.test(el.querySelector('[data-testid="split-me"]').textContent), true);
eq('receipt totals and multiplier shown', /Subtotal bon.*Rp125\.000.*Total bon.*Rp150\.000.*Pengali.*×1,200/.test(el.querySelector('[data-testid="split-paper"]').textContent), true);
eq('total', el.querySelector('[data-testid="split-total"]').textContent.replace(/\s/g, ''), 'Rp150.000');
root.unmount();
window.history.replaceState({}, '', '/#split=broken!!');
const el2 = document.createElement('div'); document.body.appendChild(el2);
const root2 = app.__createRoot(el2); root2.render(app.__React.createElement(app.__App)); await tick(80);
eq('broken link: not the split page (pattern mismatch) and no crash', !!el2.querySelector('[data-testid="split-page"]'), false);
root2.unmount();
window.history.replaceState({}, '', '/#split=AAAA');
const el3 = document.createElement('div'); document.body.appendChild(el3);
const root3 = app.__createRoot(el3); root3.render(app.__React.createElement(app.__App)); await tick(80);
eq('undecodable link: friendly message', !!el3.querySelector('[data-testid="split-invalid"]'), true);
root3.unmount();
window.history.replaceState({}, '', '/');

// --- short split link (/s/<id>?to=Budi): the stored code opens the same page; unknown id -> friendly message; device theme, no toggle
const { readShortSplit, shortSplitUrl } = await import('../../src/lib/splitlink.js');
eq('short link shape', [shortSplitUrl('https://app.revinance.app', 'Ab3dE9xQ', 'Budi'), readShortSplit('/s/Ab3dE9xQ', '?to=Budi'), readShortSplit('/s/short', '')], ['https://app.revinance.app/s/Ab3dE9xQ?to=Budi', { id: 'Ab3dE9xQ', to: 'Budi' }, null]);
FAKE.DB.tables.split_links = [{ id: 'Ab3dE9xQ', code }];
window.history.replaceState({}, '', '/s/Ab3dE9xQ?to=Budi');
const el4 = document.createElement('div'); document.body.appendChild(el4);
const root4 = app.__createRoot(el4); root4.render(app.__React.createElement(app.__App)); await tick(150);
eq('short link opens the split page for the recipient', [!!el4.querySelector('[data-testid="split-page"]'), !!el4.querySelector('[data-testid="split-me"]'), !!el4.querySelector('[data-testid="paper-toggle"]')], [true, true, false]);
const addA = el4.querySelector('[data-testid="split-add-mine"]');
eq('not signed in (no Revinance yet): "Coba Revinance" carries the share into sign-up', (() => { const a = el4.querySelector('[data-testid="split-try"]'); return [a && a.textContent, a && a.getAttribute('href'), /bagianmu Rp[\d.]+ langsung tercatat/.test(el4.querySelector('.fc-splitv-cta').textContent)]; })(), ['Coba Revinance', '/?split_add=Ab3dE9xQ&to=Budi', true]);
eq('recipient gets "Sudah punya Revinance? Catat bagianmu" linking to their share', [addA && addA.textContent, addA && addA.getAttribute('href')], ['Sudah punya Revinance? Catat bagianmu', '/?split_add=Ab3dE9xQ&to=Budi']);
root4.unmount();
window.history.replaceState({}, '', '/s/Zz9zZz9z');
const el5 = document.createElement('div'); document.body.appendChild(el5);
const root5 = app.__createRoot(el5); root5.render(app.__React.createElement(app.__App)); await tick(150);
eq('unknown short id: friendly message', !!el5.querySelector('[data-testid="split-invalid"]'), true);
root5.unmount();
window.history.replaceState({}, '', '/');
