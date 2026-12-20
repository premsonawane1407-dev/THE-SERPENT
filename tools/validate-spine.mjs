// Independent validation of the BAKED spine (reads the .bin, does not trust the solver's own report).
//   node tools/validate-spine.mjs
// HARD checks fail the run (exit 1). SOFT checks are composition targets: reported, not fatal.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=').slice(1).join('=') : d; };
const dir = path.resolve(argv('dir', path.join(root, 'public/models')));
const asJson = process.argv.includes('--json');
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'serpent-spine.json'), 'utf8'));
const M = meta.count;
const f32 = new Float32Array(fs.readFileSync(path.join(dir, 'serpent-spine.bin')).buffer.slice(0));
const ao = fs.readFileSync(path.join(dir, 'serpent-ao.bin'));
const g = (row, i, c) => f32[(row * M + i) * 4 + c];

const pos = new Float64Array(M * 3);
const T = new Float64Array(M * 3);
const Nn = new Float64Array(M * 3);
const rad = new Float64Array(M);
const s = new Float64Array(M);
for (let i = 0; i < M; i++) {
  for (let c = 0; c < 3; c++) {
    pos[3 * i + c] = g(0, i, c);
    T[3 * i + c] = g(1, i, c);
    Nn[3 * i + c] = g(2, i, c);
  }
  rad[i] = g(0, i, 3);
  s[i] = g(1, i, 3);
}
const facet = (i, k) => {
  const row = [
    [g(3, i, 0), g(3, i, 1)],
    [g(3, i, 3), g(4, i, 0)],
    [g(4, i, 2), g(4, i, 3)],
  ];
  return row[k]; // [phi, depth]
};

const results = [];
const add = (name, ok, detail, hard = true) => results.push({ name, ok, detail, hard });

// 1. finite + continuity ------------------------------------------------------------------------
let nan = 0;
for (const v of f32) if (!Number.isFinite(v)) nan++;
add('no NaN/Inf in spine data', nan === 0, `${nan} bad values`);
let maxGap = 0;
let minGap = 1e9;
for (let i = 1; i < M; i++) {
  const d = Math.hypot(pos[3 * i] - pos[3 * i - 3], pos[3 * i + 1] - pos[3 * i - 2], pos[3 * i + 2] - pos[3 * i - 1]);
  maxGap = Math.max(maxGap, d);
  minGap = Math.min(minGap, d);
}
add('one continuous strand (max ring gap <= 0.07)', maxGap <= 0.07, `max ring gap ${maxGap.toFixed(4)}, ${M} rings, length ${s[M - 1].toFixed(1)}`);
add('length in target range 70-110 diameters', s[M - 1] >= 70 && s[M - 1] <= 110, `${s[M - 1].toFixed(1)} D`);

// 2. frame sanity -------------------------------------------------------------------------------
let maxDotNT = 0;
let maxTwist = 0;
let maxTwistAt = 0;
for (let i = 0; i < M; i++) {
  maxDotNT = Math.max(maxDotNT, Math.abs(Nn[3 * i] * T[3 * i] + Nn[3 * i + 1] * T[3 * i + 1] + Nn[3 * i + 2] * T[3 * i + 2]));
  if (i && rad[i] >= 0.075) { // 0.075 on the blunter Gate 2 tail tip = the same rings the old 0.06 selected on the old tip
    // parallel-transport N_(i-1) onto ring i (minimal rotation T_(i-1) -> T_i), compare with N_i
    const t0 = [T[3 * i - 3], T[3 * i - 2], T[3 * i - 1]];
    const t1 = [T[3 * i], T[3 * i + 1], T[3 * i + 2]];
    const n0 = [Nn[3 * i - 3], Nn[3 * i - 2], Nn[3 * i - 1]];
    const ax = [t0[1] * t1[2] - t0[2] * t1[1], t0[2] * t1[0] - t0[0] * t1[2], t0[0] * t1[1] - t0[1] * t1[0]];
    const sinA = Math.hypot(...ax);
    const cosA = t0[0] * t1[0] + t0[1] * t1[1] + t0[2] * t1[2];
    let np = n0;
    if (sinA > 1e-9) {
      const k = ax.map((c) => c / sinA);
      const kd = k[0] * n0[0] + k[1] * n0[1] + k[2] * n0[2];
      const kx = [k[1] * n0[2] - k[2] * n0[1], k[2] * n0[0] - k[0] * n0[2], k[0] * n0[1] - k[1] * n0[0]];
      np = [0, 1, 2].map((c) => n0[c] * cosA + kx[c] * sinA + k[c] * kd * (1 - cosA));
    }
    const n1 = [Nn[3 * i], Nn[3 * i + 1], Nn[3 * i + 2]];
    const d = Math.min(1, Math.max(-1, np[0] * n1[0] + np[1] * n1[1] + np[2] * n1[2]));
    const dsr = Math.max(1e-4, s[i] - s[i - 1]);
    if (Math.acos(d) / dsr > maxTwist) { maxTwist = Math.acos(d) / dsr; maxTwistAt = s[i]; }
  }
}
add('frames orthogonal (|N.T| < 0.01)', maxDotNT < 0.01, `max |N.T| ${maxDotNT.toFixed(4)}`);
add('roll continuous: max twist rate <= 1.1 rad per unit (no flips)', maxTwist <= 1.1, `max twist ${maxTwist.toFixed(2)} rad/unit at s=${maxTwistAt.toFixed(2)}`);

