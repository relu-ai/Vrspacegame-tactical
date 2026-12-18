import * as T from 'three';
import {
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
  clear,
  ray,
  helm,
  haze,
  DUST,
  BLAST,
  seenFrom,
  burst,
  fill,
  HULLS,
  burn,
  aspect,
} from './sim.js';
import { arrive, hunt, FOE, carries } from './enemy.js';
import { autopilot } from './autopilot.js';
const TAU = Math.PI * 2,
  V = (a) => new T.Vector3(a[0], a[1], a[2]),
  fib = (n) =>
    Array.from({ length: n }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / n,
        r = Math.sqrt(1 - y * y),
        a = i * 2.39996;
      return [Math.cos(a) * r, y, Math.sin(a) * r];
    });
// Rocks are grey. Everything else is orange except the torpedo alert and the hunter's beam (RED)
const INK = [1, 0.6, 0.16],
  DIM = [0.72, 0.36, 0.08],
  PALE = [0.95, 0.5, 0.12],
  WARN = [1, 0.86, 0.58],
  RED = [1, 0.13, 0.1];
// ---------- scene
const ren = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
ren.setClearColor(0x05040b);
ren.xr.enabled = true;
ren.xr.setReferenceSpaceType('local');
ren.xr.setFramebufferScaleFactor(1.4);
document.body.prepend(ren.domElement);
const el = ren.domElement;
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(62, 1, 0.02, 60);
scene.add(cam);
const SHIP = new T.Vector3(0, -0.12, -0.68),
  RAD = 7.4,
  RING = 0.12,
  EX = 1.6,
  FULL = RING / Math.pow(0.4, 1 / EX); // metres: display centre and size, 4 g ring, 10 g pull
const pit = new T.Group(),
  tank = new T.Group();
scene.add(pit);
pit.add(tank);
tank.position.copy(SHIP);
let zoom = 0.0155;
const MYSIZE = HULLS.you.size, // length, width and height in world units: about 200 m long
  FOESIZE = HULLS.hunter.size; // about 2 km long
tank.scale.setScalar(zoom); // metres per km
const centre = new T.Vector3();
// ---------- shaders
const clip = { uC: { value: centre }, uR: { value: RAD } };
const FADE = 'uniform vec3 uC;uniform float uR;float edge(vec3 w){return uR>0.?(1.-smoothstep(uR*.72,uR,distance(w,uC))):1.;}';
const ROWS = 512,
  FMAX = 512,
  NEVER = 1e6,
  seenAt = new Float32Array(FMAX * ROWS).fill(NEVER),
  seenTex = new T.DataTexture(seenAt, FMAX, ROWS, T.RedFormat, T.FloatType);
seenTex.needsUpdate = true;
const RNG = (s) => () => {
  s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) | 0;
  s ^= s >>> 13;
  return (s >>> 0) / 4294967296;
};
const LOOK = [
  [0.31, 0.32, 0.34],
  [0.8, 0.82, 0.87],
  [0.56, 0.58, 0.62],
  [0.66, 0.68, 0.72],
  [0.4, 0.41, 0.44],
]; // rock greys: dull, bright, and three between
const shapes = Array.from({ length: 9 }, (_, n) => {
  const R = RNG(n * 7919 + 11);
  for (let i = 0; i < 5; i++) R();
  const geo = new T.IcosahedronGeometry(1, 4),
    P = geo.attributes.position,
    q = [R() * 6, R() * 6, R() * 6, R() * 6],
    cuts = Array.from({ length: 11 }, () => {
      const y = R() * 2 - 1,
        a = R() * TAU,
        k = Math.sqrt(1 - y * y);
      return [Math.cos(a) * k, y, Math.sin(a) * k, 0.66 + R() * 0.22];
    }),
    st = [1 + R() * 0.12, 0.72 + R() * 0.3, 0.82 + R() * 0.2];
  for (let i = 0; i < P.count; i++) {
    const l = len(P.getX(i), P.getY(i), P.getZ(i)),
      x = P.getX(i) / l,
      y = P.getY(i) / l,
      z = P.getZ(i) / l;
    let d =
      1 +
      0.17 * Math.sin(2.6 * x + q[0]) * Math.cos(2.3 * y + q[1]) +
      0.1 * Math.sin(4.4 * z + q[2] + 2 * x) +
      0.05 * Math.sin(8 * y + 6 * x + q[3]);
    for (const c of cuts) {
      const k = x * c[0] + y * c[1] + z * c[2];
      if (k > 0.2) d = Math.min(d, c[3] / k);
    }
    P.setXYZ(i, x * d * st[0], y * d * st[1], z * d * st[2]);
  }
  const F = P.count / 3,
    v = (i) => [P.getX(i), P.getY(i), P.getZ(i)],
    faces = [],
    fid = new Float32Array(P.count),
    shade = new Float32Array(P.count);
  let area = 0;
  for (let f = 0; f < F; f++) {
    const a = v(f * 3),
      b = v(f * 3 + 1),
      c = v(f * 3 + 2),
      u = sub(b, a),
      w = sub(c, a);
    let m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const A = L3(m) / 2;
    m = mul(m, 1 / (2 * A || 1));
    const o = mul([a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]], 1 / 3);
    faces.push({ a, b, c, n: m, o, A });
    area += A;
    for (let i = 0; i < 3; i++) {
      fid[f * 3 + i] = f;
      shade[f * 3 + i] = 0.5 + 0.3 * m[1] + 0.2 * m[0];
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', P);
  g.setAttribute('f', new T.BufferAttribute(fid, 1));
  g.setAttribute('h', new T.BufferAttribute(shade, 1));
  // what it is made of, in patches
  const t0 = R() * 9,
    warm = n % 4 !== 3,
    hue = (p) => {
      const a = Math.sin(p[0] * 2.3 + t0) + Math.sin(p[1] * 3.1 + t0 * 1.7) + Math.sin(p[2] * 2.7 + t0 * 0.6),
        b = Math.sin(p[0] * 5 + p[1] * 4 + t0 * 2.2);
      return a > 0.35 && warm ? (b > -0.1 ? 2 : 3) : a < -1.55 ? 4 : b > 0.6 ? 1 : 0;
    };
  const lp = [],
    lf = [],
    lc = [],
    add = (a, b, f, c, k) => {
      lp.push(...a, ...b);
      lf.push(f, f);
      for (let i = 0; i < 2; i++) lc.push(c[0] * k, c[1] * k, c[2] * k);
    };
  // folds between facets
  const E = new Map(),
    key = (p) => p.map((x) => Math.round(x * 1e3)).join();
  faces.forEach((f, i) => {
    for (const [a, b] of [
      [f.a, f.b],
      [f.b, f.c],
      [f.c, f.a],
    ]) {
      const ka = key(a),
        kb = key(b),
        k = ka < kb ? ka + '|' + kb : kb + '|' + ka,
        o = E.get(k);
      if (!o) E.set(k, [i, a, b]);
      else {
        const d = dot3(f.n, faces[o[0]].n);
        if (d < 0.985) add(o[1], o[2], i, LOOK[hue(o[1]) > 1 ? hue(o[1]) : 1], Math.min(0.85, 0.16 + (1 - d) * 2.6));
      }
    }
  });
  const folds = lp.length / 3;
  // dashes laid along level scan lines
  const cum = [];
  let t = 0;
  for (const f of faces) {
    t += f.A / area;
    cum.push(t);
  }
  const N = 15000,
    DY = 1 / 58;
  for (let i = 0; i < N; i++) {
    const z = R();
    let lo = 0,
      hi = F - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      cum[m] < z ? (lo = m + 1) : (hi = m);
    }
    const f = faces[lo],
      ys = [f.a[1], f.b[1], f.c[1]],
      y0 = Math.min(...ys),
      y1 = Math.max(...ys);
    let y = (Math.round((y0 + R() * (y1 - y0)) / DY) + 0.5) * DY;
    if (y <= y0 || y >= y1) y = y0 + R() * (y1 - y0);
    const X = [];
    for (const [a, b] of [
      [f.a, f.b],
      [f.b, f.c],
      [f.c, f.a],
    ])
      if ((a[1] - y) * (b[1] - y) < 0) X.push(mad(a, sub(b, a), (y - a[1]) / (b[1] - a[1])));
    if (X.length < 2) continue;
    const d = sub(X[1], X[0]),
      L = L3(d);
    if (L < 1e-4) continue;
    const dl = Math.min(L, 0.014 + R() * 0.024),
      s0 = R() * (L - dl),
      a = mad(X[0], d, s0 / L),
      b = mad(X[0], d, (s0 + dl) / L),
      c = hue(a),
      k = (0.3 + 0.7 * R() * R()) * (c === 0 ? 0.75 : 1) * (0.62 + 0.38 * (0.5 + 0.5 * f.n[1])) * (R() > 0.97 ? 1.6 : 1);
    add(mad(a, f.n, 0.004), mad(b, f.n, 0.004), lo, LOOK[c], k);
  }
  const L = new T.BufferGeometry();
  L.setAttribute('position', new T.Float32BufferAttribute(lp, 3));
  L.setAttribute('f', new T.Float32BufferAttribute(lf, 1));
  L.setAttribute('c', new T.Float32BufferAttribute(lc, 3));
  return { g, L, faces, folds, total: lp.length / 3 };
});
for (const [n, s] of shapes.entries()) {
  const R = RNG(n * 7919 + 11);
  for (let i = 0; i < 5; i++) R();
  const geo = new T.IcosahedronGeometry(1, 2),
    P = geo.attributes.position,
    q = [R() * 6, R() * 6, R() * 6, R() * 6],
    cuts = Array.from({ length: 11 }, () => {
      const y = R() * 2 - 1,
        a = R() * TAU,
        k = Math.sqrt(1 - y * y);
      return [Math.cos(a) * k, y, Math.sin(a) * k, 0.66 + R() * 0.22];
    }),
    st = [1 + R() * 0.12, 0.72 + R() * 0.3, 0.82 + R() * 0.2];
  for (let i = 0; i < P.count; i++) {
    const l = len(P.getX(i), P.getY(i), P.getZ(i)),
      x = P.getX(i) / l,
      y = P.getY(i) / l,
      z = P.getZ(i) / l;
    let d =
      1 +
      0.17 * Math.sin(2.6 * x + q[0]) * Math.cos(2.3 * y + q[1]) +
      0.1 * Math.sin(4.4 * z + q[2] + 2 * x) +
      0.05 * Math.sin(8 * y + 6 * x + q[3]);
    for (const c of cuts) {
      const k = x * c[0] + y * c[1] + z * c[2];
      if (k > 0.2) d = Math.min(d, c[3] / k);
    }
    P.setXYZ(i, x * d * st[0], y * d * st[1], z * d * st[2]);
  }
  const v = (i) => [P.getX(i), P.getY(i), P.getZ(i)],
    F = P.count / 3,
    shade = new Float32Array(P.count),
    E = new Map(),
    key = (p) => p.map((x) => Math.round(x * 1e3)).join();
  for (let f = 0; f < F; f++) {
    const a = v(f * 3),
      b = v(f * 3 + 1),
      c = v(f * 3 + 2),
      u = sub(b, a),
      w = sub(c, a);
    let m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    m = mul(m, 1 / (L3(m) || 1));
    for (let i = 0; i < 3; i++) shade[f * 3 + i] = 0.5 + 0.3 * m[1] + 0.2 * m[0];
    for (const [x, y] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const ka = key(x),
        kb = key(y),
        k = ka < kb ? ka + '|' + kb : kb + '|' + ka,
        o = E.get(k);
      if (o) o.n2 = m;
      else E.set(k, { x, y, n1: m, n2: m });
    }
  }
  s.far = new T.BufferGeometry();
  s.far.setAttribute('position', P);
  s.far.setAttribute('f', new T.BufferAttribute(new Float32Array(P.count), 1));
  s.far.setAttribute('h', new T.BufferAttribute(shade, 1));
  const p = [],
    n1 = [],
    n2 = [];
  for (const e of E.values()) {
    p.push(...e.x, ...e.y);
    n1.push(...e.n1, ...e.n1);
    n2.push(...e.n2, ...e.n2);
  }
  const L = (s.rim = new T.BufferGeometry());
  L.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  L.setAttribute('f', new T.BufferAttribute(new Float32Array(p.length / 3), 1));
  L.setAttribute('n1', new T.Float32BufferAttribute(n1, 3));
  L.setAttribute('n2', new T.Float32BufferAttribute(n2, 3));
}
const RU = {
    uEye: { value: new T.Vector3() },
    uFoe: { value: new T.Vector4(0, 0, 0, -1) },
    uNuke: { value: new T.Vector4() },
    uBeam: { value: new T.Vector4() },
    modelMatrixF: { value: tank.matrixWorld },
    uBeamD: { value: new T.Vector4(0, 0, 1, 1) },
    uOcc: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
    ...clip,
    uSeen: { value: seenTex },
    uFront: { value: 0 },
    uCycle: { value: 0 },
    uDim: { value: 1 },
    uOld: { value: 0 },
    uLit: { value: 0 },
  },
  INST = `uniform vec4 uFoe;varying vec3 tp;varying float fgone;uniform sampler2D uSeen;uniform float uFront,uCycle,uLit,uOld;varying float lum;float lamp(float d,float k){float L=d<uFront?k:uOld;return mix(mix(.24,.17,smoothstep(15.,250.,d)),1.5,L);}attribute float f;attribute vec3 iP;attribute vec4 iQ;attribute vec4 iK;varying vec3 wp;varying float d,vis,hot,far;
 vec3 place(){vec3 v=position*iK.x;v+=2.*cross(iQ.xyz,cross(iQ.xyz,v)+iQ.w*v);vec3 p=v+iP;tp=p;d=length(p);lum=lamp(d,uLit);fgone=uFoe.w>0.?uFoe.w-distance(p,uFoe.xyz):-999.;float s=iK.y<0.?-iK.y:texelFetch(uSeen,ivec2(int(f+.5),int(iK.y+.5)),0).r;vis=s<uCycle-.5||(s<uCycle+.5&&d<uFront)?1.:0.;hot=iK.z;far=(1.-smoothstep(360.,470.,d))*mix(.13,1.,exp(-max(0.,d-45.)/75.));wp=(modelMatrix*vec4(p,1.)).xyz;return wp;}`;
