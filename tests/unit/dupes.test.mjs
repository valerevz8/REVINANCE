// Duplicate detection (src/lib/dupes.js) and the clock time read from a receipt / notification (parse-transaction receipt_date.ts).
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { dupMatch, findTxDup, findDraftDups, imageHash, dupNorm } = await import(join(root, 'src', 'lib', 'dupes.js'));

const base = { type: 'expense', currency: 'IDR', amount: 28000, date: '2026-12-18', name: 'Paket Geprek Hemat' };
eq('amount + date + name = duplicate', dupMatch(base, { ...base }), ['amount', 'date', 'name']);
eq('name ignores case and punctuation', !!dupMatch(base, { ...base, name: 'paket geprek, HEMAT!' }), true);
eq('amount + date + time = duplicate', dupMatch({ ...base, name: '', time: '12:42' }, { ...base, name: 'x', time: '12:42' }), ['amount', 'date', 'time']);
eq('amount + date + photo = duplicate', dupMatch({ ...base, name: 'a', imgHash: 'h1' }, { ...base, name: 'b', imgHash: 'h1' }), ['amount', 'date', 'image']);
eq('all four', dupMatch({ ...base, time: '12:42', imgHash: 'h' }, { ...base, time: '12:42', imgHash: 'h' }), ['amount', 'date', 'time', 'image', 'name']);
eq('only amount + date (2 factors) = not a duplicate', dupMatch({ ...base, name: 'Gojek' }, { ...base, name: 'Grab' }), null);
eq('different amount = never', dupMatch(base, { ...base, amount: 28500 }), null);
eq('different date = never (monthly Netflix)', dupMatch({ ...base, name: 'Netflix', time: '00:05' }, { ...base, name: 'Netflix', time: '00:05', date: '2026-11-18' }), null);
eq('one day apart = never', dupMatch(base, { ...base, date: '2026-12-19' }), null);
eq('same everything but a different time = two purchases', dupMatch({ ...base, time: '12:42' }, { ...base, time: '18:10' }), null);
eq('time only on one side does not block the name match', !!dupMatch({ ...base, time: '12:42' }, { ...base }), true);
eq('expense vs income = never', dupMatch(base, { ...base, type: 'income' }), null);
eq('other currency = never', dupMatch(base, { ...base, currency: 'USD' }), null);
eq('debt payments are not checked', dupMatch({ ...base, type: 'debt_payment' }, { ...base, type: 'debt_payment' }), null);
eq('empty names do not count as the same name', dupMatch({ ...base, name: '' }, { ...base, name: ' ' }), null);
eq('bad time text is ignored', dupMatch({ ...base, name: '', time: '25:99' }, { ...base, name: '', time: '25:99' }), null);
eq('dupNorm', dupNorm('  Kopi-Kenangan!! '), 'kopi kenangan');

const saved = [{ id: 't1', type: 'expense', currency: 'IDR', amount: 28000, date: '2026-12-18', note: 'Paket Geprek Hemat', txTime: '12:42', imgHash: null },
  { id: 't2', type: 'expense', currency: 'IDR', amount: 15000, date: '2026-12-18', note: 'Parkir', txTime: null }];
const hit = findTxDup({ ...base, time: '12:42' }, saved);
eq('findTxDup returns the saved row and the factors', [hit && hit.tx.id, hit && hit.factors], ['t1', ['amount', 'date', 'time', 'name']]);
eq('findTxDup: nothing alike', findTxDup({ ...base, amount: 99000 }, saved), null);
eq('findTxDup: two parkings the same day at different times are both real', findTxDup({ type: 'expense', currency: 'IDR', amount: 15000, date: '2026-12-18', name: 'Bensin', time: '08:00' }, saved), null);

const drafts = [{ type: 'expense', currency: 'IDR', amount: 28000, date: '2026-12-18', name: 'Paket Geprek Hemat' },
  { type: 'expense', currency: 'IDR', amount: 40000, date: '2026-12-18', name: 'Kopi' },
  { type: 'expense', currency: 'IDR', amount: 40000, date: '2026-12-18', name: 'Kopi' },
  { type: 'expense', currency: 'IDR', amount: 0, date: '2026-12-18', name: 'Kopi' }];
const fl = findDraftDups(drafts, saved, (d) => d);
eq('drafts: saved copy, clean, later copy in the list, empty amount', fl.map((x) => x && x.kind), ['saved', null, 'inList', null]);
eq('drafts: null entries (transfers) are skipped', findDraftDups([drafts[0]], saved, () => null), [null]);

const h1 = await imageHash('aGVsbG8='), h2 = await imageHash('data:image/jpeg;base64,aGVsbG8='), h3 = await imageHash('aGVsbG9v');
eq('image hash: same bytes = same hash (data URL prefix ignored), other bytes differ', [h1 && h1.length, h1 === h2, h1 === h3], [64, true, false]);
eq('image hash: nothing to hash', await imageHash(''), null);

// ---- time read from the printed date text (server) ----
const tmp = mkdtempSync(join(tmpdir(), 'rv-dup-'));
await build({ entryPoints: [join(root, 'supabase', 'functions', 'parse-transaction', 'receipt_date.ts')], outfile: join(tmp, 'rd.mjs'), bundle: true, format: 'esm', platform: 'neutral', logLevel: 'error' });
const { readTime } = await import(join(tmp, 'rd.mjs'));
const cases = [['30 Okt 2025 19:08:33', '19:08'], ['Kemarin 19.55', '19:55'], ['Yesterday, 7.55 PM', '19:55'], ['Thu 9.54 pm', '21:54'], ['12:05 AM', '00:05'],
  ['25-10-26 14:32', '14:32'], ['25.10.2026 14:32 WIB', '14:32'], ['2026-12-18T12:42:00', '12:42'], ['29/05/2026', null], ['29.05.2026', null], ['12.05.26', null],
  ['5m ago', null], ['Sabtu, 24 Okt 2026', null], ['24:10', null], ['13.75', null], ['', null], [null, null]];
for (const [inp, out] of cases) eq(`readTime(${JSON.stringify(inp)})`, readTime(inp), out);

// inside one read the photo is shared by every receipt on it: two Rp5.000 parking tickets on one photo are both real
const park = [{ type: 'expense', currency: 'IDR', amount: 5000, date: '2026-12-18', name: 'Parkir A', imgHash: 'p1' }, { type: 'expense', currency: 'IDR', amount: 5000, date: '2026-12-18', name: 'Parkir B', imgHash: 'p1' }];
eq('one photo, two receipts, same amount: not flagged inside the list', findDraftDups(park, [], (d) => d), [null, null]);
eq('the same photo scanned again later: flagged against what was saved', findDraftDups([park[0]], [{ id: 's', type: 'expense', currency: 'IDR', amount: 5000, date: '2026-12-18', note: 'lain', imgHash: 'p1' }], (d) => d).map((x) => x && x.factors), [['amount', 'date', 'image']]);
