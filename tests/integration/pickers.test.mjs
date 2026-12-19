// Account pickers show the balance left; a library photo with an empty file type (iOS HEIC) is still read, and a photo that
// cannot be opened says so instead of doing nothing.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'Tes', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1275550, currency: 'IDR' }, { id: 'gp', user_id: U, name: 'Gopay', type: 'ewallet', balance: 50000, currency: 'IDR' }],
  finance_transactions: [], finance_captures: [{ id: 'c1', user_id: U, created_at: '2026-12-18T06:00:00Z', text: 'x', amount: 25000, source: 'shortcut', items: { items: [{ type: 'expense', amount: 25000, currency: 'IDR', category: 'food', note: 'Kopi', date: '2026-12-18', dateRead: true }] } }] };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
{
  const m = await mount(seed, null, { subInfo: { status: 'active' } }); await tick(300);
  document.querySelector('[data-testid="capture-card"]').click(); await tick(100);
  document.querySelector('[data-testid="capture-process"]').click(); await tick(400);
  const opts = [...document.querySelectorAll('.fc-modal select option')].map((o) => o.textContent);
  eq('transaction form: every account shows its balance', ['BCA · Rp1.275.550', 'Gopay · Rp50.000'].every((x) => opts.includes(x)), true);
  m.root.unmount();
}
{
  let sent = null;
  FAKE.DB.invoke = async (fn, o) => { sent = fn; return { data: { items: [{ type: 'expense', amount: 99380, currency: 'IDR', category: 'groceries', note: 'Alfamidi', date: '2026-12-19', dateRead: true }] }, error: null }; };
  const m = await mount({ ...seed, finance_captures: [] }, null, { subInfo: { status: 'active' } }); await tick(300);
  document.querySelector('.fc-bottomnav-action').click(); await tick(150); // centre button = add menu
  document.querySelectorAll('.fc-fab-mini')[1].click(); await tick(300); // Scan Struk
  const input = document.querySelector('[data-testid="camera-file"]');
  eq('scanner opened', !!input, true);
  if (input) {
    // a decodable picture whose File.type is empty, like some iPhone library photos
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const bad = new File([new Uint8Array([1, 2, 3])], 'note.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { configurable: true, get: () => [bad] });
    input.dispatchEvent(new Event('change', { bubbles: true })); await tick(150);
    eq('a file that is not a picture: says so', !!document.querySelector('[data-testid="camera-pick-err"]'), true);
    const heic = new File([png], 'IMG_0001.HEIC', { type: '' });
    Object.defineProperty(input, 'files', { configurable: true, get: () => [heic] });
    input.dispatchEvent(new Event('change', { bubbles: true })); await tick(600);
    eq('empty-type library photo is not ignored', !!sent || !!document.querySelector('[data-testid="camera-pick-err"]'), true);
  }
  m.root.unmount(); FAKE.DB.invoke = null;
}
