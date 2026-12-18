// Units: km, seconds. Vectors are [x,y,z], y is up.
const KM = 0.25,
  G = 0.00981 / KM,
  GAIN = 4,
  K = {
    sa: 10 * G * GAIN, // full-trigger acceleration
    safe: 4 * G * GAIN, // acceleration at 85% trigger
    burst: 17,
    out: 8,
    quiet: 0.3 * G,
    seek: 9 / KM,
    ta: 24 * G,
    tdv: 8 / KM,
    reserve: 0.4,
    scan: 330, // your scan reaches rocks this far
    heard: 760, // pulses can be heard, and active ships found, this far
    eye: 64, // a cold ship can be seen this far
    kick: 6, // torpedo: launch speed
    tw: 1.1, // torpedo: how fast it swings its nose
    tac: 2.3, // torpedo: thruster. Stronger than yours at full, so it can follow a turn
    fuse: 3.4, // torpedo: commits when this close to impact (sim seconds)
    pass: 18, // torpedo: also commits if it will pass within this
    fuel: 80, // torpedo: burn time, then it goes off
  },
  CELL = 26,
  REACH = 18;
const len = (x, y, z) => Math.hypot(x, y, z),
  L3 = (v) => Math.hypot(v[0], v[1], v[2]),
  dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  push = (a, b, k) => {
    a[0] += b[0] * k;
    a[1] += b[1] * k;
    a[2] += b[2] * k;
  };
function hash(s, i, j, k) {
  let h = (s ^ Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647 - 58)) | 0;
  return () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x6d2b79f5) | 0;
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  };
}
// endless volume: each 26 km cube holds at most one rock, always the same one
const key = (a, b, c) => ((a + 2048) * 4096 + b + 2048) * 4096 + c + 2048,
  OFF = [];
for (let i = -REACH; i <= REACH; i++)
  for (let j = -REACH; j <= REACH; j++)
    for (let k = -REACH; k <= REACH; k++) {
      const d = i * i + j * j + k * k;
      if (d <= REACH * REACH + 3) OFF.push([i, j, k, d]);
    }
