// Same transaction recorded twice: a single save asks first; a list of drafts unticks the copy and says why.
const U = FAKE.DB.uid;
const it = (o) => ({ type: 'expense', currency: 'IDR', category: 'food', note: 'Paket Geprek Hemat', date: '2026-12-18', dateRead: true, source: 'BCA', sourceKey: 'bca', ...o });
const cap = (id, items) => ({ id, user_id: U, created_at: '2026-12-18T06:00:00Z', text: 'x', amount: items[0].amount, source: 'shortcut', items: { items, count: items.length } });
const seed = { finance_settings: [{ user_id: U, display_name: 'Vaza', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: [{ id: 't1', user_id: U, date: '2026-12-18', type: 'expense', category: 'food', account_id: 'bca', amount: 28000, currency: 'IDR', note: 'Paket Geprek Hemat', tx_time: '12:42', created_at: '2026-12-18T05:43:00Z' }],
  finance_captures: [] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const q = (id) => document.querySelector(`[data-testid="${id}"]`);
const txs = () => FAKE.DB.tables.finance_transactions;
const saveBtn = () => [...document.querySelectorAll('.fc-modal button')].find((b) => b.textContent.trim() === 'Simpan');
async function openCapture(m) { q('capture-card').click(); await tick(100); document.querySelector('[data-testid="capture-process"]').click(); await tick(400); }

// 1) Revi Snap reads the same notification again (amount, date, time, name equal): asked, "Jangan simpan" keeps one copy
{
  const m = await mount({ ...seed, finance_captures: [cap('c1', [it({ amount: 28000, time: '12:42' })])] }, null, { subInfo: { status: 'active' } }); await tick(300);
  await openCapture(m);
  saveBtn().click(); await tick(200);
  const ask = q('dup-ask');
  eq('same transaction: asked before saving', !!ask && /jam/.test(ask.textContent) && /Paket Geprek Hemat/.test(ask.textContent) && /12:42/.test(ask.textContent), true);
  q('dup-skip').click(); await tick(200);
  eq('"Jangan simpan": nothing new saved, balance untouched', [txs().length, FAKE.DB.tables.finance_accounts[0].balance, !!q('dup-ask')], [1, 1000000, false]);
  m.root.unmount();
}
// 2) "Tetap simpan" saves it, with the time it was read at
{
  const m = await mount({ ...seed, finance_captures: [cap('c2', [it({ amount: 28000, time: '12:42' })])] }, null, { subInfo: { status: 'active' } }); await tick(300);
  await openCapture(m);
  saveBtn().click(); await tick(200);
  q('dup-keep').click(); await tick(300);
  eq('"Tetap simpan": saved, time kept', [txs().length, txs()[1] && txs()[1].tx_time], [2, '12:42']);
  m.root.unmount();
}
// 3) same food, same price, same day but another time: a second real purchase, no question
{
  const m = await mount({ ...seed, finance_captures: [cap('c3', [it({ amount: 28000, time: '19:05' })])] }, null, { subInfo: { status: 'active' } }); await tick(300);
  await openCapture(m);
  saveBtn().click(); await tick(300);
  eq('different time: saved straight away', [!!q('dup-ask'), txs().length], [false, 2]);
  m.root.unmount();
}
// 4) only amount + date alike (another merchant, no time): not a duplicate
{
  const m = await mount({ ...seed, finance_captures: [cap('c4', [it({ amount: 28000, note: 'Gojek', category: 'transport' })])] }, null, { subInfo: { status: 'active' } }); await tick(300);
  await openCapture(m);
  saveBtn().click(); await tick(300);
  eq('2 factors alike: saved without asking', [!!q('dup-ask'), txs().length], [false, 2]);
  m.root.unmount();
}
// 5) several at once: the one already recorded starts unticked and says why; the new one stays ticked
{
  const m = await mount({ ...seed, finance_captures: [cap('c5', [it({ amount: 28000, time: '12:42' }), it({ amount: 16000, note: 'Es Teh', time: '12:50' })])] }, null, { subInfo: { status: 'active' } }); await tick(300);
  await openCapture(m);
  const rows = [...document.querySelectorAll('.fc-draft-row')];
  const ticked = rows.map((r) => !!r.querySelector('.fc-draft-check-active'));
  const badge = rows[0] && rows[0].querySelector('[data-testid="draft-dup"]');
  eq('draft list: copy unticked with the reason, new one ticked', [rows.length, ticked, !!badge && /sudah pernah dicatat/i.test(badge.textContent) && /jam/.test(badge.textContent), !rows[1].querySelector('[data-testid="draft-dup"]')], [2, [false, true], true, true]);
  m.root.unmount();
}
// 6) Revi Snap: the very same screenshot sent twice (the server returns its fingerprint) — the AI may name it differently
{
  const H = 'a'.repeat(64);
  const sd = { ...seed, finance_transactions: [...seed.finance_transactions, { id: 't9', user_id: U, date: '2026-12-18', type: 'expense', category: 'shopping', account_id: 'bca', amount: 55000, currency: 'IDR', note: 'Shopee', img_hash: H }] };
  const c = cap('c6', [it({ amount: 55000, note: 'Pesanan Shopee', category: 'shopping' })]); c.items.imgHash = H;
  const m = await mount({ ...sd, finance_captures: [c] }, null, { subInfo: { status: 'active' } }); await tick(300);
  await openCapture(m);
  saveBtn().click(); await tick(200);
  eq('same screenshot: asked (amount, date, photo)', !!q('dup-ask') && /foto/.test(q('dup-ask').textContent), true);
  q('dup-keep').click(); await tick(300);
  eq('kept copy carries the photo fingerprint', txs().find((x) => x.note === 'Pesanan Shopee')?.img_hash, H);
  m.root.unmount();
}
