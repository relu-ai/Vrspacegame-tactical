import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
const id = 'g' + process.pid;
for (const f of ['sim', 'enemy'])
  fs.writeFileSync(
    `tmp/${f}${id}.mjs`,
    fs.readFileSync(`src/${f}.js`, 'utf8').replace('./sim.js', `./sim${id}.mjs`).replace('REACH=14', 'REACH=6'),
  );
const S = await import(`../../tmp/sim${id}.mjs`),
  E = await import(`../../tmp/enemy${id}.mjs`),
  { L3, sub, mad, mul, dot3 } = S;
const unit = (a) => mul(a, 1 / (L3(a) || 1)),
  any = () => {
    let v;
    do v = [0, 0, 0].map(() => Math.random() * 2 - 1);
    while (L3(v) > 1);
    return unit(v);
  };
const pct = (a, p) => {
  a = [...a].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, (a.length * p) | 0)].toFixed(2);
};
const rep = (n, F, Q) =>
  console.log(
    n.padEnd(40),
    `felt p50 ${pct(F, 0.5)} p90 ${pct(F, 0.9)} p99 ${pct(F, 0.99)} max ${pct(F, 1)} | vision effect: over .15 ${((Q.filter((q) => q > 0.15).length / Q.length) * 100).toFixed(0)}% of time, over .5 ${((Q.filter((q) => q > 0.5).length / Q.length) * 100).toFixed(0)}%, peak ${pct(Q, 1)}`,
  );
// chasing: hand-like steering with wobble, trigger held, weaving round rocks
for (const [n, thr, wob] of [
  ['steady chase, half trigger', 0.5, 0.12],
  ['hard chase, weaving, 85%', 0.84, 0.3],
  ['frantic, full trigger', 1, 0.5],
]) {
  const F = [],
    Q = [];
  for (let i = 0; i < 8; i++) {
    const w = S.make(300);
    w.t.state = 'gone';
    w.s.nose = any();
    const e = E.arrive(w, 120);
    e.cool = 1e9;
    let aim = w.s.nose,
      tgt = aim,
      tt = 0;
    while (w.time < 3.6 * 60) {
      if (w.time - tt > 3.6 * 0.9) {
        tt = w.time;
        tgt = unit(mad(unit(sub(e.p, w.s.p)), any(), wob));
      }
      const V = L3(w.s.v);
      let g = tgt;
      if (V > 1)
        for (const k of S.near(w, w.s.p, 2, w.s)) {
          const c = sub(k.p, w.s.p),
            al = dot3(c, w.s.v) / V;
          if (al > 0 && al < V * 7) {
            const o = mad(c, w.s.v, -al / V),
              m = L3(o) || 0.01;
            if (m < k.r + 1.5) {
              g = unit(mad(mul(w.s.v, 1 / V), o, -0.9 / m));
              break;
            }
          }
        }
      aim = unit(mad(aim, sub(g, aim), 0.05 * 1.6));
      S.helm(w.s, 0.05, aim, thr, 0, 'Mixed', w.strain * 0.35, false);
      S.step(w, 0.05);
      E.hunt(w, 0.05);
      e.cool = 1e9;
      w.ev.length = 0;
      if (w.time > 15) {
        F.push(w.felt);
        Q.push(w.strain);
      }
    }
  }
  rep(n, F, Q);
}
for (const [n, v0, thr, ang, rep2] of [
  ['180 full trigger from top speed', 13, 1, 180, 1],
  ['180 full trigger from 2 km/s', 8, 1, 180, 1],
  ['180 half trigger from 2 km/s', 8, 0.5, 180, 1],
  ['two 180s back to back', 13, 1, 180, 2],
  ['90 snap, full', 13, 1, 90, 1],
  ['90 snap, half', 8, 0.5, 90, 1],
  ['full brake from top speed', 13, 0, 0, 1],
  ['full burn from rest', 0, 1, 0, 1],
]) {
  const w = S.make(300);
  w.t.state = 'gone';
  w.s.nose = [0, 0, -1];
  w.s.v = [0, 0, -v0];
  const F = [],
    Q = [];
  const h = 0.03;
  let o = [];
  for (let j = 0; j < rep2; j++) {
    const a = ((ang + (j % 2 ? 180 : 0)) * Math.PI) / 180,
      aim = unit([Math.sin(a) + 0.02, 0, -Math.cos(a)]);
    for (let i = 0; i < (3.6 * 4) / h; i++) {
      w.rocks = [];
      S.helm(w.s, h, aim, thr, n.includes('brake') ? 1 : 0, 'Mixed', w.strain * 0.35, false);
      const I = w.s.p.map((v) => Math.round(v / 26));
      w.fillAt = { I, i: 1e9 };
      S.step(w, h);
      w.rocks = [];
      F.push(w.felt);
      Q.push(w.strain);
      if (i % Math.round(1.8 / h) === 0) o.push(w.strain.toFixed(2));
    }
  }
  console.log(
    n.padEnd(40),
    `felt max ${pct(F, 1)} time over 1: ${((F.filter((f) => f > 1).length * h) / 3.6).toFixed(1)}s over 1.5: ${((F.filter((f) => f > 1.5).length * h) / 3.6).toFixed(1)}s over 2: ${((F.filter((f) => f > 2).length * h) / 3.6).toFixed(1)}s | every .5s ${o.join(' ')}`,
  );
}
