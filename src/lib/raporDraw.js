// Monthly "Rapor" story image (1080x1920), drawn straight on a canvas. Four layouts x four Revinance colour themes.
// No React, no app state: everything it shows comes in through `o`, so it can be rendered for previews (small scale) and for
// the shared file (scale 1) from the same code.

export const RAPOR_W = 1080, RAPOR_H = 1920;

export const RAPOR_THEMES = {
  smoke: { label: { id: 'Smoke', en: 'Smoke' }, swatch: ['#3B3834', '#000000'], grad: 'diagonal', bg: ['#3B3834', '#121110', '#000000'], card: ['#36332F', '#0D0C0B'], glow: 'rgba(217,190,140,0.18)', accent: '#D9BE8C', accent2: '#F3E3C2', text: '#F5F2EC', dim: 'rgba(245,242,236,0.56)', surface: 'rgba(255,255,255,0.06)', line: 'rgba(217,190,140,0.26)', dark: true },
  // Contrast pair (brand palette): Smoke base with Soft Dune cards, and Vanilla base with black cards
  smokeDune: { label: { id: 'Smoke · Dune', en: 'Smoke · Dune' }, swatch: ['#121110', '#E4DDCC'], grad: 'diagonal', bg: ['#3B3834', '#121110', '#000000'], glow: 'rgba(217,190,140,0.18)', accent: '#D9BE8C', accent2: '#F3E3C2', text: '#F5F2EC', dim: 'rgba(245,242,236,0.56)', surface: 'rgba(255,255,255,0.06)', line: 'rgba(217,190,140,0.26)', dark: true,
    ct: { fill: ['#EFE9DC', '#E4DDCC'], text: '#252525', dim: 'rgba(37,37,37,0.58)', line: 'rgba(68,58,53,0.22)', accent: '#7A5A2E', accent2: '#443A35', surface: 'rgba(68,58,53,0.12)' } },
  vanilla: { label: { id: 'Vanilla · Hitam', en: 'Vanilla · Black' }, swatch: ['#F8F4EE', '#252525'], grad: 'vertical', bg: ['#F8F4EE', '#EFE8DC', '#E4DDCC'], glow: 'rgba(255,255,255,0.5)', accent: '#8A6635', accent2: '#443A35', text: '#252525', dim: 'rgba(37,37,37,0.6)', surface: 'rgba(68,58,53,0.10)', line: 'rgba(68,58,53,0.20)', dark: false,
    ct: { fill: ['#34322F', '#121110'], text: '#F8F4EE', dim: 'rgba(248,244,238,0.58)', line: 'rgba(197,180,157,0.30)', accent: '#C5B49D', accent2: '#E4DDCC', surface: 'rgba(255,255,255,0.08)' } },
  espresso: { label: { id: 'Espresso', en: 'Espresso' }, swatch: ['#2A2018', '#C9A977'], bg: ['#1C150F', '#0A0805'], glow: 'rgba(201,169,119,0.22)', accent: '#C9A977', accent2: '#EAD9B8', text: '#F3EAD8', dim: 'rgba(243,234,216,0.58)', surface: 'rgba(255,255,255,0.05)', line: 'rgba(201,169,119,0.30)', dark: true },
  bordeaux: { label: { id: 'Bordeaux', en: 'Bordeaux' }, swatch: ['#4A1520', '#E3BC7E'], bg: ['#43131D', '#13050A'], glow: 'rgba(227,188,126,0.20)', accent: '#E3BC7E', accent2: '#F6DDB0', text: '#F8ECE4', dim: 'rgba(248,236,228,0.60)', surface: 'rgba(255,255,255,0.06)', line: 'rgba(227,188,126,0.32)', dark: true },
  champagne: { label: { id: 'Champagne', en: 'Champagne' }, swatch: ['#F1E6D2', '#8A6635'], bg: ['#F6EEDF', '#E4D3B6'], glow: 'rgba(255,255,255,0.55)', accent: '#8A6635', accent2: '#5C4220', text: '#2A1F14', dim: 'rgba(42,31,20,0.60)', surface: 'rgba(255,255,255,0.50)', line: 'rgba(138,102,53,0.30)', dark: false },
};
export const RAPOR_LAYOUTS = ['summary', 'card', 'receipt', 'spotlight'];

