import * as THREE from 'three';
import { NOISE_GLSL, LIGHT_GLSL, NT } from './Cave.js';

/**
 * THE EYE. Not a texture and not a glowing disc: a real eyeball (a sphere with a procedural iris and a slit pupil, and a wet cornea that
 * mirrors the cave) seated in a socket of dark skin, covered by thick irregular eyelids that open as geometry.
 *
 *   head patch   a polar grid, dense around the lids, displaced in the vertex shader: a dome that falls away into the dark, a shell that hugs the
 *                eyeball, a heavy brow, a rolled lid margin that dips onto the eyeball, and creases. The opening itself is cut analytically
 *                (alpha-to-coverage, so the edge is anti-aliased by the MSAA of the post target). Scales are cellular, fine at the lids and growing
 *                into the dark. Almost nothing lights the skin: the iris lights the margin of the lids, a hand's width of it, and that is all.
 *   eyeball      iris (radial fibres, a scalloped collarette with a bright rim, crypts, a limbal ring) about a vertical slit; its axis is the gaze.
 *                The cornea is a separate layer in the same shader: it does not turn with the gaze, it mirrors the cave (a small reflection render
 *                of the bridge, the walkers and the torches, from the eye's own position) and it shows each torch as a bright flame-shaped glint.
 *
 * Local units: the eyeball has radius RE; the group is scaled by ES to make it enormous. +z is out of the head, towards the lens.
 */
export const RE = 30;
export const ES = 1.5;
export const AW = 28;

const APERTURE = /* glsl */ `
uniform float uOpenU;   // the upper lid: 0 closed ... 1 open (a little over on the overshoot)
uniform float uOpenL;   // the lower lid moves less and later
const float RE = ${RE.toFixed(1)};
const float AW = ${AW.toFixed(1)};
float sq(float x) { return x * x; }
float yUp(float xn, float x) {
  float s = max(1.0 - xn * xn, 0.0);
  float droop = 1.0 - 0.24 * smoothstep(0.0, 1.0, xn); // the outer half of the upper lid sags: a scowl
  return uOpenU * (26.0 * pow(s, 0.62) * (1.0 + 0.1 * xn) * droop - 1.2 * xn * xn + 1.0 * sin(x * 0.5 + 1.1));
}
float yLo(float xn, float x) {
  float s = max(1.0 - xn * xn, 0.0);
  return -uOpenL * (23.0 * pow(s, 0.7) * (1.0 - 0.1 * xn) + 0.7 * sin(x * 0.7 + 2.0));
}
// > 0 on the skin, < 0 inside the opening
float lidD(vec2 p) {
  float xn = clamp(p.x / AW, -1.0, 1.0);
  float dv = max(p.y - yUp(xn, p.x), yLo(xn, p.x) - p.y);
  float dx = (abs(p.x) - AW) * 0.7;
  return max(dv, dx);
}
`;

