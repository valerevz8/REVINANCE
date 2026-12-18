// Pro moments for Free users: analytics teaser (real headline, numbers blurred), recap tip locked, trial-ending card with real usage.
const U = FAKE.DB.uid;
const tx = (id, date, category, amount) => ({ id, user_id: U, date, type: 'expense', category, amount, currency: 'IDR', account_id: 'bca', account_amount: amount, balance_applied: true, created_at: date + 'T03:00:00Z' });
const nov = []; for (let d = 1; d <= 20; d++) nov.push(tx(`n${d}`, `2026-11-${String(d).padStart(2, '0')}`, d % 2 ? 'food' : 'shopping', 150000));
const dec = []; for (let d = 1; d <= 17; d++) dec.push(tx(`d${d}`, `2026-12-${String(d).padStart(2, '0')}`, 'transport', 20000));
const seed = { finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 5000000, currency: 'IDR' }],
  finance_transactions: [...nov, ...dec],
  finance_ai_usage: [{ user_id: U, op_type: 'scan', status: 'success' }, { user_id: U, op_type: 'scan', status: 'success' }, { user_id: U, op_type: 'voice', status: 'success' }, { user_id: U, op_type: 'scan', status: 'failed' }] };
try { localStorage.clear(); } catch (e) { /* ignore */ }

// --- Free user: analytics teaser
const FREE = { status: 'trial' };
const m = await mount(seed, null, { subInfo: FREE }); await tick(150);
m.el.querySelector('[aria-label="Analisis"]').click(); await tick(400);
const teaser = m.el.querySelector('[data-testid="adv-teaser"]');
eq('Free sees a teaser, not a blank lock', !!teaser, true);
eq('teaser shows a real headline', teaser && teaser.textContent.length > 40, true);
eq('teaser numbers are blurred', !!(teaser && teaser.querySelector('.fc-recap-blur')), true);
// --- Free user: recap tip locked
window.history.replaceState({}, '', '/?recap=2026-12-13'); m.root.unmount();
const m2 = await mount(seed, null, { subInfo: FREE }); await tick(200);
eq('recap opens for Free', !!m2.el.querySelector('[data-testid="recap-sheet"]'), true);
eq('Free: tip locked, not shown', [!!m2.el.querySelector('[data-testid="recap-tip-locked"]'), !!m2.el.querySelector('[data-testid="recap-tip"]')], [true, false]);
m2.root.unmount();

// --- Trial Pro ending in 2 days: card with what they actually used
const TRIAL = { status: 'active', isActive: true, trialPro: true, proUntil: new Date(Date.now() + 2 * 86400000 - 3600000) };
const m3 = await mount(seed, null, { subInfo: TRIAL }); await tick(300);
const card = m3.el.querySelector('[data-testid="trial-end-card"]');
eq('trial-end card shown', !!card, true);
eq('says 2 days', card && /2 hari/.test(card.textContent), true);
eq('counts only successful scans (2) and voice (1)', card && [/2 struk discan/.test(card.textContent), /1 input suara/.test(card.textContent)], [true, true]);
card.querySelector('[data-testid="trial-end-later"]').click(); await tick(60);
eq('Nanti hides it for today', !!m3.el.querySelector('[data-testid="trial-end-card"]'), false);
m3.root.unmount();
// --- Trial with 10 days left: no card
localStorage.clear();
const m4 = await mount(seed, null, { subInfo: { ...TRIAL, proUntil: new Date(Date.now() + 10 * 86400000) } }); await tick(200);
eq('no card 10 days before', !!m4.el.querySelector('[data-testid="trial-end-card"]'), false);
m4.root.unmount();