// a closed dark hull, so you never see the inside or the far side
const solid = new T.ShaderMaterial({
  uniforms: RU,
  side: T.FrontSide,
  polygonOffset: true,
  polygonOffsetFactor: 1.5,
  polygonOffsetUnits: 2,
  vertexShader:
    INST +
    'attribute float h;varying float k,born;void main(){k=h;born=iK.w;gl_Position=projectionMatrix*viewMatrix*vec4(place(),1.);}',
  fragmentShader:
    FADE +
    `uniform vec4 uNuke,uBeam,uBeamD,uOcc[8];varying vec3 tp;uniform mat4 modelMatrixF;varying float fgone;uniform float uFront,uDim;varying vec3 wp;varying float lum,d,vis,hot,far,k,born;float uFoeD(float g){float f=fract(g*1.1);return smoothstep(.5,.72,f)*(1.-smoothstep(.85,1.,f));}void main(){float e=edge(wp)*smoothstep(0.,.06,far),nearEye=length(wp-cameraPosition);if((born>.5&&d>uFront)||e<.02||nearEye<.2+.16*fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5))discard;
    vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));float lit=step(0.,dot(n,uC-wp)),gone=uFront-d;vec3 c=mix(vec3(.024,.025,.027),vec3(.088,.091,.097),clamp(k,0.,1.)*vis)*(.42+1.15*lum);
    // the front: a hard bright edge, then contour lines trailing behind it
    float lead=exp(-abs(gone)*1.7),tail=gone>0.?exp(-gone/11.):0.,lines=smoothstep(.55,.75,fract(d*1.35))*(1.-smoothstep(.85,1.,fract(d*1.35)));c+=lit*(vec3(1.,.78,.45)*lead*.9+vec3(.9,.42,.08)*tail*(.16+.75*lines));
    if(fgone>-4.&&fgone<70.){float d2=uFoeD(fgone),L2=exp(-abs(fgone)*1.2),T2=fgone>0.?exp(-fgone/12.):0.;c+=vec3(1.,.5,.14)*L2*.95+vec3(.9,.36,.06)*T2*(.2+.8*d2);}
    // its searchlight where it lands on rock, shadowed by whatever stands in front
    if(uBeam.w>0.){vec3 q=tp-uBeam.xyz;float m=length(q);q/=m;float a=acos(clamp(dot(q,uBeamD.xyz),-1.,1.))/uBeamD.w;if(a<1.&&m<uBeam.w){float on=1.;for(int i=0;i<8;i++){vec4 o=uOcc[i];vec3 e=o.xyz-uBeam.xyz;float t=dot(e,q);if(o.w>0.&&t>0.&&t<m&&distance(tp,o.xyz)>o.w*1.35&&length(e-q*t)<o.w*.97)on=0.;}
      vec3 l=normalize((modelMatrixF*vec4(uBeam.xyz,1.)).xyz-wp),nn=dot(n,cameraPosition-wp)<0.?-n:n;float g=max(0.,dot(nn,l));c+=on*smoothstep(0.,.12,g)*vec3(1.,.13,.08)*(.28+.5*g+.75*smoothstep(.82,.97,a))*(1.-.5*m/uBeam.w);}}
    if(uNuke.w>.004){vec3 q=uNuke.xyz-wp;float m=length(q),s=dot(n,uC-wp)<0.&&dot(n,cameraPosition-wp)<0.?-1.:1.;if(dot(n,cameraPosition-wp)<0.)n=-n;c+=vec3(1.,.96,.9)*uNuke.w*max(0.,dot(n,q/m))/(1.+m*m*2.2);}
    gl_FragColor=vec4((c+vec3(.2,.062,.01)*hot)*e+vec3(.016,.013,.03),1.);}`,
});
const wire = new T.ShaderMaterial({
  uniforms: RU,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  vertexShader:
    INST +
    'uniform float uDim;attribute vec3 c;attribute float edg;varying vec4 col;void main(){vec3 w=place();float gone=uFront-d,flare=gone>0.?exp(-gone/12.):0.,bare=(1.-vis)*edg*((iK.w<.5||d<uFront)?1.:0.);vec3 k=mix(c,vec3(1.,.6,.22)*length(c),min(hot,1.)*.8);col=vec4(k*(lum+hot*.4)*mix(vec3(1.),vec3(1.12,.93,.7),smoothstep(.35,1.,lum))+(vec3(1.,.55,.14)*.6+c)*flare*1.1+vec3(1.,.5,.14)*(fgone>0.?exp(-fgone/13.):0.)*1.2,max(vis,bare*.3)*far*(1.-smoothstep(112.,146.,d))*smoothstep(.22,.5,length(w-cameraPosition)));gl_Position=vis+bare>0.?projectionMatrix*viewMatrix*vec4(w,1.):vec4(2.,2.,2.,1.);}',
  fragmentShader: FADE + 'varying vec4 col;varying vec3 wp;void main(){gl_FragColor=vec4(col.rgb,col.a*edge(wp));}',
});
// outline: an edge counts when one side of it faces you and the other does not. Worked out from between the eyes, so both see the same line
const outline = new T.ShaderMaterial({
  uniforms: RU,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  vertexShader:
    INST +
    'uniform float uDim;uniform vec3 uEye;attribute vec3 n1,n2;varying vec4 col;vec3 spin(vec3 v){return v+2.*cross(iQ.xyz,cross(iQ.xyz,v)+iQ.w*v);}void main(){vec3 w=place(),e=spin(position*iK.x)+iP-uEye;float on=dot(spin(n1),e)*dot(spin(n2),e)<0.&&(iK.w<.5||d<uFront)?1.:0.,gone=uFront-d,flare=gone>0.?exp(-gone/16.):0.;vec3 k=mix(vec3(.46,.48,.52),vec3(1.,.6,.22),min(hot,1.)*.8);col=vec4(k*(lum+hot*.4)+vec3(1.,.6,.2)*flare*1.6+vec3(1.,.5,.14)*(fgone>0.?exp(-fgone/17.):0.)*1.9,on*(1.-smoothstep(370.,470.,d))*mix(.3,.8,exp(-max(0.,d-120.)/90.))*smoothstep(112.,146.,d));gl_Position=on>0.?projectionMatrix*viewMatrix*vec4(w,1.):vec4(2.,2.,2.,1.);}',
  fragmentShader: FADE + 'varying vec4 col;varying vec3 wp;void main(){gl_FragColor=vec4(col.rgb,col.a*edge(wp));}',
});
function Batch(geo, mat, cap, count, order) {
  const g = new T.InstancedBufferGeometry();
  for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]);
  const data = new Float32Array(cap * 11),
    b = new T.InstancedInterleavedBuffer(data, 11).setUsage(T.DynamicDrawUsage);
  g.setAttribute('iP', new T.InterleavedBufferAttribute(b, 3, 0));
  g.setAttribute('iQ', new T.InterleavedBufferAttribute(b, 4, 3));
  g.setAttribute('iK', new T.InterleavedBufferAttribute(b, 4, 7));
  if (count) g.setDrawRange(0, count);
  const o = mat !== solid ? new T.LineSegments(g, mat) : new T.Mesh(g, mat);
  o.frustumCulled = false;
  o.renderOrder = order;
  tank.add(o);
  let n = 0;
  return {
    start() {
      n = 0;
    },
    add(k, p) {
      if (n >= cap) return;
      const i = n++ * 11,
        q = k.rot;
      data[i] = p[0];
      data[i + 1] = p[1];
      data[i + 2] = p[2];
      data[i + 3] = q.x;
      data[i + 4] = q.y;
      data[i + 5] = q.z;
      data[i + 6] = q.w;
      data[i + 7] = k.R;
      data[i + 8] = k.row < 0 ? -k.all : k.row;
      data[i + 9] =
        k.hotAt !== undefined
          ? Math.max(danger && danger.k === k ? 1 : 0, (k.heat || 1) * Math.exp(-(w.time - k.hotAt) / 22))
          : danger && danger.k === k
            ? 1
            : 0;
      data[i + 10] = k.born === cycle ? 1 : 0;
    },
    end() {
      g.instanceCount = n;
      o.visible = n > 0;
      b.clearUpdateRanges();
      b.addUpdateRange(0, n * 11);
      b.needsUpdate = true;
    },
  };
}
for (const s of shapes) {
  const ed = new Float32Array(s.L.getAttribute('position').count);
  ed.fill(1, 0, s.folds);
  s.L.setAttribute('edg', new T.BufferAttribute(ed, 1));
  s.hull = Batch(s.g, solid, 200, 0, 0);
  s.lod = [
    [14000, 12],
    [3600, 50],
    [520, 60],
  ].map(([n, cap]) => Batch(s.L, wire, cap, Math.min(s.total, s.folds + 2 * n), 1));
  s.lod.push(Batch(s.far, solid, 420, 0, 0), Batch(s.rim, outline, 440, 0, 1));
}
// the hunter's searchlight: a thin cone of light, each ray cut short by the first rock it meets
const Lamp = () => {
  const N = 48,
    P = new Float32Array((N + 1) * 3 * 3),
    U = new Float32Array((N + 1) * 3 * 2),
    I = [],
    J = [];
  // per ray: apex, where it stops, and the rim again for the bright line
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    I.push(i * 2, i * 2 + 1, j * 2 + 1);
    if (i % 6 === 0) J.push(i * 2, i * 2 + 1);
    J.push(i * 2 + 1, j * 2 + 1);
  }
  const at = new T.BufferAttribute(P, 3).setUsage(T.DynamicDrawUsage),
    au2 = new T.BufferAttribute(U, 2).setUsage(T.DynamicDrawUsage),
    Un = { ...clip, uA: { value: 0 }, uT: { value: 0 }, uK: { value: 0 } };
  const mk = (ix, line, Cls) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', at);
    g.setAttribute('q', au2);
    g.setIndex(ix);
    const o = new Cls(
      g,
      new T.ShaderMaterial({
        uniforms: Un,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
        vertexShader:
          'attribute vec2 q;varying vec2 k;varying vec3 wp;void main(){k=q;vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
        fragmentShader:
          FADE +
          `uniform float uA,uT,uK;varying vec2 k;varying vec3 wp;void main(){float run=smoothstep(.0,.5,fract(k.x*.055-uT*1.6))*(1.-smoothstep(.5,1.,fract(k.x*.055-uT*1.6))),f=1.-.75*k.x/${FOE.sight}.;
          float a=${line ? '.62' : '(.085+.07*run+.12*uK)'}*f*uA*smoothstep(.15,.5,length(wp-cameraPosition))*edge(wp);gl_FragColor=vec4(mix(vec3(1.,.12,.07),vec3(1.,.5,.4),uK*.6+${line ? '.25' : '0.'}),a);}`,
      }),
    );
    o.frustumCulled = false;
    o.renderOrder = 2;
    o.visible = false;
    tank.add(o);
    return o;
  };
  const fan = mk(I, false, T.Mesh),
    rim = mk(J, true, T.LineSegments),
    one = mk([0, 1], true, T.LineSegments);
  const half = FOE.half;
  return {
    hide() {
      fan.visible = rim.visible = one.visible = false;
    },
    // `main`: the one whose light also falls on the rocks
    draw(e, dt, main) {
      const rel = (p) => sub(p, w.s.p);
      const on = !!e && !w.over && !!e.light && L3(rel(e.p)) < 900;
      fan.visible = rim.visible = on && !e.lock;
      one.visible = on && !!e.lock;
      if (!on) return;
      // it has you: the cone goes, and a single ray runs from it to you, or to the rock you just put in the way
      if (e.lock) {
        const d = sub(w.s.p, e.p),
          R = L3(d) || 1,
          u = mul(d, 1 / R),
          a = rel(e.p),
          m = ray(w, e.p, u, R);
        P.set(a, 0);
        P.set(mad(a, u, m), 3);
        U[0] = 0;
        U[2] = m;
        at.needsUpdate = au2.needsUpdate = true;
        Un.uA.value = 1.6;
        return;
      }
      const n = e.look,
        o = rel(e.p),
        A = unit3(cross3(n, Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0])),
        B = cross3(n, A),
        near = [];
      const lit = (k) => {
        const d = sub(k.p, e.p),
          m = L3(d);
        return (
          m < FOE.sight + k.r && dot3(d, n) > 0 && Math.acos(Math.min(1, dot3(d, n) / m)) < half + Math.asin(Math.min(1, k.r / m))
        );
      };
      const loose = (w.loose || []).filter(lit);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2,
          u = unit3(mad(mad(n, A, Math.cos(a) * Math.tan(half)), B, Math.sin(a) * Math.tan(half))),
          m = ray(w, e.p, u, FOE.sight, loose);
        P.set(o, i * 6);
        P.set(mad(o, u, m), i * 6 + 3);
        U[i * 4] = 0;
        U[i * 4 + 2] = m;
      }
      at.needsUpdate = au2.needsUpdate = true;
      Un.uT.value = (Un.uT.value + dt) % 1000;
      Un.uA.value = 1;
      if (!main) return;
      for (const k of w.rocks) if (lit(k)) near.push(k);
      near.sort((a, b) => L3(sub(a.p, e.p)) - L3(sub(b.p, e.p)));
      RU.uOcc.value.forEach((v, i) => (near[i] ? v.set(...rel(near[i].p), near[i].r) : v.set(0, 0, 0, 0)));
      RU.uBeam.value.set(o[0], o[1], o[2], FOE.sight);
      RU.uBeamD.value.set(n[0], n[1], n[2], half);
    },
  };
};
const uPx = { value: 1 };
function Dots(n, parent) {
  const p = new Float32Array(n * 3),
    c = new Float32Array(n * 4),
    z = new Float32Array(n),
    g = new T.BufferGeometry();
  const A = [
    ['position', p, 3],
    ['col', c, 4],
    ['size', z, 1],
  ].map(([k, a, s]) => {
    const b = new T.BufferAttribute(a, s).setUsage(T.DynamicDrawUsage);
    g.setAttribute(k, b);
    return b;
  });
  const m = new T.Points(
    g,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { ...clip, uPx },
      vertexShader:
        FADE +
        'attribute vec4 col;attribute float size;uniform float uPx;varying vec4 c;void main(){vec4 w=modelMatrix*vec4(position,1.),v=viewMatrix*w;c=col;c.a*=edge(w.xyz);gl_Position=projectionMatrix*v;gl_PointSize=uPx*size*clamp(.8/max(-v.z,.1),.6,2.);}',
      fragmentShader: 'varying vec4 c;void main(){if(length(gl_PointCoord-.5)>.5)discard;gl_FragColor=c;}',
    }),
  );
  m.frustumCulled = false;
  parent.add(m);
  let i = 0;
  return {
    start() {
      i = 0;
    },
    add(q, k, a, s = 1) {
      if (i >= n) return;
      p[i * 3] = q[0];
      p[i * 3 + 1] = q[1];
      p[i * 3 + 2] = q[2];
      c[i * 4] = k[0];
      c[i * 4 + 1] = k[1];
      c[i * 4 + 2] = k[2];
      c[i * 4 + 3] = a;
      z[i++] = s;
    },
    end() {
      g.setDrawRange(0, i);
      for (const b of A) {
        b.clearUpdateRanges();
        b.addUpdateRange(0, i * b.itemSize);
        b.needsUpdate = true;
      }
    },
  };
}
// lines with real width, so they hold up in a headset
function Lines(n, parent, clipped) {
  const a = new Float32Array(n * 3),
    b = new Float32Array(n * 3),
    c = new Float32Array(n * 4),
    d = new Float32Array(n),
    g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = [
    ['p', a, 3],
    ['q', b, 3],
    ['col', c, 4],
    ['wd', d, 1],
  ].map(([k, x, s]) => {
    const t = new T.InstancedBufferAttribute(x, s).setUsage(T.DynamicDrawUsage);
    g.setAttribute(k, t);
    return t;
  });
  const m = new T.Mesh(
    g,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: clipped === 2,
      side: T.DoubleSide,
      uniforms: clipped ? clip : { uC: clip.uC, uR: { value: -1 } },
      vertexShader:
        FADE +
        'attribute vec3 p,q;attribute vec4 col;attribute float wd;varying vec4 c;varying vec3 wp;void main(){vec4 A=modelMatrix*vec4(p,1.),B=modelMatrix*vec4(q,1.);vec4 w=mix(A,B,position.x);wp=w.xyz;vec3 a=(viewMatrix*A).xyz,b=(viewMatrix*B).xyz,v=mix(a,b,position.x),s=cross(b-a,v);float l=length(s);s=l>1e-7?s/l:vec3(0.,1.,0.);v+=s*position.y*.5*max(wd*.001,-v.z*.0009);c=col;gl_Position=projectionMatrix*vec4(v,1.);}',
      fragmentShader: FADE + 'varying vec4 c;varying vec3 wp;void main(){gl_FragColor=vec4(c.rgb,c.a*edge(wp));}',
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = clipped === 2 ? 2 : 5;
  parent.add(m);
  let i = 0;
  return {
    start() {
      i = 0;
    },
    add(u, v, k, al = 1, w = 1) {
      if (i >= n) return;
      a.set(u, i * 3);
      b.set(v, i * 3);
      c[i * 4] = k[0];
      c[i * 4 + 1] = k[1];
      c[i * 4 + 2] = k[2];
      c[i * 4 + 3] = al;
      d[i++] = w;
    },
    end() {
      g.instanceCount = i;
      for (const t of A) {
        t.clearUpdateRanges();
        t.addUpdateRange(0, i * t.itemSize);
        t.needsUpdate = true;
      }
    },
  };
}
const ink = Lines(2400, tank, true),
  streak = Lines(900, tank, 2),
  hud = Lines(400, scene, false),
  dust = Dots(7000, tank),
  shards = Lines(1400, tank, 2);
// heat
const gc = document.createElement('canvas');
gc.width = gc.height = 128;
{
  const g = gc.getContext('2d'),
    r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,240,220,1)');
  r.addColorStop(0.07, 'rgba(255,170,110,.85)');
  r.addColorStop(0.3, 'rgba(255,90,62,.3)');
  r.addColorStop(1, 'rgba(255,60,40,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
}
const heat = new T.Sprite(
  new T.SpriteMaterial({
    map: new T.CanvasTexture(gc),
    blending: T.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    transparent: true,
  }),
);
pit.add(heat);
const heats = [heat, ...Array.from({ length: 5 }, () => new T.Sprite(heat.material.clone()))];
pit.add(...heats.slice(1));
// your own engine: the same soft glow, in orange
const bloom = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'),
    q = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  q.addColorStop(0, 'rgba(255,225,170,1)');
  q.addColorStop(0.07, 'rgba(255,130,30,.8)');
  q.addColorStop(0.22, 'rgba(255,80,4,.26)');
  q.addColorStop(0.5, 'rgba(255,62,0,.06)');
  q.addColorStop(1, 'rgba(255,50,0,0)');
  g.fillStyle = q;
  g.fillRect(0, 0, 128, 128);
  const m = heat.material.clone();
  m.map = new T.CanvasTexture(c);
  const b = new T.Sprite(m);
  b.visible = false;
  pit.add(b);
  return b;
})();
let glowing = 0;
const sc = document.createElement('canvas');
sc.width = sc.height = 128;
{
  const g = sc.getContext('2d'),
    q = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    q.addColorStop(u, `rgba(255,255,255,${(0.5 * (1 - u * u) ** 2).toFixed(3)})`);
  }
  g.fillStyle = q;
  g.fillRect(0, 0, 128, 128);
}
const st = new T.CanvasTexture(sc),
  puffs = Array.from({ length: 24 }, () => {
    const m = new T.Sprite(new T.SpriteMaterial({ map: st, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    m.visible = false;
    m.renderOrder = 3;
    pit.add(m);
    return m;
  });
const nc = document.createElement('canvas');
nc.width = nc.height = 256;
{
  const g = nc.getContext('2d'),
    q = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [u, a] of [
    [0, 1],
    [0.12, 1],
    [0.2, 0.82],
    [0.34, 0.4],
    [0.55, 0.14],
    [0.8, 0.03],
    [1, 0],
  ])
    q.addColorStop(u, `rgba(255,255,255,${a})`);
  g.fillStyle = q;
  g.fillRect(0, 0, 256, 256);
}
const nt = new T.CanvasTexture(nc),
  nuke = [0, 1].map((i) => {
    const m = new T.Sprite(
      new T.SpriteMaterial({ map: nt, blending: T.AdditiveBlending, depthWrite: false, depthTest: i === 0, transparent: true }),
    );
    m.visible = false;
    m.renderOrder = 4;
    pit.add(m);
    return m;
  });
const white = new T.Mesh(
  new T.SphereGeometry(0.28, 12, 8),
  new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    side: T.BackSide,
    depthTest: false,
    depthWrite: false,
  }),
);
white.renderOrder = 98;
white.visible = false;
white.frustumCulled = false;
cam.add(white);
const Hull = () => {
  const g = new T.BoxGeometry(...FOESIZE),
    e = new T.EdgesGeometry(g);
  const U = {
      uNuke: RU.uNuke,
      uA: { value: 1 },
      uL: { value: 1 },
      uS: { value: 9 },
      uT: { value: new T.Vector3(1, 0.55, 0.14) },
      uD: { value: new T.Vector3(1, 0, 0) },
    },
    m = new T.Mesh(
      g,
      new T.ShaderMaterial({
        uniforms: U,
        side: T.DoubleSide,
        vertexShader:
          'varying vec3 wp,lp;void main(){lp=position;vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
        fragmentShader:
          'uniform vec4 uNuke;uniform float uA,uS,uL;uniform vec3 uT,uD;varying vec3 wp,lp;void main(){if(uA<.99&&fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)>uA)discard;vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(dot(n,cameraPosition-wp)<0.)n=-n;vec3 b=vec3(.3,.29,.31);if(lp.x<-3.93)b*=.45;float l=.3+.75*max(0.,dot(n,normalize(vec3(.35,.8,.45))))+.25*max(0.,dot(n,normalize(vec3(-.6,-.2,.5))));vec3 c=b*l*(.3+.3*uL);if(uNuke.w>.004){vec3 q=uNuke.xyz-wp;float d=length(q);c+=vec3(1.,.96,.9)*uNuke.w*max(0.,dot(n,q/d))/(1.+d*d*2.2);}if(uS<6.){float x=dot(lp,uD)/4.*.5+.5,e=uS/.75-x*1.15,ln=fract(x*16.);float L=exp(-abs(e)*16.),tail=e>0.?exp(-uS*2.2):0.;c=mix(c,c*.35,tail*.8);c+=mix(uT,vec3(1.),.55)*L*1.4+uT*tail*(.16+1.05*smoothstep(.5,.7,ln)*(1.-smoothstep(.85,1.,ln)));}gl_FragColor=vec4(c,1.);}',
      }),
    );
  const l = new T.LineSegments(e, new T.LineBasicMaterial({ color: 0xff7fb4, transparent: true, depthWrite: false }));
  m.add(l);
  m.matrixAutoUpdate = false;
  m.frustumCulled = l.frustumCulled = false;
  m.visible = false;
  tank.add(m);
  return { m, l, U };
};
// your ship: a plain solid block, long side forward
const me = (() => {
  const g = new T.BoxGeometry(...MYSIZE),
    U = { uT: { value: new T.Vector3() } },
    m = new T.Mesh(
      g,
      new T.ShaderMaterial({
        uniforms: U,
        vertexShader:
          'varying vec3 wp,ln;void main(){ln=normal;vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
        // the front face is brightest, the engine face darkest
        fragmentShader:
          'uniform vec3 uT;varying vec3 wp,ln;void main(){vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));float l=.3+.35*max(0.,dot(n,normalize(vec3(.35,.8,.45))))+.15*max(0.,dot(n,normalize(vec3(-.6,-.2,.5))));if(ln.x>.5)l=1.;if(ln.x<-.5)l=.16;gl_FragColor=vec4(uT*l,1.);}',
      }),
    ),
    l = new T.LineSegments(
      new T.EdgesGeometry(g),
      new T.LineBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }),
    );
  m.add(l);
  m.matrixAutoUpdate = false;
  m.frustumCulled = l.frustumCulled = false;
  tank.add(m);
  return { m, l, U };
})();
const FAR = 3;
// what is needed to draw one hunter. Made as they arrive and used again
const crew = [],
  Body = () => {
    const flare = new T.Sprite(heat.material.clone());
    flare.visible = false;
    flare.material.depthTest = true;
    pit.add(flare);
    return { hull: Hull(), lamp: Lamp(), flare, e: null, rung: 0, at: -99, echo: -99 };
  },
  bodyOf = (e) => {
    let b = crew.find((b) => b.e === e);
    if (!b) {
      b = crew.find((b) => !b.e);
      if (!b) crew.push((b = Body()));
      Object.assign(b, { e, rung: 0, at: -99, echo: -99 });
    }
    return b;
  };
