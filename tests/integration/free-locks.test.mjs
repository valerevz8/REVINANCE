// Free: tapping a Pro feature always opens its lock sheet (title, why, Upgrade). It never just snaps back.
const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }] };
try { localStorage.clear(); } catch (e) { /* ignore */ }
const FREE = { status: 'trial' };
const m = await mount(seed, null, { subInfo: FREE }); await tick(150);
const travelBtn = [...m.el.querySelectorAll('.fc-segmented-btn')].find(b => /Perjalanan/.test(b.textContent));
travelBtn.click(); await tick(100);
eq('Home "Perjalanan" on Free -> Travel lock sheet', !!document.querySelector('[data-testid="pro-lock-modal-Travel"]'), true);
eq('sheet has an Upgrade button', /Upgrade ke Pro/.test(document.querySelector('[data-testid="pro-lock-modal-Travel"]').textContent), true);
eq('mode stays Harian', [...m.el.querySelectorAll('.fc-segmented-btn.fc-segmented-active')].some(b => /Harian/.test(b.textContent)), true);
eq('nothing stored as travel', localStorage.getItem('rv_home_mode') === 'travel', false);
document.querySelector('[data-testid="pro-lock-modal-Travel"] .fc-btn-ghost').click(); await tick(60);
eq('"Nanti saja" closes it', !!document.querySelector('[data-testid="pro-lock-modal-Travel"]'), false);
// a locked currency picked anywhere -> currency lock sheet, value unchanged
window.dispatchEvent(new window.CustomEvent('rv-pro-lock', { detail: { kind: 'Ccy' } })); await tick(60);
eq('currency lock sheet', /mata uang penuh khusus Pro/i.test((document.querySelector('[data-testid="pro-lock-modal-Ccy"]') || {}).textContent || ''), true);
document.querySelector('[data-testid="pro-lock-modal-Ccy"] .fc-btn-ghost').click(); await tick(60);
// Review -> Portfolio on Free: popup, stays on Overview (no lock page)
m.el.querySelector('[aria-label="Review"]').click(); await tick(200);
const pfBtn = [...m.el.querySelectorAll('.fc-segmented-btn')].find(b => /^Portfolio/.test(b.textContent.trim()));
pfBtn.click(); await tick(100);
eq('Portfolio tab -> popup', !!document.querySelector('[data-testid="pro-lock-modal-Portfolio"]'), true);
eq('only the popup shows the Portfolio lock', document.querySelectorAll('[data-testid="pro-lock-Portfolio"]').length, 1);
eq('stays on Overview', [...m.el.querySelectorAll('.fc-segmented-btn.fc-segmented-active')].some(b => /Overview/.test(b.textContent)), true);
document.querySelector('[data-testid="pro-lock-modal-Portfolio"] .fc-btn-ghost').click(); await tick(60);
// Analisis -> Laporan: Download PDF button opens the popup, no inline lock card
m.el.querySelector('[aria-label="Analisis"]').click(); await tick(300);
[...m.el.querySelectorAll('.fc-segmented-btn')].find(b => /Laporan/.test(b.textContent)).click(); await tick(300);
eq('no inline PDF lock card', !!m.el.querySelector('[data-testid="pro-lock-Pdf"]'), false);
m.el.querySelector('[data-testid="pdf-download"]').click(); await tick(100);
eq('Download PDF on Free -> popup', !!document.querySelector('[data-testid="pro-lock-modal-Pdf"]'), true);
m.root.unmount();
// Pro: the same tap just switches
const m2 = await mount(seed, null, { subInfo: { status: 'active' } }); await tick(150);
[...m2.el.querySelectorAll('.fc-segmented-btn')].find(b => /Perjalanan/.test(b.textContent)).click(); await tick(100);
eq('Pro: no lock, switches to travel', [!!document.querySelector('[data-testid^="pro-lock-modal"]'), localStorage.getItem('rv_home_mode')], [false, 'travel']);
m2.root.unmount(); localStorage.clear();
