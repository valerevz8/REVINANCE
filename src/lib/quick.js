import { isoAddDays } from './dates.js';

const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

// "Sering kamu catat": an expense the user really repeats (same note, category, amount, currency and account) on at least `min`
// DIFFERENT days in the last `days` days (today included) becomes a one-tap chip, e.g. Gojek ke kantor 7.500 on weekdays.
// At most `max` chips, most days first. Pure: nothing is stored, everything comes from the history.
export function frequentTx(txs, todayISO, { days = 7, min = 4, max = 3 } = {}) {
  const from = isoAddDays(todayISO, -(days - 1));
  const groups = new Map();
  (txs || []).forEach((tx) => {
    if (!tx || tx.type !== 'expense') return;
    if (!tx.accountId || tx.debtId || tx.tripId) return; // card purchases, debt links and trip spending are not one-tap material
    const note = String(tx.note || '').trim();
    if (!note || note.length > 40) return;
    const d = String(tx.date || '').slice(0, 10);
    if (!d || d < from || d > todayISO) return;
    const amount = Number(tx.origAmount != null ? tx.origAmount : tx.amount);
    if (!(amount > 0)) return;
    const currency = tx.currency || 'IDR';
    const key = [tx.category || '', norm(note), amount, currency, tx.accountId].join('|');
    const g = groups.get(key) || { key, type: 'expense', category: tx.category || 'other_expense', note, amount, currency, accountId: tx.accountId, dayset: new Set(), count: 0, last: '' };
    g.dayset.add(d); g.count = g.dayset.size; if (d > g.last) { g.last = d; g.note = note; }
    groups.set(key, g);
  });
  return [...groups.values()].filter((g) => g.count >= min)
    .sort((a, b) => b.count - a.count || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0))
    .slice(0, max).map(({ dayset, ...g }) => g); // eslint-disable-line no-unused-vars
}

// Compact amount for a chip: 25000 -> "25rb", 1250000 -> "1,25jt" (IDR, id) / "25k", "1.25M" (en). Other currencies keep their symbol-free number.
export function chipAmount(n, currency, lang) {
  const v = Number(n) || 0;
  if (currency === 'IDR') {
    if (lang === 'id') {
      if (v >= 1e6) return `${String(Math.round(v / 1e4) / 100).replace('.', ',')}jt`;
      if (v >= 1e3) return `${String(Math.round(v / 100) / 10).replace('.', ',')}rb`;
      return String(Math.round(v));
    }
    if (v >= 1e6) return `${Math.round(v / 1e4) / 100}M`;
    if (v >= 1e3) return `${Math.round(v / 100) / 10}k`;
    return String(Math.round(v));
  }
  return `${currency} ${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}
