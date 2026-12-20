import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoise } from '../world/Path.js';

/**
 * THE CAVERN of the epilogue: a bridge over a bottomless dark, rock walls that widen towards the thing at the far end, a ceiling of stalactites,
 * seven torchbearers, and the air between them. Everything is procedural (geometry from a small value noise, surfaces from shader noise).
 *
 * LIGHT. There are NO scene lights. Seven torches and one eye are the only light sources and one shared GLSL function sums them, so every
 * material (rock, bridge, cloth, skin) is lit by the same flames, the cost does not grow with the number of surfaces, and nothing needs a
 * shadow map. The bridge also takes fake shadows from the bodies (a few distance tests against body capsules).
 */
export const NT = 7; // torches

export const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise2(vec2 x){ vec2 i = floor(x); vec2 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y); }
float vnoise3(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }
float fbm2(vec2 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise2(p); p = p * 2.02 + vec2(5.3, 1.7); a *= 0.5; } return s; }
float fbm3(vec3 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
`;

/** fragment-side lighting shared by every surface: seven torches and the eye */
export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uTorchPos[${NT}];
uniform float uTorchI[${NT}];
uniform vec3 uTorchCol;
uniform vec3 uTorchCen;    // where the torches are, on average, and how bright they are together
uniform float uTorchAvg;
uniform vec3 uEyePos;
uniform float uEyeGlow;
uniform vec3 uEyeCol;
uniform vec2 uBody[${NT}];
uniform float uHaze;
uniform float uAmb;        // how much of the cavern the darkness has given back (0 at the start, 1 once the eyes have adjusted)
#ifdef BRIDGE
float bodyShadow(vec3 P, vec3 T){
  float s = 1.0;
  vec3 D = P - T;
  float dd = max(dot(D, D), 1e-4);
  for (int k = 0; k < ${NT}; k++) {
    vec2 b = uBody[k];
    if (abs(b.x - P.x) > 4.5) continue;
    for (int j = 0; j < 2; j++) {
      vec3 Q = vec3(b.x, j == 0 ? 0.55 : 1.4, b.y);
      float t = clamp(dot(Q - T, D) / dd, 0.0, 1.0);
      if (t > 0.985) continue;
      float d = length(Q - (T + D * t));
      s *= mix(0.1, 1.0, smoothstep(0.16, 0.36, d));
    }
  }
  return s;
}
#endif
vec3 shadeCave(vec3 P, vec3 N, vec3 V, vec3 alb, float rough){
  vec3 Lo = vec3(0.0);
  float shin = mix(6.0, 120.0, 1.0 - rough);
  for (int i = 0; i < ${NT}; i++) {
    vec3 d = uTorchPos[i] - P;
    float r2 = dot(d, d);
    float r = sqrt(r2);
    float att = uTorchI[i] * smoothstep(34.0, 5.0, r) / (1.0 + r2 * 0.32);
    if (att < 0.0015) continue;
    vec3 L = d / max(r, 1e-3);
    #ifdef BRIDGE
    att *= bodyShadow(P, uTorchPos[i]);
    #endif
    float ndl = max(dot(N, L), 0.0);
    vec3 H = normalize(L + V);
    float sp = pow(max(dot(N, H), 0.0), shin) * (1.0 - rough) * 0.55;
    Lo += uTorchCol * att * ndl * (alb + vec3(sp));
  }
  vec3 le = uEyePos - P;
  float re = length(le);
  le /= max(re, 1e-3);
  float eatt = uEyeGlow / (1.0 + (re * re) / (26.0 * 26.0));
  float en = max(dot(N, le), 0.0);
  Lo += uEyeCol * eatt * (alb * en + vec3(0.35 * pow(max(dot(N, normalize(le + V)), 0.0), 16.0) * (1.0 - rough)) * en) * 0.16;
  // the dusty air scatters the torchlight into a faint wide glow: the walls and the stalactites are barely there, and only near the people
  vec3 dc = uTorchCen - P;
  float rc = length(dc);
  float wr = clamp(dot(N, dc / max(rc, 1e-3)) * 0.5 + 0.5, 0.0, 1.0);
  Lo += uTorchCol * uTorchAvg * alb * wr * wr * 1.1 / (1.0 + rc * rc / 900.0) * uAmb;
  return Lo;
}
vec3 applyHaze(vec3 col, float dist){
  vec3 hz = vec3(0.0036, 0.0022, 0.0014) + uEyeGlow * vec3(0.0035, 0.0012, 0.0003);
  return mix(col, hz, 1.0 - exp(-uHaze * dist));
}
`;

export function createCaveUniforms() {
  return {
    uTorchPos: { value: Array.from({ length: NT }, () => new THREE.Vector3(0, -99, 0)) },
    uTorchI: { value: new Array(NT).fill(0) },
    uTorchCol: { value: new THREE.Vector3(1.0, 0.4, 0.11) },
    uTorchCen: { value: new THREE.Vector3(0, 2.5, 0) },
    uTorchAvg: { value: 0 },
    uEyePos: { value: new THREE.Vector3(0, 12, -96) },
    uEyeGlow: { value: 0 },
    uEyeCol: { value: new THREE.Vector3(1.0, 0.36, 0.06) },
    uBody: { value: Array.from({ length: NT }, () => new THREE.Vector2(0, -99)) },
    uHaze: { value: 0.0042 },
    uAmb: { value: 0 },
    uTime: { value: 0 },
  };
}

const VERT = /* glsl */ `
varying vec3 vWP;
varying vec3 vN;
void main() {
  vec4 lp = vec4(position, 1.0);
  vec3 ln = normal;
  #ifdef USE_INSTANCING
    lp = instanceMatrix * lp;
    ln = mat3(instanceMatrix) * ln;
  #endif
  vec4 wp = modelMatrix * lp;
  vWP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * ln);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
${NOISE_GLSL}
${LIGHT_GLSL}
uniform vec3 uCol0;
uniform vec3 uCol1;
uniform float uScale;
uniform float uBump;
varying vec3 vWP;
varying vec3 vN;
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vWP);
  if (dot(N, V) < 0.0) N = -N;
  float h1 = fbm3(vWP * uScale);
  float h2 = fbm3(vWP * uScale * 4.3 + 7.0);
  float height = h1 * 0.7 + h2 * 0.3;
  float rn = abs(fbm3(vWP * uScale * 1.4 + 11.0) * 2.0 - 1.0);
  float crack = 1.0 - smoothstep(0.0, 0.07, rn);
  height -= crack * 0.25;
  vec3 alb = mix(uCol0, uCol1, smoothstep(0.3, 0.7, h1)) * (0.55 + 0.9 * h2);
  float rough = 0.8 - 0.22 * smoothstep(0.55, 0.85, h2);
  #ifdef BRIDGE
    vec2 sp = vec2(vWP.x / 3.4, vWP.z / 3.6);
    float row = floor(sp.y + 0.5);
    float off = hash21(vec2(row, 3.0));
    float cid = floor(sp.x + off);
    float cx = fract(sp.x + off);
    float jx = min(cx, 1.0 - cx) * 3.4;
    float jz = abs(fract(sp.y + 0.5) - 0.5) * 3.6;
    float joint = 1.0 - smoothstep(0.02, 0.1, min(jx, jz));
    height -= joint * 0.5;
    alb *= (0.82 + 0.36 * hash21(vec2(cid, row))) * (1.0 - 0.7 * joint);
    rough = 0.72;
  #endif
  #ifdef FIGURE
    alb = vec3(0.03, 0.026, 0.023) * (0.7 + 0.6 * h2);
    rough = 0.95;
  #endif
  vec3 dpx = dFdx(vWP);
  vec3 dpy = dFdy(vWP);
  float dhx = dFdx(height);
  float dhy = dFdy(height);
  vec3 r1 = cross(dpy, N);
  vec3 r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  N = normalize(abs(det) * N - uBump * grad);
  alb *= 1.0 - 0.65 * crack;
  vec3 col = shadeCave(vWP, N, V, alb, rough);
  col += alb * vec3(0.016, 0.0115, 0.0085) * uAmb;                  // the cavern is never quite black: a few photons from everywhere
  #ifdef FIGURE
    // a thin warm edge where the torches graze the cloth (silhouettes, not characters), and a reddish one once the eye is open behind them
    float rimv = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    float near = 0.0;
    for (int i = 0; i < ${NT}; i++) near += uTorchI[i] / (1.0 + dot(uTorchPos[i] - vWP, uTorchPos[i] - vWP) * 0.6);
    col += uTorchCol * rimv * near * 0.018;
    col += uEyeCol * rimv * uEyeGlow * 0.06;
  #endif
  col = applyHaze(col, distance(cameraPosition, vWP));
  gl_FragColor = vec4(col, 1.0);
}
`;

export function caveMaterial(U, { col0, col1, scale = 0.32, bump = 0.55, bridge = false, figure = false }) {
  const defines = {};
  if (bridge) defines.BRIDGE = 1;
  if (figure) defines.FIGURE = 1;
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uCol0: { value: new THREE.Vector3(...col0) }, uCol1: { value: new THREE.Vector3(...col1) }, uScale: { value: scale }, uBump: { value: bump } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------------------------------------------------------------------
const n2 = makeNoise(31);
const fbm = (x, y) => {
  let a = 0.5;
  let s = 0;
  let f = 1;
  for (let i = 0; i < 5; i++) {
    s += a * n2(x * f + i * 13.1, y * f + i * 7.7);
    f *= 2.03;
    a *= 0.5;
  }
  return s;
};
const ss = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** the cliff either side: close beside the bridge, flaring wide towards the far end where the eye is */
function wallGeometry(side) {
  const geo = new THREE.PlaneGeometry(1, 1, 130, 96);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5;
    const v = p.getY(i) + 0.5;
    const z = 26 - u * 150;
    const y = -190 + v * 320;
    const s = ss((-10 - z) / 95);
    const x0 = 27 + 46 * Math.pow(s, 1.4);
    let d = (fbm(z * 0.045, y * 0.045) - 0.4) * 17 + (fbm(z * 0.16 + 9, y * 0.16) - 0.5) * 4.5;
    d += Math.sin(y * 0.29 + fbm(z * 0.07, y * 0.02) * 7) * 1.2; // strata
    p.setXYZ(i, side * Math.max(23, x0 + d), y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function ceilingY(x, z) {
  return 47 + 13 * ss((10 - z) / 80) + (fbm(x * 0.03 + 5, z * 0.03) - 0.5) * 16;
}

function ceilingGeometry() {
  const geo = new THREE.PlaneGeometry(1, 1, 110, 80);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 300;
    const z = 30 - (p.getY(i) + 0.5) * 150;
    p.setXYZ(i, x, ceilingY(x, z), z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** a stalactite with irregular flanks, apex down, base at y = 0, unit size */
function stalactiteGeometry(seed) {
  const g = new THREE.ConeGeometry(1, 1, 10, 10, true);
  g.rotateX(Math.PI);
  g.translate(0, -0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const t = -y;
    const ang = Math.atan2(z, x);
    const k = 1 + 0.5 * (n2(Math.cos(ang) * 1.6 + seed, Math.sin(ang) * 1.6 + t * 3.1 + seed * 2) - 0.5) * 2 + 0.12 * Math.sin(t * 22 + seed);
    const taper = Math.pow(1 - t, 0.85) * 0.9 + (1 - t) * 0.1;
    const r = Math.hypot(x, z) * k * (taper / Math.max(1 - t, 0.02));
    p.setXYZ(i, Math.cos(ang) * r + 0.16 * Math.sin(t * 3 + seed) * t, y + 0.05 * (n2(ang * 3 + seed, t * 5) - 0.5), Math.sin(ang) * r);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A thick slab of stone, 70 long, ending in a broken edge at x = +20 where the right wall takes it. Flat on top (the camera sits at its level, so
 * the top is a hairline with the walkers standing on it), ragged and hanging underneath.
 */
function bridgeGeometry() {
  const geo = new THREE.BoxGeometry(70, 1.4, 3.7, 280, 4, 12);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) - 15;
    let y = p.getY(i);
    let z = p.getZ(i);
    const top = y > 0.6;
    const bottom = y < -0.6;
    const edge = Math.abs(z) / 1.85;
    if (top) y += (fbm(x * 0.7, z * 0.7) - 0.5) * 0.12;
    if (top && edge > 0.9) z -= Math.sign(z) * Math.max(0, n2(x * 0.45, 3.1) - 0.55) * 0.9;
    if (top && edge > 0.9) y -= Math.max(0, n2(x * 0.9 + 4, 8.1) - 0.6) * 0.4;
    if (bottom) y -= 0.3 + fbm(x * 0.5, z * 0.9 + 6) * 2.2 + Math.max(0, n2(x * 0.8 + 9, z * 0.5) - 0.6) * 4.5; // ragged, and hanging in lumps
    else if (y < -0.2) {
      z *= 1 - 0.12 * fbm(x * 0.3, 2.2);
      y -= 0.3 * (fbm(x * 0.6 + 3, z) - 0.4);
    }
    if (x > 18.5) y -= Math.max(0, x - 18.5) * (0.6 + n2(z * 2, 4) * 1.4); // the broken end drops away
    p.setXYZ(i, x, y - 0.7, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function postsGeometry() {
  const parts = [];
  let x = -32;
  let k = 0;
  while (x < 32) {
    const gap = 2.6 + n2(k * 1.7, 5) * 3.4;
    x += gap;
    k++;
    if (n2(k * 3.1, 9) < 0.18) continue; // a post is missing
    const h = 0.32 + n2(k * 2.3, 1) * 0.85;
    const w = 0.28 + n2(k * 4.1, 7) * 0.16;
    const g = new THREE.BoxGeometry(w, h, w, 2, 3, 2);
    const q = g.attributes.position;
    for (let i = 0; i < q.count; i++) {
      q.setXYZ(i, q.getX(i) + (n2(i * 0.9 + k, 2) - 0.5) * 0.07, q.getY(i) + (q.getY(i) > 0 ? (n2(i * 1.3 + k, 4) - 0.5) * 0.14 : 0), q.getZ(i) + (n2(i * 0.7 + k, 6) - 0.5) * 0.07);
    }
    g.translate(x, h / 2 - 0.02, 1.7 + (n2(k, 12) - 0.5) * 0.12);
    parts.push(g);
  }
  const m = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  m.computeVertexNormals();
  return m;
}

function boulderGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 0.7 + 0.6 * fbm(x * 1.4 + seed, y * 1.4 + z * 1.1) + 0.12 * (n2(x * 5 + seed, z * 5) - 0.5);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

export function buildCave(U) {
  const group = new THREE.Group();
  const rock = caveMaterial(U, { col0: [0.034, 0.03, 0.028], col1: [0.085, 0.052, 0.034], scale: 0.3, bump: 0.7 });
  const rockDark = caveMaterial(U, { col0: [0.02, 0.018, 0.017], col1: [0.05, 0.034, 0.025], scale: 0.4, bump: 0.7 });
  const stone = caveMaterial(U, { col0: [0.12, 0.105, 0.09], col1: [0.2, 0.15, 0.115], scale: 0.9, bump: 0.5, bridge: true });

  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(wallGeometry(s), rock);
    w.frustumCulled = false;
    group.add(w);
  }
  const ceil = new THREE.Mesh(ceilingGeometry(), rock);
  ceil.frustumCulled = false;
  group.add(ceil);

  // stalactites: three shapes, instanced
  const r = (() => {
    let a = 77;
    return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  })();
  const dummy = new THREE.Object3D();
  for (let v = 0; v < 3; v++) {
    const count = 14; // a few, dark, mostly to the sides: nothing hangs in front of the eye
    const im = new THREE.InstancedMesh(stalactiteGeometry(v * 3.7 + 1), v === 2 ? rockDark : rock, count);
    for (let i = 0; i < count; i++) {
      const z = 20 - Math.pow(r(), 0.8) * 125;
      const x = (r() < 0.5 ? -1 : 1) * (26 + 50 * ss((-z + 5) / 100)) * (0.6 + 0.4 * r()); // to the sides: nothing hangs in front of the eye
      const len = (6 + r() * 16) * (0.6 + 0.4 * ss((-z + 40) / 90));
      const rad = len * (0.1 + r() * 0.11);
      dummy.position.set(x, ceilingY(x, z) + 1.5, z);
      dummy.rotation.set((r() - 0.5) * 0.12, r() * 6.28, (r() - 0.5) * 0.12);
      dummy.scale.set(rad, len, rad);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.frustumCulled = false;
    group.add(im);
  }

  // the bridge, and the teeth of rock that hang under it
  const bridge = new THREE.Mesh(bridgeGeometry(), stone);
  group.add(bridge);
  const NU = 34;
  const under = new THREE.InstancedMesh(stalactiteGeometry(5.5), stone, NU);
  for (let i = 0; i < NU; i++) {
    dummy.position.set(-48 + (i * 66) / NU + (r() - 0.5) * 2.4, -2.6, (r() - 0.5) * 2.2);
    dummy.rotation.set((r() - 0.5) * 0.1, r() * 6.28, (r() - 0.5) * 0.1);
    const len = 1.6 + Math.pow(r(), 1.6) * 8;
    const rad = 0.4 + r() * 0.9;
    dummy.scale.set(rad, len, rad);
    dummy.updateMatrix();
    under.setMatrixAt(i, dummy.matrix);
  }
  under.frustumCulled = false;
  group.add(under);

  // dark masses in the bottom corners, to put the bridge in the middle of three layers (the lower middle stays open: the eye is seen below the bridge)
  for (const [x, y, z, sx, sy, sz, seed] of [
    [-33, -12, 24, 12, 7, 8, 1.3],
    [34, -13, 22, 13, 7.5, 8, 4.1],
  ]) {
    const b = new THREE.Mesh(boulderGeometry(seed), rockDark);
    b.position.set(x, y, z);
    b.scale.set(sx, sy, sz);
    b.rotation.y = seed;
    group.add(b);
  }
  return { group };
}

// ---------------------------------------------------------------------------------------------------------------------------
/** seven silhouettes: a body, two two-bone legs, two arms, a torch held high in the arm that is nearest the lens */
export function buildFigures(U) {
  const cloth = caveMaterial(U, { col0: [0.04, 0.034, 0.03], col1: [0.06, 0.048, 0.04], scale: 3, bump: 0.2, figure: true });
  const group = new THREE.Group();
  const figs = [];
  const capsule = (r, len, py) => {
    const g = new THREE.CapsuleGeometry(r, len, 3, 7);
    g.translate(0, py, 0);
    return g;
  };
  for (let i = 0; i < NT; i++) {
    const fig = { i, root: new THREE.Group(), phase: i * 1.9, speed: 0.92 + ((i * 37) % 11) / 55, stride: 0.9 + ((i * 17) % 7) / 40, z: [0.45, -0.55, 0.15, -0.35, 0.6, -0.1, 0.3][i], x0: -21.2 + i * -2.6 + ((i * 53) % 5) * 0.12 };
    const tall = 1 + (((i * 29) % 7) - 3) * 0.018;
    const parts = [new THREE.CapsuleGeometry(0.19, 0.5, 4, 9), new THREE.SphereGeometry(0.115, 10, 8)];
    parts[0].translate(0, 1.18, 0);
    parts[1].translate(0, 1.66, 0.02);
    if (i % 2 === 0) {
      const hood = new THREE.ConeGeometry(0.15, 0.3, 8);
      hood.translate(0, 1.78, -0.04);
      parts.push(hood);
    }
    if (i % 3 !== 1) {
      const cloak = new THREE.ConeGeometry(0.34, 1.1, 10, 1, true);
      cloak.translate(0, 0.78, -0.03);
      parts.push(cloak);
    }
    const body = new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed())), cloth);
    fig.body = body;
    fig.root.add(body);
    const leg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.1, 0.9, 0);
      const thigh = new THREE.Mesh(capsule(0.075, 0.34, -0.26), cloth);
      const knee = new THREE.Group();
      knee.position.set(0, -0.5, 0);
      const shin = new THREE.Mesh(capsule(0.058, 0.34, -0.26), cloth);
      knee.add(shin);
      hip.add(thigh, knee);
      fig.root.add(hip);
      return { hip, knee };
    };
    fig.legL = leg(0.1);
    fig.legR = leg(-0.1);
    const arm = (side) => {
      const sh = new THREE.Group();
      sh.position.set(side, 1.46, 0);
      sh.add(new THREE.Mesh(capsule(0.05, 0.3, -0.26), cloth));
      fig.root.add(sh);
      return sh;
    };
    fig.armL = arm(0.23);
    fig.armR = arm(-0.23); // local -x is world +z when walking along +x: the arm nearest the lens
    fig.armR.rotation.x = -2.35;
    fig.armR.rotation.z = 0.12;
    // the torch sits in the raised hand and points up in world space (the arm is rotated, so counter-rotate)
    const hand = new THREE.Group();
    hand.position.set(0, -0.58, 0);
    fig.armR.add(hand);
    const holder = new THREE.Group();
    holder.rotation.x = -(-2.35);
    hand.add(holder);
    const stickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.027, 0.8, 6), cloth);
    stickMesh.position.y = 0.3;
    holder.add(stickMesh);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), cloth);
    head.position.y = 0.72;
    holder.add(head);
    fig.flame = new THREE.Object3D();
    fig.flame.position.y = 0.8;
    holder.add(fig.flame);
    fig.root.scale.setScalar(tall);
    group.add(fig.root);
    figs.push(fig);
  }
  const v3 = new THREE.Vector3();
  return {
    group,
    figs,
    /** u = sequence time; walked(i) = metres walked by figure i; amp = how much it still walks (0 = standing) */
    pose(i, u, x, amp, dir = 1) {
      const f = figs[i];
      const ph = f.phase + (x / 0.64) * Math.PI;
      const s = Math.sin(ph) * 0.6 * f.stride * amp;
      f.root.position.set(x, 0.005 + 0.018 * Math.abs(Math.sin(ph)) * amp, f.z);
      f.root.rotation.y = (Math.PI / 2) * dir + ((i * 13) % 5 - 2) * 0.035;
      f.legL.hip.rotation.x = s;
      f.legR.hip.rotation.x = -s;
      f.legL.knee.rotation.x = Math.max(0, -Math.sin(ph + 0.9)) * 0.9 * amp;
      f.legR.knee.rotation.x = Math.max(0, Math.sin(ph + 0.9)) * 0.9 * amp;
      f.armL.rotation.x = -s * 0.9;
      f.body.rotation.x = 0.03 + 0.02 * amp;
      f.body.rotation.z = 0.025 * Math.sin(ph) * amp + 0.012 * Math.sin(u * 1.1 + i * 1.7) * (1 - amp); // standing still, they breathe
      f.body.position.y = 0;
    },
    /** world position of torch i's flame (after pose) */
    flameWorld(i, out = v3) {
      const f = figs[i];
      f.root.updateMatrixWorld(true);
      return f.flame.getWorldPosition(out);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
const FLAME_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FLAME_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime; uniform float uSeed; uniform float uI; uniform float uLean;
void main() {
  vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
  float t = uTime * 3.4 + uSeed * 19.0;
  float sway = 0.22 * sin(t * 1.7 + p.y * 4.0) * p.y + 0.15 * sin(t * 2.9 + p.y * 7.0 + 1.3) * p.y * p.y + uLean * p.y * p.y;
  float x = p.x - sway;
  float w = (1.0 - p.y) * (0.56 + 0.2 * sin(t * 3.3 + p.y * 5.0));
  float d = abs(x) / max(w, 0.001);
  float shape = smoothstep(1.0, 0.3, d) * smoothstep(1.0, 0.72, p.y) * smoothstep(0.0, 0.07, p.y);
  float core = smoothstep(0.55, 0.0, d) * smoothstep(0.62, 0.0, p.y);
  vec3 col = mix(vec3(1.0, 0.3, 0.035), vec3(1.0, 0.78, 0.32), core) + vec3(0.9, 0.85, 0.6) * core * core * 0.7;
  gl_FragColor = vec4(col * shape * uI * 3.2, 1.0);
}
`;
const HALO_FRAG = /* glsl */ `
varying vec2 vUv; uniform float uI; uniform vec3 uCol;
void main(){ vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = exp(-r * r * 6.5) * 0.6 + exp(-r * 3.4) * 0.05; a *= smoothstep(1.0, 0.7, r); gl_FragColor = vec4(uCol * a * uI, 1.0); }
`;
// light only: adds colour, leaves the alpha channel (the depth the post pass reads) alone
const additive = (m) => {
  m.transparent = true;
  m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
};

/** flames, their haloes, and the dust in the air (lit by the torches near it) and the grit that falls from the ceiling */
export function buildAtmosphere(U) {
  const group = new THREE.Group();
  const flameGeo = new THREE.PlaneGeometry(1, 1);
  flameGeo.translate(0, 0.5, 0);
  const haloGeo = new THREE.PlaneGeometry(1, 1);
  const flames = [];
  const halos = [];
  for (let i = 0; i < NT; i++) {
    const fm = additive(new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uSeed: { value: i * 0.37 + 0.11 }, uI: { value: 1 }, uLean: { value: 0 } }, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG }));
    const f = new THREE.Mesh(flameGeo, fm);
    f.frustumCulled = false;
    f.renderOrder = 6;
    const hm = additive(new THREE.ShaderMaterial({ uniforms: { uI: { value: 0.3 }, uCol: { value: new THREE.Vector3(1, 0.4, 0.09) } }, vertexShader: FLAME_VERT, fragmentShader: HALO_FRAG }));
    const h = new THREE.Mesh(haloGeo, hm);
    h.frustumCulled = false;
    h.renderOrder = 5;
    group.add(h, f);
    flames.push(f);
    halos.push(h);
  }

  const pointVert = /* glsl */ `
    attribute vec4 aSeed;
    uniform float uPx;
    uniform float uU;
    uniform float uTime;
    uniform vec3 uTorchPos[${NT}];
    uniform float uTorchI[${NT}];
    uniform float uEyeGlow;
    varying float vB;
    void main() {
      vec3 p = position;
      float ph = aSeed.w;
      float size = aSeed.x;
      #ifdef FALL
        float tau = uU - aSeed.y;
        float vis = step(0.0, tau);
        p.y -= max(tau, 0.0) * (4.0 + 5.0 * fract(ph * 7.0));
        p.x += sin(tau * 1.3 + ph * 20.0) * 0.12;
        vis *= step(-8.0, p.y);
      #else
        float vis = 1.0;
        p += vec3(sin(uTime * 0.13 + ph * 6.0) * 1.3, sin(uTime * 0.09 + ph * 9.0) * 0.8 + fract(uTime * 0.012 + ph) * 0.0, cos(uTime * 0.11 + ph * 4.0) * 1.3);
      #endif
      float g = 0.0;
      for (int i = 0; i < ${NT}; i++) { vec3 d = uTorchPos[i] - p; g += uTorchI[i] / (1.0 + dot(d, d) * 0.22); }
      vB = (g * 0.045 + uEyeGlow * 0.004 + 0.0008) * vis * (0.45 + 0.55 * fract(ph * 13.0));
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max(1.0, size * uPx / -mv.z) * vis;
    }`;
  const pointFrag = /* glsl */ `
    uniform vec3 uTorchCol;
    varying float vB;
    void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(uTorchCol * vB * a * a, 1.0); }`;
  const makePoints = (n, fall) => {
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n * 4);
    let a = fall ? 99 : 7;
    const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) {
      if (fall) {
        pos.set([(r() * 2 - 1) * 20, 14 + r() * 36, -12 + r() * 20], i * 3);
        seed.set([0.05 + r() * 0.07, 33.5 + r() * 10.5, 0, r()], i * 4);
      } else {
        pos.set([(r() * 2 - 1) * 26, -3 + r() * 17, -14 + r() * 28], i * 3);
        seed.set([0.035 + r() * r() * 0.12, 0, 0, r()], i * 4);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const m = additive(
      new THREE.ShaderMaterial({
        uniforms: { ...U, uPx: { value: 600 }, uU: { value: 0 } },
        vertexShader: pointVert,
        fragmentShader: pointFrag,
        defines: fall ? { FALL: 1 } : {},
      }),
    );
    const pts = new THREE.Points(geo, m);
    pts.frustumCulled = false;
    pts.renderOrder = 7;
    return pts;
  };
  const dust = makePoints(2600, false);
  const grit = makePoints(90, true);
  group.add(dust, grit);

  // a low band of lit dust behind the walkers: the torches light it, later the eye does. It is what their silhouettes are seen against.
  const mist = new THREE.Mesh(
    new THREE.PlaneGeometry(150, 16),
    additive(
      new THREE.ShaderMaterial({
        uniforms: { ...U },
        vertexShader: /* glsl */ `varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          ${NOISE_GLSL}
          uniform vec3 uEyeCol; uniform float uEyeGlow; uniform vec3 uTorchCol; uniform float uTorchAvg; uniform float uTime;
          varying vec3 vP;
          void main() {
            float g = smoothstep(-6.0, -1.0, vP.y) * (1.0 - smoothstep(1.5, 5.0, vP.y));
            float n = 0.7 + 0.6 * fbm2(vec2(vP.x * 0.07 + uTime * 0.012, vP.y * 0.25 + 3.0));
            vec3 c = (uEyeCol * uEyeGlow * 0.0035 + uTorchCol * uTorchAvg * 0.011) * g * n;
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    ),
  );
  mist.position.set(0, 1.5, -16);
  mist.frustumCulled = false;
  mist.renderOrder = 4;
  group.add(mist);

  const v = new THREE.Vector3();
  return {
    group,
    /** point size scale (pixels per world unit at distance 1): changes between the main picture and the cornea's reflection render */
    setPx(px) {
      dust.material.uniforms.uPx.value = px;
      grit.material.uniforms.uPx.value = px;
    },
    /** pos[i]: flame world position; I[i]: intensity (0..1.3); lean[i] */
    update(u, pos, I, lean, pxPerMeter) {
      for (let i = 0; i < NT; i++) {
        const f = flames[i];
        f.position.copy(pos[i]);
        const s = 0.35 + 0.35 * Math.min(I[i], 1.2);
        f.scale.set(s * 0.62, s * 1.25, 1);
        f.material.uniforms.uI.value = Math.min(1.2, I[i]);
        f.material.uniforms.uLean.value = lean[i];
        const h = halos[i];
        v.copy(pos[i]);
        v.y -= 0.55;
        h.position.copy(v);
        const hs = 4.6 + 2.4 * I[i];
        h.scale.set(hs, hs, 1);
        h.material.uniforms.uI.value = 0.3 * Math.min(I[i], 1.2);
      }
      dust.material.uniforms.uPx.value = pxPerMeter;
      grit.material.uniforms.uPx.value = pxPerMeter;
      grit.material.uniforms.uU.value = u;
    },
  };
}
