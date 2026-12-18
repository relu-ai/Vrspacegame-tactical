import fs from 'node:fs';
fs.mkdirSync('tmp', { recursive: true });
const id = 'q' + process.pid;
for (const f of ['sim', 'enemy'])
  fs.writeFileSync(
    `tmp/${f}${id}.mjs`,
    fs.readFileSync(`src/${f}.js`, 'utf8').replace('./sim.js', `./sim${id}.mjs`).replace('REACH=14', 'REACH=6'),
  );
const S = await import(`../../tmp/sim${id}.mjs`),
  E = await import(`../../tmp/enemy${id}.mjs`),
  { L3, dot3 } = S;
let off = [],
  cold = 0,
  n = 0;
for (let i = 0; i < 10; i++) {
  const w = S.make(300);
  w.t.state = 'gone';
  w.s.nose = [0, 0, -1];
  const e = E.arrive(w, 200);
  while (w.time < 400) {
    e.cool = 1e9;
    S.helm(w.s, 0.05, [Math.sin(w.time / 40), 0, -Math.cos(w.time / 40)], w.time % 40 < 14 ? 0.5 : 0, 0, 'Mixed', 0, false);
    S.step(w, 0.05);
    E.hunt(w, 0.05);
    w.ev.length = 0;
    if (!w.foe) break;
    const V = L3(e.v);
    if (V > 2) off.push(Math.acos(Math.max(-1, Math.min(1, dot3(e.v, e.nose) / V))) * 57.3);
    n++;
    if (e.sig < 0.1) cold++;
  }
}
off.sort((a, b) => a - b);
console.log(
  'angle between nose and travel: median',
  off[off.length >> 1].toFixed(0),
  'p75',
  off[(off.length * 0.75) | 0].toFixed(0),
  'over 60deg',
  ((off.filter((v) => v > 60).length / off.length) * 100).toFixed(0) + '%',
  '| cold',
  ((cold / n) * 100).toFixed(0) + '%',
);
