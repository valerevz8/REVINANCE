// "Catat dari notifikasi": captures waiting on Home, delete, process through the normal notification scan, setup key in Settings.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'Vaza', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: [],
  finance_captures: [
    // read by the AI on arrival: a Shopee order page full of prices is ONE purchase
    { id: 'c1', user_id: U, created_at: '2026-12-17T05:00:00Z', text: 'Rincian Pesanan Paket Geprek Hemat Rp25.000 Rp32.500 Biaya Pengiriman Rp1.000 Biaya Tambahan Resto Rp2.000 Rp28.000 18 Des 2026 12:42 ShopeePay', amount: 28000, source: 'shortcut',
      items: { items: [{ type: 'expense', amount: 28000, currency: 'IDR', category: 'food', note: 'Paket Geprek Hemat', date: '2026-12-18', dateRead: true, source: 'ShopeePay', sourceKey: 'shopeepay' }], count: 1 } },
    { id: 'c3', user_id: U, created_at: '2026-12-17T05:30:00Z', text: 'BCA mobile ...', amount: 24000, source: 'shortcut',
      items: { items: [{ type: 'expense', amount: 24000, currency: 'IDR', category: 'food', note: '' }, { type: 'expense', amount: 16000, currency: 'IDR', category: 'other_expense', note: 'Transfer Rekening' }], count: 2 } },
    // not read yet (no credits / AI down when it arrived)
    { id: 'c2', user_id: U, created_at: '2026-12-17T06:00:00Z', text: 'myBCA Transaksi Rp 45.000 di GOJEK berhasil', amount: null, source: 'shortcut', items: null }] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const q = (el, id) => el.querySelector(`[data-testid="${id}"]`);
let sent = null;
FAKE.DB.invoke = async (fn, opts) => { if (fn !== 'parse-transaction') return { data: null, error: null }; sent = { fn, body: opts.body }; return { data: { type: 'expense', amount: 45000, currency: 'IDR', category: 'transport', note: 'GOJEK', date: '2026-12-17', source: 'BCA', sourceKey: 'bca' }, error: null }; };

const m = await mount(seed, null, { subInfo: { status: 'active' } }); await tick(300);
eq('home card counts the transactions the AI read (1 + 2) plus 1 unread', q(m.el, 'capture-card') && q(m.el, 'capture-card').textContent.includes('Revi menangkap 4 transaksi'), true);
q(m.el, 'capture-card').click(); await tick(100);
const items = () => [...m.el.querySelectorAll('[data-testid="capture-item"]')];
eq('inbox heads come from the AI read', items().map((x) => x.querySelector('.fc-cap-item-top b').textContent), ['Rp28.000', '2 transaksi · total Rp40.000', 'Belum dibaca Revi']);
eq('inbox shows what was read, not the raw screen', items().map((x) => x.querySelector('.fc-cap-item-text').textContent), ['Paket Geprek Hemat', 'Makanan Rp24.000 · Transfer Rekening Rp16.000', 'myBCA Transaksi Rp 45.000 di GOJEK berhasil']);
items()[1].querySelector('[data-testid="capture-remove"]').click(); await tick(100);
eq('delete asks first; cancel keeps it', [!!q(m.el, 'del-ask') || !!document.querySelector('[data-testid="del-ask"]'), (document.querySelector('[data-testid="del-cancel"]').click(), await tick(100), items().length)], [true, 3]);
items()[1].querySelector('[data-testid="capture-remove"]').click(); await tick(100);
document.querySelector('[data-testid="del-confirm"]').click(); await tick(150);
eq('delete removes it everywhere', [items().length, FAKE.DB.tables.finance_captures.map((x) => x.id)], [2, ['c1', 'c2']]);
// already read: confirm form opens straight from the stored answer, the AI is not called (no second credit)
items()[0].querySelector('[data-testid="capture-process"]').click(); await tick(400);
let amt = m.el.querySelector('.fc-modal input[inputmode="decimal"], .fc-modal input[inputmode="numeric"]');
eq('pre-read capture: no AI call, form prefilled 28.000', [sent, !!amt && /28/.test(amt.value), FAKE.DB.tables.finance_captures.map((x) => x.id)], [null, true, ['c2']]);
const cancel = [...m.el.querySelectorAll('.fc-modal button')].find((b) => /Batal/.test(b.textContent)); if (cancel) cancel.click(); await tick(150);
// not read yet: the normal notification scan runs, dated the capture day
q(m.el, 'capture-card').click(); await tick(100);
items()[0].querySelector('[data-testid="capture-process"]').click(); await tick(400);
eq('unread capture = normal scan on the text, dated the capture day', [sent && sent.fn, sent && sent.body.text, sent && sent.body.today], ['parse-transaction', 'myBCA Transaksi Rp 45.000 di GOJEK berhasil', '2026-12-17']);
eq('read capture leaves the list', [FAKE.DB.tables.finance_captures.length, !!q(m.el, 'capture-card')], [0, false]);
amt = m.el.querySelector('.fc-modal input[inputmode="decimal"], .fc-modal input[inputmode="numeric"]');
eq('confirm form opens prefilled', !!amt && /45/.test(amt.value), true);
m.root.unmount();
FAKE.DB.invoke = null;


