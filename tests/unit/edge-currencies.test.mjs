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
