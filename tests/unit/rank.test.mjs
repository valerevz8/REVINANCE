// Revi rank (src/lib/rank.js): rank + tier from total logged days, streak with "Revi tidur siang" naps, badges.
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
const { rankFor, computeRank, tierStarts, RANKS, dayNum, isoOf } = await import(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'lib', 'rank.js'));

// --- rank + tier
eq('0 days = Rookie I', [rankFor(0).label, rankFor(0).toNext], ['Rookie I', 7]);
eq('rank boundaries', [6, 7, 20, 21, 45, 46, 90, 91, 180, 181, 364, 365].map((n) => rankFor(n).rank.name),
  ['Rookie', 'Tracker', 'Tracker', 'Saver', 'Saver', 'Planner', 'Planner', 'Strategist', 'Strategist', 'Tycoon', 'Tycoon', 'Legend']);
eq('tiers split each rank in three', tierStarts(2), [21, 29, 37]);
eq('Saver tiers', [21, 28, 29, 36, 37, 45].map((n) => rankFor(n).label), ['Saver I', 'Saver I', 'Saver II', 'Saver II', 'Saver III', 'Saver III']);
eq('23 days: Saver I, 22 to Planner', [rankFor(23).label, rankFor(23).toNext, rankFor(23).toNextTier], ['Saver I', 23, 6]);
eq('Legend tiers at 1y, 1.5y, 2y', [365, 547, 548, 730, 2000].map((n) => rankFor(n).label), ['Legend I', 'Legend I', 'Legend II', 'Legend III', 'Legend III']);
eq('Legend III is the top', [rankFor(730).max, rankFor(729).max, rankFor(2000).progress], [true, false, 1]);
eq('names are the same in every language (English)', RANKS.map((r) => r.name), ['Rookie', 'Tracker', 'Saver', 'Planner', 'Strategist', 'Tycoon', 'Legend']);

// --- streak + naps
const T = '2026-12-31';
const ev = (...offs) => offs.map((o) => ({ day: isoOf(dayNum(T) - o), hour: 12 }));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
let r = computeRank(ev(0, 1, 2), T);
eq('3 days in a row incl. today', [r.current, r.best, r.loggedToday, r.loggedDays], [3, 3, true, 3]);
r = computeRank(ev(1, 2), T);
eq('today not logged yet keeps the streak', [r.current, r.loggedToday], [2, false]);
r = computeRank(ev(2, 3, 4), T);
eq('missed yesterday, no nap = streak 0', [r.current, r.naps], [0, 0]);
r = computeRank(ev(...range(2, 8)), T); // 7 in a row, then yesterday missed
eq('7 in a row earns a nap that covers yesterday', [r.current, r.naps, r.napDays, r.napsUsed], [7, 0, [isoOf(dayNum(T) - 1)], 1]);
r = computeRank(ev(0, ...range(2, 8)), T);
eq('nap day bridges into today', [r.current, r.naps, r.best], [8, 0, 8]);
r = computeRank(ev(0, ...range(4, 17)), T); // 14 in a row = 2 naps, then 3 days missed
eq('gap longer than naps restarts the streak, naps kept', [r.current, r.naps, r.napDays], [1, 2, []]);
r = computeRank(ev(0, ...range(3, 16)), T); // 14 in a row, 2 missed, today
eq('2 naps cover a 2-day gap', [r.current, r.naps, r.napDays.length], [15, 0, 2]);
r = computeRank(ev(...range(0, 29)), T);
eq('naps cap at 2', [r.current, r.naps, r.nextNapIn], [30, 2, null]);
eq('nap days do not count toward the rank', computeRank(ev(0, ...range(2, 8)), T).loggedDays, 8);
eq('future entries are ignored', computeRank([{ day: '2027-01-05', hour: 1 }], T).loggedDays, 0);
eq('several entries on a day = one logged day', computeRank([{ day: T, hour: 1 }, { day: T, hour: 2 }], T).loggedDays, 1);

// --- badges
const got = (x) => x.badges.filter((b) => b.got).map((b) => b.key);
eq('no entries, no badges', got(computeRank([], T)), []);
eq('first + week + month from a 30 day run', got(computeRank(ev(...range(0, 29)), T)), ['first', 'week', 'month']);
eq('nap badge once a nap was used', got(computeRank(ev(0, ...range(2, 8)), T)), ['first', 'week', 'nap']);
const early = range(0, 9).map((o) => ({ day: isoOf(dayNum(T) - o * 3), hour: 7 }));
eq('early bird: 10 days logged before 09:00', [got(computeRank(early, T)).includes('early'), computeRank(early.slice(1), T).badges.find((b) => b.key === 'early').have], [true, 9]);
const many = Array.from({ length: 100 }, () => ({ day: T, hour: 22 }));
eq('century: 100 entries; night owl needs 10 days', [got(computeRank(many, T)).includes('century'), got(computeRank(many, T)).includes('night')], [true, false]);
