import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
fs.mkdirSync('tmp', { recursive: true });
for (const f of ['sim', 'enemy'])
  fs.writeFileSync(
    `tmp/${f}${process.pid}.mjs`,
    fs.readFileSync(`src/${f}.js`, 'utf8').replace('./sim.js', `./sim${process.pid}.mjs`).replace('REACH=14', 'REACH=5'),
  );
const S = await import(`../../tmp/sim${process.pid}.mjs`),
  E = await import(`../../tmp/enemy${process.pid}.mjs`),
  { L3, sub, mad, mul, dot3, K, KM } = S;
Object.assign(K, JSON.parse(process.argv[3] || '{}'));
Object.assign(E.FOE, JSON.parse(process.argv[4] || '{}'));
const any = () => {
    let v;
    do v = [0, 0, 0].map(() => Math.random() * 2 - 1);
    while (L3(v) > 1);
    return mul(v, 1 / L3(v));
  },
  N = +process.argv[2] || 60,
  T = 3.6 * (+process.argv[6] || 240);
// bots: what each does with aim, throttle and scan
const ALL = {
  'parked, scanning': () => ({ thr: 0, scan: 1 }),
  'cruising, scanning': () => ({ thr: 0.5, scan: 1 }),
  'cruising, silent': () => ({ thr: 0.5, scan: 0 }),
  'burn and coast, silent': () => ({ thr: 0.6, scan: 0, duty: 0.2 }),
  'parked, silent': () => ({ thr: 0, scan: 0 }),
  'careful: coasts, dodges late': () => ({ thr: 0.6, scan: 0, duty: 0.2, dodge: 1 }),
  'careless but dodges': () => ({ thr: 0.5, scan: 1, dodge: 1 }),
};
ALL['one burn, then coast dark'] = () => ({ thr: 0.84, scan: 0, once: 16 });
ALL['coast, small turn each minute'] = () => ({ thr: 0.84, scan: 0, once: 16, nudge: 1 });
ALL['uses cover, silent'] = () => ({ thr: 0.6, scan: 0, duty: 0.3, cover: 1 });
ALL['uses cover, scanning'] = () => ({ thr: 0.5, scan: 1, cover: 1 });
ALL['hides from the light'] = () => ({ thr: 0.35, scan: 0, duty: 0.35, cover: 1, wary: 1 });
ALL['freezes, and goes quiet when hunted'] = () => ({ thr: 0.5, scan: 0, freeze: 1, hush: 1 });
ALL['freezes for each pulse'] = () => ({ thr: 0.5, scan: 0, freeze: 1 });
const only = process.argv[5],
  bots = Object.fromEntries(Object.entries(ALL).filter(([k]) => !only || k.includes(only)));
