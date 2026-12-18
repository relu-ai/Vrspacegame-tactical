// How heavy do the ships feel? Turn and stop times for each hull, then how the hunter really flies in a chase.
import fs from 'fs';
fs.mkdirSync('tmp/h', { recursive: true });
for (const f of ['sim', 'enemy'])
  fs.writeFileSync(`tmp/h/${f}.mjs`, fs.readFileSync(`src/${f}.js`, 'utf8').replace(/\.\/sim\.js/g, './sim.mjs'));
const S = await import('../../tmp/h/sim.mjs'),
  E = await import('../../tmp/h/enemy.mjs');
for (const [n, H] of Object.entries(S.HULLS))
  for (const deg of [30, 90, 179]) {
    const g = (deg * Math.PI) / 180,
      o = { nose: [0, 0, -1] },
      goal = [Math.sin(g), 0, -Math.cos(g)];
    let t = 0,
      over = 0,
      at = null;
    while (t < 200) {
      S.spin(o, goal, 0.03, H.turn, H.spin);
      t += 0.03;
      const a = Math.acos(Math.min(1, S.dot3(o.nose, goal)));
      if (a < 0.03 && at === null) at = t;
      if (at !== null) over = Math.max(over, a);
    }
    console.log(
      n.padEnd(7),
      `turn ${deg} degrees: ${(at / 3.6).toFixed(1)} s, then strays ${((over * 180) / Math.PI).toFixed(1)}`,
    );
  }
let T = 0,
  turn = 0,
  burn = 0,
  slide = 0,
  V = 0,
  peak = 0,
  bump = 0;
for (let i = 0; i < 25; i++) {
  const w = S.make(520);
  w.t.state = 'gone';
  w.s.nose = [0, 0, -1];
  E.arrive(w);
  while (w.time < 900 && w.foe) {
    S.helm(w.s, 0.05, [0, 0, -1], w.time % 120 < 30 ? 0.4 : 0, 0, 'Mixed');
    S.step(w, 0.05);
    w.over = null;
    E.hunt(w, 0.05);
    const e = w.foe;
    if (!e) break;
    T++;
    const r = S.L3(e.om || [0, 0, 0]);
    if (r > 0.02) turn++;
    peak = Math.max(peak, r);
    if (e.main > 0.05) burn++;
    if (S.L3(e.slide) > 0.25) slide++;
    V += S.L3(e.v);
  }
  bump += w.foe?.log.bump || 0;
}
const p = (x) => ((100 * x) / T).toFixed(0) + '%';
console.log(
  `hunter in play: turning ${p(turn)}, main engine ${p(burn)}, side thrusters ${p(slide)}, mean speed ${((V / T) * 0.25 * 3.6).toFixed(1)} km/s of play,`,
  `fastest turn ${((peak * 3.6 * 180) / Math.PI).toFixed(0)} degrees/s, rock knocks per 4 minutes ${(bump / 25).toFixed(1)}`,
);
