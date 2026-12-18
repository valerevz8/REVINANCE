// "Catat dari notifikasi": captures waiting on Home, delete, process through the normal notification scan, setup key in Settings.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'Vaza', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: [],
  finance_captures: [
    { id: 'c1', user_id: U, created_at: '2026-12-17T05:00:00Z', text: 'myBCA Transaksi Rp 45.000 di GOJEK berhasil', amount: 45000, source: 'shortcut' },
    { id: 'c3', user_id: U, created_at: '2026-12-17T05:30:00Z', text: 'BCA mobile Yesterday, 7.55 PM Pengeluaran sebesar IDR 24,000.00 di kategori Makanan. BCA mobile Thu 9.54 PM Pengeluaran sebesar IDR 16,000.00 di kategori Transfer Rekening.', amount: 24000, source: 'shortcut' },
    { id: 'c2', user_id: U, created_at: '2026-12-17T06:00:00Z', text: 'Spotify sedang diputar', amount: null, source: 'shortcut' }] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const q = (el, id) => el.querySelector(`[data-testid="${id}"]`);
let sent = null;
FAKE.DB.invoke = async (fn, opts) => { sent = { fn, body: opts.body }; return { data: { type: 'expense', amount: 45000, currency: 'IDR', category: 'transport', note: 'GOJEK', date: '2026-12-17', source: 'BCA', sourceKey: 'bca' }, error: null }; };

const m = await mount(seed, null, { subInfo: { status: 'active' } }); await tick(300);
eq('home card counts transactions, not screenshots', q(m.el, 'capture-card') && q(m.el, 'capture-card').textContent.includes('Revi menangkap 4 transaksi'), true);
q(m.el, 'capture-card').click(); await tick(100);
const items = () => [...m.el.querySelectorAll('[data-testid="capture-item"]')];
eq('inbox: stack shows count + total, single shows amount, none shows "not read"', items().map((x) => x.querySelector('.fc-cap-item-top b').textContent), ['Rp45.000', '2 transaksi · total Rp40.000', 'Nominal belum terbaca']);
items()[2].querySelector('[data-testid="capture-remove"]').click(); await tick(100);
items()[1].querySelector('[data-testid="capture-remove"]').click(); await tick(100);
eq('delete removes it everywhere', [items().length, FAKE.DB.tables.finance_captures.map((x) => x.id)], [1, ['c1']]);
items()[0].querySelector('[data-testid="capture-process"]').click(); await tick(400);
eq('process = normal scan on the text, dated the capture day', [sent && sent.fn, sent && sent.body.text, sent && sent.body.today], ['parse-transaction', 'myBCA Transaksi Rp 45.000 di GOJEK berhasil', '2026-12-17']);
eq('read capture leaves the list', [FAKE.DB.tables.finance_captures.length, !!q(m.el, 'capture-card')], [0, false]);
const amt = m.el.querySelector('.fc-modal input[inputmode="decimal"], .fc-modal input[inputmode="numeric"]');
eq('confirm form opens prefilled', !!amt && /45/.test(amt.value), true);
m.root.unmount();
FAKE.DB.invoke = null;


// --- Free: Revi Snap is Pro (the AI read costs a credit)
const free = await mount({ ...seed, finance_captures: [{ id: 'c9', user_id: U, created_at: '2026-12-17T05:00:00Z', text: 'Rp 5.000', amount: 5000, source: 'shortcut' }] }, null, { subInfo: { status: 'trial', trial_ends_at: '2027-01-30T00:00:00Z' } }); await tick(300);
q(free.el, 'capture-card').click(); await tick(100);
free.el.querySelector('[data-testid="capture-process"]').click(); await tick(150);
eq('free: Proses opens the Pro popup, nothing is read', [!!document.querySelector('[data-testid="pro-lock-modal-Capture"]'), FAKE.DB.tables.finance_captures.length], [true, 1]);
free.root.unmount();