const SANS = '-apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';
const MONO = '"SF Mono", Menlo, "Courier New", monospace';
const F = (w, px, fam = SANS) => `${w} ${Math.round(px)}px ${fam}`;

function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// Largest size <= px at which `text` fits in maxW.
function fit(g, text, weight, px, maxW, fam = SANS, min = 24) { let s = px; g.font = F(weight, s, fam); while (s > min && g.measureText(text).width > maxW) { s -= 4; g.font = F(weight, s, fam); } return s; }
function txt(g, text, x, y, { w = 600, px = 40, color, align = 'left', fam = SANS, maxW } = {}) {
  if (maxW) fit(g, text, w, px, maxW, fam); else g.font = F(w, px, fam);
  if (color) g.fillStyle = color; g.textAlign = align; g.fillText(text, x, y); g.textAlign = 'left';
}
function background(g, th) {
  // th.grad: 'diagonal' (default) | 'vertical' | 'radial' (spotlight from the top, black edges)
  const bg = th.grad === 'vertical' ? g.createLinearGradient(0, 0, 0, RAPOR_H) : th.grad === 'radial' ? g.createRadialGradient(RAPOR_W / 2, RAPOR_H * 0.22, 40, RAPOR_W / 2, RAPOR_H * 0.22, RAPOR_H * 0.95) : g.createLinearGradient(0, 0, RAPOR_W, RAPOR_H);
  bg.addColorStop(0, th.bg[0]); if (th.bg[2]) bg.addColorStop(0.55, th.bg[1]); bg.addColorStop(1, th.bg[2] || th.bg[1]);
  g.fillStyle = bg; g.fillRect(0, 0, RAPOR_W, RAPOR_H);
  const glow = g.createRadialGradient(RAPOR_W * 0.86, 240, 10, RAPOR_W * 0.86, 240, 700); glow.addColorStop(0, th.glow); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, RAPOR_W, RAPOR_H);
}
// The real Revinance logo (mark + wordmark, transparent PNG), drawn as is on every theme.
function logo(g, o, x, y, w, align = 'left') {
  const img = o.logo; if (!img || !img.width) { txt(g, 'R E V I N A N C E', x, y + w * 0.1, { w: 700, px: w * 0.075, color: o.th.accent, align }); return; }
  const h = w * (img.height / img.width); const lx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  g.drawImage(img, lx, y, w, h);
}
const money = (o, v) => (o.hide ? '•••' : o.money(v));
const pct = (v) => `${Math.round(v)}%`;
// Hidden amounts: the headline is the month's score (0-100) instead of a percentage.
const scoreTxt = (r) => (r.score ? String(r.score.score) : '—');
function bigScore(g, r, x, y, px, color, dim, align = 'left') {
  const v = scoreTxt(r); const tail = r.score ? '/100' : '';
  g.font = F(800, px); const w1 = g.measureText(v).width; g.font = F(500, px * 0.32); const w2 = tail ? g.measureText(tail).width + px * 0.08 : 0;
  const sx = align === 'center' ? x - (w1 + w2) / 2 : x;
  txt(g, v, sx, y, { w: 800, px, color }); if (tail) txt(g, tail, sx + w1 + px * 0.08, y, { w: 500, px: px * 0.32, color: dim });
}
const partsLine = (o) => (o.r.score ? o.r.score.parts.map((p) => `${o.S.part[p.key]} ${p.pts}/${p.max}`).join(' · ') : '');