const HEAD_VERT = /* glsl */ `
${APERTURE}
uniform float uBreath;
varying vec3 vL;
varying vec3 vNW;
varying vec3 vWP;
float smax(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
float skinH(vec2 p) {
  float r2 = dot(p, p);
  float xn = clamp(p.x / AW, -1.0, 1.0);
  // the head: a broad dome that falls away to the sides and into the dark, with slow folds
  float dome = 7.0 - p.x * p.x / 260.0 - p.y * p.y / 330.0
    + 3.0 * sin(p.x * 0.05 + 1.3 * sin(p.y * 0.04 + 0.4)) * sin(p.y * 0.07 + 0.7)
    + 1.8 * sin(p.x * 0.12 + p.y * 0.09 + 2.0)
    + uBreath * exp(-r2 / 3200.0);
  // the lid margin rolls down onto the eyeball; further out the skin stands one lid-thickness proud of it
  float d = lidD(p);
  float tt = clamp(d / 3.8, 0.0, 1.0);
  float g = sqrt(max(1.0 - sq(1.0 - tt), 0.0));
  float RS = RE + 3.0 * (0.1 + 0.9 * g);
  float shell = sqrt(max(RS * RS - r2, 0.0));
  float yU = yUp(xn, p.x);
  float yL = yLo(xn, p.x);
  // supraocular brow overhanging the eye (it lifts as the eye opens), a lower ridge, and a bead behind the margin
  float brow = (10.0 + 3.0 * uOpenU) * exp(-sq((p.y - (yU + 11.0 + 2.0 * uOpenU)) / 7.0)) * (1.0 - smoothstep(0.3, 1.45, abs(xn - 0.1)));
  float jaw = 3.0 * exp(-sq((p.y - (yL - 9.5)) / 5.0)) * (1.0 - smoothstep(0.3, 1.2, abs(xn)));
  float bead = 0.8 * exp(-sq((d - 4.8) / 1.9));
  // creases in the skin, running round the opening
  float wr = 0.55 * sin(d * 1.3 + 0.9 * sin(p.x * 0.17)) * smoothstep(3.0, 8.0, d) * (1.0 - smoothstep(16.0, 30.0, d));
  return smax(dome, shell - 0.5, 3.0) + brow + jaw + bead + wr;
}
void main() {
  vec2 p = position.xy;
  float e = 0.18;
  float h = skinH(p);
  float hx = skinH(p + vec2(e, 0.0)) - skinH(p - vec2(e, 0.0));
  float hy = skinH(p + vec2(0.0, e)) - skinH(p - vec2(0.0, e));
  vNW = normalize(mat3(modelMatrix) * normalize(vec3(-hx / (2.0 * e), -hy / (2.0 * e), 1.0)));
  vL = vec3(p, h);
  vec4 wp = modelMatrix * vec4(vL, 1.0);
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HEAD_FRAG = /* glsl */ `
${NOISE_GLSL}
${LIGHT_GLSL}
${APERTURE}
uniform float uES;
varying vec3 vL;
varying vec3 vNW;
varying vec3 vWP;
vec2 hash22(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// cellular scales: x = distance to the nearest centre, y = to the second nearest, z = a random id
vec3 voro(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float f1 = 8.0;
  float f2 = 8.0;
  float id = 0.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o * 0.82 + 0.09 - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; id = hash21(n + g + 7.0); }
      else if (d < f2) f2 = d;
    }
  return vec3(sqrt(f1), sqrt(f2), id);
}
void main() {
  vec2 p = vL.xy;
  float d = lidD(p);
  float aa = max(fwidth(d) * 1.5, 0.02);
  float cov = smoothstep(0.0, aa, d);
  if (cov < 0.004) discard;

  // scales: two cell sizes one octave apart, cross-faded, so the cells keep their shape while they grow with the distance from the eye
  float rho = length(vec2(p.x / 1.35, p.y));
  float level = log2(max(rho, 10.0) / 10.0) * 0.8;
  float lf = floor(level);
  float lw = smoothstep(0.0, 1.0, level - lf);
  float szA = 1.0 * exp2(lf);
  float szB = szA * 2.0;
  float sz = mix(szA, szB, lw);
  vec3 vA = voro(p / szA + 3.0);
  vec3 vB = voro(p / szB + 7.0);
  vec3 v = mix(vA, vB, lw);
  float edge = v.y - v.x;
  float hs = smoothstep(0.0, 0.5, edge);
  float mid = fbm2(p * 0.05 + 4.0);
  float hgt = hs * 0.9 + 0.2 * fbm2(p * 0.9 / sz + 3.0) + 0.6 * (1.0 - abs(2.0 * fbm2(p * 0.09 + 9.0) - 1.0));

  // surface normal: the displaced geometry, plus the scales as a bump
  vec3 N = normalize(vNW);
  vec3 V = normalize(cameraPosition - vWP);
  vec3 dpx = dFdx(vWP);
  vec3 dpy = dFdy(vWP);
  float dhx = dFdx(hgt);
  float dhy = dFdy(hgt);
  vec3 r1 = cross(dpy, N);
  vec3 r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  N = normalize(abs(det) * N - 0.3 * sz * uES * grad);

  // albedo: near-black, with red-brown in some scales; wetter and redder at the margin
  float flesh = exp(-max(d, 0.0) / 2.1);
  float gap = smoothstep(0.0, 0.16, edge);
  vec3 base = mix(vec3(0.007, 0.005, 0.0042), vec3(0.04, 0.0155, 0.008), v.z * v.z) * (0.55 + 0.9 * mid);
  vec3 alb = base * (0.3 + 0.7 * gap) * (0.7 + 0.5 * hs);
  alb = mix(alb, vec3(0.05, 0.015, 0.01) * (0.6 + 0.8 * vnoise2(p * 2.0)), flesh * 0.75);
  float rough = mix(0.5, 0.2, flesh);
  // the crease between brow and lid is in shadow
  float ao = 1.0 - 0.55 * exp(-sq((d - 10.0) / 3.0)) - 0.3 * exp(-sq((d - 1.2) / 0.9)) * smoothstep(0.5, 6.0, uOpenU * 6.0);

  // light. The iris lights the margin of the lids, a hand's width of skin, and nothing else. The torches are nearly nothing out here.
  vec3 le = normalize(uEyePos - vWP);
  float gl = exp(-max(d, 0.0) / 3.2);
  float ndl = max(dot(N, le), 0.0) * 0.8 + 0.2 * max(N.z, 0.0);
  vec3 hh = normalize(le + V);
  float spec = pow(max(dot(N, hh), 0.0), mix(18.0, 90.0, 1.0 - rough)) * (1.0 - rough);
  vec3 col = uEyeCol * uEyeGlow * gl * (alb * ndl * 0.55 + vec3(spec * 0.08)) * ao;
  col += shadeCave(vWP, N, V, alb, rough) * ao * 0.5;
  float gN = clamp(uEyeGlow * 0.12, 0.0, 1.0);
  col += vec3(0.95, 0.2, 0.05) * gN * flesh * 0.035 * (0.6 + 0.8 * vnoise2(p * 1.3 + 2.0));   // blood-warm light through the thin margin
  col += alb * vec3(0.016, 0.0115, 0.0085) * uAmb * 0.25;
  col *= 1.0 - smoothstep(60.0, 170.0, rho);
  gl_FragColor = vec4(col, cov);
}
`;

const BALL_VERT = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWP;
varying vec3 vN;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BALL_FRAG = /* glsl */ `
${NOISE_GLSL}
${LIGHT_GLSL}
${APERTURE}
uniform vec2 uGaze;       // yaw, pitch of the iris axis, radians
uniform float uPupil;     // slit width: 0 a hair .. 1 wide open
uniform float uPupilH;    // slit half height, in iris radii
uniform float uIrisE;     // how much the iris gives out
uniform sampler2D uRefl;  // what the cornea sees: the cave from the eye's own position
uniform mat4 uReflVP;
uniform vec3 uReflO;
varying vec3 vLocal;
varying vec3 vWP;
varying vec3 vN;
void main() {
  vec3 dir = normalize(vLocal);
  float cy = cos(uGaze.x);
  float sy = sin(uGaze.x);
  float cp = cos(uGaze.y);
  float sp = sin(uGaze.y);
  vec3 ax = vec3(sy * cp, sp, cy * cp);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), ax));
  vec3 up = cross(ax, rt);
  const float IR = 0.80; // the iris reaches 53 degrees from its axis
  vec2 p = vec2(dot(dir, rt), dot(dir, up)) / IR;
  float zc = dot(dir, ax);
  float r = length(p);

  // the slit
  float yy = clamp(abs(p.y) / uPupilH, 0.0, 1.0);
  float lens = pow(max(1.0 - pow(yy, 1.8), 0.0), 0.85);
  float pw = mix(0.03, 0.4, uPupil) * lens;
  float outside = max(abs(p.x) - pw, abs(p.y) - uPupilH);
  float pa = fwidth(p.x) * 1.3 + 1e-4;
  float inPupil = 1.0 - smoothstep(-pa, pa, outside);

  // fibres run away from the slit: polar angle in a squashed metric so that they leave its flanks square-on
  vec2 ps = vec2(p.x, p.y * 0.55);
  float ang = atan(ps.y, ps.x);
  vec2 cs = vec2(cos(ang), sin(ang));
  float ds = clamp(max(outside, 0.0) / 0.95, 0.0, 1.0);
  float m = 0.55 * r + 0.45 * ds;
  // thousands of fine fibres: high angular frequency, low radial frequency, then contrast. They are not ruler-straight: the angle is
  // pushed about a little with the radius, so the streaks wander.
  float angw = ang + 0.006 * sin(m * 9.0 + 3.0 * vnoise3(vec3(cs * 3.0, m * 2.0)));
  vec2 cw = vec2(cos(angw), sin(angw));
  float fibA = vnoise3(vec3(cw * 24.0, m * 2.6)) * 0.3 + vnoise3(vec3(cw * 52.0, m * 4.0 + 7.0)) * 0.38 + vnoise3(vec3(cw * 100.0, m * 6.0 + 3.0)) * 0.32;
  float fibB = vnoise3(vec3(cw * 38.0, m * 3.4 + 21.0)) * 0.4 + vnoise3(vec3(cw * 92.0, m * 5.0 + 17.0)) * 0.6;
  fibA = clamp((fibA - 0.5) * 2.1 + 0.5, 0.0, 1.0);
  fibB = clamp((fibB - 0.5) * 2.1 + 0.5, 0.0, 1.0);
  float tone = 0.6 + 0.8 * vnoise3(vec3(cs * 3.0, m * 2.0 + 30.0));                          // broad lighter and darker regions
  float crn = vnoise3(vec3(cs * 90.0, m * 9.0 + 50.0));                                      // crypts: thin, radially elongated dark clefts, outlined in light
  float crypt = smoothstep(0.62, 0.74, crn);
  float contour = exp(-sq((crn - 0.62) / 0.02));
  // a scalloped collarette divides the bright inner iris from the darker outer one
  float lobe = 0.66 + 0.035 * abs(sin(ang * 11.0 + 1.7 * vnoise3(vec3(cs * 2.0, 5.0)))) + 0.025 * (vnoise3(vec3(cs * 6.0, 11.0)) - 0.5);
  float zin = 1.0 - smoothstep(lobe - 0.012, lobe + 0.012, m);
  vec3 gold = vec3(0.85, 0.34, 0.05);
  vec3 orange = vec3(0.75, 0.15, 0.02);
  vec3 inner = mix(gold, orange, smoothstep(0.02, lobe, m)) * (0.22 + 1.2 * fibA) * tone;
  inner = mix(inner, vec3(0.95, 0.5, 0.1) * 0.7, smoothstep(0.7, 0.86, fibA) * 0.35);
  inner *= 1.0 - 0.4 * crypt * smoothstep(0.12, 0.35, m);
  inner += vec3(0.6, 0.72, 0.16) * 0.2 * contour * smoothstep(0.1, 0.3, m);
  vec3 outer = mix(vec3(0.4, 0.085, 0.015), vec3(0.03, 0.025, 0.03), smoothstep(lobe, 1.0, m)) * (0.18 + 1.4 * fibB) * (0.7 + 0.5 * tone);
  outer += vec3(0.7, 0.15, 0.025) * smoothstep(0.66, 0.84, fibB) * (1.0 - smoothstep(0.72, 1.0, m)) * 0.45;
  outer += vec3(0.55, 0.65, 0.14) * 0.1 * contour * (1.0 - smoothstep(0.8, 1.0, m));
  vec3 iris = mix(outer, inner, zin);
  iris += vec3(0.65, 0.75, 0.18) * 0.3 * exp(-sq((m - lobe) / 0.008));                        // the collarette's rim: yellow-green
  iris += vec3(0.7, 0.4, 0.08) * 0.1 * exp(-sq((m - lobe + 0.05) / 0.018)) * zin;              // and a second, fainter one inside it
  iris += vec3(0.65, 0.78, 0.2) * 0.3 * exp(-sq(max(outside, 0.0) / 0.012));                   // the bright ring at the pupil edge
  iris = mix(iris, vec3(0.012, 0.01, 0.012), smoothstep(0.9, 1.0, r));                         // limbal ring
  iris *= 1.0 - inPupil;
  // the white of a snake's eye is not white: dark, blue-grey in the shade, red-brown where it is not, with a few vessels
  vec3 sclera = mix(vec3(0.014, 0.008, 0.007), vec3(0.05, 0.016, 0.01), fbm2(p * 3.0 + 1.0));
  sclera += vec3(0.08, 0.012, 0.006) * smoothstep(0.62, 0.7, vnoise3(vec3(cs * 9.0, r * 3.0 + 40.0)));
  float isIris = (1.0 - smoothstep(0.97, 1.02, r)) * step(0.0, zc);
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vWP);
  float NV = max(dot(N, V), 0.0);

  // the lids shade the eye: darker towards the opening's edge
  float dIn = -lidD(vLocal.xy);
  float lidShade = 0.2 + 0.8 * smoothstep(0.0, 9.0, dIn);
  vec3 body = mix(sclera, iris * uIrisE * (1.0 - 0.4 * sq(1.0 - NV)), isIris) * lidShade;

  // the cornea: a wet mirror. First the cave itself, seen from the eye: the bridge, the walkers, the torches
  N = normalize(N + 0.002 * (vec3(vnoise3(vWP * 0.33), vnoise3(vWP * 0.33 + 5.0), vnoise3(vWP * 0.33 + 9.0)) - 0.5));
  vec3 R = reflect(-V, N);
  vec4 pc = uReflVP * vec4(uReflO + R * 100.0, 1.0);
  vec3 env = vec3(0.0);
  if (pc.w > 0.0) {
    vec2 ruv = pc.xy / pc.w * 0.5 + 0.5;
    float fe = smoothstep(0.0, 0.07, min(min(ruv.x, 1.0 - ruv.x), min(ruv.y, 1.0 - ruv.y)));
    env = texture2D(uRefl, ruv).rgb * fe;
  }
  // then each torch as a flame-shaped glint (taller than wide) where the half-vector between it and the lens meets the normal. The lateral
  // spread of the torches is exaggerated so that seven flames read as seven, not as one smear.
  vec3 T1 = normalize(cross(vec3(0.0, 1.0, 0.0), N));
  vec3 T2 = cross(N, T1);
  vec3 refl = vec3(0.0);
  for (int i = 0; i < ${NT}; i++) {
    vec3 Tp = uTorchPos[i];
    Tp.x = cameraPosition.x + (Tp.x - cameraPosition.x) * 5.0;
    Tp.y = cameraPosition.y + (Tp.y - cameraPosition.y) * 2.5;
    vec3 L = normalize(Tp - vWP);
    vec3 e = normalize(L + V) - N;
    float ex = dot(e, T1);
    float ey = dot(e, T2);
    float tight = exp(-(ex * ex / 0.000121 + ey * ey / 0.000784));
    float broad = exp(-(ex * ex + ey * ey) / 0.0025);
    refl += uTorchCol * uTorchI[i] * (tight * 6.5 + broad * 0.04);
  }
  float F = 0.1 + 0.9 * pow(1.0 - NV, 4.0);
  vec3 col = body + (refl + env * (0.8 + 0.8 * inPupil)) * mix(0.3, 1.0, F);   // the dark of the pupil shows the cave in it, as a wet mirror does
  // a thin, bright meniscus of tears along the lower lid
  float tear = exp(-sq((dIn - 0.5) / 0.55)) * step(0.0, -vLocal.y) * smoothstep(0.0, 0.25, uOpenL);
  col += vec3(0.5, 0.2, 0.07) * tear * (0.12 + 0.5 * clamp(uEyeGlow * 0.1, 0.0, 1.0));
  col += vec3(0.28, 0.06, 0.014) * pow(1.0 - NV, 3.0) * clamp(uEyeGlow * 0.12, 0.0, 1.0) * 0.4;   // the wet edge of the eye
  col += vec3(0.0006, 0.0003, 0.0002) * uAmb;
  gl_FragColor = vec4(col, 1.0);
}
`;

const EYE = () => ({
  uOpenU: { value: 0 },
  uOpenL: { value: 0 },
  uBreath: { value: 0 },
  uGaze: { value: new THREE.Vector2(0.3, 0.06) },
  uPupil: { value: 0.8 },
  uPupilH: { value: 0.74 },
  uIrisE: { value: 0.6 },
  uES: { value: ES },
  uRefl: { value: null },
  uReflVP: { value: new THREE.Matrix4() },
  uReflO: { value: new THREE.Vector3() },
});

function headGeometry() {
  const rho = [];
  for (let i = 0; i <= 14; i++) rho.push((8 * i) / 14);
  for (let i = 1; i <= 112; i++) rho.push(8 + (30 * i) / 112); // 0.27 apart across the lids: the margin has to be smooth
  for (let i = 1; i <= 72; i++) rho.push(38 * Math.pow(4.6, i / 72));
  const NA = 320;
  const NR = rho.length;
  const pos = new Float32Array(NR * NA * 3);
  for (let k = 0; k < NR; k++)
    for (let j = 0; j < NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const o = (k * NA + j) * 3;
      pos[o] = rho[k] * Math.cos(a) * 1.35;
      pos[o + 1] = rho[k] * Math.sin(a);
      pos[o + 2] = 0;
    }
  const idx = new Uint32Array((NR - 1) * NA * 6);
  let q = 0;
  for (let k = 0; k < NR - 1; k++)
    for (let j = 0; j < NA; j++) {
      const j1 = (j + 1) % NA;
      const a = k * NA + j;
      const b = k * NA + j1;
      const c = (k + 1) * NA + j;
      const d = (k + 1) * NA + j1;
      idx[q++] = a; idx[q++] = b; idx[q++] = c;
      idx[q++] = b; idx[q++] = d; idx[q++] = c;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

export function buildEye(U) {
  const E = EYE();
  const group = new THREE.Group();
  group.scale.setScalar(ES);
  group.rotation.set(-0.02, 0.04, -0.07);

  const head = new THREE.Mesh(
    headGeometry(),
    new THREE.ShaderMaterial({ uniforms: { ...U, ...E }, vertexShader: HEAD_VERT, fragmentShader: HEAD_FRAG, alphaToCoverage: true, side: THREE.DoubleSide }),
  );
  head.frustumCulled = false;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(RE, 128, 96),
    new THREE.ShaderMaterial({ uniforms: { ...U, ...E }, vertexShader: BALL_VERT, fragmentShader: BALL_FRAG }),
  );
  ball.frustumCulled = false;
  group.add(ball, head);

  return {
    group,
    E,
    set(o) {
      E.uOpenU.value = o.openU;
      E.uOpenL.value = o.openL;
      E.uBreath.value = o.breath;
      E.uGaze.value.set(o.yaw, o.pitch);
      E.uPupil.value = o.pupil;
      E.uPupilH.value = o.pupilH;
      E.uIrisE.value = o.iris;
    },
  };
}
