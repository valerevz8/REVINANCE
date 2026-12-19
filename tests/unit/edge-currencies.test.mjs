// Currency detection in the deployed edge functions (supabase/functions), checked without Deno:
// scan_logic.ts (scan) is a pure module; the voice detector is cut out of parse-voice-transactions/index.ts.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const fn = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'functions');
const tmp = mkdtempSync(join(tmpdir(), 'rv-edge-'));
const load = async (entry, name) => {
  const outfile = join(tmp, name);
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'neutral', logLevel: 'error' });
  return import(outfile);
};

// ---- voice (parse-voice-transactions) ----
const src = readFileSync(join(fn, 'parse-voice-transactions', 'index.ts'), 'utf8');
const a = src.indexOf('const CCY_CODES'), b = src.indexOf('const CURRENCY_RULES');
eq('voice detector block found', a > 0 && b > a, true);
writeFileSync(join(tmp, 'voice.ts'), src.slice(a, b) + '\nexport { detectCurrencies, normCcy, roundCcy, CCY_CODES };\n');
const V = await load(join(tmp, 'voice.ts'), 'voice.mjs');
const d = (t, def) => [...V.detectCurrencies(t, def)].join(',');
eq('voice knows 24 codes', V.CCY_CODES.length, 24);
eq('voice TWD zero decimals', V.roundCcy(350.4, 'TWD'), 350);
for (const [t, def, exp] of [
  ['makan 20 dolar hong kong', 'IDR', 'HKD'], ['taksi 15 dollar', 'HKD', 'HKD'], ['taksi 15 dollar', 'IDR', 'USD'],
  ['kopi 4 dolar australia', 'IDR', 'AUD'], ['makan 300 dolar taiwan', 'IDR', 'TWD'], ['bubble tea 60 yuan', 'TWD', 'TWD'],
  ['makan 60 yuan', 'IDR', 'CNY'], ['air 10 riyal', 'IDR', 'SAR'], ['air 10 riyal', 'QAR', 'QAR'], ['taksi 50 riyal qatar', 'IDR', 'QAR'],
  ['koshary 80 pound', 'EGP', 'EGP'], ['koshary 80 pound mesir', 'IDR', 'EGP'], ['pub 20 pound', 'IDR', 'GBP'],
  ['kopi 5 dolar kanada', 'IDR', 'CAD'], ['pho 50 ribu dong', 'VND', 'VND'], ['bayarin dong 20 ribu', 'IDR', 'IDR'],
  ['kopi 20 ribu dong', 'IDR', 'IDR'], ['makan 200 rupee', 'IDR', 'INR'], ['jeepney 50 peso', 'IDR', 'PHP'],
  ['kebab 100 lira', 'IDR', 'TRY'], ['coklat 10 franc', 'IDR', 'CHF'], ['makan 30 ringgit', 'IDR', 'MYR'],
  ['US$ 20 makan', 'IDR', 'USD'], ['NZ$ 15', 'IDR', 'NZD'], ['S$ 5', 'IDR', 'SGD'], ['C$ 7', 'IDR', 'CAD'], ['NT$ 350', 'IDR', 'TWD'],
  ['dinner 12 euro', 'IDR', 'EUR'], ['makan 20 ribu', 'IDR', 'IDR'], ['sushi 1500 yen', 'IDR', 'JPY'],
]) eq(`voice "${t}" (${def})`, d(t, def), exp);

// ---- scan (parse-transaction/scan_logic.ts) ----
const S = await load(join(fn, 'parse-transaction', 'scan_logic.ts'), 'scan.mjs');
const s = (t) => [...S.detectCurrencies(t)].join(',');
eq('scan knows 24 codes', S.CCY_CODES.length, 24);
for (const [t, exp] of [['Total NT$ 350', 'TWD'], ['QR 45.00', 'QAR'], ['E£ 120', 'EGP'], ['C$ 12.50', 'CAD'], ['HK$ 80', 'HKD'], ['SAR 50', 'SAR'], ['Rp 35.000', 'IDR']])
  eq(`scan "${t}"`, s(t), exp);
eq('scan amount TWD', S.parseAmount('1,250', 'TWD'), 1250);

// ---- notification relative dates (Revi Snap screenshots of the lock screen) ----
const R = (x) => S.relativeNotificationDate(x, '2026-12-19'); // a Saturday
eq('relative: yesterday / kemarin', [R('Yesterday, 7.55 PM'), R('Kemarin 19.55')], ['2026-12-18', '2026-12-18']);
eq('relative: weekday = last one in the past week', [R('Thu 9.54 PM'), R('Kamis'), R('Sat 10.00'), R('Jumat')], ['2026-12-17', '2026-12-17', '2026-12-12', '2026-12-18']);
eq('relative: now / minutes / days ago', [R('now'), R('5m ago'), R('2 jam lalu'), R('3 hari lalu')], ['2026-12-19', '2026-12-19', '2026-12-19', '2026-12-16']);
eq('relative: plain time or nothing = unknown', [R('7.55 PM'), R(null), R('')], [null, null, null]);
const nItems = S.normalizeScanItems({ items: [{ kind: 'notification', type: 'expense', amount: 24000, currency: 'IDR', category: 'food', dateText: 'Yesterday, 7.55 PM', date: null }, { kind: 'notification', type: 'expense', amount: 16000, currency: 'IDR', category: 'other_expense', dateText: 'Thu 9.54 PM', date: '2026-12-19' }, { kind: 'notification', type: 'expense', amount: 5000, currency: 'IDR', dateText: '7.55 PM', date: null }] }, { today: '2026-12-19', defCcy: 'IDR', text: 'x', hasImage: false, nImages: 0 });
eq('scan items get their own notification day (relative text beats the model guessing today)', nItems.map((i) => [i.date, i.dateRead]), [['2026-12-18', true], ['2026-12-17', true], ['2026-12-19', false]]);
eq('client day up to a month back is accepted', [S.resolveToday('2026-12-01', Date.parse('2026-12-19T03:00:00Z')), S.resolveToday('2026-10-01', Date.parse('2026-12-19T03:00:00Z'))], ['2026-12-01', '2026-12-19']);

// Screen text with no currency shown (an OCR'd receipt "Grand Total : 799.400"): never a guessed USD, always the default currency.
const noSym = S.normalizeScanItems({ items: [{ kind: 'receipt', type: 'expense', amount: 799400, currency: 'USD', category: 'food' }] }, { today: '2026-12-19', defCcy: 'IDR', text: 'JABARANO COFFEE Subtotal : 726.725 PB1 : 72.673 Grand Total : 799.400', hasImage: false, nImages: 0 });
eq('text with no currency -> default currency', [noSym[0].currency, noSym[0].amount], ['IDR', 799400]);
const withUsd = S.normalizeScanItems({ items: [{ kind: 'notification', type: 'expense', amount: 12.5, currency: 'USD' }] }, { today: '2026-12-19', defCcy: 'IDR', text: 'Apple charged USD 12.50 to your card', hasImage: false, nImages: 0 });
eq('text that shows USD keeps USD', [withUsd[0].currency, withUsd[0].amount], ['USD', 12.5]);