function summary(g, o) {
  const { r, S, th } = o; const X = 96, IW = RAPOR_W - 2 * X; let y = 150;
  background(g, th); logo(g, o, X, y, 360);
  y += 190; txt(g, S.kicker, X, y, { w: 600, px: 32, color: th.dim });
  y += 92; txt(g, o.monthLabel, X, y, { w: 800, px: 84, color: th.text, maxW: IW });
  if (o.name) { y += 58; txt(g, o.name, X, y, { w: 500, px: 36, color: th.dim, maxW: IW }); }
  y += 140;
  if (!o.hide) { txt(g, S.spent, X, y, { px: 36, color: th.dim }); y += 120; txt(g, o.money(r.spent), X, y, { w: 800, px: 124, color: th.text, maxW: IW }); }
  else { txt(g, S.score, X, y, { px: 36, color: th.dim }); y += 120; bigScore(g, r, X, y, 124, th.text, th.dim); }
  y += 66; txt(g, o.savedLine, X, y, { w: 500, px: 36, color: !o.hide && r.savedPct != null && r.savedPct < 0 ? '#D9776B' : th.accent, maxW: IW });
  if (o.hide && r.score) { y += 50; txt(g, partsLine(o), X, y, { w: 500, px: 28, color: th.dim, maxW: IW }); }
  y += 60; const bw = (IW - 30) / 2;
  const K = th.ct ? { ...th, ...th.ct } : th;
  const box = (bx, label, value) => { if (th.ct) { const kg = g.createLinearGradient(0, y, 0, y + 180); kg.addColorStop(0, th.ct.fill[0]); kg.addColorStop(1, th.ct.fill[1]); g.fillStyle = kg; } else g.fillStyle = th.surface; g.strokeStyle = K.line; g.lineWidth = 2; rrect(g, bx, y, bw, 180, 34); g.fill(); g.stroke(); txt(g, label, bx + 34, y + 62, { px: 30, color: K.dim }); txt(g, value, bx + 34, y + 134, { w: 700, px: 52, color: K.text, maxW: bw - 68 }); };
  if (!o.hide) { box(X, S.income, o.money(r.income)); box(X + bw + 30, S.saved, o.money(Math.max(0, r.saved))); }
  else { box(X, S.noSpend, `${r.noSpendDays}/${r.elapsed || r.days}`); box(X + bw + 30, S.logged, `${r.loggedDays}/${r.elapsed || r.days}`); }
  y += 270; txt(g, S.top, X, y, { px: 34, color: th.dim });
  if (!r.top.length) { y += 70; txt(g, S.none, X, y, { w: 500, px: 36, color: th.dim }); }
  r.top.forEach((c) => {
    y += 82; txt(g, o.cat(c.key), X, y, { w: 650, px: 42, color: th.text, maxW: IW * 0.55 });
    const right = o.hide ? pct(c.share) : `${o.money(c.amount)} · ${pct(c.share)}`; txt(g, right, X + IW, y, { px: 34, color: th.dim, align: 'right' });
    y += 28; g.fillStyle = th.surface; rrect(g, X, y, IW, 16, 8); g.fill();
    const gr = g.createLinearGradient(X, 0, X + IW, 0); gr.addColorStop(0, th.accent2); gr.addColorStop(1, th.accent); g.fillStyle = gr; rrect(g, X, y, Math.max(16, IW * Math.min(1, c.share / 100)), 16, 8); g.fill();
  });
  const sy = 1640; const stats = [[S.noSpend, `${r.noSpendDays}`], [S.logged, `${r.loggedDays}/${r.elapsed || r.days}`], [S.tx, String(r.txCount)]]; const cw = IW / 3;
  stats.forEach(([l, v], i) => { txt(g, v, X + cw * i, sy, { w: 800, px: 64, color: th.text }); txt(g, l, X + cw * i, sy + 48, { w: 500, px: 28, color: th.dim, maxW: cw - 12 }); });
  g.fillStyle = th.line; g.fillRect(X, 1760, IW, 2);
  txt(g, S.footer, X, 1830, { w: 500, px: 30, color: th.dim }); txt(g, 'app.revinance.app', X + IW, 1830, { w: 600, px: 30, color: th.accent, align: 'right' });
}