OFF.sort((a, b) => a[3] - b[3]);
// nearest cells first, a few hundred at a time so it never causes a hitch
function fill(w, n = 700) {
  const I = w.s.p.map((v) => Math.round(v / CELL)),
    f = w.fillAt;
  if (!f || f.I[0] !== I[0] || f.I[1] !== I[1] || f.I[2] !== I[2]) w.fillAt = { I, i: 0 };
  const q = w.fillAt;
  if (q.i >= OFF.length) return;
  const end = Math.min(OFF.length, q.i + n);
  for (; q.i < end; q.i++) {
    const o = OFF[q.i],
      a = I[0] + o[0],
      b = I[1] + o[1],
      c = I[2] + o[2],
      id = key(a, b, c);
    if (w.grid.has(id)) continue;
    const k = w.dead?.has(id) ? null : spawn(w.seed, a, b, c);
    w.grid.set(id, k);
    if (k) w.rocks.push(k);
  }
  if (q.i >= OFF.length) {
    const m = (REACH + 1) ** 2 + 6;
    for (const [id, o] of w.grid) {
      const c = (id % 4096) - 2048,
        b = (Math.floor(id / 4096) % 4096) - 2048,
        a = Math.floor(id / 16777216) - 2048;
      if ((a - I[0]) ** 2 + (b - I[1]) ** 2 + (c - I[2]) ** 2 > m) {
        if (o && w.drop) w.drop(o);
        w.grid.delete(id);
      }
    }
    w.rocks = [...w.grid.values()].filter(Boolean).concat(w.loose || []);
  }
}
function spawn(seed, a, b, c) {
  const h = hash(seed, a, b, c);
  h();
  h();
  if (h() >= 0.22) return null;
  const q = h(),
    r = 2.5 + q * q * 8.2,
    m = CELL / 2 - r - 1,
    x = [a * CELL + (h() * 2 - 1) * m, b * CELL + (h() * 2 - 1) * m, c * CELL + (h() * 2 - 1) * m];
  return L3(x) > r + 10 ? { p: x, r, c: [a, b, c], q: [h() * 6, h() * 6, h() * 6, h() * 6], n: 0 } : null;
}
function rockAt(w, a, b, c) {
  const id = key(a, b, c),
    g = w.grid.get(id);
  if (g !== undefined) return g;
  const f = (w.far ??= new Map());
  let o = f.get(id);
  if (o === undefined) {
    if (f.size > 30000) f.clear();
    o = w.dead?.has(id) ? null : spawn(w.seed, a, b, c);
    f.set(id, o);
  }
  return o;
}
// rocks around any point
function near(w, p, n = 2, o = null) {
  const A = fixed(w, p, n, o);
  if (!w.loose?.length) return A;
  const R = (n + 0.5) * CELL,
    B = w.loose.filter((k) => Math.abs(k.p[0] - p[0]) < R && Math.abs(k.p[1] - p[1]) < R && Math.abs(k.p[2] - p[2]) < R);
  return B.length ? A.concat(B) : A;
}
function fixed(w, p, n, o) {
  if (o) {
    const c = (o.nr ??= {})[n];
    if (c && c.g === w.grid && c.n === w.broke && L3(sub(c.p, p)) < 4) return c.list;
    const list = fixed(w, p, n);
    o.nr[n] = { g: w.grid, n: w.broke, p: [...p], list };
    return list;
  }
  const I = p.map((v) => Math.round(v / CELL)),
    out = [];
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++)
      for (let k = -n; k <= n; k++) {
        const o = rockAt(w, I[0] + i, I[1] + j, I[2] + k);
        if (o) out.push(o);
      }
  return out;
}
// is there a clear line between two points? Walk the cells it crosses; each rock lives wholly inside its own
function clear(w, a, b) {
  const d = sub(b, a),
    L = dot3(d, d) || 1;
  for (const k of w.loose || []) {
    const e = sub(k.p, a),
      u = Math.max(0, Math.min(1, dot3(e, d) / L));
    if (L3(mad(e, d, -u)) < k.r * 0.97) return false;
  }
  const c = [],
    st = [],
    tm = [],
    td = [];
  for (let i = 0; i < 3; i++) {
    const x = a[i] / CELL + 0.5,
      v = d[i] / CELL;
    c[i] = Math.floor(x);
    st[i] = v > 0 ? 1 : -1;
    td[i] = Math.abs(v) > 1e-9 ? 1 / Math.abs(v) : 1e9;
    tm[i] = Math.abs(v) > 1e-9 ? (v > 0 ? c[i] + 1 - x : x - c[i]) * td[i] : 1e9;
  }
  for (let n = 0; n < 200; n++) {
    const k = rockAt(w, c[0], c[1], c[2]);
    if (k) {
      const e = sub(k.p, a),
        u = Math.max(0, Math.min(1, dot3(e, d) / L));
      if (L3(mad(e, d, -u)) < k.r * 0.97) return false;
    }
    const m = tm[0] < tm[1] ? (tm[0] < tm[2] ? 0 : 2) : tm[1] < tm[2] ? 1 : 2;
    if (tm[m] > 1) return true;
    tm[m] += td[m];
    c[m] += st[m];
  }
  return true;
}
// how far a ray gets before rock or dust stops it. `loose` is the list of moving rocks worth testing
function ray(w, a, u, max, loose = w.loose || []) {
  let best = max;
  const test = (k, r) => {
    const e = sub(k.p, a),
      t = dot3(e, u);
    if (t < 0 || t - r > best) return;
    const m2 = dot3(e, e) - t * t;
    if (m2 < r * r) best = Math.min(best, Math.max(0, t - Math.sqrt(r * r - m2)));
  };
  for (const k of loose) test(k, k.r);
  for (const c of w.clouds || []) test(c, haze(w, c) * 0.6);
  let last = '';
  for (let t = 0; t < best; t += CELL * 0.45) {
    const c = [0, 1, 2].map((i) => Math.round((a[i] + u[i] * t) / CELL)),
      id = key(c[0], c[1], c[2]);
    if (id === last) continue;
    last = id;
    const k = rockAt(w, c[0], c[1], c[2]);
    if (k) test(k, k.r);
  }
  return best;
}
// ---------- sensing, the same for everyone. Thrust is heat, and the glow takes a while to fade
// The pilot: force held over `limit` drains a reserve at `drain`, it refills at `back`, and vision fades back over `fade`.
// `on: false` switches every G effect off: no narrowing vision, muffled hearing or heavy controls
const GEE = { on: false, lag: 2, base: 7, limit: 1.2, drain: 2.2, back: 0.7, hold: 0.1, fade: 3.2 };
const glow = (o, jet, dt) => {
    const l = Math.min(1, Math.max(L3(o.a) / (o.full || K.sa), (jet || 0) * 0));
    o.glow = o.glow || 0;
    o.glow += (l - o.glow) * (1 - Math.exp(-dt / (l > o.glow ? 5 : 7)));
    o.sig = Math.max(l, o.glow * 0.25);
  },
  seenFrom = (sig) => K.eye + (1150 * (Math.exp(3 * Math.min(1, sig)) - 1)) / 19.09;