// --- Free: Revi Snap is Pro (the AI read costs a credit)
const free = await mount({ ...seed, finance_captures: [{ id: 'c9', user_id: U, created_at: '2026-12-17T05:00:00Z', text: 'Rp 5.000', amount: 5000, source: 'shortcut' }] }, null, { subInfo: { status: 'trial', trial_ends_at: '2027-01-30T00:00:00Z' } }); await tick(300);
q(free.el, 'capture-card').click(); await tick(100);
free.el.querySelector('[data-testid="capture-process"]').click(); await tick(150);
eq('free: Proses opens the Pro popup, nothing is read', [!!document.querySelector('[data-testid="pro-lock-modal-Capture"]'), FAKE.DB.tables.finance_captures.length], [true, 1]);
free.root.unmount();

// --- Revi Snap push tapped: the app opens with ?snap=1 and shows the inbox right away (the param is then removed)
try { window.history.replaceState({}, '', '/?snap=1'); } catch (e) { /* ignore */ }
const pushed = await mount({ ...seed, finance_captures: [{ id: 'c8', user_id: U, created_at: '2026-12-17T05:00:00Z', text: 'x', amount: 28000, source: 'shortcut', items: { items: [{ type: 'expense', amount: 28000, currency: 'IDR', note: 'Paket Geprek Hemat' }] } }] }, null, { subInfo: { status: 'active' } }); await tick(400);
eq('push tap opens the Revi Snap inbox', [pushed.el.querySelectorAll('[data-testid="capture-item"]').length, window.location.search], [1, '']);
pushed.root.unmount();

// --- split bill share "Catat bagianmu": remembered link -> add form opens with the friend's share, no AI call, logged once
{
  const { encodeSplit } = await import('../../src/lib/splitlink.js');
  const code = encodeSplit({ lang: 'id', by: 'Vaza', date: '2026-12-18', currency: 'IDR', total: 747900, subtotal: 647500, merchant: 'TULUM JAKARTA', receiptDate: '2026-11-28', people: [{ name: 'Vaza', amount: 436034, subtotal: 377500 }, { name: 'Desi', amount: 311866, subtotal: 270000 }], items: [] });
  localStorage.setItem('rv_split_add', JSON.stringify({ id: 'Ab3dE9xQ', to: 'desi', at: Date.now() }));
  sent = null;
  const sm = await mount({ ...seed, finance_captures: [], split_links: [{ id: 'Ab3dE9xQ', code }] }, null, { subInfo: { status: 'trial', trial_ends_at: '2027-01-30T00:00:00Z' } }); await tick(500);
  const amt2 = sm.el.querySelector('.fc-modal input[inputmode="decimal"], .fc-modal input[inputmode="numeric"]');
  eq('split share opens the add form with my share, no AI read, key consumed', [!!amt2 && /311/.test(amt2.value), sent, localStorage.getItem('rv_split_add')], [true, null, null]);
  sm.root.unmount();
}

