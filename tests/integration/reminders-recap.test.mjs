// Pengingat: the weekly recap is on by default, its time is the user's choice, and both are saved with the other reminder prefs.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000, currency: 'IDR' }],
  finance_notification_prefs: [{ user_id: U, bills_enabled: true, piutang_enabled: false, offsets: ['H-1'], notify_time: '08:00:00', habit_enabled: false, habit_time: '20:00:00', tz: 'Asia/Jakarta', lang: 'id' }] };
const m = await mount(seed); await tick(100);
m.rv().openReminders(); await tick(200);
const q = (id) => document.querySelector(`[data-testid="${id}"]`);
eq('recap on by default (old row without the column)', q('recap-toggle').getAttribute('aria-pressed'), 'true');
eq('default time 19:00', q('recap-time-val').textContent, '19:00');
const inp = q('recap-time');
const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
setter.call(inp, '21:30'); inp.dispatchEvent(new window.Event('input', { bubbles: true })); await tick(50);
eq('picked time shown', q('recap-time-val').textContent, '21:30');
[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Simpan').click(); await tick(200);
const row = FAKE.DB.tables.finance_notification_prefs[0];
eq('saved', [row.weekly_recap, row.recap_time], [true, '21:30:00']);
m.rv().openReminders(); await tick(200);
q('recap-toggle').click(); await tick(50);
eq('time row hidden when off', !!q('recap-time'), false);
[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Simpan').click(); await tick(200);
eq('off saved', FAKE.DB.tables.finance_notification_prefs[0].weekly_recap, false);