// 3. bend radius --------------------------------------------------------------------------------
{
  const W = 0.43; // half-window in body diameters (8 rings of the body spacing)
  let worst = 1e9;
  let at = 0;
  for (let i = 1; i < M - 1; i++) {
    if (rad[i] < 0.1) continue;
    let ka = i;
    while (ka > 0 && s[i] - s[ka] < W) ka--;
    let kc = i;
    while (kc < M - 1 && s[kc] - s[i] < W) kc++;
    if (s[i] - s[ka] < W * 0.9 || s[kc] - s[i] < W * 0.9) continue;
    const a = [pos[3 * ka], pos[3 * ka + 1], pos[3 * ka + 2]];
    const b = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
    const c = [pos[3 * kc], pos[3 * kc + 1], pos[3 * kc + 2]];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const bc = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    const ca = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
    const cx = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const area2 = Math.hypot(...cx);
    const R = area2 < 1e-9 ? 1e9 : (ab * bc * ca) / (2 * area2);
    const ratio = R / rad[i];
    if (ratio < worst) {
      worst = ratio;
      at = i;
    }
  }
  add('bend radius >= 1.15 x local tube radius everywhere (solver target 1.5; <1.0 would self-intersect)', worst >= 1.15, `tightest ${worst.toFixed(2)} x radius at s=${s[at].toFixed(1)}`);
}

// 4. tube-tube clearance (with contact flattening accounted for) --------------------------------
const Bx = (i) => [T[3 * i + 1] * Nn[3 * i + 2] - T[3 * i + 2] * Nn[3 * i + 1], T[3 * i + 2] * Nn[3 * i] - T[3 * i] * Nn[3 * i + 2], T[3 * i] * Nn[3 * i + 1] - T[3 * i + 1] * Nn[3 * i]];
const cs = 1.6;
const cells = new Map();
const key = (x, y, z) => (Math.floor(x / cs) + 512) * 1048576 + (Math.floor(y / cs) + 512) * 1024 + (Math.floor(z / cs) + 512);
for (let i = 0; i < M; i++) {
  const k = key(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push(i);
}
function neighbors(i, r, cb) {
  const x = pos[3 * i];
  const y = pos[3 * i + 1];
  const z = pos[3 * i + 2];
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++)
      for (let c = -1; c <= 1; c++) {
        const arr = cells.get(key(x + a * cs, y + b * cs, z + c * cs));
        if (arr) for (const j of arr) cb(j);
      }
}
{
  let worstOv = 0;
  const residuals = [];
  let overlapping = 0;
  let thin = 0;
  let minClear = 1e9;
  const depthToward = (i, dx, dy, dz) => {
    const bi = Bx(i);
    const phi = Math.atan2(dx * bi[0] + dy * bi[1] + dz * bi[2], dx * Nn[3 * i] + dy * Nn[3 * i + 1] + dz * Nn[3 * i + 2]);
    let best = 0;
    for (let k = 0; k < 3; k++) {
      const [fp, fd] = facet(i, k);
      let da = Math.abs(fp - phi) % (2 * Math.PI);
      if (da > Math.PI) da = 2 * Math.PI - da;
      if (fd > best && da < 0.7) best = fd;
    }
    return best;
  };
  for (let i = 0; i < M; i++) {
    if (rad[i] < 0.03) continue;
    neighbors(i, 1.6, (j) => {
      if (j <= i) return;
      if (Math.abs(s[j] - s[i]) < 1.35 * (rad[i] + rad[j])) return;
      const dx = pos[3 * j] - pos[3 * i];
      const dy = pos[3 * j + 1] - pos[3 * i + 1];
      const dz = pos[3 * j + 2] - pos[3 * i + 2];
      const d = Math.hypot(dx, dy, dz);
      const need = rad[i] + rad[j];
      if (s[i] > 3.5 && s[j] > 3.5) minClear = Math.min(minClear, d - need);
      if (d >= need) return;
      if (need < 0.3) {
        thin++;
        return;
      }
      if (s[i] < 3.5 || s[j] < 3.5) return; // head is judged separately (flattened section)
      overlapping++;
      const ov = need - d;
      worstOv = Math.max(worstOv, ov / need);
      const absorbed = depthToward(i, dx, dy, dz) + depthToward(j, -dx, -dy, -dz);
      residuals.push(Math.max(0, ov - absorbed));
    });
  }
  residuals.sort((x, y) => x - y);
  const maxRes = residuals.length ? residuals[residuals.length - 1] : 0;
  const p95 = residuals.length ? residuals[Math.floor(residuals.length * 0.95)] : 0;
  add('no visible interpenetration after contact flattening (max residual <= 0.06 D, p95 <= 0.02 D)', maxRes <= 0.06 && p95 <= 0.02, `${overlapping} overlapping ring pairs, raw overlap up to ${(worstOv * 100).toFixed(1)}% of (r1+r2); residual after flattening: max ${maxRes.toFixed(3)} D, p95 ${p95.toFixed(3)} D`);
  add('thin tail rings overlapping (cosmetic, r1+r2 < 0.3)', thin === 0, `${thin} ring pairs`, false);
  add('contact: strands touch (min surface gap <= 0)', minClear <= 0.0, `min surface gap ${minClear.toFixed(3)}`, false);
}