// text
const FONT = '"Share Tech Mono",ui-monospace,monospace',
  texts = new Map();
function textTex(t, c) {
  const k = t + c;
  let o = texts.get(k);
  if (!o) {
    if (texts.size > 160) {
      for (const v of texts.values()) v.t.dispose();
      texts.clear();
    }
    const e = document.createElement('canvas'),
      g = e.getContext('2d');
    g.font = '44px ' + FONT;
    e.width = Math.ceil(g.measureText(t).width) + 12;
    e.height = 56;
    g.font = '44px ' + FONT;
    g.fillStyle = c;
    g.textBaseline = 'middle';
    g.fillText(t, 6, 29);
    const x = new T.CanvasTexture(e);
    x.minFilter = T.LinearFilter;
    x.generateMipmaps = false;
    x.colorSpace = T.SRGBColorSpace;
    o = { t: x, r: e.width / 56 };
    texts.set(k, o);
  }
  return o;
}
const pool = Array.from({ length: 8 }, () => {
  const s = new T.Sprite(new T.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false }));
  s.center.set(0, 0.5);
  s.visible = false;
  pit.add(s);
  return s;
});
let used = 0;
function label(t, km, c = '#ff9a2e', h = 0.019) {
  const s = pool[used++];
  if (!s) return;
  const o = textTex(t, c);
  if (s.material.map !== o.t) {
    s.material.map = o.t;
    s.material.needsUpdate = true;
  }
  s.scale.set(h * o.r, h, 1);
  s.position.fromArray(km).multiplyScalar(zoom).applyQuaternion(tank.quaternion).add(SHIP);
  s.visible = s.position.distanceTo(SHIP) < RAD;
}
const board = (w, h) => {
  const e = document.createElement('canvas');
  e.width = w * 2000;
  e.height = h * 2000;
  const x = new T.CanvasTexture(e);
  x.colorSpace = T.SRGBColorSpace;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: x, transparent: true, depthWrite: false }));
  m.userData.set = (A) => {
    const g = e.getContext('2d');
    g.clearRect(0, 0, e.width, e.height);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let y = e.height / 2 - (A.reduce((n, a) => n + a[1], 0) * 1.35) / 2;
    for (const [t, z, c] of A) {
      g.font = z + 'px ' + FONT;
      g.fillStyle = c;
      y += (z * 1.35) / 2;
      g.fillText(t, e.width / 2, y);
      y += (z * 1.35) / 2;
    }
    x.needsUpdate = true;
  };
  return m;
};
// ---------- floating text
const heatL = new T.PointLight(0xff5a3c, 0, 2, 1.6),
  msg = board(0.7, 0.16);
msg.position.set(0, 0.3, -0.8);
msg.rotation.x = 0.2;
pit.add(msg);
// the pilot's eyes
const lids = new T.Mesh(
  new T.SphereGeometry(0.3, 24, 16),
  new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: T.BackSide,
    uniforms: { k: { value: 0 }, r: { value: 3 } },
    vertexShader:
      'varying vec3 v;void main(){v=(modelViewMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*vec4(v,1.);}',
    fragmentShader:
      'uniform float k,r;varying vec3 v;void main(){float a=acos(clamp(-normalize(v).z,-1.,1.));gl_FragColor=vec4(0.,0.,0.,k*smoothstep(r*.4,r,a));}',
  }),
);
lids.renderOrder = 99;
lids.frustumCulled = false;
cam.add(lids);
// ---------- state
let w,
  run = false,
  clock = 0,
  sclock = 0,
  pace = 1,
  mix = 'Mixed',
  aimAt = [0, 0, -1],
  thr = 0,
  stop = 0,
  nose = [0, 0, -1],
  trailAt = -9,
  tt = [],
  boom = null,
  blast = null,
  downAt = 0,
  toast = 0,
  danger = null,
  fixAt = 0,
  bias = 0.7,
  hint = true,
  free = Array.from({ length: ROWS }, (_, i) => ROWS - 1 - i),
  seenDirty = false,
  sentAt = 0,
  cycle = 1,
  front = 0,
  mark = null,
  neutral = null;
// ---------- lidar
const RANGE = 470, // your scan
  EYE = 144, // visual range: rocks are textured inside this, outlines beyond
  NEAR = 165,
  SWEEP = 2,
  FAST = 230, // speed of a scan front, units per real second
  spin = new T.Quaternion(),
  hold = new T.Vector3();
function shape(k) {
  if (k.s) return;
  k.s = shapes[Math.floor(k.q[0] * 97) % shapes.length];
  k.rot = new T.Quaternion().setFromEuler(new T.Euler(k.q[1], k.q[2], k.q[3]));
  k.R = k.r * 1.04;
  k.n = 0;
  k.born = cycle;
  k.row = -1;
  k.all = 0;
  k.seen = null;
}
function dress(k) {
  shape(k);
  if (k.row >= 0) return true;
  if (!free.length) return false;
  const F = k.s.faces.length;
  k.row = free.pop();
  k.seen = new Uint8Array(F);
  seenAt.fill(k.all || NEVER, k.row * FMAX, (k.row + 1) * FMAX);
  if (k.all) {
    k.seen.fill(1);
    k.n = F;
  }
  seenDirty = true;
  return true;
}
function undress(k) {
  free.push(k.row);
  k.row = -1;
  k.seen = null;
  k.all = k.n ? Math.max(1, cycle - 1) : 0;
  k.n = k.all ? k.s.faces.length : 0;
}
function drop(k) {
  k.gone = true;
  if (!k.s) return;
  if (k.row >= 0) free.push(k.row);
  k.row = -1;
  k.s = null;
  k.n = 0;
}
let close = [];
// which facets can the ship see right now? Those facing it, with no other rock in the way
function look(k, eye) {
  const S = w.s.p,
    c = sub(S, k.p),
    D = L3(c);
  if (D - k.r > RANGE) return false;
  if (D > NEAR) {
    shape(k);
    if (!k.n && clear(w, S, mad(k.p, c, (k.r + 0.3) / D))) {
      k.all = eye ? Math.max(1, cycle - 1) : cycle;
      if (eye) k.born = cycle - 1;
      k.n = k.s.faces.length;
    }
    return k.n > 0;
  }
  if (!dress(k)) {
    if (!k.n) {
      k.all = eye ? Math.max(1, cycle - 1) : cycle;
      k.n = k.s.faces.length;
      if (eye) k.born = cycle - 1;
    }
    return true;
  }
  if (eye && k.born === cycle && !k.n) k.born = cycle - 1;
  spin.copy(k.rot).invert();
  hold
    .set(c[0], c[1], c[2])
    .applyQuaternion(spin)
    .multiplyScalar(1 / k.R);
  const v = [hold.x, hold.y, hold.z],
    block = [];
  for (const o of close) {
    if (o === k) continue;
    const e = sub(o.p, S),
      al = -dot3(e, c) / D;
    if (al > 0 && al < D && L3(mad(e, c, al / D)) < o.r + k.r * 1.2) block.push([e, (o.r * 0.88) ** 2]);
  }
  let fresh = 0;
  const row = k.row * FMAX;
  k.s.faces.forEach((f, i) => {
    if (dot3(f.n, sub(v, f.o)) <= 0) return;
    if (block.length) {
      hold.set(f.o[0], f.o[1], f.o[2]).multiplyScalar(k.R).applyQuaternion(k.rot);
      const p = [hold.x - c[0], hold.y - c[1], hold.z - c[2]],
        L = L3(p),
        u = mul(p, 1 / L);
      for (const [e, r2] of block) {
        const al = dot3(e, u);
        if (al > 0 && al < L && dot3(e, e) - al * al < r2) return;
      }
    }
    if (!k.seen[i]) {
      k.seen[i] = 1;
      k.n++;
      fresh++;
      seenAt[row + i] = eye ? cycle - 1 : cycle;
    } else if (eye && seenAt[row + i] === cycle) {
      seenAt[row + i] = cycle - 1;
      fresh++;
    }
  });
  if (fresh) seenDirty = true;
  return fresh > 0;
}
const eyeP = new T.Vector3(),
  eyeD = new T.Vector3(),
  inv = new T.Matrix4();
