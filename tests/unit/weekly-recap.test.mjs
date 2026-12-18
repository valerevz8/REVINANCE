// Weekly recap maths (src/lib/recap.js): which week, when the Home card shows, totals, honest comparison, tips.
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = join(mkdtempSync(join(tmpdir(), 'rv-rc-')), 'rc.mjs');
await build({ entryPoints: [join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'lib', 'recap.js')], outfile: out, bundle: true, format: 'esm', logLevel: 'error' });
const { computeWeeklyRecap, recapEndFor, recapCardWindow } = await import(out);

eq('Sunday recap ends that Sunday', recapEndFor('2026-12-20'), '2026-12-20');
eq('Monday recap = the Sunday before', recapEndFor('2026-12-21'), '2026-12-20');
eq('Saturday recap = last Sunday', recapEndFor('2026-12-26'), '2026-12-20');
eq('card: Sunday 14:00 no', recapCardWindow('2026-12-20', 14), false);
eq('card: Sunday 15:00 yes', recapCardWindow('2026-12-20', 15), true);
eq('card: Monday yes', recapCardWindow('2026-12-21', 9), true);
eq('card: Tuesday no', recapCardWindow('2026-12-22', 20), false);

const tx = (date, category, amount, type = 'expense') => ({ date, category, amount, type });
// history: 6 entries in November so the previous week counts as a real baseline
const hist = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'].map(d => tx(d, 'food', 10000));
const prevWeek = [tx('2026-12-08', 'food', 100000), tx('2026-12-10', 'transport', 100000)];           // 200k
const thisWeek = [tx('2026-12-14', 'food', 60000), tx('2026-12-14', 'food', 40000), tx('2026-12-16', 'transport', 50000), tx('2026-12-19', 'hangout', 30000), tx('2026-12-15', 'salary', 5000000, 'income')]; // 180k
const r = computeWeeklyRecap({ transactions: [...hist, ...prevWeek, ...thisWeek], endISO: '2026-12-20' });
eq('range', [r.from, r.to], ['2026-12-14', '2026-12-20']);
eq('spent excludes income', r.spent, 180000);
eq('income', r.income, 5000000);
eq('vs last week -10%', Math.round(r.pct), -10);
eq('no-spend days', r.noSpendDays, 4); // 15 (income only), 17, 18, 20
eq('top category food 100k = 56%', [r.topCat.key, r.topCat.amount, Math.round(r.topCat.share)], ['food', 100000, 56]);
eq('busiest day', r.busiest.date, '2026-12-14');
eq('7 day bars', r.days.length, 7);
eq('tip: no-spend days', r.tip && r.tip.id, 'nospend');

// no baseline: user started this week -> no percentage
const r2 = computeWeeklyRecap({ transactions: thisWeek, endISO: '2026-12-20' });
eq('no baseline -> no %', r2.pct, null);
// budget over beats everything
const r3 = computeWeeklyRecap({ transactions: [...hist, ...prevWeek, ...thisWeek], endISO: '2026-12-20', budgetRows: [{ key: 'food', limit: 300000, spent: 350000 }, { key: 'transport', limit: 100000, spent: 85000 }] });
eq('budget over', [r3.over, r3.near, r3.budgetsSet], [['food'], ['transport'], 2]);
eq('tip: over budget first', r3.tip.id, 'over');
// a category that jumped
const jump = [...hist, ...prevWeek, tx('2026-12-14', 'food', 250000), tx('2026-12-15', 'food', 10000), tx('2026-12-16', 'food', 10000), tx('2026-12-17', 'food', 10000), tx('2026-12-18', 'food', 10000), tx('2026-12-19', 'food', 10000), tx('2026-12-20', 'food', 10000)];
const r4 = computeWeeklyRecap({ transactions: jump, endISO: '2026-12-20' });
eq('tip: rising category', [r4.tip.id, r4.tip.cat, Math.round(r4.tip.pct)], ['rising', 'food', 210]);
// pace tip
const r5 = computeWeeklyRecap({ transactions: [tx('2026-12-14', 'food', 70000), ...['15', '16', '17', '18', '19', '20'].map(d => tx(`2026-12-${d}`, 'food', 70000))], endISO: '2026-12-20', monthSpentSoFar: 1400000, daysInMonth: 31, dayOfMonth: 20 });
eq('tip: pace projection', [r5.tip.id, r5.tip.perDay, r5.tip.monthEst], ['pace', 70000, 1400000 + 70000 * 11]);
// empty week
const r6 = computeWeeklyRecap({ transactions: hist, endISO: '2026-12-20' });
eq('empty week', [r6.txCount, r6.spent, r6.tip], [0, 0, null]);
