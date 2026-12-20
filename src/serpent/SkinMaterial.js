import * as THREE from 'three';
import { HEAD, SCALE, HEAD_TABLE_DS, headSectionTable } from './profile.js';
import { NSP, NC, speciesUniforms } from './species.js';

const SP_U = speciesUniforms(); // one palette table shared by every snake

/**
 * SKIN - FIRST PASS (pulled forward from Gate 3 at the user's request to match reference R1).
 * The vertex stage is the real one: it extrudes the body from the baked spine texture, builds exact analytic
 * normals and applies the soft-body contact flattening.
 * The fragment stage is a first-pass PROCEDURAL scale model, not final:
 *   - staggered, overlapping dorsal/lateral scales (free edge overhangs the next row, like shingles), analytic bump
 *   - fixed column count around the body (scales shrink with the radius); rows come from the baked spine coordinate
 *   - wide ventral scutes, per-scale tint, teal free-edge accents on the flanks, scattered cream flecks
 *   - distance LOD: below ~3 px per scale the detail fades to the mean colour (no shimmer)
 * Palette and pattern are visual targets taken from reference R1 (never sampled from it).
 *
 * GATE 2 - HEAD, NECK, TAIL (procedural; a sourced head stays the upgrade path):
 *   - the head is still the SAME extrusion (one continuous surface): over the first HEAD.sEnd body diameters the section
 *     turns into a flat-roofed, wide-cheeked head section (profile.js headSectionTable) and surface features are added as
 *     displacement in (s, angle) surface coordinates: spectacle dome + orbital groove + brow ridge, nostril pits, the lip
 *     groove with a set-back lower jaw, the chin groove. Normals over the head are exact central differences of the
 *     full surface function (the bumps included).
 *   - the fragment stage paints the same features: gold iris with a vertical-slit pupil under a glossy spectacle,
 *     fine irregular skull scales (Voronoi plates), plated supra/infralabials with dark labial pits, plated chin.
 *   - tail: blunt rounded tip with a cream tint, paired sub-caudal scutes behind the cloacal vent.
 */

const HT = headSectionTable();
const farr = (name, a) => `const float ${name}[${a.length}] = float[${a.length}](${a.map((v) => v.toFixed(4)).join(',')});`;

// shared by the vertex stage (geometry) and the fragment stage (painting): ONE definition of where each feature sits
const HEAD_COMMON = /* glsl */ `
${farr('HKD', HT.kD)}
${farr('HKV', HT.kV)}
${farr('HEX', HT.ex)}
const float HDS = ${HEAD_TABLE_DS.toFixed(3)};
const float HIMAX = ${(HT.kD.length - 2).toFixed(1)} + 0.9999;
const float HEND = ${HEAD.sEnd.toFixed(3)};
const float HTAU = 6.28318530718;
const float HPI = 3.14159265359;

// surface coordinates of the head: s = arclength from the snout, t = angle from the dorsal midline (0 roof .. PI chin)
const float EYE_S = 0.43;      // eye position along the head
const float EYE_T = 1.02;      // ... and round the head (rad from the dorsal midline)
const float EYE_R = 0.052;     // spectacle radius (D)
const vec2  NOS = vec2(0.150, 0.92);   // nostril (s, t)

float sq(float x) { return x * x; }
float sgp(float v, float e) { return sign(v) * pow(abs(v), e); }
float hmask(float s) { return 1.0 - smoothstep(HEND * 0.55, HEND, s); }
void hidx(float s, out int i, out float f) {
  float t = clamp(s / HDS, 0.0, HIMAX);
  i = int(t);
  f = t - float(i);
}
float hKD(float s) { int i; float f; hidx(s, i, f); return mix(HKD[i], HKD[i + 1], f); }
float hKV(float s) { int i; float f; hidx(s, i, f); return mix(HKV[i], HKV[i + 1], f); }
float hEX(float s) { int i; float f; hidx(s, i, f); return mix(HEX[i], HEX[i + 1], f); }
float thSgn(float phi) { return mod(phi - HTAU + HPI, HTAU) - HPI; }        // signed angle from the dorsal midline, wrapped
// TRUE arc length (D) along the head section from the dorsal midline to the angle t. The super-ellipse is parametrised by
// angle, which is wildly non-uniform on a flat roof, so every surface feature is placed in arc length, not in angle.
float arcOf(float t, float s, float r0) {
  float ex = hEX(s);
  float kd = hKD(s);
  float kv = hKV(s);
  float acc = 0.0;
  vec2 pv = vec2(kd, 0.0);
  for (int k = 1; k <= 24; k++) {
    float u = float(k) / 24.0;
    float tk = t * u * u;                       // samples cluster at the roof centre, where the section turns fastest
    float c = cos(tk);
    float kk = mix(kv, kd, smoothstep(-0.35, 0.35, c));
    vec2 pk = vec2(sgp(c, ex) * kk, sgp(sin(tk), ex));
    acc += length(pk - pv);
    pv = pk;
  }
  return acc * r0;
}
float lipT(float s) { return 2.30 + 0.13 * smoothstep(0.7, 1.25, s); }      // mouth line, dipping at the jaw corner

// animated head state (Animation.js): blink per eye (0 open .. 1 closed), jaw (0 closed .. 1 open for a flick), pupil dilation, eye look
uniform vec2 uBlink;
uniform float uJaw;
uniform float uPupil;
uniform vec2 uEyeLook;
`;

/** Head and neck pose as a rigid-ish bend about a pivot at the head/neck junction; shared by the skin and the tongue. */
export const POSE_GLSL = /* glsl */ `
uniform vec3 uHPivot;      // rest position of the pivot ring (s = 4 D)
uniform vec3 uHYawAx;      // yaw axis (dorsal at the pivot)
uniform vec3 uHPitchAx;    // pitch axis (lateral at the pivot); positive angle lifts the snout
uniform vec4 uHPose;       // head yaw, head pitch, neck yaw, neck pitch (radians); the neck follows the head with a delay
vec3 rotAxis(vec3 v, vec3 ax, float a) {
  float c = cos(a);
  float sn = sin(a);
  return v * c + cross(ax, v) * sn + ax * (dot(ax, v) * (1.0 - c));
}
vec2 poseAt(float s) {
  float w = 1.0 - smoothstep(4.0, 9.0, s);                       // the bend fades out down the neck
  return mix(uHPose.xy, uHPose.zw, smoothstep(1.0, 8.0, s)) * w;
}
vec3 poseRot(vec3 v, vec2 a) { return rotAxis(rotAxis(v, uHPitchAx, a.y), uHYawAx, a.x); }
void applyPose(inout vec3 P, inout vec3 N, inout vec3 T, float s) {
  vec2 a = poseAt(s);
  if (abs(a.x) + abs(a.y) < 1e-7) return;
  P = uHPivot + poseRot(P - uHPivot, a);
  N = poseRot(N, a);
  T = poseRot(T, a);
}
`;