let det = 1,
  fms = 13,
  fAt = 0,
  rate = false,
  rateAt = 0;
function flush() {
  const now = performance.now();
  if (fAt && now - fAt < 200) fms += (now - fAt - fms) * 0.05;
  fAt = now;
  if (fms > 16.5) det = Math.max(0.35, det * 0.994);
  else if (fms < 14.8) det = Math.min(1, det * 1.0015);
  const s = w.s.p;
  for (const h of shapes) {
    h.hull.start();
    for (const l of h.lod) l.start();
  }
  cam.getWorldPosition(eyeP);
  cam.getWorldDirection(eyeD);
  inv.copy(tank.matrixWorld).invert();
  eyeP.applyMatrix4(inv);
  eyeD.transformDirection(inv);
  RU.uEye.value.copy(eyeP);
  const e = [eyeP.x, eyeP.y, eyeP.z],
    f = [eyeD.x, eyeD.y, eyeD.z];
  for (const k of w.rocks) {
    if (!k.s || !k.n) continue;
    const p = sub(k.p, s),
      D = L3(p);
    if (D - k.r > RANGE || (D - k.r) * zoom > RAD || (det < 0.75 && D > RANGE * (0.35 + 0.8 * det))) continue;
    if (D > 250 && k.r < D * 0.0085) continue; // too small to make out
    const v = sub(p, e),
      m = L3(v);
    if (m > k.r * 2 && dot3(v, f) < m * 0.18 - k.r * 1.3) continue;
    if (D - k.r < EYE) {
      k.s.hull.add(k, p);
      k.s.lod[m - k.r < 26 * det ? 0 : m - k.r < 72 * det ? 1 : 2].add(k, p);
    } else k.s.lod[3].add(k, p);
    if (D + k.r > 108) k.s.lod[4].add(k, p);
  }
  for (const h of shapes) {
    h.hull.end();
    for (const l of h.lod) l.end();
  }
  RU.uFront.value = front;
  RU.uCycle.value = cycle;
  RU.uLit.value = w.over ? 0 : lightAt(clock);
  RU.uOld.value = w.over ? 0 : oldLight;
  if (seenDirty && clock - sentAt > 0.07) {
    seenDirty = false;
    sentAt = clock;
    seenTex.needsUpdate = true;
  }
}
const inRange = () =>
  w.rocks
    .map((k) => {
      const d = sub(k.p, w.s.p);
      return [k, ...d];
    })
    .filter((o) => len(o[1], o[2], o[3]) < RANGE + o[0].r);
// a front leaves the ship every two seconds. Rocks are worked out just before it reaches them, and it clicks as it lands
// how brightly your last pulse still lights the field: full for a moment, then fading
const lightAt = (t) => Math.exp(-Math.max(0, t - sentPulse - 2.5) / 4);
let fire = true,
  oldLight = 0,
  sentPulse = -99,
  pulses = [], // hunters' pulses on their way to you
  marks = []; // where the ones that have reached you came from
const tq = new T.Quaternion(),
  ta = new T.Vector3();
function tumble(h) {
  for (const k of close) {
    if (!k.rot) continue;
    if (k.w) {
      const z = 1 / (1 + Math.max(0, w.time - k.age - 20) * 0.02);
      ta.set(k.w[0] * z, k.w[1] * z, k.w[2] * z);
    } else {
      if (!k.ax) {
        const a = k.q[1],
          b = Math.cos(k.q[2]);
        k.ax = [Math.cos(a) * Math.sqrt(1 - b * b), b, Math.sin(a) * Math.sqrt(1 - b * b)].map(
          (v) => v * (0.006 + 0.02 * (k.q[3] / 6)) * Math.min(1, 4 / k.r),
        );
      }
      ta.set(k.ax[0], k.ax[1], k.ax[2]);
    }
    const a = ta.length() * h;
    if (a < 1e-6) continue;
    k.rot.premultiply(tq.setFromAxisAngle(ta.normalize(), a)).normalize();
  }
}
function watch() {
  close = [];
  for (const k of w.rocks) {
    if (k.row < 0 && Math.abs(k.p[0] - w.s.p[0]) > NEAR + 15) continue;
    const D = L3(sub(k.p, w.s.p));
    if (D < NEAR + 15) close.push(k);
    else if (k.row >= 0 && D > NEAR + 30) undress(k);
  }
  for (let i = 0; i < 3; i++) watch1();
  // the cameras make out dark shapes as far as a scan reaches, a few new rocks each frame
  let n = 0;
  for (const k of w.rocks) {
    if (k.n || clock < (k.peek ?? 0)) continue;
    if (L3(sub(k.p, w.s.p)) - k.r > RANGE) continue;
    k.peek = clock + 0.6 + Math.random() * 0.5;
    look(k, true);
    if (++n > 14) break;
  }
}
function watch1() {
  let best = null;
  for (const k of close) {
    const D = L3(sub(k.p, w.s.p)) - k.r;
    if (D > NEAR) continue;
    const t = k.eyed ?? -1;
    if (!best || t < best.t) best = { k, t };
  }
  if (best && clock - best.t > 0.15) {
    best.k.eyed = clock;
    look(best.k, true);
  }
}
function theirs() {
  RU.uFoe.value.w = -1; // set to (place, radius) of a pulse to draw its wave on the rocks
  pulses = pulses.filter((f) => {
    const q = sub(f.p, w.s.p),
      D = L3(q);
    if ((clock - f.t) * FAST < D) return true;
    if (!w.over) {
      marks.push({ u: mul(q, 1 / (D || 1)), t: clock });
      pulse({ p: f.p, R: D });
    }
    return false;
  });
  marks = marks.filter((m) => clock - m.t < 1.8);
}
function scan(dt) {
  theirs();
  watch();
  tumble(dt * 3.6);
  front += FAST * dt;
  oldLight *= Math.exp(-dt / 4);
  if (fire && !w.over) {
    fire = false;
    oldLight = lightAt(clock);
    sentPulse = clock;
    w.pulsed = w.time;
    front = 0;
    cycle++;
    ring();
  }
  w.lidar = w.time - (w.pulsed ?? -99) < 3;
  if (!w.blind) fixAt = w.time;
  for (const b of crew) if (b.e && !(w.foes || []).includes(b.e)) b.e = null;
  for (const e of w.foes || []) {
    const b = bodyOf(e),
      D = L3(sub(e.p, w.s.p));
    if (b.rung !== cycle && front > D) {
      b.rung = cycle;
      if (D < K.heard && w.time > 1 && front - D < 45) {
        b.echo = clock;
        if (au && !(w.out > 0)) {
          au.tinks = (au.tinks || 0) + 1;
          tone(2300, 0.05, 0.1, au.vol, 'sine', 1900);
          tone(3450, 0.09, 0.05, au.vol, 'sine');
        }
      }
    }
    if (D < RANGE) b.at = clock;
  }
  if (front < RANGE + 30)
    for (const k of w.rocks) {
      if (k.looked === cycle && k.rung === cycle) continue;
      const D = L3(sub(k.p, w.s.p)) - k.r;
      if (k.looked !== cycle && front + 24 > D) {
        k.looked = cycle;
        look(k);
      }
      if (k.looked === cycle && k.rung !== cycle && front > D) {
        k.rung = cycle;
        if (k.n && D < 85) click(k, D);
      }
    }
}
// ---------- actions
function say(a = '', b = '', hold = 0) {
  toast = hold ? clock + hold : 0;
  msg.userData.set(a ? [[a, 64, '#ff9a2e'], ...(b ? [[b, 38, '#b8691c']] : [])] : []);
  document.getElementById('say').textContent = [a, b].filter(Boolean).join('. ');
}
function event(x) {
  const t = w.t,
    e = w.foe;
  if (x === 'burst') {
    const P = w.clouds?.at(-1)?.p;
    if (!P) return;
    const D = L3(sub(P, w.s.p)),
      open = clear(w, P, w.s.p),
      n = 1 / (1 + (D / 55) ** 2);
    blast = { p: [...P], t: clock, white: open ? Math.min(0.72, 1.1 * n) : 0.08 * n };
    buzz(Math.min(1, 0.25 + n), 200 + 500 * n);
    if (au) {
      puff(5200, 0.16, 1.5 * n + 0.1, 'highpass', 0.5);
      puff(170, 2.6, 0.5 + 1.9 * n);
      puff(70, 6.5, 0.5 + 2 * n);
      setTimeout(() => au && puff(110, 3.5, 0.9 * n), 420);
      setTimeout(() => au && puff(85, 4, 0.7 * n), 1100);
      tone(58, 1.5, 0.2 + 0.5 * n, au.vol, 'sine', 24);
    }
    return;
  }
  if (x === 'shatter') {
    const D = w.broken ? L3(sub(w.broken.p, w.s.p)) : 99;
    if (au && D < 110) puff(700, 0.45, 0.9 * (1 - D / 120), 'bandpass', 0.7);
    return;
  }
  if (x === 'ding') {
    for (const h of w.hits || []) ding(h);
    w.hits = [];
    return;
  }
  if (x === 'foeping') {
    for (const e of w.foes || [])
      if (e.told1 !== e.pinged && w.time - e.pinged < 1) {
        e.told1 = e.pinged;
        if (e.R < K.heard) pulses.push({ p: [...e.p], t: clock });
      }
    return;
  }
  if (x === 'spotted') buzz(0.9, 220);
  // caught moving as its pulse went over you
  if (x === 'heard' && au) tone(210, 0.35, 0.35, au.vol, 'square', 95);
  if (x === 'paint') return;
  if (x === 'armed') {
    const q = w.armT || t;
    if (L3(sub(q.p, w.s.p)) < 150) countdown(q.armed / 3.6);
    return;
  }
  if (x === 'launch' && w.blind) return;
  if (x === 'lost') return;
  if (au) {
    if (x === 'bump') {
      // the hull rings: the harder the knock, the longer. Every hunter in range hears this too
      const L = w.clang?.loud ?? 0.3;
      puff(160, 0.35 + 0.5 * L, 1.6);
      tone(90, 0.18 + 0.5 * L, 0.5, au.vol, 'sine', 45);
      tone(208, 0.6 + 1.6 * L, 0.1 + 0.2 * L, au.vol, 'triangle', 196);
      tone(337, 0.4 + 1.1 * L, 0.05 + 0.12 * L, au.vol, 'triangle', 322);
    }
    if (x === 'hit') {
      puff(240, 1.6, 1.7);
      tone(70, 0.9, 0.55, au.vol, 'sine', 28);
    }
    if (x === 'launch') au.beepAt = 0;
    if (x === 'pass') {
      puff(700, 0.7, 1.1, 'bandpass', 0.8);
      tone(420, 0.55, 0.22, au.pan, 'triangle', 130);
    }
  }
  if (x === 'pass') {
    buzz(0.6, 140);
    return;
  }
  if (x === 'launch') buzz(0.3, 60);
  if (x === 'bump') {
    boom = { p: [...w.s.p], t: clock - 1.2, k: 0.35 };
    buzz(Math.min(1, 0.3 + w.impact * 0.1), 160);
  }
  if (x === 'hit' || x === 'wreck') {
    boom = { p: [...w.s.p], t: clock, k: 2 };
    thr = stop = 0;
    say();
    if (x === 'wreck' && au) puff(300, 1.4, 1.6);
    downAt = clock;
    buzz(1, 500);
    for (const h of hands) h.mode = null;
    mouse = null;
  }
}
const carry = () => {
  if (clock - (boom?.t ?? 0) < 0.7) return;
  revive(w);
  w.foe = w.spot = null;
  w.foes = [];
  w.foeAt = w.time + 50;
  pulses = [];
  marks = [];
  mark = null;
  fire = true;
  trailAt = -9;
  tt = [];
  thr = stop = 0;
  held = plan = goal = null;
  if (scheme) aimAt = [...nose];
  say();
};
function torpedo() {
  if (w.over || w.t.state === 'live') return;
  launch(w, nextD(w));
  event('launch');
}
function mode() {
  const n = Object.keys(MODES);
  mix = n[(n.indexOf(mix) + 1) % n.length];
  say(
    'Flight: ' + mix.toLowerCase(),
    {
      Real: 'You keep drifting until you burn the other way',
      Mixed: 'Thrust bends your drift towards your nose',
      Arcade: 'You go where you point, and slow down when you let go',
    }[mix],
    3,
  );
}
function dark() {
  if (w.over || clock - sentPulse < 2.5) return;
  fire = true;
  buzz(
    0.45,
    45,
    hands.find((h) => !h.right && h.src),
  );
}
const qi = new T.Quaternion(),
  vt = new T.Vector3();
// steer: a direction in the seat's frame becomes where the nose should point
function steer(d) {
  vt.copy(d).normalize().applyQuaternion(qi.copy(tank.quaternion).invert());
  aimAt = [vt.x, vt.y, vt.z];
}
// your resting hand is 'straight ahead'. From there the ship points exactly along the line drawn from your hand
const ease = new T.Quaternion(),
  soft = new T.Vector3(0, 0, -1),
  handDir = new T.Vector3(0, 0, -1);
function wrist(d, dt) {
  if (!neutral) {
    neutral = d.clone();
    ease.setFromUnitVectors(neutral, new T.Vector3(0, 0, -1));
  }
  vt.copy(d).applyQuaternion(ease);
  soft.lerp(vt, 1 - Math.exp(-dt * 18)).normalize();
  handDir.copy(soft);
  steer(soft);
}
// follow: the view swings round behind the way you are moving, and slowly levels itself
const FWD = new T.Vector3(0, -0.04, -1).normalize(),
  fv = new T.Vector3(),
  fq = new T.Quaternion(),
  fe = new T.Quaternion(),
  upv = new T.Vector3();
