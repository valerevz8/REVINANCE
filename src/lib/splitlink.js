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

// split: { lang, paper ('light'|'dark'), by, date, currency, total, people: [{ name, amount, items: [{ name, shared }] }] } — the page opens in the sender's language
export function encodeSplit(split) {
  const o = { v: 1, l: split.lang === 'en' ? 'en' : 'id', k: split.paper === 'dark' ? 'd' : 'l', b: str(split.by, 40), d: str(split.date, 10), c: str(split.currency || 'IDR', 3), t: num(split.total),
    p: (split.people || []).slice(0, MAX_PEOPLE).map((p) => ({ n: str(p.name, 40), a: num(p.amount), i: (p.items || []).slice(0, MAX_ITEMS).map((it) => [str(it.name, 50), Math.max(1, Math.min(MAX_PEOPLE, parseInt(it.shared, 10) || 1))]) })) };
  return b64urlEncode(JSON.stringify(o));
}

export function decodeSplit(code) {
  try {
    const o = JSON.parse(b64urlDecode(code));
    if (!o || o.v !== 1 || !Array.isArray(o.p) || o.p.length === 0) return null;
    return {
      lang: o.l === 'en' ? 'en' : 'id', paper: o.k === 'd' ? 'dark' : 'light', by: str(o.b, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.d)) ? o.d : '', currency: /^[A-Z]{3}$/.test(String(o.c)) ? o.c : 'IDR', total: num(o.t),
      people: o.p.slice(0, MAX_PEOPLE).map((p) => ({ name: str(p && p.n, 40), amount: num(p && p.a), items: (Array.isArray(p && p.i) ? p.i : []).slice(0, MAX_ITEMS).map((it) => ({ name: str(Array.isArray(it) ? it[0] : '', 50), shared: Math.max(1, Math.min(MAX_PEOPLE, parseInt(Array.isArray(it) ? it[1] : 1, 10) || 1)) })).filter((it) => it.name) })).filter((p) => p.name),
    };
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