function card(g, o) {
  const { r, S, th } = o; background(g, th);
  // giant faded month behind
  g.save(); g.globalAlpha = th.dark ? 0.07 : 0.10; txt(g, o.monthShort.toUpperCase(), RAPOR_W / 2, 700, { w: 900, px: 420, color: th.accent, align: 'center' }); txt(g, o.year, RAPOR_W / 2, 1620, { w: 900, px: 300, color: th.accent, align: 'center' }); g.restore();
  logo(g, o, RAPOR_W / 2, 120, 330, 'center');
  // tilted card (th.ct = a contrast card: light card on a dark base, or the reverse)
  const K = th.ct ? { ...th, ...th.ct } : th;
  const cw = 820, ch = 1180, cx = (RAPOR_W - cw) / 2, cy = 330;
  g.save(); g.translate(RAPOR_W / 2, cy + ch / 2); g.rotate(-0.045); g.translate(-RAPOR_W / 2, -(cy + ch / 2));
  g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 60; g.shadowOffsetY = 30;
  const cg = g.createLinearGradient(cx, cy, cx + cw, cy + ch);
  if (K.dark) { cg.addColorStop(0, 'rgba(255,255,255,0.10)'); cg.addColorStop(1, 'rgba(255,255,255,0.03)'); } else { cg.addColorStop(0, 'rgba(255,255,255,0.85)'); cg.addColorStop(1, 'rgba(255,255,255,0.55)'); }
  if (th.ct) { const kg = g.createLinearGradient(cx, cy, cx, cy + ch); kg.addColorStop(0, th.ct.fill[0]); kg.addColorStop(1, th.ct.fill[1]); g.fillStyle = kg; } else if (K.card) { const kg = g.createLinearGradient(cx, cy, cx, cy + ch); kg.addColorStop(0, K.card[0]); kg.addColorStop(1, K.card[1]); g.fillStyle = kg; } else g.fillStyle = K.dark ? K.bg[1] : '#FBF6EC';
  rrect(g, cx, cy, cw, ch, 56); g.fill(); g.shadowColor = 'transparent';
  if (!th.ct) { g.fillStyle = cg; rrect(g, cx, cy, cw, ch, 56); g.fill(); } g.strokeStyle = K.line; g.lineWidth = 3; g.stroke();
  const ix = cx + 70, iw = cw - 140; let y = cy + 120;
  txt(g, S.kicker, ix, y, { w: 700, px: 30, color: K.accent }); y += 80; txt(g, o.monthLabel, ix, y, { w: 800, px: 66, color: K.text, maxW: iw });
  y += 150; txt(g, o.hide ? S.score : S.spent, ix, y, { px: 34, color: K.dim });
  y += 116; if (o.hide) bigScore(g, r, ix, y, 116, K.text, K.dim); else txt(g, o.money(r.spent), ix, y, { w: 800, px: 116, color: K.text, maxW: iw });
  y += 60; txt(g, o.savedLine, ix, y, { w: 500, px: 32, color: K.accent, maxW: iw });
  if (o.hide && r.score) { y += 44; txt(g, partsLine(o), ix, y, { w: 500, px: 24, color: K.dim, maxW: iw }); y -= 44; }
  // donut of top categories
  y += 90; const R = 150, dcx = ix + R, dcy = y + R; let a0 = -Math.PI / 2; const cols = [K.accent, K.accent2, K.dim];
  g.lineWidth = 46; g.strokeStyle = K.surface; g.beginPath(); g.arc(dcx, dcy, R - 23, 0, Math.PI * 2); g.stroke();
  r.top.forEach((c, i) => { const a1 = a0 + (Math.PI * 2 * c.share) / 100; g.strokeStyle = cols[i]; g.beginPath(); g.arc(dcx, dcy, R - 23, a0 + 0.03, Math.max(a0 + 0.04, a1 - 0.03)); g.stroke(); a0 = a1; });
  txt(g, r.top.length ? pct(r.top[0].share) : '—', dcx, dcy + 18, { w: 800, px: 52, color: K.text, align: 'center' });
  let ly = y + 70; const lx = ix + 2 * R + 50, lw = iw - 2 * R - 50;
  txt(g, S.top, lx, ly - 10, { px: 28, color: K.dim });
  r.top.forEach((c, i) => { ly += 74; g.fillStyle = cols[i]; g.beginPath(); g.arc(lx + 12, ly - 13, 12, 0, Math.PI * 2); g.fill(); txt(g, o.cat(c.key), lx + 38, ly, { w: 650, px: 38, color: K.text, maxW: lw - 130 }); txt(g, pct(c.share), lx + lw, ly, { w: 600, px: 32, color: K.dim, align: 'right' }); });
  y = cy + ch - 120; const st = [[S.noSpend, `${r.noSpendDays}`], [S.logged, `${r.loggedDays}/${r.elapsed || r.days}`], [S.tx, String(r.txCount)]]; const sw = iw / 3;
  g.fillStyle = K.line; g.fillRect(ix, y - 90, iw, 2);
  st.forEach(([l, v], i) => { txt(g, v, ix + sw * i, y, { w: 800, px: 54, color: K.text }); txt(g, l, ix + sw * i, y + 44, { w: 500, px: 24, color: K.dim, maxW: sw - 10 }); });
  g.restore();
  if (o.name) txt(g, o.name, RAPOR_W / 2, 1700, { w: 600, px: 38, color: th.text, align: 'center', maxW: 800 });
  txt(g, 'app.revinance.app', RAPOR_W / 2, 1770, { w: 600, px: 30, color: th.accent, align: 'center' });
}