let swing = 0;
const heading = () => {
  const V = L3(w.s.v),
    m = Math.min(1, V / 3);
  const d = mad(mul(nose, 1 - m * 0.75), w.s.v, V > 0.01 ? (m * 0.75) / V : 0);
  fv.set(d[0], d[1], d[2]).normalize().applyQuaternion(tank.quaternion);
  return Math.round(fv.angleTo(FWD) * 57.3);
};
function follow(dt, held) {
  const moving = !held && !w.over && !(w.out > 0) && thr > 0.02;
  swing += ((moving ? 1 : 0) - swing) * (1 - Math.exp(-dt * (moving ? 2.2 : 7)));
  if (swing < 0.01) return;
  heading();
  const ang = fv.angleTo(FWD);
  if (ang > 1e-3) {
    fq.setFromUnitVectors(fv, FWD);
    const rate = Math.min(1.5, Math.max(0, ang - 0.02) * 2.1) * swing;
    fe.identity().slerp(fq, Math.min(1, (rate * dt) / ang));
    tank.quaternion.premultiply(fe);
  }
  upv.set(0, 1, 0).applyQuaternion(tank.quaternion);
  const flat = 1 - Math.abs(upv.z);
  if (flat > 0.1) {
    const roll = Math.atan2(upv.x, upv.y);
    fe.setFromAxisAngle(FWD, 0);
    fe.setFromAxisAngle(new T.Vector3(0, 0, 1), roll * Math.min(1, dt * 0.9 * flat * swing));
    tank.quaternion.premultiply(fe);
  }
  tank.quaternion.normalize();
}
function turn(q, z) {
  tank.quaternion.premultiply(q).normalize();
  zoom = Math.max(0.0035, Math.min(0.06, zoom * z));
}
// ---------- hands
const hands = [0, 1].map((i) => {
  const c = ren.xr.getController(i),
    g = ren.xr.getControllerGrip(i),
    h = ren.xr.getHand(i);
  scene.add(c, g, h);
  const o = {
    i,
    c,
    g,
    h,
    src: null,
    p: new T.Vector3(),
    q: new T.Quaternion(),
    tip: new T.Vector3(),
    dir: new T.Vector3(),
    from: new T.Vector3(),
    mode: null,
    held: 0,
    live: false,
    btn: [],
  };
  c.addEventListener('connected', (e) => {
    o.src = e.data;
    o.right = e.data.handedness !== 'left';
  });
  c.addEventListener('disconnected', () => {
    o.src = null;
    drop1(o);
  });
  for (const n of ['select', 'squeeze']) {
    c.addEventListener(n + 'start', () => {
      o.held++;
      grab(o, n);
    });
    c.addEventListener(n + 'end', () => {
      o.held = Math.max(0, o.held - 1);
      if (n === 'squeeze' || o.src?.hand) drop1(o);
      if (n === 'select') o.busy = false;
    });
  }
  return o;
});
const buzz = (a, ms, o) => {
  for (const h of o ? [o] : hands)
    try {
      h.src?.gamepad?.hapticActuators?.[0]?.pulse(a, ms);
    } catch {}
};
function track() {
  let any = false;
  for (const o of hands) {
    o.live = false;
    if (!o.src) continue;
    const j = o.src.hand && o.h.joints,
      a = j?.['index-finger-tip'],
      b = j?.['thumb-tip'];
    if (a && b && a.visible) {
      o.p.copy(a.position).add(b.position).multiplyScalar(0.5);
      o.tip.copy(a.position);
      o.q.copy(o.c.quaternion);
      o.live = true;
    } else if (!o.src.hand && o.g.visible) {
      o.p.copy(o.g.position);
      o.q.copy(o.g.quaternion);
      o.live = true;
    }
    o.from.copy(o.c.position);
    o.dir.set(0, 0, -1).applyQuaternion(o.c.quaternion);
    if (!o.src.hand) o.tip.copy(o.p).addScaledVector(o.dir, 0.06);
    // into the seat's frame
    for (const v of [o.p, o.tip, o.from]) pit.worldToLocal(v);
    o.dir.applyQuaternion(qi.copy(pit.quaternion).invert());
    o.q.premultiply(qi);
    any ||= o.live;
    const b2 = o.src.gamepad?.buttons || [],
      hit = (n) => {
        const d = !!b2[n]?.pressed,
          r = d && !o.btn[n];
        o.btn[n] = d;
        return r;
      };
    if (!o.src.hand) {
      if (hit(4)) o.right ? nextScheme() : dark();
      if (hit(5) && !o.right) {
        rate = !rate;
        say();
      }
      if (hit(3)) recentre();
    }
    o.squeeze = o.src.hand ? 0 : b2[1]?.value || 0;
    o.trig = o.src.hand ? (o.held && o.mode !== 'view' ? 0.84 : 0) : b2[0]?.value || 0;
  }
  return any;
}
// grips hold the display, triggers fly. With bare hands, one pinch flies and two pinches hold the display
function grab(o, n) {
  track();
  if (w.over) {
    o.busy = true;
    carry();
    return;
  }
  if (!o.live) return;
  if (n === 'select' && !o.src.hand) return;
  if (o.src.hand) {
    const q = hands[1 - o.i];
    if (q.held && q.src?.hand) {
      o.mode = q.mode = 'view';
      pair = null;
    }
    return;
  }
  o.mode = 'view';
  pair = null;
  buzz(0.3, 25, o);
}
function drop1(o) {
  o.mode = null;
  pair = null;
}
// ---------- ways to fly. A on the right controller goes to the next one
const SCHEMES = [
  ['Classic', 'Point to aim, trigger burns'],
  ['Point and burn', 'Squeeze, then turn your wrist to steer'],
  ['Draw the burn', 'Half squeeze and pull to plan. Full squeeze burns'],
  ['Go there', 'Squeeze and pull to place it. Let go to send'],
  ['Thumbsticks', 'Left stick turns, trigger burns'],
];
let scheme = 3, // this repo is about Go there. A still cycles through the others
  held = null, // the squeeze in progress: where the hand was, and what it is doing
  plan = null, // Draw the burn: { dir, thr, len, on }
  goal = null; // Go there: { p, fast, set }
try {
  scheme = +(localStorage.getItem('tactical-scheme') ?? 3) % SCHEMES.length;
} catch {}
function setScheme(i) {
  scheme = i;
  held = plan = goal = neutral = null;
  aimAt = [...nose];
  try {
    localStorage.setItem('tactical-scheme', i);
  } catch {}
}
function nextScheme() {
  setScheme((scheme + 1) % SCHEMES.length);
  say(...SCHEMES[scheme]);
  toast = clock + 4;
  buzz(0.5, 60);
}
// a direction or offset in the seat's frame, as the ship's world sees it
const toSpace = (v) => vt.copy(v).applyQuaternion(qi.copy(tank.quaternion).invert()).toArray();
function pointAndBurn(o) {
  // every squeeze starts from where the ship points now, so a still hand flies straight
  held ??= { from: o.dir.clone(), base: [...nose] };
  const q = new T.Quaternion().setFromUnitVectors(held.from, o.dir),
    a = 2 * Math.acos(Math.min(1, Math.abs(q.w))),
    x = new T.Vector3(q.x, q.y, q.z);
  const d = new T.Vector3(...held.base).applyQuaternion(tank.quaternion);
  if (a > 0.01) d.applyAxisAngle(x.normalize(), Math.min(3, Math.max(0, a - 0.03) * 1.9));
  steer(d);
  thr = Math.max(0, (o.trig - 0.06) / 0.94);
}
function drawTheBurn(o) {
  held ??= { from: o.p.clone() };
  const d = o.p.clone().sub(held.from),
    len = d.length(),
    on = len > 0.025 && (o.src.hand || o.trig > (plan?.on ? 0.6 : 0.82));
  if (on !== !!plan?.on) buzz(on ? 0.7 : 0.25, 40, o);
  plan = {
    dir: len > 0.025 ? unit3(toSpace(d)) : (plan?.dir ?? [...nose]),
    thr: Math.min(1, Math.max(0, (len - 0.025) / 0.2)),
    len,
    on,
  };
  aimAt = plan.dir;
  if (on) thr = Math.max(0.08, plan.thr);
}
function goThere(o) {
  held ??= { from: o.p.clone(), peak: 0 };
  held.peak = Math.max(held.peak, o.src.hand ? 0 : o.trig);
  const d = o.p.clone().sub(held.from),
    len = d.length();
  // a small pull is a short hop, and it grows quickly from there
  held.p = len > 0.02 ? mad(w.s.p, toSpace(d), 320 * (1 + 6 * len)) : null;
  const fast = held.peak > 0.9;
  if (fast && !held.fast) buzz(0.6, 50, o);
  held.fast = fast;
}
function letGo() {
  if (scheme === 3 && held) {
    goal = held.p ? { p: held.p, fast: held.fast } : null; // a squeeze without a pull calls it off
    if (goal) buzz(0.4, 40);
  }
  held = plan = null;
}
function controls(dt) {
  thr = stop = 0;
  const R = hands.find((h) => h.right && h.live),
    squeezed = R && !viewing() && !R.busy && !R.mode && !w.over && R.trig > 0.08;
  if (scheme && !squeezed) letGo();
  if (viewing()) return;
  for (const o of hands) {
    if (!o.live) continue;
    if (o.right) {
      if (!scheme) {
        if (!o.mode && (neutral || o.trig > 0.03)) wrist(o.dir, dt);
        if (!o.busy && !o.mode) thr = Math.max(0, (o.trig - 0.06) / 0.94);
      } else if (scheme === 4) {
        if (squeezed) thr = Math.max(0, (o.trig - 0.06) / 0.94);
      } else if (squeezed) [pointAndBurn, drawTheBurn, goThere][scheme - 1](o);
      else if (scheme < 3) aimAt = [...nose];
      const ax = o.src.gamepad?.axes || [],
        x = ax[2] || 0,
        y = ax[3] || 0;
      if (Math.hypot(x, y) > 0.15) {
        looking = clock;
        turn(new T.Quaternion().setFromEuler(new T.Euler(-y * dt * 1.6, x * dt * 2, 0)), 1);
      }
    } else {
      if (!o.busy && !o.mode) stop = o.trig;
      const ax = o.src.gamepad?.axes || [],
        x = ax[2] || 0,
        y = ax[3] || 0,
        m = Math.hypot(x, y);
      if (scheme === 4 && m > 0.15) {
        // stick up is nose up, as you see it
        const e = new T.Vector3(...aimAt).applyQuaternion(tank.quaternion);
        e.applyAxisAngle(new T.Vector3(0, 1, 0), -x * m * dt * 1.9);
        const side = new T.Vector3().crossVectors(e, new T.Vector3(0, 1, 0));
        if (side.lengthSq() > 0.02 || y * e.y > 0) e.applyAxisAngle(side.normalize(), -y * m * dt * 1.6);
        steer(e);
      }
    }
  }
  if (thr < 0.04) thr = 0;
  if (stop < 0.04) stop = 0;
  if (goal && stop) goal = null; // your brake always wins
}
let pair = null,
  looking = -9;