const SPINE_VERT_COMMON = /* glsl */ `
uniform highp sampler2D uSpine;
uniform highp sampler2D uAO;
uniform int uCount;
uniform float uAOBins;
uniform float uTime;
uniform float uBreathAmp;
uniform float uBreathPh;      // breath phase in cycles (integrated on the CPU so the rate can drift)
uniform vec4 uRip0;           // muscular ripples: (centre s, sigma, amplitude, travel direction)
uniform vec4 uRip1;
uniform vec4 uRip2;
uniform float uDrift;         // amplitude of the slow coil drift (D)
uniform float uLength;
uniform vec4 uBody;           // hood: amount 0..1, start s, length, width gain
uniform vec4 uBody2;          // tail paddle amount 0..1 (sea snake), ...
${POSE_GLSL}
float hoodShape(float s) {
  float x = clamp((s - uBody.y) / max(uBody.z, 0.1), 0.0, 1.0);
  if (x <= 0.0 || x >= 1.0) return 0.0;
  return pow(max(sin(3.14159265 * pow(x, 0.62)), 0.0), 0.85);
}
attribute vec2 aRP;           // x = ring index, y = angle phi (PI..3PI); phi = 2PI is the dorsal midline
varying float vS;             // arclength from the snout
varying float vAO;            // baked ambient visibility
varying float vHF;            // head factor (bake)
varying float vR0;            // section half-width at this ring
varying float vPhi;
varying float vU;             // baked scale-row coordinate
varying vec3 vTw;             // body tangent (world)

const float TAU = 6.28318530718;
const float PI_ = 3.14159265359;

vec4 sp(int row, int i) { return texelFetch(uSpine, ivec2(clamp(i, 0, uCount - 1), row), 0); }
float angDiff(float a, float b) { return mod(a - b + PI_, TAU) - PI_; }
${HEAD_COMMON}

void facet(vec3 f, float phi, float rr, inout float k, inout float bulge) {
  float d = f.y / max(rr, 1e-4);
  if (d <= 0.0) return;
  float da = angDiff(phi, f.x);
  float t = da / max(f.z, 1e-3);
  k += d * exp(-t * t);
  float tb = (abs(da) - 1.5708) / 0.8;       // area-preserving bulge to the sides of the flat
  bulge += 0.35 * d * exp(-tb * tb);
}

// cross-section point in the (N, B) plane, N = dorsal, B = lateral. Body: a slightly squared pipe with a flatter belly.
// Head / neck (hmask): flat-roofed super-ellipse, lower than wide, shallower lower jaw (headSectionTable).
vec2 sectionXY(float phi, float s, float rr, vec3 f1, vec3 f2, vec3 f3) {
  float c = cos(phi);
  float sn = sin(phi);
  vec2 q = vec2(sgp(c, 0.88) * mix(1.0, 0.9, smoothstep(0.2, -0.6, c)), sgp(sn, 0.88));
  float hm = hmask(s);
  if (hm > 0.0) {
    float ex = hEX(s);
    float kk = mix(hKV(s), hKD(s), smoothstep(-0.35, 0.35, c));
    q = mix(q, vec2(sgp(c, ex) * kk, sgp(sn, ex)), hm);
  }
  float k = 0.0;
  float bulge = 0.0;
  facet(f1, phi, rr, k, bulge);
  facet(f2, phi, rr, k, bulge);
  facet(f3, phi, rr, k, bulge);
  vec2 qq = q * clamp(1.0 - k + bulge, 0.55, 1.15);
  float hd = uBody.x * hoodShape(s);
  if (hd > 0.0) {
    qq.y *= 1.0 + hd * uBody.w;                    // the ribs spread: wide across (B) ...
    qq.x *= 1.0 - 0.50 * hd * min(1.0, 0.5 * uBody.w);   // ... and flat front to back (N)
  }
  float pd = uBody2.x * smoothstep(0.60 * uLength, 0.90 * uLength, s);
  if (pd > 0.0) {
    qq.x *= 1.0 + 1.5 * pd;                        // an oar-shaped tail: deep ...
    qq.y *= 1.0 - 0.50 * pd;                       // ... and thin
  }
  return qq;
}

// surface features of the head as a radial displacement (D). Fragment stage paints the same features.
float headBump(float phi, float s, float r0) {
  float t = abs(thSgn(phi));
  float a = arcOf(t, s, r0);
  float aEye = arcOf(EYE_T, s, r0);
  float aNos = arcOf(NOS.y, s, r0);
  float aLip = arcOf(lipT(s), s, r0);
  float aPi = arcOf(HPI, s, r0);
  float b = 0.0;
  // eye: spectacle dome with an orbital groove round it, and the brow ridge above
  vec2 de = vec2(s - EYE_S, a - aEye);
  float er = length(de);
  float eu = er / EYE_R;
  float blk = thSgn(phi) >= 0.0 ? uBlink.x : uBlink.y;
  b += 0.034 * (1.0 - 0.45 * blk) * pow(clamp(1.0 - eu * eu, 0.0, 1.0), 0.5);   // a blink pulls the spectacle back a little
  b -= 0.009 * exp(-sq((er - EYE_R * 1.30) / 0.015));
  vec2 db = vec2((s - EYE_S - 0.05) / 0.24, (a - aEye + 0.098) / 0.036);
  b += 0.022 * exp(-dot(db, db));
  // nostril pit
  vec2 dn = vec2((s - NOS.x) / 0.034, (a - aNos) / 0.019);
  b -= 0.016 * exp(-dot(dn, dn));
  // lip groove, with the lower jaw set back under the upper lip
  float lt = lipT(s);
  float lipOn = smoothstep(0.03, 0.12, s) * (1.0 - smoothstep(1.25, 1.45, s));
  b -= 0.010 * lipOn * exp(-sq((a - aLip) / 0.013));
  b -= 0.017 * smoothstep(lt, lt + 0.16, t) * smoothstep(0.03, 0.16, s) * (1.0 - smoothstep(1.2, 1.9, s));
  // chin groove along the ventral midline
  b -= 0.0055 * smoothstep(0.12, 0.3, s) * (1.0 - smoothstep(0.95, 1.3, s)) * exp(-sq((aPi - a) / 0.014));
  return b * hmask(s);
}

struct Ring { vec3 C; float r0; vec3 T; float s; vec3 N; float hf; vec3 f1; vec3 f2; vec3 f3; float u; };
Ring ringAt(int i) {
  Ring R;
  vec4 a0 = sp(0, i); vec4 b0 = sp(1, i); vec4 c0 = sp(2, i);
  vec4 r3 = sp(3, i); vec4 r4 = sp(4, i); vec4 r5 = sp(5, i);
  R.C = a0.xyz; R.r0 = a0.w; R.T = b0.xyz; R.s = b0.w; R.N = c0.xyz; R.hf = c0.w;
  R.f1 = r3.xyz;
  R.f2 = vec3(r3.w, r4.x, r4.y);
  R.f3 = vec3(r4.z, r4.w, r5.x);
  R.u = r5.y;
  return R;
}
vec3 surfP(Ring R, float phi, float br) {
  vec3 B = cross(R.T, R.N);
  vec2 q = sectionXY(phi, R.s, R.r0, R.f1, R.f2, R.f3);
  vec3 qv = q.x * R.N + q.y * B;
  vec3 P = R.C + (R.r0 * br) * qv;
  if (R.s < HEND) {
    P += (headBump(phi, R.s, R.r0) / max(length(q), 1e-3)) * qv;
    // lower jaw: everything below the mouth line swings down about a hinge at the jaw corner (s ~ 1.9 D); front moves most
    float tj = abs(thSgn(phi));
    float wLow = smoothstep(lipT(R.s) - 0.05, lipT(R.s) + 0.24, tj);
    P -= R.N * (uJaw * 0.036 * wLow * clamp((1.9 - R.s) / 1.9, 0.0, 1.0));
  }
  return P;
}

vec3 gP;
vec3 gN;

void spineEval() {
  int i = int(aRP.x + 0.5);
  Ring R = ringAt(i);
  // BREATHING: an asymmetric slow cycle (inhale, hold, exhale, rest) that rolls along the body with a small lag; the chest
  // (the front third) moves most. MUSCLE RIPPLES: up to three slow travelling bulges with a thinning behind them.
  float bph = fract(uBreathPh - R.s * 0.010);
  float bshape = smoothstep(0.0, 0.38, bph) * (1.0 - smoothstep(0.46, 0.92, bph)) - 0.40;
  float chest = mix(0.55, 1.0, smoothstep(2.0, 12.0, R.s) * (1.0 - smoothstep(38.0, 62.0, R.s)));
  float br = 1.0 + uBreathAmp * chest * bshape;
  {
    vec4 rp[3] = vec4[3](uRip0, uRip1, uRip2);
    for (int k = 0; k < 3; k++) {
      float x = (R.s - rp[k].x) / max(rp[k].y, 0.05);
      br += rp[k].z * (exp(-x * x) - 0.35 * exp(-sq(x + rp[k].w * 1.6)));
    }
  }
  float phi = aRP.y;

  if (R.s < HEND) {
    // head and neck: exact normal from central differences of the FULL surface function (features included)
    Ring Rp = ringAt(i - 1);
    Ring Rn = ringAt(i + 1);
    gP = surfP(R, phi, br);
    float e = 0.012;
    vec3 dPdphi = surfP(R, phi + e, br) - surfP(R, phi - e, br);
    vec3 dPds = surfP(Rn, phi, br) - surfP(Rp, phi, br);
    vec3 n = cross(dPdphi, dPds);
    float l = length(n);
    gN = (l < 1e-12) ? ((i == 0) ? -R.T : R.T) : n / l;
  } else {
    vec3 B = cross(R.T, R.N);
    float r = R.r0 * br;
    vec2 q = sectionXY(phi, R.s, R.r0, R.f1, R.f2, R.f3);
    vec3 qv = q.x * R.N + q.y * B;
    gP = R.C + r * qv;

    // exact analytic normal = dP/dphi x dP/ds
    Ring Rp = ringAt(i - 1);
    Ring Rn = ringAt(i + 1);
    float e = 0.01;
    vec2 qa = sectionXY(phi + e, R.s, R.r0, R.f1, R.f2, R.f3);
    vec2 qb = sectionXY(phi - e, R.s, R.r0, R.f1, R.f2, R.f3);
    vec3 dPdphi = r * ((qa.x - qb.x) * R.N + (qa.y - qb.y) * B) / (2.0 * e);
    float ds = max(Rn.s - Rp.s, 1e-4);
    vec3 Nd = (Rn.N - Rp.N) / ds;
    vec3 Bd = (cross(Rn.T, Rn.N) - cross(Rp.T, Rp.N)) / ds;
    float rd = ((Rn.r0 - Rp.r0) / ds) * br;
    vec3 dPds = R.T + rd * qv + r * (q.x * Nd + q.y * Bd);
    if (uBody.x > 0.001 || uBody2.x > 0.001) {
      float es = 0.03;   // the section itself changes along the body here (hood, paddle): add its derivative
      vec2 dq = (sectionXY(phi, R.s + es, R.r0, R.f1, R.f2, R.f3) - sectionXY(phi, R.s - es, R.r0, R.f1, R.f2, R.f3)) / (2.0 * es);
      dPds += r * (dq.x * R.N + dq.y * B);
    }
    vec3 n = cross(dPdphi, dPds);
    float l = length(n);
    gN = (l < 1e-10) ? R.T : n / l;
  }

  // very slow, very small drift of the coils (heavy: long periods, tiny amplitude, faded out over the head and neck)
  if (uDrift > 0.0) {
    vec3 Bd = cross(R.T, R.N);
    float wd = smoothstep(3.5, 10.0, R.s);
    gP += wd * uDrift * (R.N * sin(uTime * 0.37 + R.s * 0.53) + Bd * sin(uTime * 0.29 + R.s * 0.41 + 1.7));
  }
  vec3 tw = R.T;
  applyPose(gP, gN, tw, R.s);

  vS = R.s;
  vHF = R.hf;
  vPhi = phi;
  vU = R.u;
  vR0 = R.r0;
  vTw = tw;
  vAO = texture(uAO, vec2((aRP.x + 0.5) / float(uCount), fract(phi / TAU) + 0.5 / uAOBins)).r;
}
`;

