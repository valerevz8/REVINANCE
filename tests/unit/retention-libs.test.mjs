// Pure logic behind the retention features: one-tap chips, the split bill link, the monthly rapor.
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
const lib = (f) => import(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'lib', f));
const { frequentTx, chipAmount } = await lib('quick.js');
const { encodeSplit, decodeSplit, readSplitHash, splitLinkFor } = await lib('splitlink.js');
const { computeRapor, raporMonthFor, raporCardWindow, daysIn } = await lib('rapor.js');

// --- frequentTx
const tx = (date, note, amount, extra = {}) => ({ type: 'expense', category: 'food', note, amount, currency: 'IDR', accountId: 'bca', date, ...extra });
// today 2026-12-18: the window is 12-12 .. 12-18
const hist = [tx('2026-12-12', 'Gojek kantor', 7500, { category: 'transport' }), tx('2026-12-15', 'gojek  KANTOR', 7500, { category: 'transport' }), tx('2026-12-16', 'Gojek kantor', 7500, { category: 'transport' }),
  tx('2026-12-17', 'Gojek kantor', 7500, { category: 'transport' }), tx('2026-12-18', 'Gojek kantor', 7500, { category: 'transport' }),
  tx('2026-12-13', 'MRT gym', 5000, { category: 'transport' }), tx('2026-12-15', 'MRT gym', 5000, { category: 'transport' }), tx('2026-12-17', 'MRT gym', 5000, { category: 'transport' }), tx('2026-12-18', 'MRT gym', 5000, { category: 'transport' }),
  tx('2026-12-14', 'Kopi', 25000), tx('2026-12-14', 'Kopi', 25000), tx('2026-12-14', 'Kopi', 25000), tx('2026-12-16', 'Kopi', 25000), // 4 entries but only 2 days
  tx('2026-12-01', 'Makan', 20000), tx('2026-12-02', 'Makan', 20000), tx('2026-12-03', 'Makan', 20000), tx('2026-12-11', 'Makan', 20000), // often, but not this week
  tx('2026-12-13', 'Trip', 9000, { tripId: 't1' }), tx('2026-12-14', 'Trip', 9000, { tripId: 't1' }), tx('2026-12-15', 'Trip', 9000, { tripId: 't1' }), tx('2026-12-16', 'Trip', 9000, { tripId: 't1' }),
  tx('2026-12-13', 'Gaji', 9000, { type: 'income' }), tx('2026-12-14', 'Gaji', 9000, { type: 'income' }), tx('2026-12-15', 'Gaji', 9000, { type: 'income' }), tx('2026-12-16', 'Gaji', 9000, { type: 'income' })];
const q = frequentTx(hist, '2026-12-18');
eq('frequent: 4+ different days in the last 7, most days first', q.map(x => [x.note, x.count]), [['Gojek kantor', 5], ['MRT gym', 4]]);
eq('many entries on one day do not count as habit', q.some(x => x.note === 'Kopi'), false);
eq('habit from earlier weeks does not count', q.some(x => x.note === 'Makan'), false);
eq('keeps category + account + amount', [q[1].category, q[1].accountId, q[1].amount], ['transport', 'bca', 5000]);
eq('trip spending and income excluded', q.some(x => x.note === 'Trip' || x.note === 'Gaji'), false);
const many = ['A', 'B', 'C', 'D'].flatMap((n) => ['12-15', '12-16', '12-17', '12-18'].map((d) => tx(`2026-${d}`, n, 1000)));
eq('at most 3 chips', frequentTx(many, '2026-12-18').length, 3);
eq('chip amount id', [chipAmount(25000, 'IDR', 'id'), chipAmount(1250000, 'IDR', 'id'), chipAmount(500, 'IDR', 'id')], ['25rb', '1,25jt', '500']);
eq('chip amount en / other ccy', [chipAmount(25000, 'IDR', 'en'), chipAmount(4.5, 'USD', 'en')], ['25k', 'USD 4.5']);

// --- split link
const split = { lang: 'id', paper: 'dark', by: 'Vaza', date: '2026-12-18', currency: 'IDR', total: 78100, subtotal: 71000, merchant: 'SAI RAMEN', receiptDate: '2026-12-13', receiptTime: '14:58',
  people: [{ name: 'Vaza', amount: 33550, subtotal: 30500 }, { name: 'Budi Ä', amount: 44550, subtotal: 40500 }],
  items: [{ name: 'Katsu Ramen', price: 61000, who: [0, 1] }, { name: 'Japanese Tea', price: 10000, who: [1] }] };