for (const n in bots) {
  const st = {};
  const add = (k, v) => (st[k] ??= []).push(v);
  for (let i = 0; i < N; i++) {
    const w = S.make(130 / KM);
    w.t.state = 'gone';
    w.s.nose = [0, 0, -1];
    E.arrive(w);
    const b = bots[n]();
    w.lidar = false;
    let aim = any(),
      tt = 0,
      c1 = null,
      c2 = null,
      f1 = null,
      hit = null,
      seeT = 0,
      maxQ = 0,
      shots = 0,
      turn = 0;
    while (w.time < T) {
      const h = 0.05;
      w.lidar = !!b.scan && w.time % 40 < 3;
      let thr = b.thr;
      if (b.duty && w.time % 45 > 45 * b.duty) thr = 0;
      if (b.once) {
        thr = w.time < b.once || (b.nudge && w.time % 216 < 4) ? b.thr : 0;
      }
      if (!b.once && w.time - tt > 50) {
        tt = w.time;
        aim = S.mul(mad(aim, any(), 0.7), 1);
        aim = mul(aim, 1 / L3(aim));
      }
      const V = L3(w.s.v);
      if (b.dodge && w.t.state === 'live' && !w.blind) {
        const e = S.tgo(w);
        if (e < 9 && w.time > turn) {
          const u = sub(w.s.p, w.t.p),
            q = any();
          aim = mad(q, u, -dot3(q, u) / dot3(u, u));
          aim = mul(aim, 1 / L3(aim));
          turn = w.time + 8;
        }
        if (e < 9) thr = 0.84;
      }
      let hid = false;
      if (b.cover) {
        const f =
          w.t.state === 'live'
            ? w.t.p
            : w.foe?.open && (w.foe.lock || (b.wary && w.foe.off < 0.3 && w.foe.R < 440))
              ? w.foe.p
              : null;
        if (f) ((b.hide = w.time + 14), (b.from = f));
        if (w.time < (b.hide || 0)) {
          const from = w.t.state === 'live' ? w.t.p : w.foe?.p || b.from;
          let best = null;
          for (const k of S.near(w, w.s.p, 4, w.s)) {
            const u = sub(k.p, from),
              a = mul(u, 1 / L3(u)),
              p = mad(k.p, a, k.r + 3),
              D = L3(sub(p, w.s.p));
            if (!best || D < best.D) best = { p, D };
          }
          if (best) {
            hid = true;
            const g = sub(best.p, w.s.p),
              D = L3(g),
              dv = sub(mul(g, Math.min(12, Math.sqrt(D * 1.6)) / (D || 1)), w.s.v),
              l = L3(dv);
            aim = mul(dv, 1 / (l || 1));
            thr = Math.min(0.95, l * 0.5);
          }
        }
      }
      if (V > 1 && !hid)
        for (const k of w.rocks) {
          const q = sub(k.p, w.s.p),
            al = dot3(q, w.s.v) / V;
          if (al > 0 && al < V * 5) {
            const o = mad(q, w.s.v, -al / V),
              m = L3(o) || 1e-6;
            if (m < k.r + 1) {
              aim = mul(o, -1 / m);
              if (al < V * 3) thr = Math.max(thr, 0.5);
              break;
            }
          }
        }
      if (b.hush && w.foe?.light) thr = 0;
      if (b.freeze && w.foe?.wave && w.time - w.foe.wave.t > L3(sub(w.s.p, w.foe.wave.p)) / 64 - 2) thr = 0;
      S.helm(w.s, h, aim, thr, 0, 'Mixed', w.strain, w.out > 0);
      S.step(w, h);
      E.hunt(w, h);
      const e = w.foe;
      if (e) {
        if (e.sees && c1 == null) c1 = w.time;
        if (w.spot?.see) {
          seeT += h;
          c2 ??= w.time;
        }
        maxQ = Math.max(maxQ, e.q);
      }
      st.air = Math.max(st.air || 0, (w.ts || []).length);
      for (const x of w.ev)
        if (x === 'launch') {
          shots++;
          f1 ??= w.time;
        }
      w.ev.length = 0;
      if (w.over) {
        hit = w.time;
        break;
      }
    }
    add('c1', c1);
    add('c2', c2);
    add('f1', f1);
    add('hit', hit);
    add('shots', shots);
    add('see', seeT / w.time);
    add('bump', w.foe?.log.bump || 0);
    add('dust', w.foe?.log.dust || 0);
    add('spt', w.foe?.log.spotted || 0);
    add('smash', w.dead?.size || 0);
    add('flush', w.foe?.log.flush || 0);
    add('gone', w.foe ? 0 : 1);
    add('R', w.foe?.R || 0);
    add('ping', w.foe?.log.ping || 0);
  }
  const med = (k) => {
      const a = st[k].filter((v) => v != null).sort((x, y) => x - y);
      return a.length ? (a[a.length >> 1] / 3.6).toFixed(0) + 's in ' + Math.round((a.length / N) * 100) + '%' : 'never';
    },
    avg = (k) => st[k].reduce((a, v) => a + (v || 0), 0) / N;
  console.log(
    n.padEnd(30),
    'most in air',
    st.air,
    'it hears you',
    med('c1').padEnd(12),
    '| you see it',
    med('c2').padEnd(12),
    '| fires',
    med('f1').padEnd(12),
    '| hit',
    med('hit').padEnd(12),
    '| shots',
    avg('shots').toFixed(1),
    'visible',
    Math.round(avg('see') * 100) + '%',
    'bumps',
    avg('bump').toFixed(1),
    'pings',
    avg('ping').toFixed(1),
    'flush',
    avg('flush').toFixed(1),
    'dust',
    avg('dust').toFixed(1),
    'spotted',
    avg('spt').toFixed(1),
    'smashed',
    avg('smash').toFixed(1),
    'lost',
    avg('gone').toFixed(2),
    'R km',
    Math.round(avg('R') * KM),
  );
}