// --- Settings: profile is one row; the form opens in its own sheet
{
  const sm2 = await mount({ ...seed, finance_captures: [] }, null, { subInfo: { status: 'active' } }); await tick(300);
  sm2.el.querySelector('.fc-avatar-btn').click(); await tick(150);
  document.querySelector('.fc-account-row').click(); await tick(200);
  const row = document.querySelector('[data-testid="profile-row"]');
  eq('profile is a single row showing the name', !!row && /Vaza/.test(row.textContent) && !document.querySelector('[data-testid="bank-name-input"]'), true);
  if (row) { row.click(); await tick(100); }
  eq('tapping it opens the profile sheet with the fields', !!document.querySelector('[data-testid="profile-sheet"] [data-testid="bank-name-input"]'), true);
  sm2.root.unmount();
}

// --- inbox shows the TRANSACTION date read from the screen, not when the screenshot was sent
{
  const it = (o) => ({ type: 'expense', amount: 42000, currency: 'IDR', category: 'transport', note: 'The Tokyo Studio', ...o });
  const cs = [{ id: 'd1', user_id: U, created_at: '2026-12-19T16:03:00Z', text: 'x', amount: 42000, source: 'shortcut', items: { items: [it({ date: '2026-12-03', dateRead: true, time: '07:44' })] } },
    { id: 'd2', user_id: U, created_at: '2026-12-19T16:04:00Z', text: 'x', amount: 46228, source: 'shortcut', items: { items: [it({ amount: 46228, note: 'Shop', date: '2026-12-19', dateRead: false })] } },
    { id: 'd3', user_id: U, created_at: '2026-12-19T16:05:00Z', text: 'x', amount: 40000, source: 'shortcut', items: { items: [it({ amount: 40000, date: '2025-11-20', dateRead: true, time: '13:22' })] } }];
  const dm = await mount({ ...seed, finance_captures: cs }, null, { subInfo: { status: 'active' } }); await tick(300);
  q(dm.el, 'capture-card').click(); await tick(100);
  const w = [...document.querySelectorAll('[data-testid="capture-when"]')].map((x) => x.textContent);
  eq('inbox dates: read date + time, "no date" when none on screen, year when not this year', [/^3 Des · 07:44$/.test(w[0]), w[1], /2025/.test(w[2]) && /13:22/.test(w[2])], [true, 'tanggal tidak ada di layar', true]);
  // processing opens the form on the read date
  document.querySelector('[data-testid="capture-process"]').click(); await tick(400);
  const di = document.querySelector('.fc-modal input[type="date"]');
  eq('confirm form uses the date read from the screen', di && di.value, '2026-12-03');
  dm.root.unmount();
}

// --- a brand-new user from "Coba Revinance": the split share waits until the setup wizard is done (kept, not lost)
{
  const { encodeSplit } = await import('../../src/lib/splitlink.js');
  const code = encodeSplit({ lang: 'id', by: 'Vaza', date: '2026-12-18', currency: 'IDR', total: 99380, people: [{ name: 'Citra', amount: 31790, items: [] }, { name: 'Vaza', amount: 67590, items: [] }] });
  localStorage.setItem('rv_split_add', JSON.stringify({ id: 'Nw3dE9xQ', to: 'Citra', at: Date.now() }));
  const nm = await mount({ finance_settings: [{ user_id: U, language: 'id', currency: 'IDR' }], finance_accounts: [], finance_transactions: [], finance_captures: [], split_links: [{ id: 'Nw3dE9xQ', code }] }); await tick(400);
  eq('new user: no add form over the setup wizard, the share is kept for after it', [!!document.querySelector('.fc-modal input[inputmode="decimal"], .fc-modal input[inputmode="numeric"]'), !!localStorage.getItem('rv_split_add')], [false, true]);
  nm.root.unmount(); localStorage.removeItem('rv_split_add');
}
