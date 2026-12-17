// Bank statement import: number and date parsing, column detection, rows -> transactions.
import { isoAddDays } from './dates.js';
import { todayISO } from './time.js';
import { GROCERY_RE } from './transactions.js';

// Templates only bias number format; the column layout is always detected from the header row (and can be set by hand).
export const STMT_PROFILES = [
  { id: 'auto', kind: 'auto', name: 'auto', fmt: 'auto' },
  { id: 'bca', kind: 'bank', name: 'BCA', fmt: 'us' }, { id: 'mandiri', kind: 'bank', name: 'Mandiri', fmt: 'auto' }, { id: 'bni', kind: 'bank', name: 'BNI', fmt: 'auto' }, { id: 'bri', kind: 'bank', name: 'BRI', fmt: 'auto' },
  { id: 'bsi', kind: 'bank', name: 'BSI', fmt: 'auto' }, { id: 'cimb', kind: 'bank', name: 'CIMB Niaga', fmt: 'auto' }, { id: 'permata', kind: 'bank', name: 'Permata', fmt: 'auto' }, { id: 'danamon', kind: 'bank', name: 'Danamon', fmt: 'auto' },
  { id: 'jago', kind: 'bank', name: 'Bank Jago', fmt: 'auto' }, { id: 'seabank', kind: 'bank', name: 'SeaBank', fmt: 'auto' }, { id: 'blu', kind: 'bank', name: 'blu by BCA Digital', fmt: 'auto' }, { id: 'jenius', kind: 'bank', name: 'Jenius', fmt: 'auto' },
  { id: 'gopay', kind: 'ewallet', name: 'GoPay', fmt: 'auto' }, { id: 'ovo', kind: 'ewallet', name: 'OVO', fmt: 'auto' }, { id: 'dana', kind: 'ewallet', name: 'DANA', fmt: 'auto' }, { id: 'shopeepay', kind: 'ewallet', name: 'ShopeePay', fmt: 'auto' }, { id: 'linkaja', kind: 'ewallet', name: 'LinkAja', fmt: 'auto' },
  { id: 'generic', kind: 'auto', name: 'generic', fmt: 'auto' },
];
export const MONTHS_STMT = { jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, agustus: 8, aug: 8, august: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12 };
export function parseStmtDate(raw, fallbackYear) {
  const s = String(raw == null ? '' : raw).trim().replace(/^['’`]/, ''); if (!s) return null; // some bank CSVs prefix dates with an apostrophe
  // A date without a year (01/12, "15 Des") takes fallbackYear, but never lands in the future: a December statement imported in January is last year's.
  const noYear = (m, d) => { let r = ok(fallbackYear, m, d); if (r && r > isoAddDays(todayISO(), 1)) r = ok(fallbackYear - 1, m, d); return r; };
  const ok = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() && y >= 1990 && y <= 2100) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); if (m) return ok(+m[3], +m[2], +m[1]);
  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})(?!\d)/); if (m) return ok(2000 + +m[3], +m[2], +m[1]);
  m = s.match(/(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})/); if (m && MONTHS_STMT[m[2].toLowerCase()]) return ok(+m[3], MONTHS_STMT[m[2].toLowerCase()], +m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})(?![\d/])/); if (m && fallbackYear) return noYear(+m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?(?![\s-]*\d)/); if (m && fallbackYear && MONTHS_STMT[m[2].toLowerCase()]) return noYear(MONTHS_STMT[m[2].toLowerCase()], +m[1]);
  return null;
}
// -> { n: absolute value, neg: boolean, tag: 'DB' | 'CR' | null } or null
export function parseStmtNumber(raw, fmt) {
  if (raw == null) return null; let s = String(raw).trim(); if (!s || !/\d/.test(s)) return null;
  let neg = false, tag = null;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const tg = s.match(/(?:^|[\s\d.,])(DB|DR|CR|KR|D|K)\.?\s*$/i);
  if (tg) { const v = tg[1].toUpperCase(); tag = (v === 'DB' || v === 'DR' || v === 'D') ? 'DB' : 'CR'; }
  s = s.replace(/[^0-9.,\-+]/g, '');
  if (s.startsWith('-')) neg = true; if (s.endsWith('-')) neg = true;
  s = s.replace(/[-+]/g, '');
  if (!/\d/.test(s)) return null;
  const hasDot = s.includes('.'), hasCom = s.includes(',');
  let f = fmt || 'auto';
  if (f === 'us' && /,\d{1,2}$/.test(s)) f = 'auto'; // the template is only a hint: a decimal comma means this file is Indonesian-style
  if (f === 'id' && /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) f = 'auto';
  if (f === 'us') s = s.replace(/,/g, '');
  else if (f === 'id') s = s.replace(/\./g, '').replace(',', '.');
  else if (hasDot && hasCom) { if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); }
  else if (hasCom) { s = (s.split(',').length === 2 && /,\d{1,2}$/.test(s)) ? s.replace(',', '.') : s.replace(/,/g, ''); }
  else if (hasDot) { s = (s.split('.').length === 2 && /\.\d{1,2}$/.test(s)) ? s : s.replace(/\./g, ''); }
  const n = Number(s); if (!Number.isFinite(n)) return null;
  return { n: Math.abs(n), neg, tag };
}
export function csvToRows(text) { // delimiter auto-detected (comma, semicolon, tab), quotes respected
  const t = String(text || '').replace(/^﻿/, ''); const first = t.split(/\r?\n/).slice(0, 10).join('\n');
  const cnt = (c) => (first.match(new RegExp(c === '\t' ? '\\t' : '\\' + c, 'g')) || []).length;
  const delim = [',', ';', '\t'].sort((a, b) => cnt(b) - cnt(a))[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => String(x).trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => String(x).trim())) rows.push(row);
  return rows.map(r => r.map(x => String(x).trim()));
}
export const STMT_KEYS = {
  date: /tanggal|tgl|date|waktu|time/i, desc: /keterangan|deskripsi|description|uraian|remark|berita|detail|narasi|merchant|catatan|note|transaksi|activity|aktivitas/i,
  debit: /debit|debet|keluar|pengeluaran|withdrawal|\bdb\b|\bout\b/i, credit: /kredit|credit|masuk|pemasukan|deposit|\bcr\b|\bin\b/i,
  amount: /jumlah|amount|nominal|mutasi|nilai/i, type: /^(tipe|type|jenis|d\/k|db\/cr|dk|d\/c|cr\/db)$/i, balance: /saldo|balance/i,
};
export function detectStmtColumns(rows) { // -> { headerIdx, cols: { date, desc, debit, credit, amount, type }, header } | null
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const r = rows[i]; const cols = { date: -1, desc: -1, debit: -1, credit: -1, amount: -1, type: -1 };
    r.forEach((c, j) => {
      const s = String(c).trim(); if (!s || s.length > 40) return;
      if (STMT_KEYS.balance.test(s)) return;
      if (STMT_KEYS.type.test(s) && cols.type < 0) { cols.type = j; return; }
      if (cols.date < 0 && STMT_KEYS.date.test(s)) { cols.date = j; return; }
      if (cols.debit < 0 && STMT_KEYS.debit.test(s)) { cols.debit = j; return; }
      if (cols.credit < 0 && STMT_KEYS.credit.test(s)) { cols.credit = j; return; }
      if (cols.amount < 0 && STMT_KEYS.amount.test(s)) { cols.amount = j; return; }
      if (cols.desc < 0 && STMT_KEYS.desc.test(s)) { cols.desc = j; }
    });
    if (cols.date >= 0 && (cols.debit >= 0 || cols.credit >= 0 || cols.amount >= 0)) return { headerIdx: i, cols, header: r };
  }
  return null;
}
export function guessStmtCategory(note, type) {
  const s = String(note || '').toLowerCase();
  if (type === 'income') return /gaji|salary|payroll/.test(s) ? 'salary' : /bonus/.test(s) ? 'bonus' : 'other_income';
  if (/gofood|grabfood|shopeefood|resto|restaurant|kfc|mcd|starbucks|kopi|coffee|warung|cafe|bakmi|sate|pizza/.test(s)) return 'food';
  if (/gojek|gocar|goride|grab|krl|mrt|transjakarta|tol|bensin|pertamina|shell|parkir|kai |lrt/.test(s)) return 'transport';
  if (/pln|listrik|pdam|indihome|telkom|pulsa|token|bpjs|wifi/.test(s)) return 'utilities';
  if (/netflix|spotify|youtube|icloud|google one|disney|vidio|apple\.com/.test(s)) return 'subscription';
  if (GROCERY_RE.test(s)) return 'groceries';
  if (/tokopedia|shopee|lazada|blibli|zalora/.test(s)) return 'shopping';
  return 'other_expense';
}
// rows + column map -> transactions. assumed = the file never says debit/credit, so expense was assumed.
export function stmtRowsToTx(rows, det, fmt, fallbackYear) {
  const out = []; let signal = false; let any = false;
  const g = (r, j) => (j >= 0 && j < r.length ? r[j] : '');
  if (det) {
    const { headerIdx, cols } = det;
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i]; const date = parseStmtDate(g(r, cols.date), fallbackYear); if (!date) continue;
      let type = null, amt = null;
      const d = cols.debit >= 0 ? parseStmtNumber(g(r, cols.debit), fmt) : null; const c = cols.credit >= 0 ? parseStmtNumber(g(r, cols.credit), fmt) : null;
      if (d && d.n > 0 && !(c && c.n > 0)) { type = 'expense'; amt = d.n; signal = true; }
      else if (c && c.n > 0 && !(d && d.n > 0)) { type = 'income'; amt = c.n; signal = true; }
      else if (cols.amount >= 0) {
        const a = parseStmtNumber(g(r, cols.amount), fmt);
        if (a && a.n > 0) {
          amt = a.n;
          const tt = cols.type >= 0 ? String(g(r, cols.type)).trim().toLowerCase() : '';
          if (tt && /^(db|dr|d|debit|debet|keluar|out)/.test(tt)) { type = 'expense'; signal = true; }
          else if (tt && /^(cr|kr|k|c|credit|kredit|masuk|in)/.test(tt)) { type = 'income'; signal = true; }
          else if (a.tag) { type = a.tag === 'DB' ? 'expense' : 'income'; signal = true; }
          else if (a.neg) { type = 'expense'; signal = true; }
          else if (/^\s*\+/.test(g(r, cols.amount))) { type = 'income'; signal = true; }
          else { type = 'expense'; any = true; }
        }
      }
      if (!type || !(amt > 0)) continue;
      const note = (cols.desc >= 0 ? g(r, cols.desc) : r.filter((x, j) => j !== cols.date && j !== cols.amount && j !== cols.debit && j !== cols.credit && j !== cols.type && !parseStmtNumber(x, fmt)).join(' ')).replace(/\s+/g, ' ').trim().slice(0, 120);
      out.push({ date, type, amount: amt, note, category: guessStmtCategory(note, type) });
    }
  } else { // header-less (typically PDF text): a row needs a date and at least one number
    rows.forEach(r => {
      const di = r.findIndex(x => parseStmtDate(x, fallbackYear)); if (di < 0) return; const date = parseStmtDate(r[di], fallbackYear);
      const nums = r.map((x, j) => ({ j, p: j === di ? null : parseStmtNumber(x, fmt), x })).filter(o => o.p && o.p.n > 0 && /[.,]|^\s*[-+]?\d+\s*(DB|CR|D|K)?\s*$/i.test(String(o.x)));
      if (!nums.length) return;
      // A plain long number (reference / account no.) is never the amount when a properly formatted amount exists in the row.
      const fmtd = nums.filter(o => /[.,]/.test(String(o.x))); const cand = fmtd.length ? fmtd : nums;
      const pick = cand.length >= 2 ? cand[cand.length - 2] : cand[0];
      let type = 'expense'; if (pick.p.tag) { type = pick.p.tag === 'DB' ? 'expense' : 'income'; signal = true; } else if (pick.p.neg) { type = 'expense'; signal = true; } else if (/^\s*\+/.test(pick.x)) { type = 'income'; signal = true; } else any = true;
      const note = r.filter((x, j) => j !== di && !nums.some(o => o.j === j)).join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      out.push({ date, type, amount: pick.p.n, note, category: guessStmtCategory(note, type) });
    });
  }
  return { items: out, assumed: any && !signal };
}