// How an engine looks from direction u (from the ship to whoever is looking), as a multiple of its range.
// Staring into the exhaust is worst. Side on it is fainter. From ahead the hull hides it
const aspect = (o, u) => {
  const c = -dot3(o.nose, u);
  return c > 0 ? 1 + 0.5 * c * c : 1 - 0.4 * -c;
};
// ---------- hulls. Each ship is a solid box with mass, and everything below follows from these numbers.
// size: length, width, height. main, side, back: acceleration along the nose, sideways and in reverse.
// turn: angular acceleration from its thrusters. spin: fastest it will let itself rotate. (units and sim seconds)
const HULLS = {
  you: { size: [0.82, 0.34, 0.2], turn: 1.6, spin: 2.2 },
  hunter: { size: [7.9, 2.6, 2], main: 0.2, side: 0.055, back: 0.08, turn: 0.012, spin: 0.07, spool: 2.5, top: 8 },
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Rotation as a rigid body. Thrusters speed the turn up, and have to fire the other way in time to stop it on target.
// With no goal it just steadies itself and holds whatever heading it has.
function spin(o, goal, h, turn, cap) {
  const om = (o.om ??= [0, 0, 0]),
    n = o.nose;
  let up = o.up ?? [0, 1, 0];
  let want = [0, 0, 0];
  if (goal) {
    const g = Math.acos(Math.max(-1, Math.min(1, dot3(n, goal))));
    if (g > 1e-4) {
      let x = g > 3.1 ? up : cross(n, goal);
      x = mul(x, 1 / (L3(x) || 1));
      want = mul(x, Math.min(cap, 0.85 * Math.sqrt(2 * turn * g), g * 4));
    }
  }
  const d = sub(want, om),
    l = L3(d),
    f = Math.min(1, (turn * h) / (l || 1));
  push(om, d, f);
  o.al = mul(d, l > 1e-6 ? (f * l) / h / turn / l : 0); // which way the thrusters are pushing, 0 to 1
  let m = mad(n, cross(om, n), h);
  o.nose = m = mul(m, 1 / L3(m));
  up = mad(up, cross(om, up), h);
  up = mad(up, m, -dot3(up, m));
  o.up = L3(up) > 0.05 ? mul(up, 1 / L3(up)) : Math.abs(m[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
}
// Hull against rock: a knock off-centre turns the ship as well as stopping it
function collide(w, o, H) {
  const [L, W] = H.size,
    half = (L - W) / 2,
    inv = 12 / (L * L + W * W);
  let hit = 0;
  for (const k of near(w, o.p, 1, o)) {
    const t = Math.max(-half, Math.min(half, dot3(sub(k.p, o.p), o.nose))),
      c = mad(o.p, o.nose, t),
      d = sub(c, k.p),
      D = L3(d) || 1e-6,
      lim = k.r * 1.04 + W / 2;
    if (D >= lim) continue;
    const n = mul(d, 1 / D);
    push(o.p, n, lim - D);
    const q = sub(mad(c, n, -W / 2), o.p),
      vc = sub(mad(o.v, cross(o.om ?? [0, 0, 0], q), 1), k.v || [0, 0, 0]),
      vn = dot3(vc, n);
    if (vn >= 0) continue;
    const x = cross(q, n),
      j = (-1.2 * vn) / (1 + dot3(x, x) * inv);
    push(o.v, n, j);
    push((o.om ??= [0, 0, 0]), x, j * inv);
    const q2 = L3(o.om);
    if (q2 > 0.22) o.om = mul(o.om, 0.22 / q2);
    if (k.v) push(k.v, n, -Math.min(4, (j * 40) / k.r ** 3));
    hit = Math.max(hit, -vn);
  }
  return hit;
}
// ---------- the helm: nose swings to the aim, engine pushes along the nose
const burn = (t) => (t < 0.85 ? (t / 0.85) * K.safe : K.safe + ((t - 0.85) / 0.15) * (K.sa - K.safe));
function helm(o, h, aim, thr, stop, mix, strain = 0, out = false) {
  const load = L3(o.a) / G / GAIN,
    ang = aim ? Math.acos(Math.max(-1, Math.min(1, dot3(o.nose, aim)))) : 0, // no aim: hold this heading
    H = HULLS.you;
  if (!out) {
    spin(o, aim, h, H.turn / (1 + strain), H.spin);
    // the pilot slowly rolls back to level
    const u = mad([0, 1, 0], o.nose, -o.nose[1]),
      l = L3(u);
    if (aim && l > 0.3) {
      const q = mad(o.up, mul(u, 1 / l), 0.35 * h);
      o.up = mul(q, 1 / (L3(q) || 1));
    }
  }
  const want = out ? 0 : burn(thr) * Math.max(0, Math.cos(Math.min(1.57, ang))),
    now = L3(o.a);
  o.a = mul(o.nose, want + (now - want) * Math.exp(-h / 0.15));
  if (!want && load < 0.05) o.a = [0, 0, 0];
  o.v = fly(o.v, o.nose, out ? 0 : thr, mix, h);
  if (stop && !out) {
    const V = L3(o.v);
    o.v = V > 0 ? mul(o.v, Math.max(0, 1 - (K.safe * 1.5 * stop * h) / V)) : o.v;
  }
}
function bounce(w, o) {
  for (const k of near(w, o.p, 1, o)) {
    const d = sub(o.p, k.p),
      D = L3(d);
    if (D >= k.r + 2) continue;
    const n = D > 0.01 ? mul(d, 1 / D) : [0, 1, 0],
      kv = k.v || [0, 0, 0],
      rv = sub(o.v, kv),
      c = dot3(rv, n);
    o.p = mad(k.p, n, k.r + 2.05);
    if (c < 0) o.v = mad(mul(mad(rv, n, -1.5 * c), 0.6), kv, 1);
    return true;
  }
  return false;
}
// ---------- bursts. Dust hides everything behind and inside it, from everyone, until it thins out
// Blast haze: size, how long it lasts, how long its flash hides engine heat, and the largest rock a direct hit breaks.
const DUST = { size: 54, life: 70, flash: 23, snap: 8.5 };
const haze = (w, c) => {
  const a = w.time - c.at;
  return a < 0 || a > DUST.life * 0.8 ? 0 : c.r * (1 - 0.75 * Math.exp(-a / 1.4) - 0.25 * Math.exp(-a / 9));
};
function dusty(w, a, b) {
  for (const c of w.clouds || []) {
    const h = haze(w, c) * 0.85;
    if (h < 1) continue;
    const d = sub(b, a),
      e = sub(c.p, a),
      u = Math.max(0, Math.min(1, dot3(e, d) / (dot3(d, d) || 1)));
    if (L3(mad(e, d, -u)) < h) return true;
  }
  return false;
}
// for a moment a burst drowns any engine flare near the same line of sight
function dazzled(w, from, to) {
  for (const c of w.clouds || []) {
    if (w.time - c.at > DUST.flash) continue;
    const a = sub(c.p, from),
      b = sub(to, from);
    if (dot3(a, b) > 0.35 * L3(a) * L3(b)) return true;
  }
  return false;
}
// ---------- rocks that have been hit. Simple bodies: capped speed and spin, soft collisions, a gentle drag, and never more than a set number
const LOOSE = 320, // most rocks allowed to move at once
  SHRAP = 1300, // most splinters in flight at once
  rnd3 = (r) => {
    const y = r() * 2 - 1,
      a = r() * 6.283,
      q = Math.sqrt(1 - y * y);
    return [Math.cos(a) * q, y, Math.sin(a) * q];
  },
  cap = (v, m) => {
    const l = L3(v);
    return l > m ? mul(v, m / l) : v;
  };
function detach(w, k) {
  if (k.v) return k;
  const id = key(...k.c);
  (w.dead ??= new Set()).add(id);
  if (w.grid.get(id) === k) w.grid.set(id, null);
  w.far?.delete(id);
  w.broke = (w.broke || 0) + 1;
  k.v = [0, 0, 0];
  k.w = [0, 0, 0];
  k.age = w.time;
  (w.loose ??= []).push(k);
  if (!w.rocks.includes(k)) w.rocks.push(k);
  return k;
}
function remove(w, k) {
  if (!k.v) detach(w, k);
  w.loose = w.loose.filter((o) => o !== k);
  w.rocks = w.rocks.filter((o) => o !== k);
  if (w.drop) w.drop(k);
  k.gone = true;
}
function splinters(w, p, v, n, lo, hi, from = 0) {
  const r = w.rnd,
    S = (w.shrap ??= []);
  for (let i = 0; i < n && S.length < SHRAP; i++) {
    const d = rnd3(r);
    S.push({ p: mad(p, d, from), v: mad(v, d, lo + r() * r() * (hi - lo)), at: w.time, life: 9 + r() * 9, hot: lo > 10 });
  }
}
// breaks into real rocks plus a spray of splinters
function shatter(w, k, from, power = 1) {
  const r = w.rnd;
  if (!k.v) detach(w, k);
  const away = sub(k.p, from),
    A = mul(away, 1 / (L3(away) || 1)),
    n = k.r < 1.9 ? 0 : 5 + Math.floor(r() * 3) + (k.r > 5 ? 3 : 0);
  remove(w, k);
  splinters(w, k.p, k.v, Math.min(90, (18 + k.r * 11) | 0), 3, 17, k.r * 0.7);
  w.ev.push('shatter');
  w.broken = { p: [...k.p], r: k.r };
  for (let i = 0; i < n; i++) {
    const d = rnd3(r),
      R = k.r * (0.2 + r() * r() * 0.34);
    if (R < 0.7) continue;
    const o = {
      p: mad(k.p, d, k.r * 0.6),
      r: R,
      q: [r() * 9, r() * 6, r() * 6, r() * 6],
      n: 0,
      v: cap(mad(mad(k.v, d, (0.6 + r() * 2.2) * power), A, (0.5 + r() * 2.4) * power), 11),
      w: mul(rnd3(r), 0.2 + r() * 0.9),
      hotAt: k.hotAt,
      heat: Math.min(3, (k.heat || 0) * 1.3),
      age: w.time,
    };
    w.loose.push(o);
    w.rocks.push(o);
  }
  while (w.loose.length > LOOSE) {
    let m = null;
    for (const o of w.loose) if (!m || o.r < m.r) m = o;
    remove(w, m);
  }
}
const FIRE = 18, // lethal fireball radius
  BLAST = 100, // how far the shock reaches rocks
  FRONT = 34; // speed of the shock front
function burst(w, k) {
  const t = w.t,
    s = w.s,
    r = w.rnd,
    P = k ? mad(k.p, sub(t.p, k.p), (k.r + 0.4) / (L3(sub(t.p, k.p)) || 1)) : [...t.p];
  w.clouds = (w.clouds || []).filter((c) => w.time - c.at < DUST.life);
  w.clouds.push({ p: P, r: DUST.size, at: w.time });
  w.ev.push('burst');
  splinters(w, P, [0, 0, 0], 380, 11, 46, 0.5);
  w.wave = {
    P,
    at: w.time,
    k,
    list: near(w, P, 5)
      .map((o) => ({ o, gap: Math.max(0, L3(sub(o.p, P)) - o.r) }))
      .filter((e) => e.gap < BLAST)
      .sort((a, b) => a.gap - b.gap),
  };
  const d = sub(s.p, P),
    D = L3(d) || 1;
  const bare = clear(w, P, s.p);
  if (bare && D < FIRE) hurt(w, 2, mul(d, -1 / D), 'flash');
  if (D < BLAST && bare) {
    s.v = mad(s.v, d, (4.5 * (1 - D / BLAST) ** 2) / D);
    if (s.pv) s.pv = [...s.v];
  }
  w.shock = Math.max(w.shock || 0, D < 45 ? 0.6 * (1 - D / 50) : 0);
}
// hull: splinters and hard knocks wear it down, and it patches itself slowly
function hurt(w, n, u, why) {
  if (w.over || n < 0.012) return;
  w.hull = Math.max(0, (w.hull ?? 1) - n);
  w.hurtAt = w.time;
  w.hits = w.hits || [];
  w.hits.push({ u, n, why });
  w.ev.push('ding');
  if (w.hull <= 0) {
    w.over = 'hit';
    w.ev.push('wreck');
  }
}
function sweep(w) {
  const W = w.wave;
  if (!W) return;
  const r = w.rnd,
    P = W.P,
    front = (w.time - W.at) * FRONT;
  let n = 0;
  while (W.list.length && W.list[0].gap <= front && n < 14) {
    const { o, gap } = W.list.shift();
    if (o.gone) continue;
    n++;
    const hit = o === W.k,
      d = sub(o.p, P),
      D = L3(d) || 1,
      u = mul(d, 1 / D),
      f = (1 - gap / BLAST) ** 2;
    o.hotAt = w.time;
    o.heat = Math.min(3, 0.35 + 4.5 * f);
    // close in everything breaks, further out only the small ones, and the edge just sends them tumbling
    if (hit || (gap < 26 && o.r < 11) || (gap < 52 && o.r < 6.2) || (gap < 80 && o.r < 4 && r() < 0.7)) {
      shatter(w, o, P, 1 + 2.2 * f);
      continue;
    }
    const dv = Math.min(9, (26 * f) / Math.max(0.6, (o.r / 2.6) ** 1.6));
    if (dv < 0.1) continue;
    detach(w, o);
    o.age = w.time;
    o.v = cap(mad(o.v, u, dv), 11);
    o.w = cap(mad(o.w, rnd3(r), Math.min(1.1, 0.08 + dv * 0.2)), 1.3);
    if (gap < 24) splinters(w, mad(o.p, u, -o.r), mul(u, -2), 16, 3, 14, 0.4);
  }
  if (!W.list.length) w.wave = null;
}
function bodies(w, dt) {
  sweep(w);
  const L = w.loose,
    s = w.s;
  w.hull = Math.min(1, (w.hull ?? 1) + (w.time - (w.hurtAt ?? -99) > 9 ? dt * 0.012 : 0));
  if (L?.length) {
    w.slice = ((w.slice || 0) + 1) % 3;
    for (let i = 0; i < L.length; i++) {
      const k = L[i],
        V = L3(k.v);
      if (i % 3 === w.slice) {
        const D = L3(sub(k.p, s.p));
        k.off = D - k.r > 160;
        if (D > 390 || (k.off && k.r < 1.4 && w.time - k.age > 40)) {
          remove(w, k);
          break;
        }
      }
      if (k.off || V === 0) continue;
      push(k.p, k.v, dt);
      // they lose way over half a minute or so and come to rest, which is when they stop costing anything
      k.v = V < 0.05 ? [0, 0, 0] : mul(k.v, Math.exp(-dt * (V > 3 ? 0.022 : w.time - k.age < 30 ? 0.008 : 0.03)));
      if (i % 3 !== w.slice) continue;
      for (const o of near(w, k.p, 1)) {
        if (o === k || o.gone) continue;
        const d = sub(k.p, o.p),
          D = L3(d) || 0.01,
          R = k.r + o.r;
        if (D >= R) continue;
        if (o.age === k.age && w.time - k.age < 4) {
          push(k.v, d, 0.04 / D);
          continue;
        }
        const n = mul(d, 1 / D),
          c = dot3(sub(k.v, o.v || [0, 0, 0]), n),
          a = k.r ** 3,
          b = o.r ** 3;
        k.p = mad(k.p, n, Math.min(0.6, (R - D) * (o.v ? b / (a + b) : 1)));
        if (c >= 0) continue;
        const j = (-1.35 * c) / (a + b);
        k.v = cap(mad(k.v, n, j * b), 11);
        k.w = cap(mad(k.w, rnd3(w.rnd), Math.min(0.4, -c * 0.1)), 1.3);
        if (o.v) {
          o.v = cap(mad(o.v, n, -j * a), 11);
          if (j * a > 0.2) o.age = Math.max(o.age, w.time - 25);
        } else if (j * a > 0.14 && L.length < LOOSE - 20) {
          detach(w, o);
          o.v = mad(o.v, n, -j * a);
          o.w = mul(rnd3(w.rnd), Math.min(0.3, j * a * 0.2));
        }
        if (c < -3.5 && k.r > 1.4 && k.r < 4 && L.length < LOOSE - 40) {
          shatter(w, k, o.p, 0.5);
          break;
        }
      }
    }
  }
  // splinters fly straight until a rock stops them, or you do
  const S = w.shrap;
  if (S?.length) {
    let m = 0;
    for (const f of S) {
      const p0 = sub(f.p, s.p);
      push(f.p, f.v, dt);
      if (w.time - f.at > f.life) continue;
      const k = rockAt(w, Math.round(f.p[0] / CELL), Math.round(f.p[1] / CELL), Math.round(f.p[2] / CELL));
      if (k && L3(sub(f.p, k.p)) < k.r) continue;
      const rel = mad(f.v, s.v, -1),
        u = Math.max(0, Math.min(dt, -dot3(p0, rel) / (dot3(rel, rel) || 1))),
        q = L3(mad(p0, rel, u));
      if (q < 2.5 && !w.over) {
        const V = L3(rel),
          e = mul(rel, -1 / (V || 1));
        if (clear(w, mad(s.p, e, 3), s.p)) {
          hurt(w, Math.min(0.26, 0.035 + V * 0.005), e, 'shrap');
          push(s.v, rel, 0.004);
          if (s.pv) s.pv = [...s.v];
        }
        continue;
      }
      S[m++] = f;
    }
    S.length = m;
  }
}
function cover(w) {
  if (!clear(w, w.t.p, w.s.p) || dusty(w, w.t.p, w.s.p)) return true;
  const a = w.t.p,
    d = sub(w.s.p, a),
    L = dot3(d, d);
  return w.rocks.some((k) => {
    const e = sub(k.p, a),
      u = Math.max(0, Math.min(1, dot3(e, d) / L));
    return L3(mad(e, d, -u)) < k.r * 0.97;
  });
}
function make(D, rnd = Math.random) {
  const w = {
    lidar: true,
    strain: 0,
    out: 0,
    faints: 0,
    sees: true,
    time: 0,
    over: null,
    next: 0,
    ev: [],
    dodged: 0,
    rnd,
    seed: Math.floor(rnd() * 1e9),
    grid: new Map(),
    rocks: [],
    s: { p: [0, 0, 0], v: [0, 0, 0], a: [0, 0, 0] },
  };
  fill(w, 1e9);
  launch(w, D);
  return w;
}
function launch(w, D) {
  const r = w.rnd,
    s = w.s;
  let d, p;
  for (let i = 0; i < 60; i++) {
    const y = r() * 2 - 1,
      a = r() * 6.283,
      q = Math.sqrt(1 - y * y);
    d = [Math.cos(a) * q, y, Math.sin(a) * q];
    p = mad(s.p, d, D);
    if (w.rocks.every((k) => L3(sub(k.p, p)) > k.r + 8)) break;
  }
  w.t = { p, n: mul(d, -1), v: mad(s.v, d, -K.kick), a: [0, 0, 0], dv: K.fuel, state: 'live', at: w.time };
  Object.assign(w, {
    D,
    min: 1e9,
    hid: 0,
    blind: false,
    e: [r() * 6, r() * 6, r() * 6],
    last: { p: [...s.p], v: [...s.v], at: w.time },
  });
}
// fired by someone, at where they think you are
function fireFrom(w, o, est, rock = null) {
  const u = sub(est.p, o.p),
    d = mul(u, 1 / (L3(u) || 1)),
    r = w.rnd;
  w.t = {
    p: mad(o.p, d, 2),
    n: d,
    v: mad(o.v, d, K.kick),
    a: [0, 0, 0],
    dv: K.fuel,
    state: 'live',
    at: w.time,
    foe: true,
    by: o,
    rock,
  };
  Object.assign(w, {
    D: L3(u),
    min: 1e9,
    hid: 0,
    blind: false,
    e: [r() * 6, r() * 6, r() * 6],
    last: { p: [...est.p], v: [...est.v], at: w.time },
  });
  w.blind = cover(w);
  w.ev.push('launch');
}
function revive(w) {
  const s = w.s;
  for (let i = 0; i < 40; i++) {
    const k = w.rocks.find((k) => L3(sub(s.p, k.p)) < k.r + 3);
    if (!k) break;
    let d = sub(s.p, k.p);
    if (L3(d) < 0.01) d = [0, 1, 0];
    s.p = mad(k.p, d, (k.r + 3.3) / L3(d));
  }
  s.v = [0, 0, 0];
  s.a = [0, 0, 0];
  s.pv = s.used = s.load = s.om = s.up = null;
  w.debt = w.shock = 0;
  w.clouds = [];
  w.wave = null;
  w.shrap = [];
  w.ts = [];
  w.hull = 1;
  w.hits = [];
  w.t.state = 'gone';
  Object.assign(w, { over: null, strain: 0, out: 0, lidar: true, dodged: 0, next: w.time + 10 });
}
function tgo(w) {
  const r = sub(w.s.p, w.t.p),
    R = L3(r) || 1,
    c = -dot3(r, sub(w.s.v, w.t.v)) / R;
  return R / Math.max(c, 5);
}
const nextD = (w) => Math.max(70, 130 - 10 * w.dodged) / KM;
// the one direction to burn in, held, that meets something at r moving at v relative to you
function meet(r, v, a) {
  let t = 0.25,
    p = 0;
  const g = (t) => (a * t * t) / 2 - L3(mad(r, v, t));
  while (t < 90 && g(t) < 0) {
    p = t;
    t += Math.max(0.25, t * 0.06);
  }
  for (let i = 0; i < 7; i++) {
    const m = (p + t) / 2;
    if (g(m) < 0) p = m;
    else t = m;
  }
  const d = mad(r, v, t),
    l = L3(d);
  return { t, d: l > 1e-6 ? mul(d, 1 / l) : [0, 0, 1] };
}
function step(w, dt) {
  const { s, t } = w;
  w.time += dt;
  bodies(w, dt);
  if (w.over) {
    s.a = [0, 0, 0];
    push(s.p, s.v, dt);
    push(t.p, t.v, dt);
    return;
  }
  glow(s, w.jet, dt);
  push(s.p, s.v, dt);
  push(s.p, s.a, (dt * dt) / 2);
  push(s.v, s.a, dt);
  fill(w);
  {
    const p = s.pv ?? s.v,
      a = mul(sub(s.v, p), 1 / dt),
      b = (s.used ??= [0, 0, 0]);
    for (let i = 0; i < 3; i++) b[i] += (a[i] - b[i]) * (1 - Math.exp(-dt / GEE.base));
    const u = (s.load ??= [0, 0, 0]);
    for (let i = 0; i < 3; i++) u[i] += (a[i] - b[i] - u[i]) * (1 - Math.exp(-dt / GEE.lag));
    const felt = (w.felt = L3(u) / K.sa),
      over = felt - GEE.limit;
    w.debt = Math.max(
      0,
      Math.min(
        1,
        (w.debt || 0) + dt * (over > 0 ? Math.min(over, 1.6) * GEE.drain : -GEE.back * (1 + Math.min(1, -over / GEE.limit))),
      ),
    );
    w.shock = Math.max(0, (w.shock || 0) - dt / 6);
    const x = Math.max(0, Math.min(1, (w.debt - GEE.hold) / (1 - GEE.hold)));
    const to = Math.max(w.shock, 0.84 * x * x * (3 - 2 * x));
    w.strain = to > w.strain ? to : w.strain + (to - w.strain) * (1 - Math.exp(-dt / GEE.fade));
    if (w.strain < 0.003 || !GEE.on) w.strain = 0;
  }
  // rocks knock you off and take your speed
  s.pv = null;
  for (const k of near(w, s.p, 1, s)) {
    if (Math.abs(s.p[0] - k.p[0]) > k.r * 1.04 + 0.4 || Math.abs(s.p[1] - k.p[1]) > k.r * 1.04 + 0.4) continue;
    const d = sub(s.p, k.p),
      D = L3(d);
    if (D >= k.r * 1.04 + 0.4) continue;
    const n = D > 0.01 ? mul(d, 1 / D) : [0, 1, 0],
      kv = k.v || [0, 0, 0],
      rv = sub(s.v, kv),
      c = dot3(rv, n);
    s.p = mad(k.p, n, k.r * 1.04 + 0.45);
    if (c < 0) {
      s.v = mad(mul(mad(rv, n, -1.5 * c), 0.6), kv, 1);
      if (k.v) k.v = cap(mad(k.v, n, Math.max(-1, (0.3 * c) / Math.max(1, k.r))), 5);
      if (c < -0.8) {
        w.impact = -c;
        // hitting a rock rings through the whole field: see `clang` in enemy.js
        if (!(w.time - w.clang?.at < 1)) w.clang = { at: w.time, loud: Math.min(1, (-c - 0.8) / 6) };
        w.ev.push('bump');
        if (c < -4) hurt(w, Math.min(0.34, (-c - 4) * 0.04), mul(n, -1), 'rock');
      }
    }
    break;
  }
  s.pv = [...s.v];
  const A = (w.ts ??= []);
  if (t.state === 'live' && !A.includes(t)) {
    t.c = { blind: w.blind, sees: w.sees, last: w.last, e: w.e, hid: 0, min: 1e9 };
    A.push(t);
  }
  if (!A.length) {
    push(t.p, t.v, dt);
    w.blind = false;
    if (w.loop && w.time > w.next) {
      launch(w, nextD(w));
      w.ev.push('launch');
    }
    return;
  }
  for (const q of [...A]) {
    if (w.over) break;
    if (q.state !== 'live') continue;
    w.t = q;
    Object.assign(w, q.c);
    guide(w, dt);
    Object.assign(q.c, { blind: w.blind, sees: w.sees, last: w.last, e: w.e, hid: w.hid, min: w.min });
  }
  const was = w.t;
  w.ts = A.filter((q) => q.state === 'live');
  let best = null,
    bd = 1e9;
  for (const q of w.ts) {
    const D = L3(sub(q.p, s.p)) - (q.armed !== undefined ? 500 : 0) + (q.dumb ? 1000 : 0);
    if (D < bd) {
      bd = D;
      best = q;
    }
  }
  if (best) {
    w.t = best;
    Object.assign(w, best.c);
  } else w.t = was;
}
function guide(w, dt) {
  const { s, t } = w;
  const end = (e) => {
    t.state = e;
    t.a = [0, 0, 0];
    w.ev.push(e);
    w.next = w.time + 11;
    if (e === 'hit') w.over = 'hit';
    else w.dodged++;
    if (e === 'rock') t.v = [0, 0, 0];
  };
  // what the torpedo believes
  const R0 = L3(sub(s.p, t.p));
  w.blind = cover(w);
  // the hunter's laser on you is what steers it. Without that it flies to where it last had you, and goes off there
  w.sees = t.foe
    ? !!t.by?.sees && (w.foes ?? [t.by]).includes(t.by)
    : !w.blind && (w.lidar || R0 < seenFrom(s.sig) || R0 < K.seek);
  t.dumb = !!t.foe && !w.sees && !t.rock;
  if (!w.sees) w.hid += dt;
  else {
    const e = R0 * (w.lidar ? 0 : 0.006);
    w.last = { p: s.p.map((v, i) => v + e * Math.sin(w.e[i] + w.time * 0.2)), v: [...s.v], at: w.time };
  }
  const l = w.last,
    at = t.dumb ? l.p : mad(l.p, l.v, w.time - l.at),
    V0 = L3(t.v) || 0.01;
  if (t.rock && (w.sees || !near(w, t.rock.p, 1).includes(t.rock))) {
    t.rock = null;
  }
  const T = t.rock ? t.rock.p : at,
    rr = sub(T, t.p),
    // with the laser on you it leads your turn as well as your speed, so flying in circles is no defence
    soon = Math.min(3, L3(rr) / Math.max(4, L3(sub(t.v, s.v)))),
    tv = t.rock ? t.rock.v || [0, 0, 0] : t.dumb ? [0, 0, 0] : w.sees ? mad(l.v, s.a, 0.5 * soon) : l.v,
    vr = sub(tv, t.v),
    R = L3(rr),
    about = near(w, t.p, 1);
  const plan = meet(rr, vr, K.tac);
  let want = plan.d;
  if (t.armed === undefined) {
    // about a second out, or about to slide past close by: it commits. From here nothing you do stops the clock
    const vv = dot3(vr, vr) || 1e-6,
      ca = -dot3(rr, vr) / vv,
      miss = L3(mad(rr, vr, Math.max(0, ca))),
      aim = dot3(t.n, want);
    if (!t.rock && w.time - t.at > 3) {
      if (ca > 0 && ca <= K.fuse && miss < K.pass) t.armed = Math.max(1.2, ca);
      else if (plan.t <= K.fuse && aim > 0.6) t.armed = Math.max(1.2, plan.t);
      else if (R < 5) t.armed = 1.5;
    }
    if (t.armed !== undefined) {
      t.lit = w.time;
      w.armT = t;
      w.ev.push('armed');
    }
  }
  if (t.dv > 0) {
    // steer round rocks while there is still time to
    const u = mul(t.v, 1 / V0);
    let best = null;
    if (t.armed === undefined)
      for (const k of near(w, t.p, V0 > 15 ? 3 : 2, V0 > 15 ? null : t)) {
        if (k === t.rock) continue;
        const e = sub(sub(k.p, t.p), [0, 0, 0]),
          al = dot3(e, u);
        if (al <= 0 || al > Math.min(V0 * 6, R)) continue;
        const q = mad(e, u, -al),
          d = L3(q) || 1e-6;
        if (d < k.r + 2 && (!best || al < best.al)) best = { al, q, d };
      }
    if (best) {
      const h = Math.min(1, 14 / ((best.al / V0) * 2 + 0.1) / 4 + 0.35);
      want = mad(mul(want, 1 - h), best.q, -h / best.d);
      want = mul(want, 1 / (L3(want) || 1));
    }
    const c = Math.max(-1, Math.min(1, dot3(t.n, want))),
      g = Math.acos(c),
      lim = K.tw * dt;
    if (g > 1e-4) {
      let n = mad(t.n, sub(want, t.n), Math.min(1, lim / g));
      if (g > 3) n = mad(n, [t.n[1], t.n[2], t.n[0]], 0.05);
      t.n = mul(n, 1 / L3(n));
    }
    t.on = dot3(t.n, want) > (t.on ? 0.8 : 0.93);
  }
  if (t.dv > 0 && t.on !== false) {
    t.dv -= dt;
    t.a = mul(t.n, K.tac);
  } else t.a = [0, 0, 0];
  push(t.v, t.a, dt);
  const o = sub(t.p, s.p);
  push(t.p, t.v, dt);
  const n = sub(t.p, s.p),
    e = sub(n, o),
    f = Math.max(0, Math.min(1, -dot3(o, e) / (dot3(e, e) || 1))),
    nigh = L3(mad(o, e, f));
  w.min = Math.min(w.min, nigh);
  const open = dot3(n, sub(t.v, s.v)),
    over = t.dumb ? dot3(sub(t.p, l.p), t.v) : open; // past its target?
  if (open < 0) {
    t.closing = true;
    t.best = Math.min(t.best ?? 1e9, nigh);
  } else if (t.closing && L3(n) > t.best + 1.5) {
    t.closing = false;
    if (t.best < 3 / KM) {
      w.ev.push('pass');
      w.shock = Math.max(w.shock || 0, 0.35 * (1 - (t.best * KM) / 3.5));
    }
    t.best = 1e9;
  }
  if (t.armed !== undefined) {
    // it goes off at its closest point. The clock can run over a little if it is still closing in
    t.armed -= dt;
    const rel = sub(t.v, s.v),
      left = -dot3(n, rel) / (dot3(rel, rel) || 1e-6),
      since = w.time - t.lit;
    if (nigh < FIRE * 0.45 || (over > 0 && since > 0.5) || (t.armed <= 0 && (t.dumb || left <= 0 || left > 1.8 || since > 6.5))) {
      burst(w, null);
      end('spent');
      return;
    }
  }
  const k = about.find((k) => L3(sub(t.p, k.p)) < k.r);
  if (k) {
    burst(w, k);
    end('spent');
  } else if (t.dv <= 0) {
    burst(w, null);
    end('spent');
  }
}
// flight model: how much the ship's speed follows its nose. 0 is pure Newton
const MODES = {
  Real: { grip: 0, drag: 0, cap: 0 },
  Mixed: { grip: 0.4, drag: 0.012, cap: 11 },
  Arcade: { grip: 1.3, drag: 0.09, cap: 9 },
};
function fly(v, nose, thr, m, dt) {
  const M = MODES[m],
    V = L3(v);
  if (V < 1e-4 || !M.grip) return v;
  if (thr > 0.02) {
    const c = dot3(v, nose) / V,
      f = 1 - Math.exp(-M.grip * (0.35 + 0.65 * thr) * dt),
      to = mul(nose, V * Math.min(1, 0.8 * (1 + c)));
    v = [0, 1, 2].map((i) => v[i] + (to[i] - v[i]) * f);
  }
  let d = thr > 0.02 ? 0 : M.drag;
  const W = L3(v);
  if (W > M.cap) d += (0.5 * (W - M.cap)) / M.cap;
  return d ? mul(v, Math.exp(-d * dt)) : v;
}

export {
  aspect,
  HULLS,
  spin,
  collide,
  tgo,
  GAIN,
  MODES,
  fly,
  launch,
  nextD,
  KM,
  G,
  K,
  L3,
  dot3,
  sub,
  mad,
  mul,
  push,
  len,
  make,
  revive,
  step,
  near,
  clear,
  ray,
  glow,
  seenFrom,
  burn,
  helm,
  bounce,
  fireFrom,
  meet,
  dusty,
  dazzled,
  haze,
  DUST,
  GEE,
  BLAST,
  FIRE,
  burst,
  fill,
};
