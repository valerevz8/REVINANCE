// Runs ONE test file inside a fake browser (jsdom) with the test build of the app.
// Globals for tests: T (internal helpers), eq(name, got, expected), mount(seed, failMap), tick(ms), FAKE (in-memory DB), ERRS.
// The clock is pinned to 2026-12-18 10:00 WIB (it still moves forward), so date-based tests give the same answer on any day.
// Prints "pass N fail M" on the last line; tests/run.mjs reads it.
import { JSDOM } from 'jsdom';

const RealDate = Date;
const OFFSET = RealDate.parse('2026-12-18T03:00:00Z') - RealDate.now();
class PinnedDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(RealDate.now() + OFFSET); else super(...a); }
  static now() { return RealDate.now() + OFFSET; }
}
globalThis.Date = PinnedDate;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://app.revinance.app/', pretendToBeVisual: true });
const w = dom.window;
w.Date = PinnedDate;
for (const k of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'HTMLCanvasElement', 'Element', 'DocumentFragment', 'MutationObserver', 'Event', 'CustomEvent']) {
  try { globalThis[k] = w[k]; } catch { /* read-only global in this Node version */ }
}
const mm = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = mm; w.matchMedia = mm;
w.ResizeObserver = globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
w.IntersectionObserver = globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const errs = []; console.error = (...a) => { errs.push(a.map(String).join(' ').slice(0, 200)); };

const app = await import('../.build/app.mjs');
const fake = { DB: app.__DB };
const React = app.__React;
globalThis.mount = async (seed, failMap, opts = {}) => {
  fake.DB.tables = JSON.parse(JSON.stringify(seed)); fake.DB.fail = failMap || {}; fake.DB.delays = {};
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = app.__createRoot(el);
  root.render(React.createElement(app.FinanceApp, { session: { user: { id: fake.DB.uid, email: 't@x.id' } }, theme: 'dark', onThemeChange() {}, subInfo: opts.subInfo || { status: 'active' } }));
  for (let i = 0; i < 200 && !(w.__rv && w.__rv.loaded); i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 50));
  return { root, el, rv: () => w.__rv, db: fake.DB };
};
globalThis.tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
globalThis.T = app.__T; globalThis.ERRS = errs; globalThis.FAKE = fake;

let pass = 0, fail = 0; const out = [];
globalThis.eq = (n, g, e) => { const ok = JSON.stringify(g) === JSON.stringify(e); if (ok) pass++; else { fail++; out.push(`FAIL ${n}\n   got ${JSON.stringify(g)}\n   exp ${JSON.stringify(e)}`); } };
try {
  await import(new URL(process.argv[2], `file://${process.cwd()}/`).href);
} catch (e) {
  fail++; out.push(`CRASH ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n') : e}`);
}
if (out.length) console.log(out.join('\n'));
console.log(`pass ${pass} fail ${fail}`);
process.exit(0);
