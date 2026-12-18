import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
const id = 'd' + process.pid;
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
// start: hidden behind a rock, hunter 45 km off knows where you are, torpedo bursts on the rock now
for (const mode of [
  'no burst, sit still',
  'stay put',
  'dash in the flash, then dark',
  'dash late, after the flash',
  'dash and keep burning',
]) {
  const N = 30,
    re = [],
    kill = [],
    gone = [];
  for (let i = 0; i < N; i++) {
    const w = S.make(300);
    w.s.nose = any();
    w.lidar = false;
    const k = w.rocks.filter((k) => k.r > 5 && L3(sub(k.p, w.s.p)) < 90)[0] || w.rocks[0],
      dir = any();
    w.s.p = mad(k.p, dir, k.r + 3);
    w.s.v = [0, 0, 0];
    w.t.state = 'gone';
    const e = E.arrive(w);
    e.p = mad(k.p, dir, -180);
    e.v = [0, 0, 0];
    e.est = { p: [...w.s.p], v: [0, 0, 0] };
    e.q = 0.8;
    e.seen = w.time;
    e.state = 'stalk';
    e.until = 1e9;
    S.fill?.(w, 1e9);
    for (let j = 0; j < 40; j++) S.step(w, 0.01);
    w.t.p = mad(k.p, dir, -k.r);
    if (mode[0] !== 'n') S.burst(w, k);
    w.ev.length = 0;
    const t0 = w.time;
    let first = null,
      aim = unit(mad(any(), dir, 0.3)),
      flat = unit(mad(aim, unit(sub(e.p, w.s.p)), -dot3(aim, unit(sub(e.p, w.s.p)))));
    while (w.time - t0 < 3.6 * 150 && !w.over) {
      const a = w.time - t0;
      let thr = 0;
      if (mode.startsWith('dash')) {
        const s = mode.includes('late') ? 16 : 0;
        thr = a > s && (a < s + 8 || mode.includes('keep')) ? 1 : 0;
      }
      const V = L3(w.s.v);
      let ai = flat;
      if (V > 1 && !thr)
        for (const q of S.near(w, w.s.p, 2, w.s)) {
          const c = sub(q.p, w.s.p),
            al = dot3(c, w.s.v) / V;
          if (al > 0 && al < V * 4) {
            const o = mad(c, w.s.v, -al / V),
              m = L3(o) || 0.01;
            if (m < q.r + 0.5) {
              ai = mul(o, -1 / m);
              thr = 0.25;
              break;
            }
          }
        }
      S.helm(w.s, 0.05, ai, thr, 0, 'Mixed', 0, false);
      S.step(w, 0.05);
      E.hunt(w, 0.05);
      w.ev.length = 0;
      if (first === null && w.foe?.sees && a > 1) first = a / 3.6;
      if (!w.foe) break;
    }
    re.push(first ?? 150);
    kill.push(w.over ? 1 : 0);
    gone.push(w.foe ? 0 : 1);
  }
  re.sort((a, b) => a - b);
  console.log(
    mode.padEnd(32),
    `finds you again: median ${re[N >> 1].toFixed(0)}s, quickest quarter ${re[N >> 2].toFixed(0)}s | dead within 150s ${Math.round((kill.reduce((a, b) => a + b) / N) * 100)}% | shaken off ${Math.round((gone.reduce((a, b) => a + b) / N) * 100)}%`,
  );
}
