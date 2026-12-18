import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
const id = 'l' + process.pid;
for (const f of ['sim', 'enemy'])
  fs.writeFileSync(
    `tmp/${f}${id}.mjs`,
    fs.readFileSync(`src/${f}.js`, 'utf8').replace('./sim.js', `./sim${id}.mjs`).replace('REACH=14', 'REACH=5'),
  );
const S = await import(`../../tmp/sim${id}.mjs`),
  E = await import(`../../tmp/enemy${id}.mjs`),
  { L3, sub, mad, mul } = S;
for (const [n, D, thr] of [
  ['30 km, you parked', 120, 0],
  ['30 km, you cruising', 120, 0.4],
  ['15 km, you parked', 60, 0],
  ['60 km, you cruising', 240, 0.4],
  ['first arrival', 0, 0.3],
]) {
  const first = [],
    gap = [];
  for (let i = 0; i < 8; i++) {
    const w = S.make(300);
    w.t.state = 'gone';
    w.s.nose = [0, 0, -1];
    const e = D ? E.arrive(w, D) : E.arrive(w);
    let seen = 0,
      last = null,
      f = null;
    while (w.time < 3.6 * 80) {
      S.helm(w.s, 0.05, [Math.sin(w.time / 30), 0, -Math.cos(w.time / 30)], thr, 0, 'Mixed', 0, false);
      S.step(w, 0.05);
      w.hull = 1;
      w.over = null;
      E.hunt(w, 0.05);
      if (!w.foe) break;
      if (w.foe.open) seen += 0.05;
      for (const x of w.ev)
        if (x === 'launch') {
          if (f === null) {
            f = seen / 3.6;
          } else if (last !== null) gap.push((w.time - last) / 3.6);
          last = w.time;
        }
      w.ev.length = 0;
    }
    first.push(f ?? 80);
  }
  first.sort((a, b) => a - b);
  gap.sort((a, b) => a - b);
  console.log(
    n.padEnd(24),
    `first shot after ${first[4].toFixed(0)}s in plain sight (slowest quarter ${first[6].toFixed(0)}s) | between shots ${gap.length ? gap[gap.length >> 1].toFixed(0) : '-'}s`,
  );
}
