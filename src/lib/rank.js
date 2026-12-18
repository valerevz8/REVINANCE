// Revi rank: the logging habit as a game. Everything is derived from WHEN the user logged (the local day and hour each transaction was
// created), so nothing has to be stored and every device shows the same rank.
//   - Rank: total days with at least one entry (not the streak), 7 ranks with tiers I-III each.
//   - Streak: consecutive logged days. "Revi tidur siang" (a nap) covers a missed day: one nap is earned for every 7 days in a row,
//     at most NAP_MAX kept. A gap is covered only when the naps on hand cover ALL of it; otherwise the streak restarts (naps are kept).
//   - Badges: small milestones on top of the rank.

export const RANKS = [
  { key: 'rookie', name: 'Rookie', min: 0, color: '#C08A5B' },
  { key: 'tracker', name: 'Tracker', min: 7, color: '#C9CED6' },
  { key: 'saver', name: 'Saver', min: 21, color: '#D9B25A' },
  { key: 'planner', name: 'Planner', min: 46, color: '#E5E4E2' },
  { key: 'strategist', name: 'Strategist', min: 91, color: '#7F9BD1' },
  { key: 'tycoon', name: 'Tycoon', min: 181, color: '#C9A977' },
  { key: 'legend', name: 'Legend', min: 365, color: '#F2CF77' },
];
const LEGEND_TIERS = [365, 548, 730]; // Legend I / II / III: one year, a year and a half, two years
export const NAP_MAX = 2;
export const NAP_EVERY = 7;
const ROMAN = ['I', 'II', 'III'];

export const dayNum = (iso) => Math.floor(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000);
export const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

// Tier start days of rank i: three equal steps from its minimum to the next rank's minimum.
export function tierStarts(i) {
  if (i >= RANKS.length - 1) return LEGEND_TIERS;
  const a = RANKS[i].min, b = RANKS[i + 1].min, step = (b - a) / 3;
  return [a, Math.floor(a + step), Math.floor(a + 2 * step)];
}

export function rankFor(days) {
  const n = Math.max(0, Math.floor(days || 0));
  let i = 0; while (i < RANKS.length - 1 && n >= RANKS[i + 1].min) i++;
  const ts = tierStarts(i); let t = 0; while (t < 2 && n >= ts[t + 1]) t++;
  const next = RANKS[i + 1] || null;
  const nextTierAt = t < 2 ? ts[t + 1] : next ? next.min : null;
  const lo = RANKS[i].min, hi = next ? next.min : LEGEND_TIERS[2];
  return {
    index: i, rank: RANKS[i], tier: t + 1, tierLabel: ROMAN[t], label: `${RANKS[i].name} ${ROMAN[t]}`,
    next, toNext: next ? next.min - n : 0, toNextTier: nextTierAt == null ? 0 : Math.max(0, nextTierAt - n),
    progress: Math.min(1, (n - lo) / (hi - lo)), days: n, max: !next && t === 2,
  };
}

// events: [{ day: 'YYYY-MM-DD', hour: 0-23 }] one per transaction (creation time, user's time zone). today: 'YYYY-MM-DD'.
export function computeRank(events, today) {
  const counts = {}; const early = new Set(), night = new Set(); let entries = 0;
  (events || []).forEach((e) => {
    if (!e || !e.day) return; entries++;
    counts[e.day] = (counts[e.day] || 0) + 1;
    if (e.hour != null && e.hour < 9) early.add(e.day);
    if (e.hour != null && e.hour >= 21) night.add(e.day);
  });
  const t = dayNum(today);
  const days = Object.keys(counts).map(dayNum).filter((n) => n <= t).sort((a, b) => a - b);
  let run = 0, best = 0, naps = 0, prev = null; const napDays = []; let napsUsed = 0;
  const earn = () => { if (run > 0 && run % NAP_EVERY === 0 && naps < NAP_MAX) naps++; };
  days.forEach((d) => {
    if (prev === null) run = 1;
    else {
      const gap = d - prev - 1;
      if (gap === 0) run++;
      else if (gap <= naps) { naps -= gap; napsUsed += gap; for (let k = prev + 1; k < d; k++) napDays.push(k); run++; }
      else run = 1;
    }
    earn(); if (run > best) best = run; prev = d;
  });
  // the open gap between the last logged day and today (today itself is still allowed: the day is not over)
  let current = 0; let napsLeft = naps;
  if (prev !== null) {
    const gap = t - prev - 1;
    if (gap <= 0) current = run;
    else if (gap <= naps) { current = run; napsLeft = naps - gap; napsUsed += gap; for (let k = prev + 1; k < t; k++) napDays.push(k); }
    else current = 0;
  }
  const loggedDays = days.length;
  const r = rankFor(loggedDays);
  const badges = [
    { key: 'first', got: loggedDays >= 1 },
    { key: 'week', got: best >= 7 },
    { key: 'nap', got: napsUsed >= 1 },
    { key: 'early', got: early.size >= 10, have: early.size, need: 10 },
    { key: 'night', got: night.size >= 10, have: night.size, need: 10 },
    { key: 'century', got: entries >= 100, have: entries, need: 100 },
    { key: 'month', got: best >= 30 },
  ];
  return {
    counts, loggedDays, entries, current, best: Math.max(best, current), loggedToday: !!counts[today],
    naps: napsLeft, napMax: NAP_MAX, napDays: napDays.map(isoOf), napsUsed,
    nextNapIn: napsLeft >= NAP_MAX ? null : NAP_EVERY - (current % NAP_EVERY),
    ...r, badges, badgeCount: badges.filter((b) => b.got).length,
  };
}
