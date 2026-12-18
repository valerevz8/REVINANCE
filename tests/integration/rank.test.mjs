// Revi rank page (Analisis → Rank): rank from logged days, nap covering missed days, badges, journey, rank-up popup once per new rank.
const U = FAKE.DB.uid;
const days = [];
for (let d = 1; d <= 14; d++) days.push(`2026-12-${String(d).padStart(2, '0')}`);
days.push('2026-12-17'); // 15 and 16 missed: two naps (earned at 7 and 14 days) cover them
const tx = (i, day) => ({ id: `t${i}`, user_id: U, date: day, type: 'expense', category: 'food', note: 'Kopi', amount: 20000, currency: 'IDR', account_id: 'bca', account_amount: 20000, balance_applied: true, created_at: `${day}T03:00:00Z` });
const seed = { finance_settings: [{ user_id: U, display_name: 'Vaza', language: 'id', currency: 'IDR' }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_transactions: days.map((d, i) => tx(i, d)) };
try { localStorage.clear(); localStorage.setItem(`rv_install_prompted_${U}`, '1'); } catch (e) { /* ignore */ }
const q = (el, id) => el.querySelector(`[data-testid="${id}"]`);

let m = await mount(seed); await tick(200);
eq('no rank-up popup for a rank already earned on first load', !!q(m.el, 'rank-up'), false);
eq('first load records the rank', localStorage.getItem(`rv_rank_seen_${U}`), '1');
m.el.querySelector('[aria-label="Analisis"]').click(); await tick(300);
const tab = q(m.el, 'analytics-habit-tab');
eq('tab is called Rank', tab && tab.textContent, 'Rank');
tab.click(); await tick(200);
eq('rank from 15 logged days', [q(m.el, 'rank-name').textContent, q(m.el, 'rank-kicker').textContent, q(m.el, 'rank-days').textContent], ['Tracker II', 'RANK 2/7', '15 hari mencatat']);
eq('next tier, then next rank', [q(m.el, 'rank-tierline').textContent, q(m.el, 'rank-next').textContent], ['1 hari lagi ke Tracker III', '15/21']);
eq('skin for the rank', q(m.el, 'rank-skin').getAttribute('src'), '/revi/rank-2.webp');
eq('naps kept the streak through the 2 missed days', [q(m.el, 'habit-streak').textContent, q(m.el, 'rank-nap').textContent.includes('0/ 2') || q(m.el, 'rank-nap').textContent.replace(/\s/g, '').endsWith('0/2')], ['15 hari', true]);
eq('missed days marked as nap in the calendar', [q(m.el, 'habit-day-2026-12-15').className.includes('fc-habit-nap'), q(m.el, 'habit-day-2026-12-16').className.includes('fc-habit-nap'), q(m.el, 'habit-day-2026-12-14').className.includes('fc-habit-nap')], [true, true, false]);
q(m.el, 'rank-nap').click(); await tick(50);
eq('nap explained on tap', /7 hari mencatat berturut-turut/.test(q(m.el, 'rank-nap-info').textContent), true);
eq('badges earned', [...m.el.querySelectorAll('.fc-rank-badge.got')].map((b) => b.dataset.testid), ['badge-first', 'badge-week', 'badge-nap']);
q(m.el, 'badge-early').click(); await tick(50);
eq('locked badge shows progress', /0\/10/.test(q(m.el, 'badge-info').textContent), true);
eq('journey: 1 done, current, 5 locked', [m.el.querySelectorAll('.fc-rank-step.done').length, m.el.querySelectorAll('.fc-rank-step.cur').length, m.el.querySelectorAll('.fc-rank-step.lock').length], [1, 1, 5]);
q(m.el, 'rank-share-open').click(); await tick(150);
eq('share sheet opens from the rank page', !!q(document, 'rank-share-sheet'), true);
m.root.unmount();

// --- a new rank since the last visit: popup once
localStorage.setItem(`rv_rank_seen_${U}`, '0');
m = await mount(seed); await tick(250);
eq('rank-up popup', q(m.el, 'rank-up-title') && q(m.el, 'rank-up-title').textContent, 'Revi sekarang Tracker II');
eq('seen rank updated', localStorage.getItem(`rv_rank_seen_${U}`), '1');
q(m.el, 'rank-up-share').click(); await tick(150);
eq('share from the popup opens the rank card', [!!q(m.el, 'rank-up'), !!q(document, 'rank-share-sheet')], [false, true]);
m.root.unmount();
m = await mount(seed); await tick(250);
eq('not shown again', !!q(m.el, 'rank-up'), false);
m.root.unmount();
