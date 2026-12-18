// The hunter. It flies with your helm and senses with your sensors: it is only ever told a bearing it could really have.
import {
  KM,
  K,
  L3,
  dot3,
  sub,
  mad,
  mul,
  push,
  near,
  clear,
  glow,
  seenFrom,
  helm,
  bounce,
  HULLS,
  aspect,
  spin,
  collide,
  fireFrom,
  dusty,
  dazzled,
} from './sim.js';
const unit = (a) => {
    const l = L3(a);
    return l > 1e-6 ? mul(a, 1 / l) : [0, 0, -1];
  },
  flat = (a, u) => mad(a, u, -dot3(a, u)),
  any = (r) => {
    let v;
    do v = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1];
    while (L3(v) > 1 || L3(v) < 0.1);
    return unit(v);
  };
const FOE = {
  footsteps: false, // true: on patrol it only hears your engine as one of its pulses passes you, so you can move between them
  bold: true, // never hides or goes dark. Set false for the stealthy hunter
  salvo: 2, // torpedoes each hunter may have in the air
  gap: 25, // sim seconds between arrivals when there are several
  beat: 21, // sim seconds between its pulses on patrol, give or take a fifth
  wave: 64, // how fast a pulse travels
  window: 1.4, // sim seconds you have to hold still as it passes
  noise: 1400, // how far a full burn carries. A gentle one carries far less: a quarter trigger about 8% of this
  echo: 1.5, // its own pulse picks a lit engine out of the rocks this many times further than it can hear it
  clang: 1100, // how far a hard knock against a rock carries
  alarm: 0.35, // how good its idea of where you are must be before it starts a hunt
  muffle: 0.6, // how much of that range is left when a rock is in the way
  start: 340, // arrives about this far away
  far: 1100, // gives up beyond this once the trail is cold
  cold: 650, // sim seconds without contact before it leaves, if it is out of your sight
  gain: 13,
  lose: 90,
  shoot: 0.66,
  ears: 1000, // hears your pulse this far
  touch: 40, // this close, with a clear view, it notices you whatever you do
  scan: 520, // range at which it can shoot, and at which its pulse finds an active ship
  sight: 420, // reach of the searchlight
  half: 0.07, // half-angle of the searchlight, radians
  sweep: 0.3, // fastest it turns the light while searching, radians per sim second
  hold: 2.2, // sim seconds it holds its laser on you before firing
  patience: 60, // sim seconds it keeps seeking without a sound or a glimpse
  tubes: 1e9,
};
function arrive(w, D = FOE.start + (w.rnd() - 0.5) * 70) {
  const r = w.rnd;
  let p;
  for (let i = 0; i < 40; i++) {
    p = mad(w.s.p, any(r), D);
    if (near(w, p, 1).every((k) => L3(sub(k.p, p)) > k.r + 6)) break;
  }
  // it knows nothing yet. It starts by patrolling where it arrives
  const e = {
    p,
    v: mul(any(r), 1.5),
    a: [0, 0, 0],
    nose: any(r),
    full: 0.5,
    aim: [0, 0, -1],
    thr: 0,
    stop: 0,
    glow: 0,
    sig: 0,
    state: 'listen',
    until: w.time + 8 + r() * 8,
    q: 0,
    bias: r() * 2 - 1,
    est: { p: mad(p, any(r), 120), v: [0, 0, 0] },
    seen: -1e9,
    sees: false,
    pinged: -1e9,
    cool: 0,
    tubes: FOE.tubes,
    wish: null,
    burning: false,
    gone: 0,
    log: {},
    born: w.time,
    heard1: w.pulsed,
    heard3: w.clang?.at,
    look: unit(flat(any(r), [0, 1, 0])),
    lock: false,
    light: false,
    beat: 0,
    spot: 0,
    spread: 0.8,
    fix: 0.1,
    err: { u: any(r), r: r() - 0.5 },
    sweep: 0,
    off: 3,
    wide: 1,
    lostAt: -1e9,
    heardAt: -1e9,
  };
  (w.foes ??= []).push(e);
  return (w.foe = e);
}
// ---------- hearing: your pulses, and your engine if it is burning as one of its own pulses washes over you. How far your engine carries depends on how hard it burns. It gets a rough place, and how rough decides how widely it searches
// `fix` runs from 0, no idea, to 1, knows exactly. Its mistake is one steady offset that shrinks, so the light closes in
function hear(w, e, fix) {
  const d = sub(w.s.p, e.p),
    R = L3(d) || 1,
    miss = 1 - fix;
  if (w.time - e.heardAt > 40) e.err = { u: any(w.rnd), r: w.rnd() - 0.5 };
  e.fix = fix;
  e.est = {
    p: mad(e.p, unit(mad(mul(d, 1 / R), flat(e.err.u, mul(d, 1 / R)), 0.5 * miss)), R * (1 + 0.8 * e.err.r * miss)),
    v: mul(w.s.v, 0.4 + 0.6 * fix),
  };
  e.heardAt = w.time;
  e.spread = Math.max(0.045, 0.6 * miss);
  e.q = Math.max(e.q, 0.35);
}
// how far an engine carries to it while it hunts
const carries = (sig) => FOE.noise * Math.pow(sig, 1.2);
function listen(w, e) {
  const q = e.wave;
  if (!q) return;
  const D = L3(sub(w.s.p, q.p)),
    past = w.time - q.t - D / FOE.wave;
  if (past < 0) return;
  const loud = Math.min(1, L3(w.s.a) / K.sa);
  if (!FOE.footsteps) {
    // its pulse only finds you if your engine is burning as it passes. A drifting ship is one more rock
    e.wave = null;
    const far = Math.min(FOE.scan, FOE.echo * carries(loud) * aspect(w.s, mul(sub(e.p, w.s.p), 1 / (e.R || 1))));
    if (w.over || e.lock || D > far) return;
    hear(w, e, Math.max(e.fix, 0.2 + 0.5 * (1 - D / far)));
    return;
  }
  if (D > FOE.scan || w.over || past > FOE.window) e.wave = null;
  else if (loud > 0.03) {
    e.wave = null;
    if (!e.lock) {
      hear(w, e, Math.min(0.97, Math.max(e.fix + 0.3, 0.5 + 0.4 * loud - (e.open ? 0 : 0.15))));
      e.log.heard = (e.log.heard || 0) + 1;
      w.ev.push('heard');
    }
  }
}
// ---------- sight: one tight beam, swept like a searchlight. Rocks and dust stop it
function track(w, e, dt) {
  const s = w.s,
    d = sub(s.p, e.p),
    R = L3(d) || 1,
    u = mul(d, 1 / R),
    open = clear(w, e.p, s.p) && !dusty(w, e.p, s.p);
  e.open = open;
  e.R = R;
  // sound
  const reach = carries(s.sig || 0) * (open ? 1 : FOE.muffle) * aspect(s, mul(u, -1));
  e.hears =
    (!FOE.footsteps || e.state === 'seek') && !w.over && !e.lock && (s.sig || 0) > 0.05 && R < reach && !dazzled(w, e.p, s.p);
  if (e.hears) {
    // a faint noise only ever gives it a vague idea. The louder it is for the distance, the surer it gets, and the sooner
    const loud = 1 - R / reach,
      best = (open ? 1 : 0.85) * Math.min(1, 0.2 + 1.3 * loud);
    const fix = e.fix < best ? Math.min(best, e.fix + dt * (0.012 + 0.13 * loud)) : Math.max(best, e.fix - dt / 30);
    // it keeps listening for as long as you keep making noise
    if (fix > 0.28 || best > e.fix) hear(w, e, fix);
    else e.fix = fix;
  } else e.fix = Math.max(0, e.fix - dt / 30);
  listen(w, e);
  // light
  const off = Math.acos(Math.max(-1, Math.min(1, dot3(e.look, u))));
  e.off = off;
  if (w.over) e.lock = false;
  else if (e.lock) {
    if (open && R < FOE.sight * 1.3) e.lostAt = w.time;
    else if (w.time - e.lostAt > 1) {
      e.lock = false;
      e.spot = 0;
      e.spread = 0.1;
      e.fix = 0.8;
      e.sweep = 0;
      e.heardAt = w.time;
      w.ev.push('unlocked');
    }
  } else {
    const lit = open && ((e.light && off < FOE.half && R < FOE.sight) || R < FOE.touch);
    // light on you is enough, however cold and quiet you are
    e.spot = lit ? 1 : 0;
    if (lit) {
      e.light = true;
      e.cool = Math.min(e.cool, w.time);
      e.lock = true;
      e.lostAt = w.time;
      e.log.spotted = (e.log.spotted || 0) + 1;
      w.ev.push('spotted');
    }
  }
  e.sees = e.lock && open;
  if (e.sees) {
    e.seen = w.time;
    e.q = 1;
    e.est = { p: [...s.p], v: [...s.v] };
  } else {
    e.q = Math.max(0, e.q - dt / FOE.lose);
    push(e.est.p, e.est.v, dt);
    if (w.rnd() < dt / 6) push(e.est.v, any(w.rnd), 0.3);
    e.est.v = mul(e.est.v, Math.exp(-0.012 * dt));
  }
  // where the light points: on you, or weaving across the place it last heard something, wider as that goes stale
  const c = unit(sub(e.est.p, e.p));
  let goal = c,
    rate = 0.9;
  if (!e.lock) {
    e.sweep += dt;
    const sp = Math.min(1.15, e.spread * (1 + (w.time - e.heardAt) / 9) + (w.time - e.heardAt) / 45),
      f = Math.min(0.42, 0.11 / sp + 0.16),
      a = unit(flat(Math.abs(c[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], c)),
      b = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]];
    goal = unit(mad(mad(c, b, sp * Math.sin(e.sweep * f)), a, sp * 0.75 * Math.sin(e.sweep * f * 0.271 + e.bias)));
    rate = FOE.sweep;
    e.wide = sp;
  }
  const g = Math.acos(Math.max(-1, Math.min(1, dot3(e.look, goal))));
  e.look =
    g <= rate * dt || g < 1e-4 ? goal : unit(mad(e.look, unit(g > 3.1 ? any(w.rnd) : flat(goal, e.look)), Math.tan(rate * dt)));
}
function shaken(w, e) {
  const c = w.clouds?.at(-1);
  if (!c || e.told === c) return;
  e.told = c;
  if (L3(sub(c.p, w.s.p)) > 75) return;
  e.q = Math.min(e.q, 0.2);
  e.lock = false;
  e.spot = 0;
  e.spread = 0.7;
  e.fix = 0;
  e.sweep = 0;
  e.heardAt = w.time - 6;
  e.paint = 0;
  e.slip = any(w.rnd);
  push(e.est.v, any(w.rnd), 1.6);
  push(e.est.p, any(w.rnd), 10);
  e.cool = Math.max(e.cool, w.time + 12);
  e.pinged = Math.max(e.pinged, w.time + (FOE.bold ? 9 : -95));
  e.seen = Math.min(e.seen, w.time - 4);
  if (!FOE.bold) e.state = 'listen';
  e.until = w.time + 15 + w.rnd() * 8;
  e.log.dust = (e.log.dust || 0) + 1;
}
function ping(w, e) {
  e.pinged = w.time;
  e.beat = FOE.beat * (0.8 + 0.4 * w.rnd());
  e.from = [...e.p];
  e.log.ping = (e.log.ping || 0) + 1;
  w.ev.push('foeping');
  e.wave = { p: [...e.p], t: w.time };
}
const go = (w, e, state, len) => {
  e.state = state;
  e.until = w.time + len;
  e.log[state] = (e.log[state] || 0) + 1;
  e.leg = 0;
};
// a spot with a rock between it and where you are believed to be
function hide(w, e) {
  const ok = near(w, e.p, 3, e)
    .filter((k) => k.r > 3.5)
    .map((k) => {
      const a = unit(sub(k.p, e.est.p)),
        p = mad(k.p, a, k.r + 4.5);
      return { p, d: L3(sub(p, e.p)) };
    })
    .filter((o) => o.d < 85)
    .sort((a, b) => a.d - b.d);
  return ok[0]?.p;
}
const toward = (e, p, V) => {
  const d = sub(p, e.p),
    D = L3(d);
  return mul(d, Math.min(V, Math.sqrt(D * (FOE.bold ? 0.13 : 0.5))) / (D || 1));
};
// in close it does not run: it matches your speed, slides round you and keeps shooting
function tail(w, e, dt, u, R) {
  const r = w.rnd;
  if (!e.side || w.time > e.leg) {
    e.leg = w.time + 18 + r() * 12;
    e.side = unit(e.side ? mad(flat(any(r), u), e.side, 0.8) : flat(any(r), u));
  }
  e.side = unit(flat(e.side, u));
  e.wish = mad(mad(mul(e.side, 6.5), u, R < 45 ? -5 : R > 75 ? 3 : 0), e.est.v, 0.95);
  const m = L3(e.wish);
  if (m > 12.5) e.wish = mul(e.wish, 12.5 / m);
  shoot(w, e, u, R, 0.4, 14, FOE.bold ? FOE.hold : 4.5);
}
// before it fires it has to hold you in its targeting beam. You hear that. Break the line and it starts again
const flying = (w, e) =>
  (w.ts || []).filter((t) => t.state === 'live' && t.by === e).length +
  (w.t.state === 'live' && w.t.by === e && !(w.ts || []).includes(w.t) ? 1 : 0);