const SKIN_FRAG_COMMON = /* glsl */ `
varying float vS; varying float vAO; varying float vHF; varying float vR0; varying float vPhi; varying float vU; varying vec3 vTw;
uniform float uDebug; uniform float uLength; uniform float uAOStrength; uniform float uAOPower;
uniform float uScaleBump; uniform float uScaleOn;
uniform vec3 uRimColor; uniform float uRimK; uniform vec3 uRimDirV;
uniform float uTime;
uniform vec4 uBody; uniform vec4 uBody2;
uniform vec3 uSpCol[${NSP * NC}];
uniform vec4 uSpPar[${NSP * 4}];
uniform float uSpecies;     // which skin this snake wears
uniform vec2 uMorph;        // x: 0..1, a wave that turns the skin into the whole table of skins, head to tail (the finale)
${HEAD_COMMON}

const float TAU_ = 6.28318530718;
const float PI2_ = 3.14159265359;
const float NCOL = ${SCALE.cols.toFixed(1)};
const float TIPA = 0.42;      // how far a scale's free edge overhangs into the next row

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
// value noise and its analytic gradient: (value, d/dx, d/dy)
vec3 vnoiseD(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f);
  vec2 dw = 6.0 * f * (1.0 - f);
  float a = h21(i); float b = h21(i + vec2(1.0, 0.0)); float c = h21(i + vec2(0.0, 1.0)); float d = h21(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * w.x + (c - a) * w.y + k * w.x * w.y,
              dw.x * ((b - a) + k * w.y),
              dw.y * ((c - a) + k * w.x));
}

// height of one scale in its local frame: x in [-1,1] across, y in [0, 1+TIPA] along (towards the tail)
float scaleH(vec2 q) {
  float dome = 1.0 - 0.50 * q.x * q.x;
  float ramp = 0.45 * smoothstep(0.0, 0.50, q.y) + 0.55 * smoothstep(0.0, 1.15, q.y);   // short tucked base, then a long gentle rise to the free edge
  float crown = 1.0 - 0.14 * smoothstep(0.7, 1.45, q.y);
  float keel = 0.07 * exp(-q.x * q.x * 12.0) * smoothstep(0.25, 0.9, q.y);   // smooth, faint keel: no hard crease down the middle
  return (dome * crown + keel) * ramp;
}
vec2 scaleGrad(vec2 q) {
  const float e = 0.04;
  return vec2(scaleH(q + vec2(e, 0.0)) - scaleH(q - vec2(e, 0.0)), scaleH(q + vec2(0.0, e)) - scaleH(q - vec2(0.0, e))) / (2.0 * e);
}

// ---- species: the palette and pattern layers of the skin in force at this fragment
const int C_DOR = 0; const int C_FLA = 1; const int C_YEL = 2; const int C_ACC = 3; const int C_CREAM = 4; const int C_BELA = 5; const int C_BELB = 6; const int C_BELE = 7;
const int C_LABA = 8; const int C_LABB = 9; const int C_IRA = 10; const int C_IRB = 11; const int C_BNDB = 12; const int C_BNDC = 13; const int C_INFA = 14; const int C_INFB = 15; const int C_CHA = 16; const int C_CHB = 17;
struct Sp { vec3 c[${NC}]; vec4 p[4]; };
Sp G;
Sp spOf(int k) {
  Sp o;
  for (int i = 0; i < ${NC}; i++) o.c[i] = uSpCol[k * ${NC} + i];
  for (int i = 0; i < 4; i++) o.p[i] = uSpPar[k * 4 + i];
  return o;
}
Sp spMix(Sp a, Sp b, float t) {
  Sp o;
  for (int i = 0; i < ${NC}; i++) o.c[i] = mix(a.c[i], b.c[i], t);
  for (int i = 0; i < 4; i++) o.p[i] = mix(a.p[i], b.p[i], t);
  return o;
}
void setupSpecies() {
  int k0 = int(uSpecies + 0.5);
  G = spOf(k0);
  if (uMorph.x > 0.001) {
    float f = clamp(vS / uLength, 0.0, 0.9999);
    float w = smoothstep(0.0, 0.10, uMorph.x * 1.10 - f);       // the wave front: 0 ahead of it, 1 behind it
    float x = f * float(${NSP});
    int i0 = int(floor(x));
    float bl = smoothstep(0.78, 1.0, x - float(i0));
    Sp a = spOf(i0);
    if (bl > 0.001 && i0 < ${NSP - 1}) a = spMix(a, spOf(i0 + 1), bl);
    G = spMix(G, a, w);
  }
}
vec3 gEmit;

vec3 gAlbedo;
vec2 gSlope;       // bump slope (along body, across body)
float gRough;
float gSpec;

vec2 h22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
// jittered-grid Voronoi: (distance to the nearest cell border, unit vector towards that border, cell hash)
vec4 vor(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  vec2 mg = vec2(0.0);
  vec2 mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.5 + 0.42 * sin(6.2831 * h22(n + g));
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  float bd = 8.0;
  vec2 bn = vec2(1.0, 0.0);
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = 0.5 + 0.42 * sin(6.2831 * h22(n + g));
      vec2 r = g + o - f;
      vec2 dv = r - mr;
      float dd = dot(dv, dv);
      if (dd > 1e-5) {
        float il = inversesqrt(dd);
        float b = dot(0.5 * (mr + r), dv * il);
        if (b < bd) { bd = b; bn = dv * il; }
      }
    }
  }
  return vec4(bd, bn, h21(n + mg + 3.7));
}

// GATE 2 head skin: painted in the same (s, angle) surface coordinates the vertex stage displaces.
void headSkin(float hm) {
  float tS = thSgn(vPhi);
  float t = abs(tS);
  float side = tS >= 0.0 ? 1.0 : 0.0;
  float a = arcOf(t, vS, vR0);
  float aEye = arcOf(EYE_T, vS, vR0);
  float aNos = arcOf(NOS.y, vS, vR0);
  float aLip = arcOf(lipT(vS), vS, vR0);
  float aPi = arcOf(HPI, vS, vR0);
  float lt = lipT(vS);
  vec2 P = vec2(vS, tS >= 0.0 ? a : -a);                                  // surface coordinates (D)
  float dl = aLip - a;                                    // > 0 above the mouth line, < 0 below it
  float lipOn = smoothstep(0.03, 0.12, vS) * (1.0 - smoothstep(1.25, 1.45, vS));

  // ---- zones: skull roof / supralabials / infralabials / chin
  float wTop = smoothstep(0.050, 0.078, dl);
  float wSup = smoothstep(-0.004, 0.005, dl) * (1.0 - smoothstep(0.050, 0.078, dl));
  float wInf = (1.0 - smoothstep(-0.005, 0.004, dl)) * smoothstep(-0.078, -0.052, dl);
  float wChin = 1.0 - smoothstep(-0.078, -0.052, dl);
  wTop += wSup * (1.0 - lipOn);                                 // past the jaw corner the lip plates give way to neck scales
  wSup *= lipOn;
  wChin += wInf * (1.0 - lipOn);
  wInf *= lipOn;
  float wSum = max(wTop + wSup + wInf + wChin, 1e-3);
  wTop /= wSum; wSup /= wSum; wInf /= wSum; wChin /= wSum;

  // ---- skull / cheek scales: small irregular plates, finer towards the neck
  float roofW = 1.0 - smoothstep(0.35, 0.95, t);                  // the skull roof carries the big head shields
  float cell = mix(mix(0.036, 0.060, roofW), 0.034, smoothstep(1.2, 3.2, vS));
  vec2 pc = P / vec2(cell * mix(1.0, 1.35, roofW), cell);
  vec4 vo = vor(pc);
  float lodH = 1.0 - smoothstep(0.25, 0.65, max(fwidth(pc.x), fwidth(pc.y)));
  float xd = vo.x / 0.34;
  float dDome = xd < 1.0 ? 6.0 * xd * (1.0 - xd) / 0.34 : 0.0;
  vec2 tiltTop = -vo.yz * dDome * 0.11;
  float hv = vo.w;

  vec3 cDor = G.c[C_DOR] * 1.12;
  vec3 cFla = G.c[C_FLA] * 1.06;
  vec3 cYel = G.c[C_YEL];
  vec3 cTeal = G.c[C_ACC];
  vec3 cTop = mix(cDor, cFla, smoothstep(0.2, 1.7, t));
  cTop = mix(cTop, cYel, 0.28 * hv * hv);
  cTop *= mix(0.80, 1.20, hv);
  cTop = mix(cTop, cTeal, 0.40 * G.p[0].x * step(0.88, hv) * smoothstep(0.7, 1.4, t));

  // ---- supralabials: tall plates with a dark labial pit on some of them
  float csS = vS / 0.074 + 0.31 * side;
  float fS = fract(csS);
  float sdS = (0.5 - abs(fS - 0.5)) * 0.074;
  float idS = floor(csS);
  float hS = h21(vec2(idS, side));
  vec3 cSup = mix(G.c[C_LABA], G.c[C_LABB], hS);
  float pitOn = step(0.52, h21(vec2(idS, side + 5.0))) * smoothstep(0.10, 0.16, vS) * (1.0 - smoothstep(1.05, 1.20, vS));
  vec2 dp = vec2((fS - 0.5) * 0.074 / 0.0056, (dl - 0.028) / 0.0038);
  float pit = (1.0 - smoothstep(0.65, 1.0, length(dp))) * pitOn;
  float seamS = 1.0 - smoothstep(0.0, 0.0068, sdS);
  float dDomeS = sdS < 0.020 ? 6.0 * (sdS / 0.020) * (1.0 - sdS / 0.020) / 0.020 : 0.0;
  vec2 tiltSup = vec2(dDomeS * (fS < 0.5 ? 1.0 : -1.0), 0.0) * 0.10;

  // ---- infralabials: lower, shorter plates
  float csI = vS / 0.062 + 0.57 * side;
  float sdI = (0.5 - abs(fract(csI) - 0.5)) * 0.062;
  float hI = h21(vec2(floor(csI), side + 9.0));
  vec3 cInfl = mix(G.c[C_INFA], G.c[C_INFB], hI);
  float seamI = 1.0 - smoothstep(0.0, 0.0060, sdI);

  // ---- chin and throat: wide transverse scutes with a mental groove down the middle
  vec4 vc = vec4(1.0, 0.0, 0.0, 0.5);
  if (wChin > 0.01) vc = vor(P / 0.036 + 7.3);                 // the throat is a mosaic of small scutes, not long ribs
  vec3 cChin = mix(G.c[C_CHA], G.c[C_CHB], vc.w);
  float seamC = 1.0 - smoothstep(0.0, 0.10, vc.x);
  float chinMid = exp(-sq((aPi - a) / 0.010)) * smoothstep(0.12, 0.30, vS) * (1.0 - smoothstep(0.95, 1.30, vS));

  // head shields on the roof: a median seam and chevron-shaped transverse seams (rostral / internasal / frontal / parietal)
  float yS = P.y;
  float cw = 1.0 - smoothstep(0.09, 0.19, abs(yS));            // the central head shield only: the cheeks stay fine-scaled
  float shield = exp(-sq(yS / 0.0040)) * smoothstep(0.12, 0.20, vS) * (1.0 - smoothstep(1.10, 1.30, vS));
  float chev = 0.0;
  chev += exp(-sq((vS - (0.19 + 0.7 * yS * yS)) / 0.0036));
  chev += exp(-sq((vS - (0.40 + 0.8 * yS * yS)) / 0.0036));
  chev += exp(-sq((vS - (0.68 + 0.9 * yS * yS)) / 0.0036));
  chev += exp(-sq((vS - (0.98 + 0.8 * yS * yS)) / 0.0036));
  shield = max(shield, chev * cw);
  vec3 col = cTop * wTop + cSup * wSup + cInfl * wInf + cChin * wChin;
  float seam = ((vo.x < 0.09 ? 1.0 - smoothstep(0.0, 0.09, vo.x) : 0.0) * (1.0 - 0.55 * roofW) + shield * roofW * 0.85) * wTop + seamS * wSup + seamI * wInf + seamC * wChin;
  float shade = 1.0 - 0.72 * clamp(seam, 0.0, 1.0) * lodH;
  shade *= 1.0 - 0.95 * pit * wSup;
  float lipLine = exp(-sq((a - aLip) / 0.0085)) * lipOn;
  shade *= 1.0 - 0.90 * lipLine;
  shade *= 1.0 - 0.65 * chinMid;
  vec2 slope = tiltTop * wTop + tiltSup * wSup;
  float rough = mix(0.46, 0.40, wSup + wInf + wChin);

  // ---- nostril: a dark pit on the side of the snout
  vec2 dn = vec2((vS - NOS.x) / 0.034, (a - aNos) / 0.019);
  float nos = 1.0 - smoothstep(0.50, 1.0, length(dn));
  shade *= 1.0 - 0.92 * nos;

  // ---- eye: glossy spectacle over a gold iris, vertical slit pupil, dark rim of skin round it
  vec2 de = vec2(vS - EYE_S, a - aEye);
  float er = length(de);
  float eyeW = 1.0 - smoothstep(EYE_R * 0.92, EYE_R * 1.0, er);
  float rimDark = exp(-sq((er - EYE_R * 1.22) / 0.014));
  float blkF = tS >= 0.0 ? uBlink.x : uBlink.y;
  vec2 pe = de / EYE_R;
  float pr = length(pe);
  vec2 pl = pe - uEyeLook * vec2(tS >= 0.0 ? 0.10 : -0.10, 0.07);                    // the iris and pupil drift a little within the spectacle with the gaze
  float pupW = mix(0.12, 0.30, uPupil) * (1.0 - 0.82 * blkF);    // the slit widens in the dark, and shuts to a hair on a blink
  float pup = 1.0 - smoothstep(0.84, 1.0, length(pl / vec2(pupW, 0.66 - 0.10 * blkF)));
  float ang = atan(pe.y, pe.x);
  vec3 iris = mix(G.c[C_IRA], G.c[C_IRB], smoothstep(0.15, 0.85, pr));
  iris *= (0.78 + 0.44 * vnoise(vec2(ang * 2.4 + 6.3, pr * 7.0))) * (1.0 - 0.32 * blkF);
  iris = mix(iris, lin(vec3(0.05, 0.045, 0.015)), smoothstep(0.80, 0.97, pr));
  vec3 eyeCol = mix(iris, vec3(0.0012), pup);
  col = mix(col, eyeCol, eyeW);
  shade = mix(shade * (1.0 - 0.50 * rimDark), 1.0, eyeW);
  slope *= 1.0 - eyeW;
  rough = mix(rough * G.p[3].x, 0.045, eyeW);

  gAlbedo = mix(gAlbedo, col * shade, hm);
  gSlope = mix(gSlope, slope * lodH * uScaleBump * (1.0 - eyeW), hm);
  gRough = mix(gRough, rough, hm);
}

void skin() {
  setupSpecies();
  gEmit = vec3(0.0);
  float th = abs(vPhi - TAU_);                       // 0 = dorsal .. PI = ventral
  float v = (vPhi - PI2_) / TAU_ * NCOL;
  float u = vU;
  float lod = 1.0 - smoothstep(0.22, 0.6, max(fwidth(u), fwidth(v)));

  // ---- dorsal / lateral shingle lattice (rows staggered by half a column)
  float ri = floor(u);
  float fy = u - ri;
  float riP = ri - 1.0;
  float vvP = v + 0.5 * mod(riP, 2.0);
  float cxP = fract(vvP) * 2.0 - 1.0;
  float tipP = TIPA * (1.0 - cxP * cxP);
  vec2 id; vec2 q; float edgeIn = 0.0; float edgeOut = 0.0;
  if (fy < tipP) {                                   // the previous row's free edge covers this spot
    id = vec2(riP, mod(floor(vvP), NCOL)); q = vec2(cxP, fy + 1.0); edgeIn = tipP - fy;
  } else {
    float vvC = v + 0.5 * mod(ri, 2.0);
    id = vec2(ri, mod(floor(vvC), NCOL)); q = vec2(fract(vvC) * 2.0 - 1.0, fy); edgeOut = fy - tipP;
  }
  vec2 g = scaleGrad(q);
  float hv = h21(id);
  float hv2 = h21(id + 17.3);
  float hv3 = h21(id + 41.9);
  float mlod = lod * (1.0 - smoothstep(0.014, 0.042, max(fwidth(u), fwidth(v))));   // micro-relief only where a scale spans enough pixels

  // fine surface of the keratin: pebbling plus a finer grain, in the scale's own coordinates (so it sticks to each scale)
  vec2 mp = q * vec2(5.5, 4.5) + id * 11.7;
  vec3 n1 = vnoiseD(mp);
  vec3 n2 = vnoiseD(mp * 2.7 + 5.3);
  float micro = n1.x * 0.65 + n2.x * 0.35;
  vec2 microG = (n1.yz * 0.65 + n2.yz * 0.35 * 2.7) * vec2(4.5, 5.5);       // (d/dx across, d/dy along) per unit q, roughly

  float flank = smoothstep(0.20 * PI2_, 0.55 * PI2_, th);
  // the lateral scales stop at a crisp, slightly wavy line where the broad ventral scutes begin
  float thb = th + 0.05 * (vnoise(vec2(vS * 2.2, 1.7)) - 0.5) + 0.012 * sin(vS * 9.0);
  float bellyW = smoothstep(0.685 * PI2_, 0.712 * PI2_, thb);
  float bCrease = exp(-sq((thb - 0.690 * PI2_) / (0.011 * PI2_)));

  // palette (sRGB): olive dorsal, lime flanks, teal accent, cream fleck, cream-yellow belly
  vec3 cDor = G.c[C_DOR];
  vec3 cFla = G.c[C_FLA];
  vec3 cYel = G.c[C_YEL];
  vec3 cTeal = G.c[C_ACC];
  vec3 cCream = G.c[C_CREAM];
  float bandC = 0.0; float bandB = 0.0; float chev = 0.0;
  vec3 base = mix(cDor, cFla, flank);
  base = mix(base, cYel, 0.32 * hv2 * hv2 + 0.10 * flank);
  base *= mix(0.80, 1.20, hv);
  float tailT = smoothstep(0.90 * uLength, 0.99 * uLength, vS);          // the tail tip fades to a pale cream-green
  base = mix(base, lin(vec3(0.640, 0.640, 0.300)), 0.65 * tailT * G.p[2].w);
  // each scale is a touch darker where it tucks under its neighbour and lighter toward the free edge, with mottling
  base *= mix(0.82, 1.06, smoothstep(0.0, 1.1, q.y)) * (1.0 + 0.14 * (micro - 0.5) * mlod);

  // teal patches (blotchy chevron-like zones along the flanks and shoulders) + teal free-edge accents
  float tp = smoothstep(0.60, 0.82, vnoise(vec2(vS * 0.55, th * 1.8 + 3.0))) * (0.30 + 0.70 * flank) * (1.0 - bellyW) * G.p[0].x;
  float rim = edgeIn > 0.0 ? smoothstep(0.17, 0.0, edgeIn) : 0.0;
  float side = smoothstep(0.80, 1.0, abs(q.x));
  base = mix(base, cTeal, clamp(tp * 0.55 + rim * G.p[3].y * (0.22 + 0.5 * flank + 0.45 * tp), 0.0, 0.85));
  // pale scattered scales: soft-edged and mottled, not flat discs
  float fleck = step(0.982, hv) * (1.0 - bellyW) * (1.0 - tailT) * G.p[0].x;
  float fm = fleck * (1.0 - smoothstep(0.55, 1.05, length(vec2(q.x * 0.95, (q.y - 0.8) * 0.8))));
  vec3 cFleck = cCream * (0.80 + 0.30 * micro) * mix(vec3(1.0), vec3(0.78, 0.9, 0.62), 0.5 * (1.0 - fm));
  base = mix(base, cFleck, fm * 0.88);

  // ---- pattern layers (species): rings, V-shaped lines. Both are placed by the arclength of the scale ROW, so edges step from scale to scale
  float rowLen = 1.2 * TAU_ * vR0 / NCOL;
  float sRow = vS - ((fy < tipP ? fy + 1.0 : fy) - 0.5) * rowLen;
  float wBd = G.p[0].y;
  if (wBd > 0.001) {
    float ph = fract(sRow / max(G.p[1].x, 0.3) + 0.012 * (hv - 0.5));
    float xb = abs(ph - 0.5) * 2.0;
    bandC = 1.0 - smoothstep(G.p[1].y - 0.03, G.p[1].y + 0.03, xb);
    bandB = (1.0 - smoothstep(G.p[1].y + G.p[1].z - 0.03, G.p[1].y + G.p[1].z + 0.03, xb)) * (1.0 - bandC);
    base = mix(base, G.c[C_BNDB], bandB * wBd);
    base = mix(base, G.c[C_BNDC], bandC * wBd);
  }
  float wCv = G.p[0].z;
  if (wCv > 0.001) {
    float P = max(G.p[2].x, 0.4);
    float ang = th / PI2_;
    float cv = fract(sRow / P + ang * 0.55);
    float dl = min(cv, 1.0 - cv) * P;
    float lw = max(G.p[2].y, 0.004);
    chev = (1.0 - smoothstep(lw * 0.55, lw * 1.15, dl)) * (1.0 - smoothstep(0.50, 0.80, ang));
    base = mix(base, G.c[C_BNDB], chev * wCv);
    gEmit = G.c[C_BNDB] * (chev * wCv * G.p[2].z * (0.45 + 0.55 * sin(uTime * 1.1 - vS * 0.42)) * 0.6);
  }
  if (G.p[0].w > 0.001 && uBody.x > 0.01) {                    // the spectacle mark on the open hood
    vec2 dm = vec2((vS - (uBody.y + 0.30 * uBody.z)) / (0.16 * uBody.z), th / 0.62);
    float ring = exp(-sq((length(dm) - 0.80) / 0.17));
    base = mix(base, G.c[C_BNDB], ring * G.p[0].w * uBody.x * 0.9);
  }

  // gaps between scales: a narrow crease just beyond the overhanging edge, and between neighbours
  float gap = (edgeIn > 0.0 ? 0.0 : exp(-edgeOut * 13.0) * 0.55) + side * 0.30;
  float shade = 1.0 - clamp(gap, 0.0, 0.8) * lod;
  vec3 scaleCol = base * shade * (1.0 - 0.45 * bCrease * lod);

  // per-scale tilt so each one catches the light differently; a few selected scales are glossier and glint
  float glint = step(0.84, hv3);
  vec2 tilt = (vec2(hv - 0.5, hv2 - 0.5) * 0.32 + vec2(glint * (hv2 - 0.5), 0.0) * 0.4);
  vec2 slopeS = vec2(g.y * 0.62, g.x * 0.46) + tilt * lod + vec2(microG.y, microG.x) * 0.017 * mlod;   // (along, across)
  float roughBase = 0.46 + 0.28 * (hv2 - 0.5);
  roughBase = mix(roughBase, 0.20, glint * 0.85);
  float roughS = mix(roughBase, 0.27, rim) + 0.10 * (micro - 0.5) * mlod;

  // ---- ventral scutes: one wide plate per row, straight overhanging edge
  float d = clamp((PI2_ - th) / (0.36 * PI2_), 0.0, 1.0);
  float uB = u * 0.62;
  float fyB = fract(uB);
  float tipB = 0.15 * (1.0 - 0.5 * d * d);
  float edgeInB = fyB < tipB ? tipB - fyB : 0.0;
  float edgeOutB = fyB < tipB ? 0.0 : fyB - tipB;
  float hB = h21(vec2(floor(uB - (fyB < tipB ? 1.0 : 0.0)), 5.0));
  vec3 cBel = mix(G.c[C_BELA], G.c[C_BELB], hB);
  cBel = mix(cBel, G.c[C_BELE], smoothstep(0.55, 0.9, d) * 0.5);   // warm edge of the belly band
  if (wBd > 0.001) cBel = mix(cBel, mix(mix(cBel, G.c[C_BNDB], bandB), G.c[C_BNDC], bandC) * 0.92, wBd * G.p[1].w);
  float gapB = (edgeInB > 0.0 ? 0.0 : exp(-edgeOutB * 10.0) * 0.50) + smoothstep(0.85, 1.0, d) * 0.30;
  // behind the cloacal vent (about 0.862 L) the scutes are DIVIDED (a seam down the belly) and the vent is a curved dark slit
  float sV = 0.862 * uLength;
  float aft = smoothstep(sV, sV + 0.15, vS);
  float midSeam = (1.0 - smoothstep(0.0, 0.007 / max(vR0, 0.05), PI2_ - th)) * aft;
  float ventLine = (1.0 - smoothstep(0.0, 0.012, abs(vS - sV - 0.05 * d * d))) * (1.0 - smoothstep(0.55, 0.95, d));
  // each scute: smooth, slightly lighter toward its free edge, mottled a little, with a thin glossy lip on the overhanging edge
  vec3 nB = vnoiseD(vec2(PI2_ - th, vS) * vec2(7.0, 5.0) + 3.1);
  float lipB = edgeInB > 0.0 ? smoothstep(0.035, 0.0, edgeInB) : 0.0;
  cBel *= mix(0.88, 1.05, smoothstep(0.0, 1.0, fyB)) * (1.0 + 0.16 * (nB.x - 0.5) * lod) * (1.0 + 0.10 * lipB);
  cBel = mix(cBel, cBel * vec3(1.00, 0.93, 0.78), 0.45 * h21(vec2(floor(uB), 21.0)));      // some scutes a shade more golden
  vec3 scuteCol = cBel * (1.0 - clamp(gapB, 0.0, 0.8) * lod);
  scuteCol *= 1.0 - 0.55 * midSeam * lod;
  scuteCol *= 1.0 - 0.80 * ventLine * lod;
  // each plate individually tilted so the highlights step from scute to scute
  vec2 slopeB = vec2(smoothstep(0.0, 0.4, fyB + (fyB < tipB ? 1.0 : 0.0)) * 0.5, 0.0) + (vec2(hB - 0.5, h21(vec2(floor(uB), 9.0)) - 0.5) * 0.46 + vec2(nB.z, nB.y) * 0.006 * mlod);

  vec3 detail = mix(scaleCol, scuteCol * (1.0 - 0.35 * bCrease * lod), bellyW);
  vec3 meanD = mix(mix(cDor, cFla, flank), cYel, 0.12) * 0.82;
  meanD = mix(meanD, G.c[C_BNDB] * 0.8, bandB * wBd);
  meanD = mix(meanD, G.c[C_BNDC] * 0.8, bandC * wBd);
  meanD = mix(meanD, G.c[C_BNDB] * 0.8, chev * wCv);
  vec3 mean = mix(meanD, cBel * 0.85, bellyW);
  gAlbedo = mix(mean, detail, lod);
  gSlope = mix(slopeS, slopeB, bellyW) * lod * uScaleBump;
  gRough = mix(0.55, mix(roughS, mix(0.36 + 0.14 * (hB - 0.5), 0.24, lipB) + 0.06 * (nB.x - 0.5) * mlod, bellyW), lod);
  gSpec = rim * lod;

  gRough *= G.p[3].x;
  float hm = hmask(vS);
  if (hm > 0.002) headSkin(hm);
}
`;

