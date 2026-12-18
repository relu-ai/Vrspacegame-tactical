// Flies your ship to a place, for the "Go there" controls. It steers round rocks, keeps to the throttle it was given,
// and brakes to a stop when it arrives.
import { K, L3, dot3, sub, mad, mul, near } from './sim.js';
const unit = (a) => mul(a, 1 / (L3(a) || 1)),
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// goal: { p, fast }. Returns what to do with the stick: { aim, thr, stop, done }
function autopilot(w, goal) {
  const s = w.s,
    r = sub(goal.p, s.p),
    D = L3(r),
    V = L3(s.v);
  if (D < 3 && V < 0.6) return { aim: s.nose, thr: 0, stop: 1, done: true };
  const rocks = near(w, s.p, 3),
    free = (u, far) => {
      let best = far;
      for (const k of rocks) {
        const c = sub(k.p, s.p),
          al = dot3(c, u);
        if (al < 0 || al - k.r > best) continue;
        if (L3(mad(c, u, -al)) < k.r * 1.04 + 2.2) best = Math.min(best, Math.max(0, al - k.r - 2));
      }
      return best;
    };
  const to = unit(r),
    far = Math.min(D, 25 + V * 5),
    a = unit(cross(to, Math.abs(to[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
    b = cross(to, a);
  // the clearest way that is still roughly right, with a bias to the way it already chose
  let way = null;
  for (const t of [0, 0.3, 0.6, 1, 1.5])
    for (let i = 0; i < (t ? 8 : 1); i++) {
      const g = (i / 8) * 6.283 + t,
        u = unit(mad(mad(mul(to, Math.cos(t)), a, Math.sin(t) * Math.cos(g)), b, Math.sin(t) * Math.sin(g))),
        F = free(u, far),
        score = (2.5 * F) / (far || 1) - t + (goal.way ? 0.3 * dot3(u, goal.way) : 0);
      if (!way || score > way.score) way = { u, F, score };
    }
  goal.way = way.u;
  const top = Math.min(goal.fast ? 10 : 4, Math.sqrt(K.safe * D), 1 + Math.sqrt(K.safe * 1.4 * way.F)),
    dv = sub(mul(way.u, top), s.v),
    m = L3(dv),
    back = V > 0.3 ? -dot3(dv, s.v) / (V * (m || 1)) : 0;
  // too fast, or going the wrong way: the brakes are silent, so use them first
  if (m > 0.5 && back > 0.5) return { aim: way.u, thr: 0, stop: Math.min(1, m * 0.6) };
  if (m < 0.35) return { aim: way.u, thr: 0, stop: 0 };
  return { aim: unit(dv), thr: Math.min(goal.fast ? 0.8 : 0.28, 0.06 + m * 0.35), stop: 0 };
}
export { autopilot };