const dd = decodeSplit(encodeSplit(split));
eq('v2 keeps receipt detail', [dd.merchant, dd.receiptDate, dd.receiptTime, dd.subtotal, dd.total, Math.round(dd.ratio * 1000) / 1000], ['SAI RAMEN', '2026-12-13', '14:58', 71000, 78100, 1.1]);
eq('v2 items per person with portions', dd.people[1].items.map(i => [i.name, i.price, i.shared, i.portion]), [['Katsu Ramen', 61000, 2, 30500], ['Japanese Tea', 10000, 1, 10000]]);
eq('v2 people subtotals', dd.people.map(p => [p.name, p.amount, p.subtotal]), [['Vaza', 33550, 30500], ['Budi Ä', 44550, 40500]]);
eq('who outside people is dropped', decodeSplit(encodeSplit({ ...split, items: [{ name: 'X', price: 1, who: [0, 7, -1] }] })).items[0].who, [0]);
const v1 = Buffer.from(JSON.stringify({ v: 1, l: 'id', k: 'l', b: 'Vaza', d: '2026-12-01', c: 'IDR', t: 150000, p: [{ n: 'Budi', a: 100000, i: [['Es teh', 2]] }] })).toString('base64url');
const d1 = decodeSplit(v1);
eq('old v1 links still open', [d1.version, d1.people[0].name, d1.people[0].items[0].shared, d1.total], [1, 'Budi', 2, 150000]);
const link = splitLinkFor('https://app.revinance.app', split, 'Budi Ä');
const h = readSplitHash(link.slice(link.indexOf('#')));
eq('hash parse with recipient', [!!h, h && h.to], [true, 'Budi Ä']);
eq('url safe', /^[A-Za-z0-9_-]+$/.test(h.code), true);
eq('garbage rejected', [decodeSplit('xx'), decodeSplit(''), readSplitHash('#other')], [null, null, null]);
const evil = Buffer.from(JSON.stringify({ v: 1, b: 'x'.repeat(500), c: '<script>', t: -5, p: [{ n: 'A', a: 'NaN', i: [['<b>', 99]] }] })).toString('base64url');
const d = decodeSplit(evil);
eq('tampered link is cleaned', [d.by.length, d.currency, d.total, d.people[0].amount, d.people[0].items[0].shared], [40, 'IDR', 0, 0, 20]);

// --- rapor
eq('rapor month: previous month, January wraps', [raporMonthFor('2026-12-03'), raporMonthFor('2027-01-05')], ['2026-11', '2026-12']);
eq('card window days 1-7', [raporCardWindow('2026-12-07'), raporCardWindow('2026-12-08')], [true, false]);
eq('days in month', [daysIn('2026-02'), daysIn('2028-02'), daysIn('2026-11')], [28, 29, 30]);
const r = computeRapor([{ date: '2026-11-02', type: 'expense', category: 'food', amount: 300000 }, { date: '2026-11-02', type: 'expense', category: 'transport', amount: 100000 },
  { date: '2026-11-10', type: 'expense', category: 'food', amount: 100000 }, { date: '2026-11-25', type: 'income', category: 'salary', amount: 2000000 }, { date: '2026-12-01', type: 'expense', category: 'food', amount: 999 }], '2026-11');
eq('rapor totals', [r.spent, r.income, r.saved, Math.round(r.savedPct)], [500000, 2000000, 1500000, 75]);
eq('rapor top categories', r.top.map(c => [c.key, Math.round(c.share)]), [['food', 80], ['transport', 20]]);
eq('rapor days', [r.noSpendDays, r.loggedDays, r.days, r.txCount], [28, 3, 30, 4]);
// score
eq('score: 75% left (save 40), 3 of 30 days logged (log 3), no last month = 43/70 -> 61', [r.score.score, r.score.parts.map(p => [p.key, p.pts])], [61, [['save', 40], ['log', 3]]]);
const full = []; for (let d = 1; d <= 30; d++) full.push({ date: `2026-11-${String(d).padStart(2, '0')}`, type: 'expense', category: 'food', amount: 10000 });
full.push({ date: '2026-11-01', type: 'income', category: 'salary', amount: 1000000 }); full.push({ date: '2026-10-05', type: 'expense', category: 'food', amount: 400000 });
const rf = computeRapor(full, '2026-11');
eq('score: perfect month = 100, great', [rf.score.score, rf.score.grade], [100, 'great']);
const over = computeRapor([...full.slice(0, 30), { date: '2026-10-05', type: 'expense', category: 'food', amount: 200000 }, { date: '2026-11-01', type: 'income', category: 'salary', amount: 250000 }], '2026-11');
eq('score: overspent and 50% above last month = save 0, ctrl 0', over.score.parts.map(p => [p.key, p.pts]), [['save', 0], ['log', 30], ['ctrl', 0]]);
const run = computeRapor([{ date: '2026-12-01', type: 'expense', category: 'food', amount: 1000 }, { date: '2026-12-02', type: 'expense', category: 'food', amount: 1000 }], '2026-12', '2026-12-04');
eq('running month counts days so far', [run.elapsed, run.noSpendDays, run.score.parts[0].pts], [4, 2, 15]);
eq('no entries -> no score', computeRapor([], '2026-11').score, null);
eq('no income -> no % saved', computeRapor([{ date: '2026-11-02', type: 'expense', category: 'food', amount: 1 }], '2026-11').savedPct, null);
eq('paper defaults to light', decodeSplit(encodeSplit({ ...split, paper: undefined })).paper, 'light');