function receipt(g, o) {
  const { r, S, th } = o; background(g, th);
  const px = 150, pw = RAPOR_W - 2 * px, py = 150, ph = 1560; const ink = th.ct ? th.ct.text : '#2A2118', inkDim = th.ct ? th.ct.dim : 'rgba(42,33,24,0.55)';
  // paper with zig-zag bottom
  g.save(); g.shadowColor = 'rgba(0,0,0,0.40)'; g.shadowBlur = 50; g.shadowOffsetY = 24;
  g.beginPath(); g.moveTo(px, py); g.lineTo(px + pw, py); g.lineTo(px + pw, py + ph);
  const teeth = 18, tw = pw / teeth; for (let i = teeth; i > 0; i--) { g.lineTo(px + tw * (i - 0.5), py + ph + 26); g.lineTo(px + tw * (i - 1), py + ph); }
  g.closePath(); if (th.ct) { const pg = g.createLinearGradient(0, py, 0, py + ph); pg.addColorStop(0, th.ct.fill[0]); pg.addColorStop(1, th.ct.fill[1]); g.fillStyle = pg; } else g.fillStyle = '#F7F1E5'; g.fill(); g.restore();
  const ix = px + 64, iw = pw - 128, cx = RAPOR_W / 2; let y = py + 110;
  logo(g, { ...o, onPaper: true, th: { ...th, accent: '#8A6635' } }, cx, y - 46, 420, 'center');
  y += 100; txt(g, S.kicker, cx, y, { w: 700, px: 30, color: ink, align: 'center', fam: MONO });
  y += 52; txt(g, o.monthLabel.toUpperCase(), cx, y, { w: 700, px: 40, color: ink, align: 'center', fam: MONO, maxW: iw });
  if (o.name) { y += 44; txt(g, o.name, cx, y, { w: 500, px: 28, color: inkDim, align: 'center', fam: MONO, maxW: iw }); }
  const dash = () => { y += 44; g.strokeStyle = inkDim; g.setLineDash([12, 10]); g.lineWidth = 2; g.beginPath(); g.moveTo(ix, y); g.lineTo(ix + iw, y); g.stroke(); g.setLineDash([]); y += 14; };
  const line = (l, v, bold) => { y += 54; txt(g, l, ix, y, { w: bold ? 800 : 500, px: bold ? 36 : 32, color: ink, fam: MONO, maxW: iw * 0.6 }); txt(g, v, ix + iw, y, { w: bold ? 800 : 600, px: bold ? 36 : 32, color: ink, align: 'right', fam: MONO }); };
  dash();
  if (!r.top.length) line(S.none, '');
  r.top.forEach((c) => line(o.cat(c.key).toUpperCase(), o.hide ? pct(c.share) : o.money(c.amount)));
  dash();
  line(S.spent.toUpperCase(), o.hide ? '•••' : o.money(r.spent), true);
  line(S.income.toUpperCase(), money(o, r.income));
  line(S.saved.toUpperCase(), o.hide ? (r.savedPct == null ? '—' : pct(Math.max(0, r.savedPct))) : o.money(Math.max(0, r.saved)));
  if (o.hide) { dash(); line(S.score.toUpperCase(), r.score ? `${r.score.score}/100` : '—', true); if (r.score) r.score.parts.forEach((p) => line(`  ${S.part[p.key].toUpperCase()}`, `${p.pts}/${p.max}`)); }
  dash();
  line(S.noSpend.toUpperCase(), String(r.noSpendDays)); line(S.logged.toUpperCase(), `${r.loggedDays}/${r.elapsed || r.days}`); line(S.tx.toUpperCase(), String(r.txCount));
  dash();
  // barcode
  y += 40; let bx = ix + 40; const seed = String(r.monthKey).split('').reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7);
  for (let i = 0; bx < ix + iw - 40; i++) { const w = 3 + ((seed >> (i % 24)) & 3) * 3; if (i % 2 === 0) { g.fillStyle = ink; g.fillRect(bx, y, w, 120); } bx += w + 3; }
  y += 180; txt(g, S.thanks, cx, y, { w: 700, px: 30, color: ink, align: 'center', fam: MONO, maxW: iw });
  y += 46; txt(g, 'app.revinance.app', cx, y, { w: 500, px: 28, color: inkDim, align: 'center', fam: MONO });
}

