// Revi Snap captures. The capture function lets the AI read the screen right away and keeps its answer in `items` (the
// parse-transaction response), so counts and amounts come from the AI, not from guessing at every "Rp" on screen (an order page
// lists prices, fees and a total for ONE purchase). A capture without `items` has not been read yet: it counts as one.
export function captureRead(c) {
  const d = c && c.items && typeof c.items === 'object' && !c.items.error ? c.items : null;
  if (!d) return null;
  const list = Array.isArray(d.items) && d.items.length ? d.items : [d];
  const ok = list.filter((i) => i && Number(i.amount) > 0);
  return ok.length ? { data: d, items: ok, total: ok.reduce((a, i) => a + Number(i.amount), 0) } : null;
}
export const captureCount = (c) => { const r = captureRead(c); return r ? r.items.length : 1; };
