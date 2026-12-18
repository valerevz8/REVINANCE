// Rank-up sound: a short, soft bell arpeggio that settles into a warm major-9 chord with a quiet shimmer on top.
// Synthesised with Web Audio (no audio file to download). Works on any AudioContext, including an OfflineAudioContext
// so the same code can be rendered to a file for review.

const NOTE = { G4: 392.0, D5: 587.33, G5: 783.99, B5: 987.77, D6: 1174.66, Fs6: 1479.98, G6: 1567.98, A6: 1760.0 };
// bell partials: [frequency ratio, level, decay factor]
const PARTIALS = [[1, 1, 1], [2, 0.32, 0.6], [3, 0.12, 0.42], [4.16, 0.05, 0.3]];

export const CHIME_LENGTH = 3.2; // seconds, tail included

export function playRankUpChime(ac, { at, out, volume = 0.34 } = {}) {
  if (!ac) return;
  const t0 = at != null ? at : ac.currentTime + 0.03;
  const dest = out || ac.destination;
  const master = ac.createGain(); master.gain.value = volume;
  const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 6500; tone.Q.value = 0.4;
  master.connect(tone); tone.connect(dest);
  // a small room: two damped echoes, quiet
  const send = ac.createGain(); send.gain.value = 0.22; master.connect(send);
  [[0.13, 0.5], [0.29, 0.28]].forEach(([dt, g]) => {
    const d = ac.createDelay(1); d.delayTime.value = dt; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2800; const gg = ac.createGain(); gg.gain.value = g;
    send.connect(d); d.connect(lp); lp.connect(gg); gg.connect(tone);
  });
  const bell = (f, t, len, vel) => {
    PARTIALS.forEach(([r, lvl, dec]) => {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f * r;
      const g = ac.createGain(); const end = t + len * dec;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel * lvl, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, end);
      o.connect(g); g.connect(master); o.start(t); o.stop(end + 0.05);
    });
  };
  // rising arpeggio
  [['D5', 0], ['G5', 0.1], ['B5', 0.2], ['D6', 0.3]].forEach(([n, dt], i) => bell(NOTE[n], t0 + dt, 1.3, 0.34 + i * 0.03));
  // the landing chord, soft and long
  [['G4', 0.22], ['D5', 0.2], ['B5', 0.18], ['Fs6', 0.12]].forEach(([n, v]) => bell(NOTE[n], t0 + 0.46, 2.6, v));
  // shimmer
  [['G6', 0.5], ['A6', 0.58], ['D6', 0.66]].forEach(([n, dt]) => bell(NOTE[n], t0 + dt, 0.9, 0.07));
}