const viewing = () => hands[0].mode === 'view' && hands[1].mode === 'view';
// both hands hold the display like a ball: their line turns it, their spread zooms it, and moving both together rolls it any way you push
function twoHands() {
  if (!viewing()) {
    pair = null;
    return;
  }
  const a = hands[0],
    b = hands[1],
    d = b.p.clone().sub(a.p),
    m = a.p.clone().add(b.p).multiplyScalar(0.5).sub(SHIP),
    now = { d, m, qa: a.q.clone(), qb: b.q.clone() };
  if (pair && d.length() > 0.04 && pair.d.length() > 0.04) {
    const u0 = pair.d.clone().normalize(),
      u = d.clone().normalize(),
      sw = new T.Quaternion().setFromUnitVectors(u0, u);
    const tw = (q0, q1) => {
        const r = q1.clone().multiply(q0.clone().invert());
        if (r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w);
        return 2 * Math.atan2(r.x * u.x + r.y * u.y + r.z * u.z, r.w);
      },
      wrist = (tw(pair.qa, a.q) + tw(pair.qb, b.q)) / 2;
    const mv = m.clone().sub(pair.m),
      roll = new T.Vector3(-mv.y, mv.x, 0).multiplyScalar(1 / 0.3),
      rl = roll.length(),
      q = new T.Quaternion().setFromAxisAngle(u, a.src?.hand ? 0 : wrist * 0.8).multiply(sw);
    if (rl > 1e-6) q.premultiply(new T.Quaternion().setFromAxisAngle(roll.multiplyScalar(1 / rl), rl));
    turn(q, d.length() / pair.d.length());
  }
  pair = now;
}
function recentre() {
  const p = new T.Vector3(),
    d = new T.Vector3();
  cam.getWorldPosition(p);
  cam.getWorldDirection(d);
  neutral = null;
  pit.position.copy(p);
  pit.rotation.set(0, Math.atan2(-d.x, -d.z), 0);
  pit.updateMatrixWorld(true);
}
// ---------- drawing
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit3 = (a) => mul(a, 1 / (L3(a) || 1));
const rim = fib(900);
function forecast(T1, dt) {
  const A = [[0, 0, 0]];
  let p = [0, 0, 0],
    v = [...w.s.v],
    n = [...nose];
  const acc = L3(w.s.a);
  for (let u = 0; u < T1; u += dt) {
    v = fly(v, n, acc > 0.001 ? Math.max(thr, 0.05) : 0, mix, dt);
    v = mad(v, n, acc * dt);
    if (stop) {
      const V = L3(v);
      v = V > 0 ? mul(v, Math.max(0, 1 - (K.safe * stop * dt) / V)) : v;
    }
    p = mad(p, v, dt);
    A.push(p);
  }
  return A;
}
// how far a burn will be heard, all round: widest behind the exhaust, tightest ahead
function hush(dir, t, eye) {
  const far = carries(burn(t) / K.sa),
    s = cross3(dir, eye);
  if (L3(s) < 0.05) return;
  const b = unit3(s); // the outline you see from where you sit
  let was = null;
  for (let i = 0; i <= 80; i++) {
    const g = (i / 80) * TAU,
      u = mad(mul(dir, Math.cos(g)), b, Math.sin(g)),
      p = mul(u, Math.min(440, far * aspect({ nose: dir }, u)));
    if (was && i % 2) ink.add(was, p, WARN, 0.55, 1.2);
    was = p;
  }
}
// where a burn would take you: the burn itself, then the drift after it
function preview(dir, t) {
  const o = {
      p: [0, 0, 0],
      v: [...w.s.v],
      a: [...w.s.a],
      nose: [...nose],
      up: [...(w.s.up ?? [0, 1, 0])],
      om: [...(w.s.om ?? [0, 0, 0])],
    },
    h = 0.12;
  let was = o.p;
  for (let i = 0; i * h < 24; i++) {
    const on = i * h < 5.4;
    helm(o, h, on ? dir : null, on ? t : 0, 0, mix);
    o.p = mad(o.p, o.v, h);
    if (i % 3 !== 2) continue;
    const at = mad(w.s.p, o.p, 1),
      hit = close.some((k) => L3(sub(at, k.p)) < k.r * 1.04 + 0.4);
    if (on || i % 6 === 5) ink.add(was, o.p, hit ? RED : on ? INK : PALE, on ? 1 : 0.8, on ? 2 : 1.3);
    was = o.p;
    if (hit) {
      circle(o.p, 2.5, RED);
      return;
    }
  }
}
function circle(c, r, col, al = 1, A = [1, 0, 0], B = [0, 0, 1]) {
  for (let i = 0; i < 24; i++) {
    const g = (i / 24) * TAU,
      g2 = ((i + 1) / 24) * TAU;
    ink.add(
      mad(mad(c, A, Math.cos(g) * r), B, Math.sin(g) * r),
      mad(mad(c, A, Math.cos(g2) * r), B, Math.sin(g2) * r),
      col,
      al,
      1.6,
    );
  }
}
// a place to go: its height over your own level is drawn, because depth alone is hard to judge
function marker(P, fast, al, eye) {
  const p = sub(P, w.s.p),
    f = [p[0], 0, p[2]],
    c = fast ? WARN : INK,
    n = 14,
    X = unit3(cross3(Math.abs(eye[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], eye)),
    Y = cross3(eye, X);
  circle(p, 0.028 / zoom, c, al, X, Y);
  circle(p, 0.008 / zoom, c, al, X, Y);
  circle(f, 0.01 / zoom, DIM, al);
  ink.add(f, p, DIM, al, 1.2);
  for (let i = 0; i < n; i++) ink.add(mul(p, i / n), mul(p, (i + 0.5) / n), c, al, 1.5);
}
function chevrons(d, r, st, n, c, eye) {
  const e = mul(d, 1 / L3(d));
  let s = [e[1] * eye[2] - e[2] * eye[1], e[2] * eye[0] - e[0] * eye[2], e[0] * eye[1] - e[1] * eye[0]];
  const l = L3(s);
  if (l < 0.02) return;
  s = mul(s, 1 / l);
  const k = 1 / zoom;
  for (let i = 0; i < n; i++) {
    const t = mul(e, (r + st * i) * k),
      b = mad(t, e, -0.011 * k);
    ink.add(mad(b, s, 0.009 * k), t, c, 1, 1.6);
    ink.add(t, mad(b, s, -0.009 * k), c, 1, 1.6);
  }
}
// puffs from the small thrusters at each end of a hull, on whichever faces are pushing just now
function jets(o, at, [L, W, H], slide, c, al) {
  const n = o.nose,
    A = unit3(cross3(n, o.up ?? [0, 1, 0])),
    B = cross3(n, A);
  for (const e of [1, -1]) {
    const f = cross3(o.al ?? [0, 0, 0], mul(n, e)),
      x = slide ? mad(f, slide, 1) : f;
    for (const [d, half] of [
      [A, W / 2],
      [B, H / 2],
    ]) {
      const k = dot3(x, d);
      if (Math.abs(k) < 0.12) continue;
      const out = k > 0 ? -1 : 1,
        m = Math.min(1, Math.abs(k)) * (0.8 + 0.4 * Math.random()),
        p = mad(mad(at, n, e * L * 0.42), d, out * half);
      for (const g of [-0.12, 0, 0.12])
        ink.add(
          mad(p, n, g * W),
          mad(mad(p, d, out * (0.25 + 0.75 * m) * L * 0.34), n, g * 3.5 * W * m),
          c,
          al * (0.35 + 0.65 * m) * (g ? 0.55 : 1),
          g ? 1.4 : 2.2,
        );
    }
  }
}
function draw() {
  const { s, t } = w,
    live = t.state === 'live' && !w.over,
    k = 1 / zoom,
    rel = (p) => sub(p, s.p);
  ink.start();
  streak.start();
  hud.start();
  dust.start();
  used = 0;
  const v = L3(s.v),
    acc = L3(s.a),
    burning = acc > 0.0001,
    R = RING * k;
  tank.scale.setScalar(zoom);
  pit.updateMatrixWorld(true);
  tank.getWorldPosition(centre);
  cam.getWorldPosition(vt);
  tank.worldToLocal(vt);
  const eye = mul([vt.x, vt.y, vt.z], 1 / (vt.length() || 1));
  const path = (A, c, a, wd) => {
    for (let i = 1; i < A.length; i++) ink.add(A[i - 1], A[i], c, a, wd);
  };
  // dust to feel movement against
  const G0 = 19;
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++)
      for (let l = -4; l <= 4; l++) {
        const q = [
          (Math.round(s.p[0] / G0) + i) * G0 - s.p[0],
          (Math.round(s.p[1] / G0) + j) * G0 - s.p[1],
          (Math.round(s.p[2] / G0) + l) * G0 - s.p[2],
        ];
        if (v > 0.4) streak.add(q, mad(q, s.v, 0.35), DIM, Math.min(0.75, 0.3 + v * 0.06), 0.8);
        else dust.add(q, [0.5, 0.52, 0.56], 0.5, 0.8);
      }
  for (const q of w.ts || []) {
    const tr = q.tr || [],
      n = tr.length;
    for (let i = 1; i < n; i++) {
      const f = i / n;
      ink.add(rel(tr[i - 1]), rel(tr[i]), [0.55 + 0.45 * f, 0.18 + 0.68 * f * f, 0.17 + 0.58 * f * f], 0.9, 1.2);
    }
  }
  if (!w.over) {
    const A = forecast(14, 0.35);
    if (burning) path(A, INK, 1, 1.6);
    else if (v > 0.05) for (let i = 1; i < A.length; i += 2) ink.add(A[i - 1], A[i], PALE, 0.9, 1.3);
    for (let i = 0; i < 16; i++) {
      const a = (RING * 0.2 + i * 0.016) * k,
        f = 1 - i / 16;
      ink.add(mul(nose, a), mul(nose, a + 0.006 * k), burning ? WARN : PALE, 0.75 * f, 1);
    }
  }
  if (!w.over && plan && plan.len > 0.025) {
    const L = plan.len / zoom;
    ink.add([0, 0, 0], mul(plan.dir, L), plan.on ? WARN : INK, 1, 3);
    chevrons(plan.dir, plan.len, 0.012, plan.on ? 3 : 1, plan.on ? WARN : INK, eye);
    if (!plan.on) preview(plan.dir, Math.max(0.08, plan.thr));
    hush(plan.dir, Math.max(0.08, plan.thr), eye);
  }
  if (!w.over && scheme === 3) {
    if (held?.p) {
      marker(held.p, held.fast, 1, eye);
      hush(unit3(sub(held.p, w.s.p)), held.fast ? 0.8 : 0.28, eye);
    } else if (goal) marker(goal.p, goal.fast, 0.7, eye);
  }
  // heat
  for (const h of heats) h.visible = false;
  heatL.intensity = 0;
  mark = null;
  const air = w.over
    ? []
    : (w.ts?.length ? w.ts : live ? [t] : [])
        .slice()
        .sort((a, b) => (b === w.t) - (a === w.t))
        .slice(0, heats.length);
  air.forEach((q, i) => {
    const bl = q === w.t ? w.blind : q.c?.blind;
    if (!bl) q.mark = [...q.p];
    if (bl) return;
    const r = rel(q.p),
      D = L3(r) || 1,
      u = mul(r, 1 / D),
      m = Math.min(RAD * 0.9, D * zoom),
      h = heats[i];
    h.visible = true;
    h.position.copy(V(u)).multiplyScalar(m).applyQuaternion(tank.quaternion).add(SHIP);
    const b = L3(q.a) > 0 ? 1 : 0.45,
      fl = 1 + 1.6 * Math.max(0, 1 - (w.time - q.at) / 5),
      z = Math.min(0.5, 0.09 + 2.4 / (D * KM + 9)) * fl * (0.5 + m * 0.75);
    h.scale.set(z, z, 1);
    h.material.opacity = b;
    if (!i) {
      heatL.position.copy(h.position);
      heatL.intensity = 0.35 * b * fl;
    }
  });
  // the hunters, drawn where they really are, at their real size
  const awake = !(w.out > 0) && !w.over;
  RU.uBeam.value.w = 0;
  for (const b of crew) {
    const e = b.e,
      { hull, flare } = b;
    hull.m.visible = flare.visible = false;
    if (!e) {
      b.lamp.hide();
      continue;
    }
    b.lamp.draw(e, 1 / 72, e === w.foe);
    if (!awake) continue;
    const o = rel(e.p),
      D = L3(o),
      n = e.nose,
      al = Math.min(1, Math.max(0, 1 - (clock - b.at) / 1.5)),
      L = D < front ? RU.uLit.value : RU.uOld.value,
      dim = 0.24 - 0.07 * Math.min(1, Math.max(0, (D - 15) / 235));
    b.lit = L > 0.03 ? L : 0;
    if (al > 0) {
      const A = unit3(cross3(n, e.up ?? [0, 1, 0])),
        B = cross3(n, A),
        U = hull.U,
        d = unit3(o),
        since = clock - b.echo;
      hull.m.visible = true;
      // prettier-ignore
      hull.m.matrix.set(n[0], A[0], B[0], o[0], n[1], A[1], B[1], o[1], n[2], A[2], B[2], o[2], 0, 0, 0, 1);
      hull.m.matrixWorldNeedsUpdate = true;
      if (D < 360) jets(e, o, FOESIZE, e.slide, [1, 0.86, 0.68], 0.9);
      U.uA.value = al * (1 - Math.min(1, Math.max(0, (D - 410) / 60)));
      U.uL.value = dim + (1.5 - dim) * L;
      U.uS.value = since;
      U.uD.value.set(dot3(d, n), dot3(d, A), dot3(d, B));
      hull.l.visible = b.lit > 0;
      hull.l.material.opacity = 0.75 * Math.min(1, 1.75 - since / 4) * al * b.lit;
      hull.l.material.color.setRGB(0.9, 0.8, 0.66);
    }
    // its engine is seen as heat
    const facing = aspect(e, mul(o, -1 / (D || 1)));
    if (e.open && e.R < seenFrom(e.sig) * facing) {
      const heat = Math.min(1, e.sig * 1.5) * Math.min(1.3, facing),
        dd = Math.min(RAD * 0.9, D * zoom),
        back = mad(o, n, -0.5 * FOESIZE[0]),
        f = (0.05 + 1.2 / (D * KM + 9)) * (0.35 + 1.5 * heat) * (0.5 + dd * 0.75) * (0.95 + 0.1 * Math.random());
      flare.visible = true;
      flare.position
        .copy(V(unit3(back)))
        .multiplyScalar(Math.min(dd, L3(back) * zoom))
        .applyQuaternion(tank.quaternion)
        .add(SHIP);
      flare.scale.set(f, f, 1);
      flare.material.opacity = Math.min(1, 0.3 + 0.8 * heat);
    }
  }
  // proximity sphere
  if (awake) {
    // where its pulse came from: arcs spreading from that spot on the sphere as it hits you
    for (const { u, t } of marks) {
      const pa = (clock - t) / 1.8,
        a = unit3(cross3(u, Math.abs(u[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0])),
        b = cross3(a, u);
      for (let i = 0; i < 4; i++) {
        const th = 0.05 + 0.5 * (1 - (1 - pa) ** 2) - i * 0.11;
        if (th < 0.04) continue;
        const f = (1 - pa) * (1 - i * 0.2),
          P = (g) => mul(mad(mad(mul(u, Math.cos(th)), a, Math.cos(g) * Math.sin(th)), b, Math.sin(g) * Math.sin(th)), R);
        for (let j = 0; j < 40; j++) ink.add(P((j / 40) * TAU), P(((j + 1) / 40) * TAU), INK, f, i ? 1.2 : 2);
      }
      ink.add(mul(u, R * 0.82), mul(u, R * 1.08), WARN, 1 - pa, 2);
    }
    const face = (u) => {
      let a = cross3(u, eye);
      const l = L3(a);
      a = l > 0.05 ? mul(a, 1 / l) : unit3([eye[2], 0, -eye[0]]);
      return [a, cross3(a, u), 0.55 + 0.45 * Math.max(0, Math.min(1, dot3(u, eye) * 2 + 1))];
    };
    for (const q of air) {
      if (!q.mark) continue;
      const ar = q.armed !== undefined,
        u = unit3(rel(q.mark)),
        old = (q === w.t ? w.blind : q.c?.blind) && !ar,
        [a, b, d] = face(u),
        al = (ar ? ((clock * 16) % 1 < 0.5 ? 1 : 0.15) : old ? 0.6 + 0.3 * Math.sin(clock * 7) : 1) * d,
        z = ar ? 0.14 + 0.16 * (q.armed / 3.6) : 0.14,
        on = (x, y) => mul(unit3(mad(mad(u, a, x), b, y)), R),
        c = [on(z, 0), on(0, z), on(-z, 0), on(0, -z)];
      // no laser on you, no guidance: it drops from a red alert to a faint mark
      if (q.dumb && !ar) {
        for (let i = 0; i < 4; i++) ink.add(c[i], c[(i + 1) % 4], DIM, 0.45 * d, 1.4);
        continue;
      }
      ink.add(mul(u, R * 0.8), mul(u, R), RED, al, old ? 1.6 : 2.6);
      for (let i = 0; i < 4; i++) ink.add(c[i], c[(i + 1) % 4], RED, al, 4);
      if (!old) dust.add(mul(u, R), RED, al, 6);
    }
  }
  if (!w.over && !(w.out > 0) && scheme !== 2 && scheme !== 3) {
    const c = mul(aimAt, 0.62 * k),
      e2 = [aimAt[1] * eye[2] - aimAt[2] * eye[1], aimAt[2] * eye[0] - aimAt[0] * eye[2], aimAt[0] * eye[1] - aimAt[1] * eye[0]],
      l2 = L3(e2),
      A2 =
        l2 > 0.05
          ? mul(e2, 1 / l2)
          : Math.abs(aimAt[1]) < 0.9
            ? mul([aimAt[2], 0, -aimAt[0]], 1 / Math.hypot(aimAt[2], aimAt[0]))
            : [1, 0, 0],
      B2 = [A2[1] * aimAt[2] - A2[2] * aimAt[1], A2[2] * aimAt[0] - A2[0] * aimAt[2], A2[0] * aimAt[1] - A2[1] * aimAt[0]],
      o = danger ? WARN : INK;
    for (let i = 0; i < 24; i++) {
      if (i % 6 === 5) continue;
      const g = ((i + 0.5) / 24) * TAU,
        g2 = ((i + 1.5) / 24) * TAU,
        r0 = 0.026 * k;
      ink.add(
        mad(mad(c, A2, Math.cos(g) * r0), B2, Math.sin(g) * r0),
        mad(mad(c, A2, Math.cos(g2) * r0), B2, Math.sin(g2) * r0),
        o,
        0.95,
        1.6,
      );
    }
  }
  // ship
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let A = cr(nose, s.up ?? [0, 1, 0]);
  if (L3(A) < 0.1) A = cr(nose, Math.abs(nose[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  A = mul(A, 1 / L3(A));
  const B = cr(nose, A),
    sa = w.over ? 0.35 : 1,
    hl = w.hull ?? 1,
    SHIPC = [1, 0.8, 0.46], // a shade brighter than the rocks, so you can always find yourself
    HC =
      hl > 0.85
        ? SHIPC
        : hl > 0.45
          ? INK.map((v, i) => v + ((SHIPC[i] - v) * (hl - 0.45)) / 0.4)
          : RED.map((v, i) => v + ((INK[i] - v) * hl) / 0.45),
    fk = hl < 0.5 && Math.random() < 0.25 * (1 - hl) ? 0.35 : 1;
  // prettier-ignore
  me.m.matrix.set(nose[0], A[0], B[0], 0, nose[1], A[1], B[1], 0, nose[2], A[2], B[2], 0, 0, 0, 0, 1);
  me.m.matrixWorldNeedsUpdate = true;
  me.U.uT.value.set(...HC).multiplyScalar(sa * fk);
  me.l.material.color.setRGB(...HC).multiplyScalar(sa * fk);
  {
    const n = w.over ? 0 : Math.min(1, (acc / K.sa) * 1.15) ** 0.6;
    glowing += (n - glowing) * (n > glowing ? 0.3 : 0.07);
    bloom.visible = glowing > 0.02;
    if (bloom.visible) {
      const size = (0.012 + 0.07 * glowing) * Math.max(0.5, zoom / 0.0155) * (0.95 + 0.1 * Math.random());
      bloom.position
        .copy(V(mul(nose, -0.5 * MYSIZE[0])))
        .multiplyScalar(zoom)
        .applyQuaternion(tank.quaternion)
        .add(SHIP);
      bloom.scale.set(size, size, 1);
      bloom.material.opacity = Math.min(1, 0.25 + glowing);
    }
  }
  if (!w.over) jets({ ...s, nose }, [0, 0, 0], MYSIZE, null, PALE, 0.8);
  // braking: two short jets off the front corners
  if (!w.over && stop)
    for (const m of [0.5, -0.5]) {
      const c = mad(mul(nose, MYSIZE[0] / 2), A, m * MYSIZE[1]);
      ink.add(c, mad(mad(c, nose, (0.2 + 0.9 * stop) * MYSIZE[0]), A, m * 0.5), PALE, 0.8, 1.4);
    }
  if (boom) {
    const u = clock - boom.t,
      d = Math.min(u * 0.12, 0.07 + u * 0.03) * boom.k * k,
      f = 1 - u / 3.5;
    if (f <= 0) boom = null;
    else {
      const o = rel(boom.p);
      for (let i = 0; i < 380; i++)
        dust.add(mad(o, rim[(i * 7) % 900], d * (0.5 + 0.5 * (((i * 37) % 100) / 100))), [1, 0.5, 0.37], f, 1.6);
    }
  }
  // dust clouds: a loose ball of grains you can fly into and hide behind
  let fog = 0;
  for (const m of puffs) m.visible = false;
  for (const c of w.clouds || []) {
    const h = haze(w, c);
    if (h < 0.5) continue;
    const a = w.time - c.at,
      o = rel(c.p),
      al = Math.min(1, a / 2) * Math.min(1, (DUST.life * 0.8 - a) / 30),
      hot = Math.max(0, 1 - a / DUST.flash),
      s = c.p[0] % 7;
    if (L3(o) * zoom > RAD) continue;
    for (let i = 0; i < 6 && fog < puffs.length; i++) {
      const g = rim[(i * 149 + 37) % 900],
        m = puffs[fog++],
        q = i ? h * 0.5 : 0;
      m.visible = true;
      m.position
        .set(o[0] + g[0] * q, o[1] + g[1] * q, o[2] + g[2] * q)
        .multiplyScalar(zoom)
        .applyQuaternion(tank.quaternion)
        .add(SHIP);
      const z = h * zoom * (i ? 1.9 : 2.5);
      m.scale.set(z, z, 1);
      m.material.opacity = al * (0.2 + 0.2 * hot);
      m.material.color.setRGB(0.6 + 0.4 * hot, 0.5 + 0.46 * hot, 0.44 + 0.48 * hot);
    }
  }
  nuke[0].visible = nuke[1].visible = white.visible = false;
  RU.uNuke.value.w = 0;
  if (blast) {
    const u = clock - blast.t;
    if (u > 7) blast = null;
    else {
      const o = rel(blast.p),
        at = V(o).multiplyScalar(zoom).applyQuaternion(tank.quaternion).add(SHIP),
        grow = 1 - Math.exp(-u * 14),
        glow = Math.exp(-Math.max(0, u - 0.12) / 1.7),
        snap = Math.exp(-u / 0.32);
      for (const [m, size, op] of [
        [nuke[0], 118 * (1 + 0.04 * u), glow],
        [nuke[1], 190, snap * 0.9],
      ]) {
        if (op < 0.004) continue;
        m.visible = true;
        m.position.copy(at);
        const z = size * zoom * (0.25 + 0.75 * grow);
        m.scale.set(z, z, 1);
        m.material.opacity = op;
        m.material.color.setRGB(1, 1 - 0.1 * (1 - glow), 1 - 0.22 * (1 - glow));
      }
      RU.uNuke.value.set(0, 0, 0, 0);
      ta.copy(at);
      pit.localToWorld(ta);
      RU.uNuke.value.set(ta.x, ta.y, ta.z, 2.6 * (0.35 * glow + 0.65 * Math.exp(-u / 0.5)));
      const r0 = Math.min(BLAST * 1.15, 122 * u),
        f = Math.max(0, 1 - u / 1.15) ** 1.3;
      if (f > 0)
        for (let i = 0; i < 900; i++) {
          const q = r0 * (i % 4 ? 1 - (0.05 * (i % 7)) / 7 : 0.55 + 0.4 * (((i * 37) % 100) / 100));
          dust.add(mad(o, rim[i], q), i % 4 ? [0.92, 0.95, 1] : [1, 0.93, 0.82], f * (i % 4 ? 0.75 : 0.95), i % 6 ? 1.8 : 3);
        }
      const wo = blast.white * Math.exp(-Math.max(0, u - 0.05) / 0.22);
      if (wo > 0.01 && !w.over) {
        white.visible = true;
        white.material.opacity = wo;
      }
    }
  }
  shards.start();
  for (const g of w.shrap || []) {
    const a = w.time - g.at,
      f = Math.min(1, (g.life - a) / 3),
      hot = g.hot ? Math.max(0, 1 - a / 7) : 0,
      V1 = L3(g.v);
    if (f <= 0) continue;
    const p = rel(g.p);
    shards.add(
      p,
      mad(p, g.v, -Math.min(0.16, 2.4 / V1)),
      [0.72 + 0.28 * hot, 0.62 + 0.3 * hot, 0.5 + 0.35 * hot],
      f * (0.45 + 0.55 * hot),
      1.1 + hot,
    );
  }
  shards.end();
  for (; used < pool.length; used++) pool[used].visible = false;
  // hands
  ink.end();
  streak.end();
  hud.end();
  dust.end();
  flush();
  const O = w.over ? 0 : w.out,
    S = w.over ? 0 : w.strain,
    q = O > 0 ? 1 : Math.max(0, (S - 0.12) / 0.88);
  lids.material.uniforms.k.value = O > 0 ? Math.min(1, 0.6 + O / 4) : Math.min(0.995, q * 2.6);
  lids.material.uniforms.r.value = O > 0 ? Math.max(0.02, 0.35 * (1 - O / K.out)) : 1.75 * (1 - q) ** 1.7 + 0.17;
  lids.visible = q > 0;
}
// ---------- sound, all made here
let au = null;
function sound() {
  if (au) {
    au.c.resume();
    return;
  }
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  const c = new C(),
    out = c.createDynamicsCompressor(),
    ear = c.createBiquadFilter(),
    vol = c.createGain();
  vol.gain.value = 0.8;
  ear.type = 'lowpass';
  ear.frequency.value = 18000;
  vol.connect(ear).connect(out).connect(c.destination);
  const n = c.sampleRate * 3,
    buf = c.createBuffer(1, n, c.sampleRate),
    d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < n; i++) {
    b = (b + 0.04 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = b * 5;
  }
  for (let i = 0; i < 4000; i++) {
    const k = i / 4000;
    d[i] = d[i] * k + d[n - 4000 + i] * (1 - k);
  } // brown noise that loops cleanly
  const loop = (type, f, q) => {
    const s = c.createBufferSource(),
      l = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = buf;
    s.loop = true;
    s.loopEnd = (n - 4000) / c.sampleRate;
    l.type = type;
    l.frequency.value = f;
    l.Q.value = q;
    g.gain.value = 0;
    s.connect(l).connect(g).connect(vol);
    s.start(0, Math.random());
    return { l, g };
  };
  const pan = c.createPanner();
  pan.panningModel = 'HRTF';
  pan.distanceModel = 'inverse';
  pan.refDistance = 1.6;
  pan.rolloffFactor = 0.35;
  pan.connect(vol);
  const an = c.createAnalyser();
  an.fftSize = 2048;
  out.connect(an);
  const body = c.createGain();
  body.gain.value = 0.9;
  body.connect(out);
  au = {
    c,
    body,
    vol,
    ear,
    buf,
    pan,
    an,
    eng: loop('lowpass', 120, 0.8),
    kick: loop('lowpass', 70, 4),
    jet: loop('bandpass', 1500, 0.7),
    beepAt: 0,
    beeps: 0,
    clicks: 0,
  };
  const hf = c.createBiquadFilter(),
    hg = c.createGain();
  hf.type = 'lowpass';
  hf.Q.value = 3;
  hf.frequency.value = 260;
  hg.gain.value = 0;
  hf.connect(hg).connect(pan);
  au.howl = hg;
  au.howlF = hf;
  au.howlO = [0, 1, 2].map((i) => {
    const o = c.createOscillator(),
      q = c.createGain();
    o.type = 'sawtooth';
    o.frequency.value = 60;
    q.gain.value = i === 2 ? 0.18 : 0.3;
    o.connect(q).connect(hf);
    o.start();
    return o;
  });
  // the searchlight: a mains-like rasp, from where the hunter is
  const zp = c.createPanner(),
    zf = c.createBiquadFilter(),
    za = c.createGain(),
    zg = c.createGain(),
    zm = c.createOscillator(),
    zd = c.createGain();
  zp.panningModel = 'HRTF';
  zp.rolloffFactor = 0;
  zf.type = 'lowpass';
  zf.Q.value = 2;
  zf.frequency.value = 300;
  za.gain.value = 0.6;
  zg.gain.value = 0;
  zm.type = 'square';
  zm.frequency.value = 12;
  zd.gain.value = 0.4;
  zm.connect(zd).connect(za.gain);
  zm.start();
  zf.connect(za).connect(zg).connect(zp).connect(vol);
  au.zap = { pan: zp, f: zf, g: zg, m: zm };
  au.zap.o = [54, 54.8, 108.7].map((f) => {
    const o = c.createOscillator(),
      q = c.createGain();
    o.type = 'sawtooth';
    o.frequency.value = f;
    q.gain.value = 0.3;
    o.connect(q).connect(zf);
    o.start();
    return o;
  });
}
function tone(f, len, gain, to, type = 'sine', f2 = f) {
  const c = au.c,
    t = c.currentTime,
    o = c.createOscillator(),
    g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + len);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.setValueAtTime(gain, t + len * 0.6);
  g.gain.linearRampToValueAtTime(0, t + len);
  o.connect(g).connect(to);
  o.start(t);
  o.stop(t + len + 0.02);
}
function puff(f, len, gain, type = 'lowpass', q = 1) {
  const c = au.c,
    t = c.currentTime,
    s = c.createBufferSource(),
    l = c.createBiquadFilter(),
    g = c.createGain();
  s.buffer = au.buf;
  l.type = type;
  l.frequency.value = f;
  l.Q.value = q;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + len);
  s.connect(l).connect(g).connect(au.vol);
  s.start(t, Math.random() * 2);
  s.stop(t + len + 0.02);
}
let lastClick = 0;
function click(k, D) {
  if (!au || w.out > 0 || clock - lastClick < 0.045) return;
  lastClick = clock;
  au.clicks++;
  const c = au.c,
    t = c.currentTime,
    s = c.createBufferSource(),
    l = c.createBiquadFilter(),
    g = c.createGain(),
    n = 1 - D / 85;
  s.buffer = au.buf;
  l.type = 'bandpass';
  l.frequency.value = 1500 + 900 * n;
  l.Q.value = 2.2;
  g.gain.setValueAtTime(0.05 + 0.16 * n * n, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + 0.022);
  s.connect(l).connect(g);
  if (c.createStereoPanner) {
    const q = c.createStereoPanner();
    vt.fromArray(sub(k.p, w.s.p)).applyQuaternion(tank.quaternion).normalize();
    q.pan.value = vt.x * 0.8;
    g.connect(q).connect(au.vol);
  } else g.connect(au.vol);
  s.start(t, Math.random() * 2);
  s.stop(t + 0.04);
}
// rock ahead: a low, woody double knock, nothing like the torpedo's high beep
function knock(n) {
  if (!au) return;
  au.knocks = (au.knocks || 0) + 1;
  const c = au.c;
  for (const d of [0, 0.075]) {
    const t = c.currentTime + d,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(210 + 70 * n, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.06);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.3 + 0.35 * n, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    o.connect(g).connect(au.vol);
    o.start(t);
    o.stop(t + 0.08);
  }
  buzz(
    0.15 + 0.25 * n,
    25,
    hands.find((h) => h.right && h.src),
  );
}
let knockAt = 0,
  warned = null;
let tingle = 0;
function ding(h) {
  const c = au?.c;
  const n = Math.min(1, h.n / 0.12);
  buzz(0.25 + 0.6 * n, 35 + 60 * n);
  if (!c) return;
  let pan = 0;
  if (h.u) {
    vt.fromArray(h.u).applyQuaternion(tank.quaternion);
    pan = Math.max(-0.9, Math.min(0.9, vt.x));
  }
  const out = c.createStereoPanner?.() || c.createGain();
  if (out.pan) out.pan.value = pan;
  out.connect(au.vol);
  for (let i = 0; i < 2 + 3 * n; i++) {
    const t = c.currentTime + (i ? 0.012 + Math.random() * 0.1 : 0),
      s = c.createBufferSource(),
      l = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = au.buf;
    l.type = 'bandpass';
    l.frequency.value = 1700 + Math.random() * 4200;
    l.Q.value = 8;
    g.gain.setValueAtTime((i ? 0.4 + Math.random() * 0.5 : 1.4) * (0.5 + 0.7 * n), t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03 + Math.random() * 0.05);
    s.connect(l).connect(g).connect(out);
    s.start(t, Math.random() * 2);
    s.stop(t + 0.1);
  }
  if (n > 0.45) {
    const t = c.currentTime,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.12);
    g.gain.setValueAtTime(0.4 * n, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.18);
  }
  au.dings = (au.dings || 0) + 1;
}
function countdown(T) {
  if (!au) return;
  au.counts = (au.counts || 0) + 1;
  const c = au.c,
    n = Math.max(3, Math.round(T / 0.13));
  for (let i = 0; i < n; i++) {
    const t = c.currentTime + (T * i) / n,
      u = i / n,
      o = c.createOscillator(),
      h = c.createOscillator(),
      g = c.createGain();
    o.type = 'square';
    h.type = 'sine';
    o.frequency.value = h.frequency.value = 1250 + 950 * u;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.2 + 0.22 * u, t + 0.003);
    g.gain.setValueAtTime(0.2 + 0.22 * u, t + 0.038);
    g.gain.linearRampToValueAtTime(0, t + 0.055);
    const q = c.createGain();
    q.gain.value = 0.3;
    o.connect(q).connect(g);
    h.connect(g);
    g.connect(au.vol);
    o.start(t);
    h.start(t);
    o.stop(t + 0.06);
    h.stop(t + 0.06);
  }
  buzz(0.9, T * 1000);
}
// your own pulse going out
function ring() {
  if (!au) return;
  const c = au.c,
    t = c.currentTime;
  for (const [f, v, d] of [
    [1180, 0.16, 0.9],
    [1770, 0.05, 0.5],
  ]) {
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.94, t + d);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, t + d);
    o.connect(g).connect(au.vol);
    o.start(t);
    o.stop(t + d + 0.02);
  }
  au.rings = (au.rings || 0) + 1;
}
function whoop() {
  au.whoops = (au.whoops || 0) + 1;
  const c = au.c;
  for (let i = 0; i < 3; i++) {
    const t = c.currentTime + 0.02 + i * 0.36,
      l = c.createBiquadFilter(),
      g = c.createGain();
    l.type = 'lowpass';
    l.frequency.value = 2600;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.45, t + 0.03);
    g.gain.setValueAtTime(0.45, t + 0.22);
    g.gain.linearRampToValueAtTime(0, t + 0.3);
    l.connect(g).connect(au.vol);
    for (const [type, m, v] of [
      ['triangle', 1, 1],
      ['sawtooth', 1.006, 0.22],
    ]) {
      const o = c.createOscillator(),
        q = c.createGain();
      q.gain.value = v;
      o.type = type;
      o.frequency.setValueAtTime(330 * m, t);
      o.frequency.exponentialRampToValueAtTime(1150 * m, t + 0.27);
      o.connect(q).connect(l);
      o.start(t);
      o.stop(t + 0.32);
    }
  }
  au.beepAt = clock + 1.15;
  buzz(0.5, 200);
}
function pulse(e) {
  if (!au || w.out > 0) return;
  au.pulses = (au.pulses || 0) + 1;
  const c = au.c,
    t = c.currentTime,
    hit = e.R < 165,
    vol = Math.max(0.03, 0.75 / (1 + (e.R / 110) ** 2)),
    p = c.createPanner();
  p.panningModel = 'HRTF';
  p.refDistance = 9; // always placed at arm's length; `vol` does the distance
  p.connect(au.vol);
  vt.fromArray(unit3(sub(e.p, w.s.p)))
    .multiplyScalar(FAR)
    .applyQuaternion(tank.quaternion)
    .add(SHIP);
  pit.localToWorld(vt);
  if (p.positionX) {
    p.positionX.value = vt.x;
    p.positionY.value = vt.y;
    p.positionZ.value = vt.z;
  } else p.setPosition(vt.x, vt.y, vt.z);
  for (const [d, v] of [
    [0, 1],
    [0.5, 0.22],
    [0.95, 0.08],
  ])
    for (const [f, a, L] of [
      [690, 1, 1.7],
      [1385, 0.16, 0.6],
    ]) {
      const o = c.createOscillator(),
        g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t + d);
      o.frequency.exponentialRampToValueAtTime(f * 0.965, t + d + L);
      g.gain.setValueAtTime(0, t + d);
      g.gain.linearRampToValueAtTime(vol * v * a, t + d + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, t + d + L);
      o.connect(g).connect(p);
      o.start(t + d);
      o.stop(t + d + L + 0.03);
    }
  if (hit) buzz(0.35, 90);
}
function hear() {
  if (!au || au.c.state !== 'running') return;
  const c = au.c,
    t = c.currentTime,
    set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k),
    a = w.over ? 0 : L3(w.s.a) / K.sa,
    hard = Math.max(0, (a - 0.42) / 0.58);
  set(au.eng.g.gain, a > 0.003 ? 0.06 + 0.2 * Math.min(1, a * 1.8) : 0, 0.06);
  set(au.eng.l.frequency, 90 + 520 * Math.min(1, a * 1.6));
  set(au.kick.g.gain, hard * 0.4, 0.08);
  set(au.jet.g.gain, stop && !w.over && L3(w.s.v) > 0.1 ? 0.28 * stop : 0, 0.04);
  set(au.ear.frequency, w.over ? 1200 : w.out > 0 ? 220 : 18000 * Math.pow(0.03, Math.max(0, w.strain - 0.25) / 0.75), 0.1);
  // the listener is your head, the beep sits where the heat is
  const L = c.listener,
    p = new T.Vector3(),
    q = new T.Quaternion();
  (ren.xr.isPresenting ? ren.xr.getCamera() : cam).matrixWorld.decompose(p, q, new T.Vector3());
  const f = new T.Vector3(0, 0, -1).applyQuaternion(q),
    u = new T.Vector3(0, 1, 0).applyQuaternion(q);
  if (L.positionX) {
    for (const [n, v] of [
      ['position', p],
      ['forward', f],
      ['up', u],
    ])
      for (const x of ['X', 'Y', 'Z']) L[n + x].value = v[x.toLowerCase()];
  } else {
    L.setPosition(p.x, p.y, p.z);
    L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
  }
  // its searchlight: a buzz that swells and climbs as the beam swings toward you, dulled when a rock is in the way
  {
    const e = w.foe,
      z = au.zap,
      on = e && !w.over && e.light && e.R < FOE.sight * 1.4,
      n = on ? (e.lock ? 1 : Math.pow(Math.max(0, 1 - e.off / 0.9), 2)) : 0,
      c = on ? (e.open ? 1 : 0.45) : 0;
    set(z.g.gain, on ? (0.06 + 0.5 * n) * c * Math.min(1, 1.5 - e.R / (FOE.sight * 1.4)) : 0, 0.06);
    set(z.f.frequency, (e?.open ? 320 : 170) + (e?.open ? 1900 : 250) * n, 0.06);
    set(z.m.frequency, 11 + 17 * n, 0.08);
    for (const [i, o] of z.o.entries()) set(o.frequency, [54, 54.8, 108.7][i] * (1 + 0.55 * n), 0.08);
    if (on) {
      const h = tank.localToWorld(V(sub(e.p, w.s.p)));
      if (z.pan.positionX) {
        z.pan.positionX.value = h.x;
        z.pan.positionY.value = h.y;
        z.pan.positionZ.value = h.z;
      } else z.pan.setPosition(h.x, h.y, h.z);
      if (e.open && !e.lock && e.off < FOE.half * 2 && clock >= tingle) {
        tingle = clock + 0.07;
        buzz(e.off < FOE.half ? 0.6 : 0.2, 45);
      }
    }
  }
  // the torpedo's drive: a howl you hear coming, rising as it closes
  {
    const on = w.t.state === 'live' && !w.over && !w.blind && !w.t.dumb && w.t.dv > 0,
      e = on ? Math.min(12, tgo(w) / 3.6) : 12,
      n = on ? 1 - Math.min(1, e / 6) : 0;
    set(au.howl.gain, on ? 0.05 + 0.75 * n * n : 0, on ? 0.12 : 0.25);
    set(au.howlF.frequency, 260 + 1500 * n * n);
    for (const [i, o] of au.howlO.entries()) set(o.frequency, (58 + i * 0.9 + 95 * n * n) * (i === 2 ? 2.01 : 1), 0.1);
  }
  if (danger && !w.over && !(w.out > 0) && clock >= knockAt) {
    const e = danger.u / 3.6,
      n = 1 - Math.min(1, e / 3);
    knockAt = clock + Math.max(0.2, Math.min(0.75, e * 0.28));
    knock(n);
  }
  if (w.t.state === 'live' && !w.over && !w.blind && !w.t.dumb && !(w.out > 0) && !w.t.warned) {
    w.t.warned = true;
    whoop();
  }
  if (w.t.state === 'live' && !w.over && !w.blind && !w.t.dumb) {
    const h = pit.localToWorld(heat.position.clone());
    if (au.pan.positionX) {
      au.pan.positionX.value = h.x;
      au.pan.positionY.value = h.y;
      au.pan.positionZ.value = h.z;
    } else au.pan.setPosition(h.x, h.y, h.z);
    const eta = Math.min(12, tgo(w) / 3.6),
      near = 1 - Math.min(1, eta / 7);
    if (w.t.armed === undefined && clock >= au.beepAt) {
      const gap = Math.max(0.075, Math.min(0.95, eta * 0.15));
      au.beepAt = clock + gap;
      au.beeps++;
      tone(620 + 780 * near * near, Math.min(0.075, gap * 0.6), 0.4 + 0.45 * near, au.pan, 'triangle');
    }
  }
}
// ---------- loop
let prev = 0,
  placed = false,
  rumble = 0,
  flown = false;
