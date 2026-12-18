import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
fs.writeFileSync('tmp/nt.mjs', fs.readFileSync('src/sim.js', 'utf8').replace('REACH=14', 'REACH=5'));
const S = await import('../../tmp/nt.mjs'),
  { L3, sub, dot3 } = S;
// miss it on purpose: you start behind it, it is flying away from you
for (let tr = 0; tr < 4; tr++) {
  const w = S.make(300);
  w.grid = new Map([...w.grid].map(([k]) => [k, null]));
  w.rocks = [];
  w.fillAt = { I: [0, 0, 0], i: 1e9 };
  w.s.nose = [0, 0, -1];
  w.t.p = [0, 0, -45 - tr * 15];
  w.t.v = [0, 0, -16];
  w.t.n = [0, 0, -1];
  w.t.at = -9;
  w.s.p = [0, 0, 0];
  const o = [];
  let ev = '';
  for (let i = 0; i < 1600 && w.t.state === 'live'; i++) {
    S.step(w, 0.05);
    if (w.ev.length) ev += w.ev.join() + ' ';
    w.ev.length = 0;
    if (i % 60 === 0)
      o.push(
        (L3(sub(w.t.p, w.s.p)) / 4).toFixed(0) +
          'km ' +
          (dot3(w.t.n, w.t.v) < 0 ? 'flipped' : 'ahead') +
          ' ' +
          (L3(w.t.v) / 4).toFixed(1),
      );
  }
  console.log(
    'behind it:',
    o.slice(0, 14).join(' > '),
    '|',
    ev,
    'at',
    (w.time / 3.6).toFixed(0) + 's',
    'hull',
    w.hull.toFixed(2),
  );
}