// 5. composition metrics (SOFT) -----------------------------------------------------------------
function heroMetrics() {
  const b = meta.bounds;
  const cell = 0.08;
  const x0 = b.min[0] - 0.5;
  const y0 = b.min[1] - 0.5;
  const W = Math.ceil((b.max[0] - b.min[0] + 1) / cell);
  const H = Math.ceil((b.max[1] - b.min[1] + 1) / cell);
  const cov = new Uint8Array(W * H);
  for (let i = 0; i < M; i++) {
    const r = rad[i];
    if (r < 0.02) continue;
    const cx = (pos[3 * i] - x0) / cell;
    const cy = (pos[3 * i + 1] - y0) / cell;
    const rr = r / cell;
    for (let y = Math.max(0, Math.floor(cy - rr)); y <= Math.min(H - 1, Math.ceil(cy + rr)); y++)
      for (let x = Math.max(0, Math.floor(cx - rr)); x <= Math.min(W - 1, Math.ceil(cx + rr)); x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= rr * rr) cov[y * W + x] = 1;
  }
  // flood fill the exterior
  const ext = new Uint8Array(W * H);
  const stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const idx = stack.pop();
    if (idx < 0 || idx >= W * H || ext[idx] || cov[idx]) continue;
    ext[idx] = 1;
    const x = idx % W;
    if (x > 0) stack.push(idx - 1);
    if (x < W - 1) stack.push(idx + 1);
    stack.push(idx - W, idx + W);
  }
  let covered = 0;
  let enclosed = 0;
  const lab = new Int32Array(W * H);
  let eyelets = 0;
  const minArea = 0.15 / (cell * cell);
  const areas = [];
  for (let i = 0; i < W * H; i++) {
    if (cov[i]) covered++;
    else if (!ext[i]) enclosed++;
  }
  for (let i = 0; i < W * H; i++) {
    if (cov[i] || ext[i] || lab[i]) continue;
    let area = 0;
    const st = [i];
    lab[i] = 1;
    while (st.length) {
      const p = st.pop();
      area++;
      const x = p % W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q < 0 || q >= W * H || lab[q] || cov[q] || ext[q]) continue;
        lab[q] = 1;
        st.push(q);
      }
    }
    if (area >= minArea) {
      eyelets++;
      areas.push(+(area * cell * cell).toFixed(2));
    }
  }
  return { voidFrac: enclosed / (covered + enclosed), eyelets, areas, widthD: b.max[0] - b.min[0], heightD: b.max[1] - b.min[1], depthD: b.max[2] - b.min[2] };
}
const hm = heroMetrics();
add('hero view: enclosed void 3-15% of silhouette', hm.voidFrac >= 0.03 && hm.voidFrac <= 0.15, `${(hm.voidFrac * 100).toFixed(1)}%  (target is R1-like density)`, false);
add('hero view: >= 3 eyelet holes (area >= 0.15 D^2)', hm.eyelets >= 3, `${hm.eyelets} eyelets, areas ${hm.areas.slice(0, 8).join(', ')}`, false);
add('overall size', true, `${hm.widthD.toFixed(1)} x ${hm.heightD.toFixed(1)} x ${hm.depthD.toFixed(1)} body diameters`, false);