function frame(now) {
  if (w.over && clock - downAt > 3.2) carry();
  const dt = Math.min(0.05, (now - prev) / 1000 || 0);
  prev = now;
  clock += dt;
  const xr = ren.xr.isPresenting;
  const lay = xr && ren.xr.getBaseLayer();
  uPx.value = xr
    ? (1.75 * (lay?.framebufferHeight || lay?.textureHeight || 1760)) / 1760
    : Math.min(3, devicePixelRatio || 1) * 1.15;
  if (xr) {
    if (!placed && ren.xr.getCamera().cameras.length && clock - enterAt > 0.25) {
      recentre();
      placed = true;
    }
    track();
    twoHands();
    controls(dt);
  }
  follow(
    dt * Math.max(pace, 0.5),
    viewing() || clock - looking < 0.35 || (xr && scheme > 0) || (mouse && !mouse.burn) || fingers.size > 1,
  );
  if (!xr) thr = mouse?.burn ? mouse.thr : keyThr;
  if (goal && !w.over) {
    const c = autopilot(w, goal);
    ({ thr, stop } = c);
    aimAt = c.aim;
    if (c.done) goal = null;
  }
  const busy = false,
    look = viewing() || (mouse && !mouse.burn) || fingers.size > 1;
  pace += ((!run || w.over ? 1 : busy ? 0.05 : look ? 0.35 : 1) - pace) * (1 - Math.exp(-dt * (busy || look ? 14 : 5)));
  sclock += dt * pace;
  if (run) {
    let n = dt * 3.6 * pace;
    while (n > 1e-9) {
      const h = Math.min(0.03, n);
      n -= h;
      const s = w.s;
      if (!w.over) {
        s.nose = nose;
        w.jet = w.out > 0 ? 0 : stop;
        // off the trigger it drifts as it was pointing, so you can look around without turning the ship
        helm(s, h, thr > 0.02 || scheme === 4 ? aimAt : null, thr, stop, mix, w.strain * 0.35, false);
        nose = s.nose;
      }
      const was = w.faints;
      step(w, h);
      hunt(w, h);
      if (w.faints > was) {
        mouse = null;
        say();
      }
      if (w.out < 0) w.out = 0;
      while (w.ev.length) event(w.ev.shift());
    }
    if (w.time - trailAt > 0.5) {
      trailAt = w.time;
      for (const q of w.ts || [])
        if (!q.c?.blind) {
          (q.tr ??= []).push([...q.p]);
          if (q.tr.length > 160) q.tr.shift();
        }
    }
  }
  if (clock - rumble > 0.1 && run && !w.over) {
    rumble = clock;
    const g = L3(w.s.a) / G / GAIN;
    if (g > 0.5)
      buzz(
        Math.min(0.8, g * 0.07),
        110,
        hands.find((h) => h.right && h.src),
      );
  }
  if (thr > 0.05 && !toast && !w.over && !flown) {
    flown = true;
    toast = clock + 3;
  }
  if (toast && clock > toast) say();
  scan(dt * pace);
  danger = null;
  if (!w.over && L3(w.s.v) > 0.2) {
    const A = forecast(11, 0.22);
    for (let i = 1; i < A.length && !danger; i++) {
      const p = [A[i][0] + w.s.p[0], A[i][1] + w.s.p[1], A[i][2] + w.s.p[2]],
        k = close.find((k) => k.n > 5 && L3(sub(p, k.v ? mad(k.p, k.v, i * 0.22) : k.p)) < k.r + 0.15);
      if (k) danger = { k, u: i * 0.22 };
    }
  }
  if (rate && clock - rateAt > 0.5) {
    rateAt = clock;
    say(Math.round(1000 / fms) + ' fps', 'Detail ' + Math.round(det * 100) + '%');
  }
  draw();
  hear();
  ren.render(scene, cam);
}
// ---------- flat screen: mouse or fingers, for a quick look without a headset
let mouse = null,
  keyThr = 0;