export function createSpineUniforms(spine, opts = {}) {
  return {
    ...SP_U,
    uSpecies: { value: opts.species ?? 0 },
    uMorph: { value: new THREE.Vector2(0, 0) },
    uBody: { value: new THREE.Vector4(0, 4, 9, 2.2) },
    uBody2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSpine: { value: spine.spineTex },
    uAO: { value: spine.aoTex },
    uCount: { value: spine.count },
    uAOBins: { value: spine.meta.aoBins },
    uTime: { value: 0 },
    uBreathAmp: { value: 0.01 },
    uDebug: { value: 0 },
    uLength: { value: spine.length },
    uAOStrength: { value: 0.6 },
    uAOPower: { value: 1.1 },
    uScaleBump: { value: 1.0 },
    uScaleOn: { value: 1.0 },
    uRimColor: { value: new THREE.Color(...(opts.rim ?? [0.030, 0.150, 0.115])) }, // linear emerald by default
    uRimK: { value: 1.0 },
    // Stage 5 animation (driven by Animation.js)
    uBreathPh: { value: 0 },
    uRip0: { value: new THREE.Vector4(0, 1, 0, 1) },
    uRip1: { value: new THREE.Vector4(0, 1, 0, 1) },
    uRip2: { value: new THREE.Vector4(0, 1, 0, 1) },
    uDrift: { value: 0 },
    uHPivot: { value: new THREE.Vector3() },
    uHYawAx: { value: new THREE.Vector3(0, 1, 0) },
    uHPitchAx: { value: new THREE.Vector3(1, 0, 0) },
    uHPose: { value: new THREE.Vector4() },
    uBlink: { value: new THREE.Vector2() },
    uJaw: { value: 0 },
    uPupil: { value: 0.5 },
    uEyeLook: { value: new THREE.Vector2() },
    uRimDirV: { value: new THREE.Vector3(0.5, 0.3, -0.8) },
  };
}

