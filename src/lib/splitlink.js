// Split bill share link: everything the friend needs travels INSIDE the link (after '#', which browsers never send to a server),
// so nothing is stored and nothing needs a login. Decoding is strict: unknown shapes are rejected, every string is capped.
const MAX_PEOPLE = 20, MAX_ITEMS = 60;
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n < 1e13 ? n : 0; };

function b64urlEncode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  const b = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

// split (v2): { lang, paper, by, date, currency, total, subtotal, merchant, receiptDate, receiptTime,
//   people: [{ name, amount, subtotal }], items: [{ name, price, who: [personIndex...] }] }
// The friend sees the same detail as the share image: every item and price, how shared items were divided,
// the receipt's subtotal and total (tax/service) and the multiplier that turns a subtotal into a share.
const MAX_LIST = 80;
export function encodeSplit(split) {
  const people = (split.people || []).slice(0, MAX_PEOPLE);
  const o = { v: 2, l: split.lang === 'en' ? 'en' : 'id', k: split.paper === 'dark' ? 'd' : 'l', b: str(split.by, 40), d: str(split.date, 10), c: str(split.currency || 'IDR', 3),
    t: num(split.total), s: num(split.subtotal), m: str(split.merchant, 60), rd: str(split.receiptDate, 10), rt: str(split.receiptTime, 5),
    p: people.map((p) => [str(p.name, 40), num(p.amount), num(p.subtotal)]),
    i: (split.items || []).slice(0, MAX_LIST).map((it) => [str(it.name, 50), num(it.price), (it.who || []).filter((w) => Number.isInteger(w) && w >= 0 && w < people.length).slice(0, MAX_PEOPLE)]) };
  return b64urlEncode(JSON.stringify(o));
}

function decodeV1(o) {
  return {
    version: 1, lang: o.l === 'en' ? 'en' : 'id', paper: o.k === 'd' ? 'dark' : 'light', by: str(o.b, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.d)) ? o.d : '', currency: /^[A-Z]{3}$/.test(String(o.c)) ? o.c : 'IDR', total: num(o.t),
    subtotal: 0, merchant: '', receiptDate: '', receiptTime: '', items: [],
    people: o.p.slice(0, MAX_PEOPLE).map((p) => ({ name: str(p && p.n, 40), amount: num(p && p.a), subtotal: 0, items: (Array.isArray(p && p.i) ? p.i : []).slice(0, MAX_ITEMS).map((it) => ({ name: str(Array.isArray(it) ? it[0] : '', 50), shared: Math.max(1, Math.min(MAX_PEOPLE, parseInt(Array.isArray(it) ? it[1] : 1, 10) || 1)), price: 0, portion: 0 })).filter((it) => it.name) })).filter((p) => p.name),
  };
}
export function decodeSplit(code) {
  try {
    const o = JSON.parse(b64urlDecode(code));
    if (!o || !Array.isArray(o.p) || o.p.length === 0) return null;
    if (o.v === 1) return decodeV1(o);
    if (o.v !== 2) return null;
    const people = o.p.slice(0, MAX_PEOPLE).map((p) => ({ name: str(Array.isArray(p) ? p[0] : '', 40) || '?', amount: num(Array.isArray(p) ? p[1] : 0), subtotal: num(Array.isArray(p) ? p[2] : 0), items: [] }));
    const items = (Array.isArray(o.i) ? o.i : []).slice(0, MAX_LIST).map((it) => {
      const who = (Array.isArray(it) && Array.isArray(it[2]) ? it[2] : []).filter((w) => Number.isInteger(w) && w >= 0 && w < people.length);
      return { name: str(Array.isArray(it) ? it[0] : '', 50), price: num(Array.isArray(it) ? it[1] : 0), who: [...new Set(who)] };
    }).filter((it) => it.name);
    items.forEach((it) => { const n = it.who.length; it.who.forEach((w) => people[w].items.push({ name: it.name, price: it.price, shared: n, portion: n ? it.price / n : 0 })); });
    const subtotal = num(o.s), total = num(o.t);
    return { version: 2, lang: o.l === 'en' ? 'en' : 'id', paper: o.k === 'd' ? 'dark' : 'light', by: str(o.b, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.d)) ? o.d : '',
      currency: /^[A-Z]{3}$/.test(String(o.c)) ? o.c : 'IDR', total, subtotal, ratio: subtotal > 0 ? total / subtotal : 1, merchant: str(o.m, 60),
      receiptDate: /^\d{4}-\d{2}-\d{2}$/.test(String(o.rd)) ? o.rd : '', receiptTime: /^\d{1,2}:\d{2}$/.test(String(o.rt)) ? o.rt : '', people: people.filter((p) => p.name), items };
  } catch (e) { return null; }
}

export const splitLinkFor = (origin, split, person) => `${origin}/#split=${encodeSplit(split)}${person ? `&to=${encodeURIComponent(str(person, 40))}` : ''}`;

// "#split=<code>&to=<name>" -> { code, to } | null
export function readSplitHash(hash) {
  const m = /^#split=([A-Za-z0-9_-]+)(?:&to=([^&]*))?$/.exec(String(hash || ''));
  if (!m) return null;
  let to = '';
  try { to = m[2] ? decodeURIComponent(m[2]) : ''; } catch (e) { to = ''; }
  return { code: m[1], to: str(to, 40) };
}

// Short links (/s/<id>): WhatsApp stops linking a very long URL partway, so a friend tapped a broken link that opened the app instead.
// The same code is now kept server-side under a random 8-character id (table split_links, read by anyone who has the id, 180 days).
const B62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function newShortId() {
  const r = new Uint8Array(8); crypto.getRandomValues(r);
  return [...r].map((b) => B62[b % 62]).join('');
}
export const shortSplitUrl = (origin, id, person) => `${origin}/s/${id}${person ? `?to=${encodeURIComponent(str(person, 40))}` : ''}`;
// "/s/<id>" + "?to=<name>" -> { id, to } | null
export function readShortSplit(pathname, search) {
  const m = /^\/s\/([A-Za-z0-9]{8})\/?$/.exec(String(pathname || ''));
  if (!m) return null;
  let to = '';
  try { to = new URLSearchParams(String(search || '')).get('to') || ''; } catch (e) { to = ''; }
  return { id: m[1], to: str(to, 40) };
}