addEventListener('visibilitychange', () => {
  if (au) document.hidden ? au.c.suspend() : au.c.resume();
});
addEventListener('keydown', (e) => {
  sound();
  const k = e.key.toLowerCase();
  if (k === 't') torpedo();
  else if (k === 'f') mode();
  else if (k === 'g') dark();
  else if (k === ' ') stop = 1;
  else return;
  e.preventDefault();
});
addEventListener('keyup', (e) => {
  if (e.key === ' ') stop = 0;
});
const fingers = new Map();
let spread0 = 0,
  enterAt = 0;
const shipPx = () => {
    const v = SHIP.clone().project(cam);
    return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
  },
  mPerPx = () => (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.position.distanceTo(SHIP)) / innerHeight,
  gap = () => {
    const [a, b] = [...fingers.values()];
    return Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]));
  };
const camV = (x, y) => new T.Vector3(x, -y, 0).applyQuaternion(cam.quaternion);
el.addEventListener('pointerdown', (e) => {
  if (ren.xr.isPresenting) return;
  sound();
  el.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) {
    mouse = null;
    spread0 = gap();
    return;
  }
  if (w.over) {
    carry();
    return;
  }
  const c = shipPx(),
    near = (x, y) => Math.hypot(e.clientX - x, e.clientY - y) < 56;
  mouse = { x: e.clientX, y: e.clientY, c, burn: near(...c), thr: 0 };
});
el.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) {
    const g = gap();
    turn(new T.Quaternion(), g / spread0);
    spread0 = g;
    return;
  }
  if (!mouse) return;
  const dx = e.clientX - mouse.x,
    dy = e.clientY - mouse.y;
  if (mouse.burn) {
    const X = e.clientX - mouse.c[0],
      Y = e.clientY - mouse.c[1],
      d = Math.hypot(X, Y);
    if (d > 14) {
      steer(camV(X, Y));
      mouse.thr = Math.min(1, (d - 14) / 130);
    } else mouse.thr = 0;
  } else {
    turn(
      new T.Quaternion()
        .setFromAxisAngle(camV(0, -1), dx * 0.007)
        .multiply(new T.Quaternion().setFromAxisAngle(camV(1, 0), dy * 0.007)),
      1,
    );
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  }
});
const up = (e) => {
  fingers.delete(e.pointerId);
  mouse = null;
};
el.addEventListener('pointerup', up);
el.addEventListener('pointercancel', up);
el.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    turn(new T.Quaternion(), Math.exp(-Math.max(-80, Math.min(80, e.deltaY)) * 0.003));
  },
  { passive: false },
);
function size() {
  if (ren.xr.isPresenting) return;
  const a = innerWidth / innerHeight;
  ren.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  ren.setSize(innerWidth, innerHeight);
  cam.aspect = a;
  cam.fov = 62;
  cam.position.set(0, 0.1, Math.max(0.25, 0.64 / (Math.tan((31 * Math.PI) / 180) * Math.min(1, a)) - 0.68));
  cam.lookAt(0, -0.16, -0.68);
  cam.updateProjectionMatrix();
}
addEventListener('resize', size);
size();
const btn = document.getElementById('vr'),
  note = document.getElementById('note');
(async () => {
  const ok = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  btn.hidden = !ok;
  note.hidden = ok;
  note.textContent = !isSecureContext
    ? 'VR needs this page served over https.'
    : 'Open this page in your headset browser for VR.';
})();
btn.onclick = async () => {
  sound();
  try {
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
    enterAt = clock;
    placed = false;
    ren.xr.setFoveation(0);
    s.addEventListener('end', () => {
      document.body.classList.remove('xr');
      pit.position.set(0, 0, 0);
      pit.rotation.set(0, 0, 0);
      setTimeout(size, 50);
    });
    document.body.classList.add('xr');
    flown = false;
    say(
      scheme === 3 ? 'Squeeze, pull and let go to send the ship' : 'Squeeze the right trigger to fly',
      'X sends a scan. It can hear you',
    );
    await ren.xr.setSession(s);
  } catch (e) {
    note.hidden = false;
    note.textContent = 'VR did not start: ' + e.message;
  }
};
async function begin() {
  try {
    await document.fonts.load('44px "Share Tech Mono"');
  } catch {}
  w = make(130 / KM);
  w.drop = drop;
  const d = mul(sub(w.t.p, w.s.p), KM / 130);
  tank.quaternion
    .setFromAxisAngle(new T.Vector3(1, 0, 0), 0.3)
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -Math.atan2(d[0], d[2]) + Math.PI - 0.5));
  w.t.state = 'gone';
  w.loop = false;
  w.want = Math.max(0, Math.min(6, +(new URLSearchParams(location.search).get('hunters') ?? 1) || 0));
  w.foeAt = w.time + 30;
  run = true;
  nose = [0, 0, -1];
  vt.set(0.3, 0.1, -1);
  steer(vt);
  nose = [...aimAt];
  say('Drag from the ship to fly', 'Drag space to turn, pinch or scroll to zoom');
  ren.setAnimationLoop(frame);
}
begin();
if (location.hash === '#test')
  window.G_ = {
    get au() {
      return au;
    },
    level() {
      const d = new Float32Array(2048);
      au.an.getFloatTimeDomainData(d);
      return +Math.sqrt(d.reduce((a, v) => a + v * v, 0) / 2048).toFixed(4);
    },
    get w() {
      return w;
    },
    get zoom() {
      return zoom;
    },
    get thr() {
      return thr;
    },
    get stop() {
      return stop;
    },
    get nose() {
      return nose;
    },
    get aim() {
      return aimAt;
    },
    get mix() {
      return mix;
    },
    get pace() {
      return pace;
    },
    get q() {
      return tank.quaternion.toArray();
    },
    get modes() {
      return hands.map((h) => [h.mode, h.live, h.p.toArray().map((v) => +v.toFixed(3))]);
    },
    get pit() {
      return pit.position.toArray();
    },
    info: () => ren.info.render,
    shown: () => w.rocks.filter((k) => k.s && k.n).length,
    get front() {
      return front;
    },
    get follow() {
      return heading();
    },
    get det() {
      return det;
    },
    burst,
    get mark() {
      return mark;
    },
    // the hunter that matters most: is it drawn, and how brightly lit
    get scheme() {
      return scheme;
    },
    set scheme(i) {
      setScheme(i);
    },
    get goal() {
      return goal;
    },
    get plan() {
      return plan;
    },
    get foeVis() {
      return !!crew.find((b) => b.e && b.e === w.foe)?.hull.m.visible;
    },
    get foeLit() {
      const b = crew.find((b) => b.e && b.e === w.foe);
      return b?.hull.m.visible ? b.lit : 0;
    },
    get drawn() {
      return crew.filter((b) => b.e && b.hull.m.visible).length;
    },
    get free() {
      return free.length;
    },
    get bloom() {
      return bloom.visible ? bloom.scale.x : 0;
    },
    get dim() {
      return RU.uLit.value;
    },
    arrive,
    clear,
    FOE,
  };