// over/under crossings in the hero projection
{
  const st = 4;
  const idx = [];
  for (let i = 0; i < M; i += st) idx.push(i);
  const ev = Array.from({ length: idx.length }, () => []);
  let crossings = 0;
  for (let a = 0; a < idx.length - 1; a++) {
    const ia = idx[a];
    const ib = idx[a + 1];
    for (let c = a + 2; c < idx.length - 1; c++) {
      const ic = idx[c];
      const id = idx[c + 1];
      if (Math.abs(s[ic] - s[ia]) < 3) continue;
      const ax = pos[3 * ia], ay = pos[3 * ia + 1], bx = pos[3 * ib], by = pos[3 * ib + 1];
      const cx = pos[3 * ic], cy = pos[3 * ic + 1], dx = pos[3 * id], dy = pos[3 * id + 1];
      const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
      const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const za = pos[3 * ia + 2] + t * (pos[3 * ib + 2] - pos[3 * ia + 2]);
      const zc = pos[3 * ic + 2] + u * (pos[3 * id + 2] - pos[3 * ic + 2]);
      crossings++;
      ev[a].push([t, za > zc ? 1 : -1]);
      ev[c].push([u, zc > za ? 1 : -1]);
    }
  }
  let flips = 0;
  let pairs = 0;
  let last = 0;
  for (let k = 0; k < idx.length; k++) {
    ev[k].sort((p, q) => p[0] - q[0]);
    for (const [, sign] of ev[k]) {
      if (last !== 0) {
        pairs++;
        if (sign !== last) flips++;
      }
      last = sign;
    }
  }
  const alt = pairs ? flips / pairs : 0;
  add('over/under weave: >= 18 crossings', crossings >= 18, `${crossings} crossings in hero view`, false);
  add('over/under weave: alternation 45-80% (not basket-weave, not stacked)', alt >= 0.45 && alt <= 0.8, `${(alt * 100).toFixed(0)}% of consecutive crossings alternate`, false);
}

// tail exposure: fraction of far directions with a clear line of sight to the tail tip
{
  const tip = M - 1;
  const px = pos[3 * tip];
  const py = pos[3 * tip + 1];
  const pz = pos[3 * tip + 2];
  let vis = 0;
  const NR = 200;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < NR; k++) {
    const z = 1 - (2 * (k + 0.5)) / NR;
    const rr = Math.sqrt(1 - z * z);
    const d = [rr * Math.cos(k * golden), rr * Math.sin(k * golden), z];
    let blocked = false;
    for (let j = 0; j < M && !blocked; j += 2) {
      if (s[tip] - s[j] < 2.5) continue;
      const R = rad[j] * 0.98;
      const ocx = px - pos[3 * j];
      const ocy = py - pos[3 * j + 1];
      const ocz = pz - pos[3 * j + 2];
      const b = ocx * d[0] + ocy * d[1] + ocz * d[2];
      const c = ocx * ocx + ocy * ocy + ocz * ocz - R * R;
      const disc = b * b - c;
      if (disc > 0 && -b - Math.sqrt(disc) > 0) blocked = true;
    }
    if (!blocked) vis++;
  }
  add('tail tip mostly hidden in the core (visible from < 25% of directions)', vis / NR < 0.25, `visible from ${((vis / NR) * 100).toFixed(0)}% of directions`, false);
}

// head resting on / nestled in coils
{
  let nearest = 1e9;
  let contactRings = 0;
  for (let i = 0; i < M; i++) {
    if (s[i] > 2.2) break;
    let near = 1e9;
    for (let j = 0; j < M; j++) {
      if (s[j] < 5) continue;
      const d = Math.hypot(pos[3 * j] - pos[3 * i], pos[3 * j + 1] - pos[3 * i + 1], pos[3 * j + 2] - pos[3 * i + 2]) - rad[i] * 0.8 - rad[j];
      if (d < near) near = d;
    }
    nearest = Math.min(nearest, near);
    if (near < 0.12) contactRings++;
  }
  add('head rests on / touches the coils (gap < 0.12 D on >= 4 rings)', contactRings >= 4, `closest gap ${nearest.toFixed(2)} D, ${contactRings} head rings in contact`, false);
}

// AO sanity
{
  let sum = 0;
  for (const v of ao) sum += v;
  const mean = sum / ao.length / 255;
  add('baked AO present and varied', mean > 0.2 && mean < 0.98, `mean visibility ${mean.toFixed(2)}`);
}

// ---- report ---------------------------------------------------------------------------------
let hardFail = 0;
if (asJson) {
  console.log(JSON.stringify({ hardFail: results.filter((r) => !r.ok && r.hard).length, warn: results.filter((r) => !r.ok && !r.hard).length, results }));
  process.exit(0);
}
console.log('\nSPINE VALIDATION');
for (const r of results) {
  const tag = r.ok ? 'PASS' : r.hard ? 'FAIL' : 'WARN';
  if (!r.ok && r.hard) hardFail++;
  console.log(`  [${tag}] ${r.name}\n         ${r.detail}`);
}
console.log(hardFail ? `\n${hardFail} HARD check(s) failed` : '\nall hard checks passed');
process.exit(hardFail ? 1 : 0);