function spotlight(g, o) {
  const { r, S, th } = o; background(g, th);
  // geometric arcs
  g.save(); g.strokeStyle = th.accent; g.globalAlpha = 0.25; g.lineWidth = 6;
  [520, 640, 760].forEach((rad) => { g.beginPath(); g.arc(RAPOR_W + 60, 520, rad, Math.PI * 0.55, Math.PI * 1.25); g.stroke(); });
  g.globalAlpha = 1; g.restore();
  const X = 96, IW = RAPOR_W - 2 * X; let y = 190;
  txt(g, o.monthLabel, X, y, { w: 700, px: 40, color: th.accent });
  y += 200; txt(g, S.sp1, X, y, { w: 800, px: 96, color: th.text, maxW: IW });
  y += 104; txt(g, o.hide ? S.sp2Score : S.sp2, X, y, { w: 800, px: 96, color: th.text, maxW: IW });
  y += 200; if (o.hide) bigScore(g, r, X, y, 190, th.accent, th.dim); else txt(g, o.money(r.spent), X, y, { w: 900, px: 190, color: th.accent, maxW: IW });
  y += 90; txt(g, o.hide ? o.savedLine : S.spTail, X, y, { w: 600, px: 44, color: th.dim, maxW: IW });
  y += 190; txt(g, S.sp3, X, y, { w: 700, px: 54, color: th.text, maxW: IW });
  y += 130; txt(g, r.top.length ? o.cat(r.top[0].key) : '—', X, y, { w: 900, px: 130, color: th.text, maxW: IW });
  if (r.top.length) { y += 70; txt(g, S.spShare(Math.round(r.top[0].share)), X, y, { w: 600, px: 40, color: th.accent, maxW: IW }); }
  // chips
  y = 1560; const chips = [`${r.noSpendDays} ${S.noSpendShort}`, `${r.loggedDays}/${r.elapsed || r.days} ${S.loggedShort}`, `${r.txCount} ${S.txShort}`];
  let cx = X; chips.forEach((c) => { g.font = F(700, 34); const w = g.measureText(c).width + 60; if (cx + w > X + IW) { cx = X; y += 96; } g.fillStyle = th.ct ? th.ct.fill[0] : th.surface; g.strokeStyle = th.ct ? th.ct.line : th.line; g.lineWidth = 2; rrect(g, cx, y - 54, w, 76, 38); g.fill(); g.stroke(); txt(g, c, cx + 30, y - 4, { w: 700, px: 34, color: th.ct ? th.ct.text : th.text }); cx += w + 18; });
  logo(g, o, X, 1760, 330);
  txt(g, 'app.revinance.app', X + IW, 1800, { w: 600, px: 30, color: th.dim, align: 'right' });
}

const DRAW = { summary, card, receipt, spotlight };
// o: { r, S, cat, money, monthLabel, monthShort, year, name, savedLine, layout, theme, hide, logo, scale }
export function drawRaporCard(canvas, o) {
  const s = o.scale || 1; canvas.width = Math.round(RAPOR_W * s); canvas.height = Math.round(RAPOR_H * s);
  const g = canvas.getContext('2d'); if (!g) return;
  g.setTransform(s, 0, 0, s, 0, 0); g.textBaseline = 'alphabetic';
  const th = RAPOR_THEMES[o.theme] || RAPOR_THEMES.smoke;
  (DRAW[o.layout] || summary)(g, { ...o, th });
}
// shared with the rank card (rankDraw.js)
export { rrect, txt, fit, background, logo, F };