export function createSkinMaterial(uniforms, opts = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, // albedo comes from the shader
    roughness: 0.5,
    metalness: 0.0,
    clearcoat: opts.clearcoat ?? 0.22, // satin sheen over the keratin
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.42,
  });
  mat.name = 'SerpentSkin_Stage5_Alive';
  // a very faint blue-green sheen and thin-film shift, as on the brief: "very subtle turquoise/blue iridescent reflections"
  mat.sheen = 0.30;
  mat.sheenColor = new THREE.Color(0.03, 0.14, 0.12);
  mat.sheenRoughness = 0.40;
  mat.iridescence = 0.0;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SPINE_VERT_COMMON)
      .replace(
        '#include <beginnormal_vertex>',
        `spineEval();
         vec3 objectNormal = gN;
         #ifdef USE_TANGENT
           vec3 objectTangent = vec3( tangent.xyz );
         #endif`
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = gP;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SKIN_FRAG_COMMON)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         skin();
         diffuseColor.rgb = gAlbedo;
         if (uDebug > 0.5) diffuseColor.rgb = hsv2rgb(vec3(vS / uLength * 0.85, 0.85, 0.55));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(gRough, 0.18, 0.8);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         {
           // scale bump: tilt the normal against the height gradient, in the surface's own (along, across) frame
           vec3 tA = (viewMatrix * vec4(vTw, 0.0)).xyz;
           tA = normalize(tA - normal * dot(tA, normal));
           vec3 tL = cross(tA, normal);
           normal = normalize(normal - gSlope.x * tA - gSlope.y * tL);
         }`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
           // emerald rim: only grazing surfaces that face the rim light, and damped by the baked occlusion
           float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6);
           float rl = smoothstep(-0.15, 0.7, dot(normal, uRimDirV));
           float pale = smoothstep(0.12, 0.5, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));   // pale cream belly plates must not turn neon
           outgoingLight += uRimColor * (fr * rl * uRimK * pow(vAO, 1.6) * (1.0 - 0.7 * pale));
         }
         outgoingLight *= mix(1.0, pow(vAO, uAOPower), uAOStrength);
         outgoingLight += gEmit;
         #include <opaque_fragment>
         gl_FragColor.a = 1.0 / (1.0 + vViewPosition.z); // inverse depth for the depth-of-field pass (Post.js)`
      );
  };
  mat.customProgramCacheKey = () => 'serpent-skin-stage5-v1';
  return mat;
}

/** Shadow-pass material: must displace vertices exactly like the skin or shadows would be of an empty mesh. */
export function createDepthMaterial(uniforms) {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SPINE_VERT_COMMON)
      .replace('#include <begin_vertex>', 'spineEval();\nvec3 transformed = gP;');
  };
  mat.customProgramCacheKey = () => 'serpent-depth-stage5-v1';
  return mat;
}
