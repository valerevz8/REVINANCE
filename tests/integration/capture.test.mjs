// "Catat dari notifikasi": captures waiting on Home, delete, process through the normal notification scan, setup key in Settings.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'Vaza', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: [],
  finance_captures: [
    { id: 'c1', user_id: U, created_at: '2026-12-17T05:00:00Z', text: 'myBCA Transaksi Rp 45.000 di GOJEK berhasil', amount: 45000, source: 'shortcut' },
    { id: 'c2', user_id: U, created_at: '2026-12-17T06:00:00Z', text: 'Spotify sedang diputar', amount: null, source: 'shortcut' }] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const q = (el, id) => el.querySelector(`[data-testid="${id}"]`);
let sent = null;
FAKE.DB.invoke = async (fn, opts) => { sent = { fn, body: opts.body }; return { data: { type: 'expense', amount: 45000, currency: 'IDR', category: 'transport', note: 'GOJEK', date: '2026-12-17', source: 'BCA', sourceKey: 'bca' }, error: null }; };

const m = await mount(seed); await tick(300);
eq('home card shows waiting captures', q(m.el, 'capture-card') && q(m.el, 'capture-card').textContent.includes('Revi menangkap 2 notifikasi'), true);
q(m.el, 'capture-card').click(); await tick(100);
const items = () => [...m.el.querySelectorAll('[data-testid="capture-item"]')];
eq('inbox lists both, amount or "not read"', items().map((x) => x.textContent.includes('45.000') || x.textContent.includes('belum terbaca')), [true, true]);
items()[1].querySelector('[data-testid="capture-remove"]').click(); await tick(100);
eq('delete removes it everywhere', [items().length, FAKE.DB.tables.finance_captures.map((x) => x.id)], [1, ['c1']]);
items()[0].querySelector('[data-testid="capture-process"]').click(); await tick(400);
eq('process = normal scan on the text, dated the capture day', [sent && sent.fn, sent && sent.body.text, sent && sent.body.today], ['parse-transaction', 'myBCA Transaksi Rp 45.000 di GOJEK berhasil', '2026-12-17']);
eq('read capture leaves the list', [FAKE.DB.tables.finance_captures.length, !!q(m.el, 'capture-card')], [0, false]);
const amt = m.el.querySelector('.fc-modal input[inputmode="decimal"], .fc-modal input[inputmode="numeric"]');
eq('confirm form opens prefilled', !!amt && /45/.test(amt.value), true);
m.root.unmount();
FAKE.DB.invoke = null;

