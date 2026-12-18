// "Catat sekali tap": the user's own repeat transactions (same note, category, amount, currency and account at least `min`
// times in the last `days` days) become one-tap chips. Pure: nothing is stored, everything comes from the history.
import { isoAddDays } from './dates.js';

const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function frequentTx(txs, todayISO, { days = 90, min = 3, max = 6 } = {}) {
  const from = isoAddDays(todayISO, -days);
  const groups = new Map();
  (txs || []).forEach((tx) => {
    if (!tx || (tx.type !== 'expense' && tx.type !== 'income')) return;
    if (!tx.accountId || tx.debtId || tx.tripId) return; // card purchases, debt links and trip spending are not one-tap material
    const note = String(tx.note || '').trim();
    if (!note || note.length > 40) return;
    const d = String(tx.date || '').slice(0, 10);
    if (!d || d < from || d > todayISO) return;
    const amount = Number(tx.origAmount != null ? tx.origAmount : tx.amount);
    if (!(amount > 0)) return;
    const currency = tx.currency || 'IDR';
    const key = [tx.type, tx.category || '', norm(note), amount, currency, tx.accountId].join('|');
    const g = groups.get(key) || { key, type: tx.type, category: tx.category || (tx.type === 'income' ? 'other_income' : 'other_expense'), note, amount, currency, accountId: tx.accountId, count: 0, last: '' };
    g.count += 1; if (d > g.last) { g.last = d; g.note = note; }
    groups.set(key, g);
  });
  return [...groups.values()].filter((g) => g.count >= min)
    .sort((a, b) => b.count - a.count || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0))
    .slice(0, max);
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
