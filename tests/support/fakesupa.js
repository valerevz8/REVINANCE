// In-memory Supabase stand-in for integration tests: tables, filters, the balance guard trigger and rv_adjust_balance.
const uuid = () => 'id-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const DB = { tables: {}, uid: 'user-1', fail: {}, delays: {}, log: [] };
const T = (n) => (DB.tables[n] = DB.tables[n] || []);
const ZD = ['IDR', 'JPY', 'KRW', 'VND'];
function guardBalance(oldRow, newRow) {
  if (!oldRow) { if (Number(newRow.balance) < -0.005) return 'rv_insufficient_funds'; return null; }
  if (Number(newRow.balance) < -0.005 && Number(newRow.balance) < Number(oldRow.balance) - 0.005) return 'rv_insufficient_funds';
  return null;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
class Q {
  constructor(table) { this.t = table; this.f = []; this.op = 'select'; this.payload = null; this.one = false; this.maybe = false; this.opts = {}; this.ret = false; }
  select() { if (this.op !== 'select') this.ret = true; return this; }
  insert(p) { this.op = 'insert'; this.payload = p; return this; }
  update(p) { this.op = 'update'; this.payload = p; return this; }
  upsert(p, o) { this.op = 'upsert'; this.payload = p; this.opts = o || {}; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(k, v) { this.f.push(r => r[k] === v); return this; }
  neq(k, v) { this.f.push(r => r[k] !== v); return this; }
  in(k, v) { this.f.push(r => v.includes(r[k])); return this; }
  gt(k, v) { this.f.push(r => r[k] > v); return this; }
  gte(k, v) { this.f.push(r => r[k] >= v); return this; }
  lt(k, v) { this.f.push(r => r[k] < v); return this; }
  lte(k, v) { this.f.push(r => r[k] <= v); return this; }
  is(k, v) { this.f.push(r => (r[k] ?? null) === v); return this; }
  not() { return this; } or() { return this; } ilike() { return this; } contains() { return this; }
  order() { return this; } limit() { return this; } range() { return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; this.maybe = true; return this; }
  then(res, rej) { return this.run().then(res, rej); }
  async run() {
    const d = DB.delays[this.t]; if (d) await sleep(d);
    if (DB.fail[this.t + ':' + this.op]) return { data: null, error: { message: 'forced failure' } };
    const rows = T(this.t); const match = rows.filter(r => this.f.every(fn => fn(r)));
    let out = [];
    if (this.op === 'select') out = match.map(r => ({ ...r }));
    else if (this.op === 'insert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const p of list) { const row = { id: uuid(), created_at: new Date().toISOString(), ...p };
        if (this.t === 'finance_transactions' && row.balance_applied === undefined) row.balance_applied = true;
        if (this.t === 'finance_accounts') { const g = guardBalance(null, row); if (g) return { data: null, error: { message: g } }; }
        rows.push(row); out.push({ ...row }); }
    } else if (this.op === 'update') {
      for (const r of match) { const nr = { ...r, ...this.payload };
        if (this.t === 'finance_accounts' && 'balance' in this.payload) { const g = guardBalance(r, nr); if (g) return { data: null, error: { message: g } }; }
        Object.assign(r, this.payload); out.push({ ...r }); }
    } else if (this.op === 'upsert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const keys = (this.opts.onConflict || 'id').split(',');
      for (const p of list) { const ex = rows.find(r => keys.every(k => r[k] === p[k]));
        if (ex) { Object.assign(ex, p); out.push({ ...ex }); } else { const row = { id: uuid(), ...p }; rows.push(row); out.push({ ...row }); } }
    } else if (this.op === 'delete') { for (const r of match) rows.splice(rows.indexOf(r), 1); out = match; }
    DB.log.push([this.t, this.op]);
    if (this.one) { if (!out.length) return this.maybe ? { data: null, error: null } : { data: null, error: { message: 'no rows' } }; return { data: out[0], error: null }; }
    return { data: out, error: null };
  }
}
export const supabase = {
  from: (t) => new Q(t),
  async rpc(fn, args) {
    if (fn === 'rv_adjust_balance') {
      const d = DB.delays.rpc; if (d) await sleep(d);
      const r = T('finance_accounts').find(a => a.id === args.p_account && a.user_id === DB.uid);
      if (!r) return { data: null, error: { message: 'rv_account_not_found' } };
      const raw = Number(r.balance) + Number(args.p_delta);
      const nb = ZD.includes(r.currency || 'IDR') ? Math.round(raw) : Math.round(raw * 100) / 100;
      const g = guardBalance(r, { ...r, balance: nb }); if (g) return { data: null, error: { message: g } };
      r.balance = nb; return { data: nb, error: null };
    }
    if (fn === 'rv_split_get') { const r = T('split_links').find((x) => x.id === args.p_id); return { data: r ? r.code : null, error: null }; }
    if (fn === 'rv_capture_new_key') { DB.captureKey = 'rvc_' + 'a'.repeat(64); return { data: DB.captureKey, error: null }; }
    if (fn === 'rv_capture_key_status') return { data: { has_key: !!DB.captureKey, last_used_at: null }, error: null };
    if (fn === 'rv_capture_revoke_key') { DB.captureKey = null; return { data: null, error: null }; }
    return { data: null, error: null };
  },
  auth: { getUser: async () => ({ data: { user: { id: DB.uid, user_metadata: {} } } }), updateUser: async () => ({ error: null }), getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
  functions: { invoke: async (fn, opts) => (DB.invoke ? DB.invoke(fn, opts) : { data: null, error: { message: 'offline' } }) },
  storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: null, error: { message: 'x' } }), remove: async () => ({}) }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
};
