// Revi rank story card (1080x1920), same canvas toolkit and colour themes as the monthly Rapor.
// o: { r (computeRank result), S (strings), theme, revi (Image), logo (Image), monthLabel, name, scale }
import { RAPOR_W as W, RAPOR_H as H, RAPOR_THEMES, rrect, txt, background, logo } from './raporDraw.js';

export function drawRankCard(canvas, o) {
  const s = o.scale || 1; canvas.width = Math.round(W * s); canvas.height = Math.round(H * s);
  const g = canvas.getContext('2d'); if (!g) return;
  g.setTransform(s, 0, 0, s, 0, 0); g.textBaseline = 'alphabetic';
  const th = RAPOR_THEMES[o.theme] || RAPOR_THEMES.smoke; const { r, S } = o;
  const X = 96, IW = W - 2 * X, col = r.rank.color;
  background(g, th);
  logo(g, { ...o, th }, W / 2, 128, 340, 'center');
  txt(g, S.kicker(o.monthLabel), W / 2, 330, { w: 700, px: 30, color: th.dim, align: 'center', maxW: IW });
  if (o.name) txt(g, o.name, W / 2, 384, { w: 500, px: 36, color: th.text, align: 'center', maxW: IW });
  txt(g, S.rankOf(r.index + 1, 7), W / 2, o.name ? 446 : 400, { w: 800, px: 34, color: th.accent, align: 'center' });
  // Revi with a halo in the rank colour
  const cy = 820, R = 460;
  const halo = g.createRadialGradient(W / 2, cy, 20, W / 2, cy, R); halo.addColorStop(0, `${col}66`); halo.addColorStop(0.6, `${col}1F`); halo.addColorStop(1, `${col}00`);
  g.fillStyle = halo; g.beginPath(); g.arc(W / 2, cy, R, 0, Math.PI * 2); g.fill();
  if (o.revi && o.revi.width) { const sz = 800; g.drawImage(o.revi, W / 2 - sz / 2, cy - sz / 2 - 6, sz, sz); }
  // rank name
  let y = 1330;
    const name = r.rank.name.toUpperCase(); g.font = `800 132px -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
  const nw = g.measureText(name).width; g.font = `300 132px -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`; const tw = g.measureText(` ${r.tierLabel}`).width;
  const sx = W / 2 - (nw + tw) / 2;
  txt(g, name, sx, y, { w: 800, px: 132, color: th.text }); txt(g, ` ${r.tierLabel}`, sx + nw, y, { w: 300, px: 132, color: th.accent });
  // progress
  y += 70; rrect(g, X, y, IW, 18, 9); g.fillStyle = th.surface; g.fill();
  const pw = Math.max(18, IW * r.progress); const pg = g.createLinearGradient(X, 0, X + pw, 0); pg.addColorStop(0, col); pg.addColorStop(1, th.accent2);
  rrect(g, X, y, pw, 18, 9); g.fillStyle = pg; g.fill();
  y += 72; txt(g, r.next ? S.nextLine(r.toNext, r.next.name) : S.topLine, W / 2, y, { w: 500, px: 34, color: th.dim, align: 'center', maxW: IW });
  // three stats
  y += 54; const bw = (IW - 40) / 3; const K = th.ct ? { ...th, ...th.ct } : th;
  [[r.loggedDays, S.statDays], [r.current, S.statStreak], [r.badgeCount, S.statBadges]].forEach(([v, l], i) => {
    const bx = X + i * (bw + 20);
    if (th.ct) { const kg = g.createLinearGradient(0, y, 0, y + 190); kg.addColorStop(0, th.ct.fill[0]); kg.addColorStop(1, th.ct.fill[1]); g.fillStyle = kg; } else g.fillStyle = th.surface;
    g.strokeStyle = K.line; g.lineWidth = 2; rrect(g, bx, y, bw, 190, 34); g.fill(); g.stroke();
    txt(g, String(v), bx + bw / 2, y + 104, { w: 800, px: 72, color: K.text, align: 'center' });
    txt(g, l, bx + bw / 2, y + 152, { w: 500, px: 28, color: K.dim, align: 'center', maxW: bw - 30 });
  });
  txt(g, S.tagline, W / 2, 1806, { w: 600, px: 30, color: th.dim, align: 'center' });
  txt(g, 'app.revinance.app', W / 2, 1852, { w: 700, px: 30, color: th.accent, align: 'center' });
}