function shoot(w, e, u, R, q, min, hold = 5.5) {
  const ok =
    w.time - e.seen < 1 &&
    (FOE.bold ? R < FOE.scan || e.q > q : e.q > q) &&
    R > (FOE.bold ? 6 : min) &&
    R < 620 &&
    e.tubes > 0 &&
    flying(w, e) < FOE.salvo &&
    w.time > e.cool &&
    !w.over &&
    e.open &&
    (FOE.bold || clear(w, e.p, e.est.p));
  e.aimedAt = w.time;
  if (ok) {
    e.beam = w.time;
    if (!(e.paint > 0)) w.ev.push('paint');
    e.paint = (e.paint || 0) + e.dt;
    if (e.paint > hold) {
      fireFrom(w, e, e.est);
      e.paint = 0;
      e.cool = w.time + 12 + w.rnd() * 6;
      e.log.fire = (e.log.fire || 0) + 1;
      return true;
    }
  } else {
    e.paint = Math.max(0, (e.paint || 0) - e.dt * 0.45);
    const gone = w.time - e.seen;
    if (
      !e.open &&
      e.q > 0.45 &&
      gone > 3 &&
      gone < 30 &&
      R > 55 &&
      R < 340 &&
      e.tubes > 0 &&
      flying(w, e) < FOE.salvo &&
      w.time > e.cool &&
      !w.over &&
      w.rnd() < e.dt / 16
    ) {
      const d2 = sub(e.est.p, e.p),
        L2 = dot3(d2, d2) || 1;
      let hid = null;
      for (const k of near(w, e.est.p, 1)) {
        const c = sub(k.p, e.p),
          a = dot3(c, d2) / L2;
        if (a > 0 && a < 1 && L3(mad(c, d2, -a)) < k.r + 1.5 && (!hid || a > hid.a)) hid = { k, a };
      }
      if (!hid) return; // no laser on you and no rock to aim at: nothing to guide by
      fireFrom(w, e, e.est, hid.k);
      e.paint = 0;
      e.cool = w.time + 18 + w.rnd() * 14;
      e.log.flush = (e.log.flush || 0) + 1;
      return true;
    }
  }
}
// ---------- two moods. Patrol: light off, wandering between rocks, pulsing and listening.
// Seek: light on, closing on what it heard. When it loses you it swings round the flank for a new angle, and in the end gives up and patrols
function prowl(w, e, dt, u, R) {
  const r = w.rnd,
    fresh = w.time - Math.max(e.seen, e.heardAt);
  if (e.state !== 'patrol' && e.state !== 'seek') go(w, e, 'patrol', 1e9);
  if (e.state === 'patrol') {
    e.light = false;
    if (e.lock || (fresh < 1 && e.fix > FOE.alarm)) {
      go(w, e, 'seek', 1e9);
      e.goal = e.home = null;
      e.light = true;
      e.sweep = 0;
      w.ev.push('seek');
    } else {
      // it knows nothing but the last trace it had of you. It works around that from rock to rock, ever wider as the trace ages
      const from = (e.home ??= [...e.est.p]);
      if (!e.goal || w.time > e.until || L3(sub(e.goal, e.p)) < 25) {
        const wide = Math.min(380, 90 + (w.time - Math.max(e.heardAt, e.seen, e.born - 60)) * 0.6);
        e.goal = mad(from, any(r), wide * (0.4 + 0.6 * r()));
        e.until = w.time + 140;
      }
      e.wish = toward(e, e.goal, 5);
      return 0.6;
    }
  }
  e.light = true;
  if (e.lock) {
    e.goal = null;
    // it does not need to point at you to shoot. It matches your speed and holds off, and only turns to burn when it has to chase
    e.wish = mad(e.est.v, u, R > 170 ? Math.min(7, (R - 130) * 0.08) : R < 60 ? -2 : 0);
    shoot(w, e, u, R, FOE.shoot, 6, FOE.hold);
  } else {
    if (fresh > FOE.patience) {
      e.goal = null;
      e.light = false;
      go(w, e, 'patrol', 1e9);
      e.pinged = -1e9; // straight back to pulsing
      return 0.6;
    }
    const see = clear(w, e.p, e.est.p);
    if (e.goal) push(e.goal, e.est.v, dt);
    // blocked, or it has stared long enough: pick the best new angle on the spot
    if (!e.goal ? !see || fresh > 14 || R < 60 : w.time > e.until || L3(sub(e.goal, e.p)) < 16) {
      const back = mul(u, -1),
        rad = Math.max(55, Math.min(120, R * 0.8));
      let best = null;
      for (let i = 0; i < 14; i++) {
        const a = 0.9 + r() * 1.1,
          q = mad(e.est.p, unit(mad(mul(back, Math.cos(a)), unit(flat(any(r), u)), Math.sin(a))), rad),
          score =
            (clear(w, q, e.est.p) ? 0 : 200) + L3(sub(q, e.p)) + (near(w, q, 1).some((k) => L3(sub(k.p, q)) < k.r + 5) ? 400 : 0);
        if (!best || score < best.score) best = { q, score };
      }
      e.goal = best.q;
      e.until = w.time + 45;
      e.log.flank = (e.log.flank || 0) + 1;
    }
    e.wish = mad(e.goal ? toward(e, e.goal, 8) : mul(u, R > 130 ? 6 : 1), e.est.v, 0.8);
    shoot(w, e, u, R, FOE.shoot, 6, FOE.hold);
  }
  return 0.9;
}
// ---------- flying a heavy ship. Where it points and where it goes are separate: small changes are made by sliding on
// its side thrusters with the nose left alone, big ones by swinging round and lighting the main engine
function pilot(w, e, dt) {
  const H = HULLS.hunter,
    r = w.rnd,
    V = L3(e.v);
  let w2 = e.wish ?? e.v;
  const s0 = Math.min(L3(w2), H.top);
  // look well ahead, because it cannot dodge late. Every so often choose the clearest way that is still roughly right
  if (!(w.time < e.planAt)) {
    e.planAt = w.time + 1.5;
    const others = (w.foes || []).filter((o) => o !== e).map((o) => ({ p: o.p, r: 9 })),
      all = near(w, e.p, 4, e).concat(others),
      see = Math.min(105, 30 + Math.max(V, s0) * 16),
      free = (u) => {
        let best = see;
        for (const k of all) {
          const c = sub(k.p, e.p),
            al = dot3(c, u);
          if (al < 0 || al - k.r > best) continue;
          const m = L3(mad(c, u, -al));
          if (m < k.r + 5) best = Math.min(best, Math.max(0, al - k.r - 5));
        }
        return best;
      };
    e.way = null;
    if (s0 > 0.5) {
      const u = unit(w2),
        a = unit(flat(Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u)),
        b = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]];
      let best = null;
      for (const t of [0, 0.25, 0.55, 0.95])
        for (let i = 0; i < (t ? 8 : 1); i++) {
          const g = (i / 8) * 6.283 + t,
            q = unit(mad(mad(mul(u, Math.cos(t)), a, Math.sin(t) * Math.cos(g)), b, Math.sin(t) * Math.sin(g))),
            F = free(q),
            score = (2.2 * F) / see - t + (e.kept ? 0.35 * dot3(q, e.kept) : 0);
          if (!best || score > best.score) best = { q, F, score };
        }
      e.kept = best.q;
      e.way = { u: best.q, cap: 1 + Math.sqrt(2 * H.side * best.F) * 1.4 };
    }
    // and is it already sliding into something?
    e.away = null;
    if (V > 0.3) {
      const f = mul(e.v, 1 / V);
      let b = null;
      for (const k of all) {
        const c = sub(k.p, e.p),
          al = dot3(c, f);
        if (al < -2 || (al - k.r) / V > 22) continue;
        const off = mad(c, f, -al),
          m = L3(off);
        if (m < k.r + 4.5 && (!b || al < b.al)) b = { al, m, off };
      }
      if (b) e.away = mad(b.m > 0.1 ? mul(b.off, -1 / b.m) : any(r), f, -0.7);
    }
  }
  if (e.way) w2 = mul(e.way.u, Math.min(s0, e.way.cap));
  if (e.away) w2 = mad(mul(w2, 0.3), e.away, 4);
  const dv = sub(w2, e.v),
    m = L3(dv);
  // swing round for the main engine only when the change is worth it
  if (!e.burning && m > 2.6) e.burning = true;
  if (e.burning && m < 0.9) e.burning = false;
  spin(e, e.burning ? mul(dv, 1 / m) : null, dt, H.turn, H.spin);
  const want = mul(dv, 0.5),
    f = dot3(want, e.nose),
    side = flat(want, e.nose),
    sl = L3(side),
    lined = e.burning && dot3(dv, e.nose) / (m || 1) > 0.94,
    fwd = Math.max(-H.back, Math.min(lined ? H.main : H.side, f)),
    to = mad(mul(e.nose, fwd), side, sl > H.side ? H.side / sl : 1),
    k = 1 - Math.exp(-dt / H.spool);
  // engines and thrusters take a moment to build and to die away
  e.main = (e.main || 0) + ((lined ? Math.max(0, fwd) : 0) - (e.main || 0)) * k;
  e.acc = (e.acc ?? [0, 0, 0]).map((v, i) => v + (to[i] - v) * k);
  e.slide = mul(flat(e.acc, e.nose), 1 / H.side);
  e.a = mul(e.nose, e.main > 0.01 ? e.main : 0); // only the main engine is hot enough to see
  e.thr = e.main / H.main;
  push(e.p, e.v, dt);
  push(e.v, e.acc, dt);
  const hit = collide(w, e, H);
  if (hit > 0.2) {
    e.log.bump = (e.log.bump || 0) + 1;
    e.planAt = 0;
  }
}
function decide(w, e, dt) {
  const r = w.rnd,
    d = sub(e.est.p, e.p),
    R = L3(d) || 1,
    u = mul(d, 1 / R),
    fresh = w.time - Math.max(e.seen, e.heardAt);
  let hard = 0.8;
  e.dt = dt;
  if (e.aimedAt !== undefined && w.time - e.aimedAt > 0.2) e.paint = Math.max(0, e.paint - dt * 0.45);
  if (FOE.bold) return void prowl(w, e, dt, u, R);
  if (fresh < 3 && R < (e.state === 'tail' ? 110 : 75)) {
    if (e.state !== 'tail') go(w, e, 'tail', 1e9);
    hard = 0.95;
    tail(w, e, dt, u, R);
  } else if (e.state === 'tail') go(w, e, 'stalk', 1e9);
  else if (e.state === 'listen') {
    e.wish = null;
    if (fresh < 2) go(w, e, 'stalk', 1e9);
    else if (w.time > e.until) {
      go(w, e, 'search', 70 + r() * 30);
      const a = any(r);
      e.est.p = mad(e.est.p, a, 25 + r() * 45);
      e.goal = mad(mad(e.est.p, u, -Math.min(R * 0.3, 70)), flat(any(r), u), 60);
    }
  } else if (e.state === 'search') {
    push(e.goal, e.est.v, dt);
    e.wish = mad(toward(e, e.goal, 10), e.est.v, 0.9);
    if (fresh < 2) go(w, e, 'stalk', 1e9);
    else if (w.time > e.until || L3(sub(e.goal, e.p)) < 22) go(w, e, 'listen', 9 + r() * 10);
    else if (
      R < FOE.scan * 0.85 &&
      w.time - e.pinged > (FOE.bold ? 1e9 : 150) &&
      w.time - e.born > (FOE.bold ? 90 : 170) &&
      r() < dt / (FOE.bold ? 20 : 40)
    )
      ping(w, e);
  } else if (e.state === 'stalk') {
    if (!e.side || w.time > e.leg) {
      e.leg = w.time + 45 + r() * 35;
      let a = flat(any(r), u);
      if (e.side) a = mad(a, e.side, 1.2);
      e.side = unit(a);
    }
    e.side = unit(flat(e.side, u));
    {
      const run = e.est.v,
        away = dot3(run, u);
      const round = !e.open && R < 330;
      e.wish = mad(
        mad(mul(e.side, round ? 9.5 : 4.5), u, round ? (R > 75 ? 3.5 : 0) : R > 300 ? 8 : R > 190 ? 5 : R < 110 ? -1.5 : 1),
        run,
        away > 0 || R > 190 ? 1 : 0.5,
      );
      const m = L3(e.wish);
      if (m > 12.5) e.wish = mul(e.wish, 12.5 / m);
      if (R > 230 && away > 3) hard = 1;
    }
    if (shoot(w, e, u, R, FOE.shoot, FOE.bold ? 6 : 50)) {
      e.side = unit(flat(any(r), u));
      if (FOE.bold) e.leg = w.time + 30;
      else {
        e.cove = r() < 0.3 ? hide(w, e) : null;
        go(w, e, 'relocate', 12 + r() * 8);
      }
    } else if (e.q > 0.42 && R < FOE.scan * 0.9 && !FOE.bold && w.time - e.pinged > 110 && fresh > 14 && r() < dt / 25)
      ping(w, e);
    else if (fresh > 30) {
      const p = e.est.p;
      go(w, e, 'search', 80);
      e.goal = mad(p, u, -Math.min(R * 0.2, 45));
    }
  } else if (e.state === 'relocate') {
    hard = 0.95;
    e.wish = e.cove ? toward(e, e.cove, 7.5) : mul(e.side, 7);
    if (w.time > e.until) go(w, e, fresh < 20 ? 'stalk' : 'listen', fresh < 20 ? 1e9 : 14);
  }
  // rocks ahead come first
  const V = L3(e.v);
  if (e.wish) e.soft = e.soft ? mad(e.soft, sub(e.wish, e.soft), 1 - Math.exp(-dt / (e.state === 'tail' ? 3 : 5))) : e.wish;
  else e.soft = null;
  let w2 = e.soft;
  if (V > 0.4) {
    const f = mul(e.v, 1 / V);
    let best = null;
    for (const k of near(w, e.p, 3, e)) {
      const c = sub(k.p, e.p),
        al = dot3(c, f);
      if (al < -k.r || al > V * 9 + 6) continue;
      const off = mad(c, f, -al),
        m = L3(off);
      if (m < k.r + 4.2 && (!best || al < best.al)) best = { al, off, m, k };
    }
    if (best) e.dodgeAt = w.time;
    e.dodge = w.time - (e.dodgeAt ?? -9) < 2;
    if (best) w2 = mad(mul(f, Math.min(V, best.al * 0.12)), best.m > 0.05 ? mul(best.off, -1 / best.m) : any(r), 3.2);
  }
  // burn in short legs, then coast cold
  if (!w2) {
    e.thr = 0;
    e.stop = 0;
    e.burning = false;
    return;
  }
  const dv = sub(w2, e.v),
    m = L3(dv);
  const far = R > 230;
  if (!e.burning && (e.dodge ? m > 1.2 : w.time > (e.drift || 0) && m > 2.4)) {
    e.burning = true;
    e.lightAt = w.time;
  }
  if (e.burning && !e.dodge && (m < 1 || w.time - e.lightAt > (far ? 24 : 11))) {
    e.burning = false;
    e.drift = w.time + (far ? 6 : 10) + w.rnd() * (far ? 4 : 9);
  }
  const goal = e.burning
      ? mul(dv, 1 / m)
      : w.time - Math.max(e.seen, e.heardAt) < 60 || e.q > 0.05
        ? u
        : L3(e.v) > 1
          ? unit(e.v)
          : e.nose,
    c = Math.max(-1, Math.min(1, dot3(e.aim, goal))),
    g = Math.acos(c),
    rate = (e.burning ? (e.dodge ? 0.45 : 0.32) : 0.26) * dt;
  e.aim = g <= rate || g < 1e-3 ? goal : unit(mad(e.aim, unit(g > 3.1 ? any(r) : flat(goal, e.aim)), Math.tan(rate)));
  const al = dot3(e.nose, goal);
  e.lit = e.burning && (e.lit ? al > 0.55 : al > 0.93);
  const to = e.lit ? Math.min(hard, 0.3 + m * 0.16) : 0;
  e.thr += (to - e.thr) * (1 - Math.exp(-dt / 0.8));
  if (e.thr < 0.03) e.thr = 0;
}
// Any number of hunters, each with its own senses, beliefs, light, laser and torpedoes. They tell each other nothing.
// w.foes is all of them. w.want is how many there should be. w.foe is whichever matters most to you right now
function hunt(w, dt) {
  const A = (w.foes ??= []);
  if (w.foeAt != null && w.time > w.foeAt) {
    if (A.length < (w.want ?? 1)) arrive(w);
    w.foeAt = A.length < (w.want ?? 1) ? w.time + FOE.gap : null;
  }
  for (const e of [...A]) hunter(w, e, dt);
  const rank = (e) => (e.lock ? -2000 : e.light ? -1000 + 300 * Math.min(1, e.off ?? 1) : 0) + (e.R ?? 1e3) * 0.5;
  w.foe = w.foes.reduce((a, e) => (!a || rank(e) < rank(a) ? e : a), null);
  w.spot = w.foe?.sign ?? null;
}
function hunter(w, e, dt) {
  track(w, e, dt);
  if (w.pulsed !== e.heard1) {
    e.heard1 = w.pulsed;
    if (w.pulsed !== undefined && e.R < FOE.ears && !w.over && !e.lock) {
      hear(w, e, Math.max(e.fix, 0.8));
      if (!FOE.bold && e.state !== 'tail') go(w, e, 'stalk', 1e9);
    }
  }
  // you hit a rock. Everyone in range hears it, through anything, and comes to look
  if (w.clang && w.clang.at !== e.heard3) {
    e.heard3 = w.clang.at;
    if (w.time - w.clang.at < 1 && !w.over && !e.lock && e.R < FOE.clang * (0.2 + 0.8 * w.clang.loud))
      hear(w, e, Math.max(e.fix, 0.5 + 0.35 * w.clang.loud));
  }
  // its torpedoes have lost the laser but it can still hear you: it keeps sending them to where the noise is
  if (!e.sees && e.hears && e.fix > 0.5)
    for (const t of w.ts || [])
      if (t.by === e && t.dumb && t.armed === undefined && t.c) {
        t.c.last = { p: [...e.est.p], v: [0, 0, 0], at: w.time };
        if (w.t === t) w.last = t.c.last;
      }
  shaken(w, e);
  if (!w.over) decide(w, e, dt);
  else {
    e.thr = 0;
    e.wish = null;
  }
  if (FOE.bold) pilot(w, e, dt);
  else helm(e, dt, e.aim, e.thr, e.stop, 'Mixed');
  glow(e, e.stop, dt);
  if (FOE.bold && !w.over && e.state === 'patrol' && w.time - e.pinged > e.beat) ping(w, e);
  if (!FOE.bold) {
    push(e.p, e.v, dt);
    push(e.v, e.a, dt);
    if (bounce(w, e)) e.log.bump = (e.log.bump || 0) + 1;
  }
  // shaken off for good
  const quiet = w.time - Math.max(e.seen, e.heardAt, e.born);
  if ((e.R > FOE.far && quiet > 60) || (quiet > FOE.cold && e.R > 480)) {
    e.gone += dt;
    if (e.gone > 20) {
      w.foes = w.foes.filter((o) => o !== e);
      w.foeAt = w.time + 60;
      w.ev.push('lost');
    }
  } else e.gone = 0;
  // what you get of it, by the same rules
  const c = (e.sign ??= { q: 0, seen: -1e9, heat: 0 });
  c.paint = w.time - (e.beam ?? -9) < 0.3 ? Math.max(0.1, e.paint) : 0;
  c.see =
    e.open &&
    !w.out &&
    (e.R < seenFrom(e.sig) * aspect(e, mul(sub(w.s.p, e.p), 1 / (e.R || 1))) ||
      (w.time - e.pinged < 4 && e.R < K.heard) ||
      e.R < K.eye);
  c.q = c.see ? Math.min(1, c.q + dt / 30) : Math.max(0, c.q - dt / 60);
  if (c.see) {
    const u = mul(sub(e.p, w.s.p), 1 / e.R);
    c.u = c.u && c.q > 0.05 ? unit(mad(c.u, sub(u, c.u), 1 - Math.exp(-dt * 3))) : u;
    c.seen = w.time;
    c.heat += (Math.min(1, Math.sqrt(e.sig) * 1.3) - c.heat) * (1 - Math.exp(-dt * 4));
    c.R = e.R;
  } else c.heat *= Math.exp(-dt / 4);
}
export { carries, arrive, hunt, FOE };
