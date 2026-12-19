// Duplicate detection for new transactions (scan, Revi Snap, split bill, voice, manual).
//
// A new entry is a duplicate of a saved one only when the two are the SAME transaction, never when they are merely alike:
//   preconditions: same kind (expense / income) and same currency
//   factors:       amount (exact), date (exact), time (HH:MM), image (same photo bytes), name / note (exact, ignoring case and punctuation)
//   duplicate  =   amount AND date match, plus at least ONE more factor  (so at least 3 exact factors)
//   never      =   both have a time and the times differ (two real purchases of the same thing on the same day)
// Amount + date are always required: a monthly Netflix charge at the same time every month is not a duplicate.

export const dupNorm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9\u00C0-\uFFFF]+/g, ' ').trim();

const DUP_TYPES = new Set(['expense', 'income']);
const sameAmount = (a, b) => Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && Math.abs(Number(a) - Number(b)) < 0.005;
const hhmm = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);

// Which factors two entries share, or null when they cannot be the same transaction.
// Entry shape: { type, currency, amount, date, time?, imgHash?, name }
export function dupMatch(a, b) {
  if (!a || !b || !DUP_TYPES.has(a.type) || a.type !== b.type) return null;
  if ((a.currency || 'IDR') !== (b.currency || 'IDR')) return null;
  if (!(Number(a.amount) > 0) || !sameAmount(a.amount, b.amount)) return null;
  if (!a.date || String(a.date).slice(0, 10) !== String(b.date || '').slice(0, 10)) return null;
  const ta = hhmm(a.time), tb = hhmm(b.time);
  if (ta && tb && ta !== tb) return null;
  const extra = [];
  if (ta && tb) extra.push('time');
  if (a.imgHash && b.imgHash && a.imgHash === b.imgHash) extra.push('image');
  const na = dupNorm(a.name), nb = dupNorm(b.name);
  if (na && na === nb) extra.push('name');
  return extra.length ? ['amount', 'date', ...extra] : null;
}

// A saved transaction (as the app keeps it) in the comparable shape.
export function savedEntry(tx) {
  return { id: tx.id, type: tx.type, currency: tx.currency, amount: tx.amount, date: tx.date, time: tx.txTime || null, imgHash: tx.imgHash || null, name: tx.note || '' };
}

// First saved transaction that the candidate duplicates: { tx, factors } or null.
export function findTxDup(cand, saved) {
  if (!cand || !DUP_TYPES.has(cand.type)) return null;
  for (const tx of saved || []) {
    if (!tx || tx.id === cand.id) continue;
    const factors = dupMatch(cand, savedEntry(tx));
    if (factors) return { tx, factors };
  }
  return null;
}

// Draft list (several receipts / a voice note): per draft null, { kind: 'saved', tx, factors } or { kind: 'inList', factors }.
// Inside the list only the LATER copy is flagged, so unticking it never drops both.
export function findDraftDups(drafts, saved, toEntry) {
  const entries = (drafts || []).map(toEntry);
  return entries.map((e, i) => {
    if (!e || !(Number(e.amount) > 0)) return null;
    const hit = findTxDup(e, saved);
    if (hit) return { kind: 'saved', tx: hit.tx, factors: hit.factors };
    // Inside one read the photo is shared by every receipt on it, so it is no proof there (two Rp5.000 parking tickets on one photo).
    for (let j = 0; j < i; j++) { const f = entries[j] && dupMatch({ ...e, imgHash: null }, entries[j]); if (f) return { kind: 'inList', factors: f }; }
    return null;
  });
}

// SHA-256 of a photo (base64 text), so the same picture scanned twice is recognised. Null when the browser cannot hash.
export async function imageHash(base64) {
  try {
    if (!base64 || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const bin = atob(String(base64).replace(/^data:[^,]*,/, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (e) { return null; }
}
