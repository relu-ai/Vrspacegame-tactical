import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
const id = 'p' + process.pid;
fs.writeFileSync(`tmp/s${id}.mjs`, fs.readFileSync('src/sim.js', 'utf8').replace('REACH=14', 'REACH=8'));
const S = await import(`../../tmp/s${id}.mjs`),
  { L3, sub, mad, mul } = S;
// many bursts in one place: does it stay sane?
const w = S.make(300);
w.t.state = 'gone';
w.s.nose = [0, 0, -1];
let T = 0,
  peak = 0,
  vm = 0,
  bad = 0,
  worst = 0;
for (let b = 0; b < 25; b++) {
  w.hull = 1;
  w.over = null;
  const c = S.near(w, w.s.p, 3).filter((k) => L3(sub(k.p, w.s.p)) - k.r > 18);
  const k = c[(Math.random() * c.length) | 0];
  if (!k) continue;
  w.t.p = mad(k.p, sub(w.s.p, k.p), (k.r - 0.1) / L3(sub(w.s.p, k.p)));
  const t0 = performance.now();
  S.burst(w, k);
  const tb = performance.now() - t0;
  let d = 0,
    kinds = new Set();
  for (let i = 0; i < 360; i++) {
    const a = performance.now();
    S.step(w, 0.05);
    const e = performance.now() - a;
    T += e;
    worst = Math.max(worst, e);
    for (const x of w.ev) kinds.add(x);
    w.ev.length = 0;
  }
  const L = w.loose;
  peak = Math.max(peak, L.length);
  for (const o of L) {
    const v = L3(o.v);
    vm = Math.max(vm, v);
    if (!isFinite(v) || !isFinite(L3(o.p))) bad++;
  }
  if (b % 4 === 0)
    console.log(
      'burst',
      b,
      'rock r',
      k.r.toFixed(1),
      'loose',
      L.length,
      'fastest',
      Math.max(...L.map((o) => L3(o.v))).toFixed(2),
      'mean',
      (L.reduce((a, o) => a + L3(o.v), 0) / L.length).toFixed(2),
      'shrap',
      w.shrap.length,
      'hull',
      (w.hull ?? 1).toFixed(2),
      'burst ms',
      tb.toFixed(1),
      [...kinds].join(','),
    );
}
console.log(
  'peak loose',
  peak,
  'max speed',
  vm.toFixed(2),
  'broken numbers',
  bad,
  'ms/step avg',
  (T / 9000).toFixed(3),
  'worst',
  worst.toFixed(1),
);
// how dangerous are splinters by distance, in the open and behind a rock
for (const D of [8, 12, 18, 26, 38]) {
  let a = 0,
    h = 0,
    dead = 0,
    N = 60;
  for (let i = 0; i < N; i++) {
    const w = S.make(300);
    w.t.state = 'gone';
    w.s.nose = [0, 0, -1];
    w.rocks = [];
    w.grid = new Map([...w.grid].map(([k]) => [k, null]));
    w.fillAt = { I: [0, 0, 0], i: 1e9 };
    w.t.p = [D, 0, 0];
    S.burst(w, null);
    w.s.v = [0, 0, 0];
    for (let j = 0; j < 160 && !w.over; j++) {
      S.step(w, 0.05);
    }
    h += 1 - w.hull;
    a += (w.hits || []).length;
    if (w.over) dead++;
  }
  console.log(
    `burst ${(D / 4).toFixed(1)} km away: ${(a / N).toFixed(1)} hits, hull lost ${((h / N) * 100).toFixed(0)}%, killed ${Math.round((dead / N) * 100)}%`,
  );
}
