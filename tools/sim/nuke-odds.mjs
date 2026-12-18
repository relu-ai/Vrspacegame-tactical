import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
fs.mkdirSync('tmp', { recursive: true });
const tag = 't' + process.pid;
fs.writeFileSync(`tmp/${tag}.mjs`, fs.readFileSync('src/sim.js', 'utf8').replace('REACH=14', 'REACH=5'));
const S = await import(`../../tmp/${tag}.mjs`);
fs.unlinkSync(`tmp/${tag}.mjs`);
const { L3, sub, mad, mul, dot3, K } = S;
const unit = (a) => mul(a, 1 / (L3(a) || 1)),
  any = () => {
    let v;
    do v = [0, 0, 0].map(() => Math.random() * 2 - 1);
    while (L3(v) > 1);
    return unit(v);
  };
const P0 = {
  still: {},
  straight: { t: 0.5 },
  weave: { t: 0.5, w: 7 },
  'late break': { t: 0.5, b: 5, f: 1 },
  'half break': { t: 0.5, b: 5, f: 1, hf: 1 },
  'early break': { t: 0.5, b: 11, f: 1 },
  cover: { t: 0.84, c: 1 },
  'late cover': { t: 0.5, c: 1, l: 8 },
};
const P = Object.fromEntries(Object.entries(P0).filter(([k]) => /still|late|cover|weave|half/.test(k)));
for (const cfg of process.argv.length > 2 ? process.argv.slice(2) : ['{}']) {
  Object.assign(K, JSON.parse(cfg));
  const out = [];
  for (const n in P) {
    const N = 70,
      b = P[n];
    const DD = [];
    let c = {},
      T = 0,
      ps = 0,
      H = 0,
      HN = 0;
    for (let i = 0; i < N; i++) {
      const w = S.make(300);
      w.s.nose = any();
      w.s.v = b.t ? mul(w.s.nose, 7) : [0, 0, 0];
      let aim = w.s.nose,
        tt = 0,
        br = 0;
      while (w.t.state === 'live' && !w.over) {
        const h = 0.05,
          s = w.s,
          t = w.t,
          d = sub(s.p, t.p),
          R = L3(d),
          cl = dot3(d, sub(t.v, s.v)) / R,
          e = R / Math.max(cl, 3);
        let thr = b.t || 0;
        if (b.w && w.time - tt > b.w) {
          tt = w.time;
          aim = any();
        }
        if (b.b && e < b.b && cl > 0 && w.time > br) {
          const u = mul(d, 1 / R),
            q = any();
          let p = unit(mad(q, u, -dot3(q, u)));
          if (dot3(p, s.v) > 0) p = mul(p, -1);
          aim = p;
          br = w.time + b.b * 1.3;
        }
        if (b.b && w.time < br) thr = b.hf ? 0.6 : 1;
        if (b.c && (!b.l || e < b.l || br)) {
          br = 1;
          let best = null;
          for (const k of S.near(w, s.p, 4, s)) {
            const a = unit(sub(k.p, t.p)),
              p = mad(k.p, a, k.r + 3),
              D = L3(sub(p, s.p));
            if (!best || D < best.D) best = { p, D };
          }
          if (best) {
            const g = sub(best.p, s.p),
              D = L3(g),
              want = mul(g, Math.min(12, Math.sqrt(D * 1.6)) / (D || 1)),
              dv = sub(want, s.v);
            aim = unit(dv);
            thr = Math.min(0.95, L3(dv) * 0.5);
          }
        }
        const V = L3(s.v);
        if (V > 1 && !b.c)
          for (const k of S.near(w, s.p, 2, s)) {
            const E = sub(k.p, s.p),
              al = dot3(E, s.v) / V;
            if (al > 0 && al < V * 5) {
              const q = mad(E, s.v, -al / V),
                m = L3(q) || 1e-6;
              if (m < k.r + 1) {
                aim = mul(q, -1 / m);
                break;
              }
            }
          }
        S.helm(s, h, aim, thr, 0, 'Mixed', w.strain * 0.35, false);
        S.step(w, h);
        if (w.ev.includes('burst')) DD.push(L3(sub(w.clouds.at(-1).p, w.s.p)) / 4);
        for (const x of w.ev) if (x === 'pass') ps++;
        w.ev.length = 0;
      }
      for (let j = 0; j < 90 && !w.over; j++) {
        S.helm(w.s, 0.05, aim, 0, 0, 'Mixed', 0, false);
        S.step(w, 0.05);
      }
      if (!w.over) {
        H += 1 - w.hull;
        HN++;
      }
      const o = w.over || w.t.state;
      c[o] = (c[o] || 0) + 1;
      T += w.time - w.t.at;
    }
    out.push(
      `${n} ${Math.round(((c.hit || 0) / N) * 100)}% (${(T / N / 3.6).toFixed(0)}s, bursts at ${DD.sort((a, b) => a - b)[DD.length >> 2]?.toFixed(1)}/${DD[DD.length >> 1]?.toFixed(1)}/${DD[(DD.length * 3) >> 2]?.toFixed(1)} km, survivors lose ${HN ? ((H / HN) * 100).toFixed(0) : '-'}%)`,
    );
  }
  console.log(cfg, out.join(' | '));
}
