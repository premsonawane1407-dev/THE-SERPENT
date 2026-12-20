// Turns the relaxed particle chain into the final SPINE record set:
//   dense resample -> adaptive rings -> rotation-minimising frames + roll bias (belly inward)
//   -> contact facets (soft-body flattening) -> baked proximity AO.
// Output layout (see src/serpent/Spine.js, which reads it):
//   6 rows x M samples x RGBA float32, planar (row-major):
//     row0: pos.xyz, radius          row1: T.xyz, s           row2: N.xyz, headFactor
//     row3: phi1, depth1, w1, phi2   row4: depth2, w2, phi3, depth3   row5: w3, scaleRow, 0, 0
//   plus AO: aoBins x M uint8 (row-major per bin).

import { radiusAt, headFactor, SCALE, HEAD } from '../../src/serpent/profile.js';
import { clamp } from './rng.js';

const TAU = Math.PI * 2;

export class Grid {
  constructor(pos, n, cs) {
    this.cs = cs;
    this.map = new Map();
    this.pos = pos;
    for (let i = 0; i < n; i++) {
      const k = this.key(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
      let a = this.map.get(k);
      if (!a) this.map.set(k, (a = []));
      a.push(i);
    }
  }
  key(x, y, z) {
    const c = this.cs;
    return (Math.floor(x / c) + 512) * 1048576 + (Math.floor(y / c) + 512) * 1024 + (Math.floor(z / c) + 512);
  }
  /** calls cb(j) for every point within radius r of (x,y,z) */
  query(x, y, z, r, cb) {
    const c = this.cs;
    const x0 = Math.floor((x - r) / c);
    const x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c);
    const y1 = Math.floor((y + r) / c);
    const z0 = Math.floor((z - r) / c);
    const z1 = Math.floor((z + r) / c);
    const r2 = r * r;
    const p = this.pos;
    for (let ix = x0; ix <= x1; ix++)
      for (let iy = y0; iy <= y1; iy++)
        for (let iz = z0; iz <= z1; iz++) {
          const a = this.map.get((ix + 512) * 1048576 + (iy + 512) * 1024 + (iz + 512));
          if (!a) continue;
          for (const j of a) {
            const dx = p[3 * j] - x;
            const dy = p[3 * j + 1] - y;
            const dz = p[3 * j + 2] - z;
            if (dx * dx + dy * dy + dz * dz <= r2) cb(j);
          }
        }
  }
}

const dot3 = (ax, ay, az, bx, by, bz) => ax * bx + ay * by + az * bz;

export function buildSpine(chain, cfg, log = console.log) {
  const { N, ringSpacing, spine: S } = cfg;

  // ---- 1. dense Catmull-Rom polyline ----------------------------------------------------------
  const sub = S.denseSub;
  const get = (i, c) => {
    if (i < 0) return 2 * chain[c] - chain[3 + c];
    if (i >= N) return 2 * chain[3 * (N - 1) + c] - chain[3 * (N - 2) + c];
    return chain[3 * i + c];
  };
  const dense = new Float64Array(((N - 1) * sub + 1) * 3);
  let nd = 0;
  for (let i = 0; i < N - 1; i++) {
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const t2 = t * t;
      const t3 = t2 * t;
      for (let c = 0; c < 3; c++) {
        const p0 = get(i - 1, c);
        const p1 = get(i, c);
        const p2 = get(i + 1, c);
        const p3 = get(i + 2, c);
        dense[3 * nd + c] =
          0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      }
      nd++;
    }
  }
  for (let c = 0; c < 3; c++) dense[3 * nd + c] = chain[3 * (N - 1) + c];
  nd++;
  const cum = new Float64Array(nd);
  for (let k = 1; k < nd; k++) {
    cum[k] =
      cum[k - 1] +
      Math.hypot(dense[3 * k] - dense[3 * k - 3], dense[3 * k + 1] - dense[3 * k - 2], dense[3 * k + 2] - dense[3 * k - 1]);
  }
  const Ltot = cum[nd - 1];
  const pAt = (s, out) => {
    s = clamp(s, 0, Ltot);
    let lo = 0;
    let hi = nd - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const f = (s - cum[lo]) / Math.max(1e-12, cum[hi] - cum[lo]);
    for (let c = 0; c < 3; c++) out[c] = dense[3 * lo + c] + (dense[3 * hi + c] - dense[3 * lo + c]) * f;
    return out;
  };

  // ---- 2. adaptive ring list ------------------------------------------------------------------
  const sList = [0];
  for (let s = 0; s < Ltot; ) {
    const r = radiusAt(s, Ltot);
    s += clamp(0.25 * r + 0.004, 0.004, s < HEAD.ringUntil ? Math.min(ringSpacing, HEAD.ringStep) : ringSpacing); // dense over the head: eyes, nostrils, jaw line
    sList.push(Math.min(s, Ltot));
    if (s >= Ltot) break;
  }
  const M = sList.length;
  const pos = new Float64Array(M * 3);
  const T = new Float64Array(M * 3);
  const rad = new Float64Array(M);
  const hf = new Float64Array(M);
  const tmpA = [0, 0, 0];
  const tmpB = [0, 0, 0];
  for (let i = 0; i < M; i++) {
    const s = sList[i];
    pAt(s, tmpA);
    pos[3 * i] = tmpA[0];
    pos[3 * i + 1] = tmpA[1];
    pos[3 * i + 2] = tmpA[2];
    const d = Math.max(0.01, Math.min(0.13, 2.2 * (sList[Math.min(M - 1, i + 1)] - sList[Math.max(0, i - 1)])));
    pAt(Math.min(Ltot, s + d), tmpA);
    pAt(Math.max(0, s - d), tmpB);
    let tx = tmpA[0] - tmpB[0];
    let ty = tmpA[1] - tmpB[1];
    let tz = tmpA[2] - tmpB[2];
    const l = Math.hypot(tx, ty, tz) || 1;
    T[3 * i] = tx / l;
    T[3 * i + 1] = ty / l;
    T[3 * i + 2] = tz / l;
    rad[i] = radiusAt(s, Ltot);
    hf[i] = headFactor(s);
  }
  log(`  spine: ${M} rings, length ${Ltot.toFixed(2)}`);

  // ---- 3. rotation-minimising frames (double reflection) ---------------------------------------
  const R0 = new Float64Array(M * 3); // reference (RMF) normal
  {
    // start from any vector perpendicular to T0
    let ax = 0;
    let ay = 1;
    let az = 0;
    if (Math.abs(T[1]) > 0.9) {
      ax = 1;
      ay = 0;
    }
    let d = dot3(ax, ay, az, T[0], T[1], T[2]);
    let rx = ax - d * T[0];
    let ry = ay - d * T[1];
    let rz = az - d * T[2];
    let l = Math.hypot(rx, ry, rz);
    R0[0] = rx / l;
    R0[1] = ry / l;
    R0[2] = rz / l;
    for (let i = 0; i < M - 1; i++) {
      const v1x = pos[3 * i + 3] - pos[3 * i];
      const v1y = pos[3 * i + 4] - pos[3 * i + 1];
      const v1z = pos[3 * i + 5] - pos[3 * i + 2];
      const c1 = dot3(v1x, v1y, v1z, v1x, v1y, v1z) || 1e-12;
      const rr = [R0[3 * i], R0[3 * i + 1], R0[3 * i + 2]];
      const tt = [T[3 * i], T[3 * i + 1], T[3 * i + 2]];
      const kr = (2 / c1) * dot3(v1x, v1y, v1z, rr[0], rr[1], rr[2]);
      const kt = (2 / c1) * dot3(v1x, v1y, v1z, tt[0], tt[1], tt[2]);
      const rL = [rr[0] - kr * v1x, rr[1] - kr * v1y, rr[2] - kr * v1z];
      const tL = [tt[0] - kt * v1x, tt[1] - kt * v1y, tt[2] - kt * v1z];
      const v2 = [T[3 * i + 3] - tL[0], T[3 * i + 4] - tL[1], T[3 * i + 5] - tL[2]];
      const c2 = dot3(v2[0], v2[1], v2[2], v2[0], v2[1], v2[2]) || 1e-12;
      const k2 = (2 / c2) * dot3(v2[0], v2[1], v2[2], rL[0], rL[1], rL[2]);
      let nx = rL[0] - k2 * v2[0];
      let ny = rL[1] - k2 * v2[1];
      let nz = rL[2] - k2 * v2[2];
      // re-orthogonalise against T
      const dd = dot3(nx, ny, nz, T[3 * i + 3], T[3 * i + 4], T[3 * i + 5]);
      nx -= dd * T[3 * i + 3];
      ny -= dd * T[3 * i + 4];
      nz -= dd * T[3 * i + 5];
      l = Math.hypot(nx, ny, nz) || 1;
      R0[3 * i + 3] = nx / l;
      R0[3 * i + 4] = ny / l;
      R0[3 * i + 5] = nz / l;
    }
  }

  // ---- 4. roll bias: dorsal faces AWAY from the mass the body rests on (belly inward) ----------
  const grid = new Grid(pos, M, 1.5);
  const alpha = new Float64Array(M);
  const conf = new Float64Array(M);
  const exclArc = 2.8;
  for (let i = 0; i < M; i++) {
    const px = pos[3 * i];
    const py = pos[3 * i + 1];
    const pz = pos[3 * i + 2];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let sw = 0;
    grid.query(px, py, pz, 3.4, (j) => {
      if (Math.abs(sList[j] - sList[i]) < exclArc) return;
      const d = Math.hypot(pos[3 * j] - px, pos[3 * j + 1] - py, pos[3 * j + 2] - pz);
      const w = 1 / (0.4 + d * d);
      sx += w * pos[3 * j];
      sy += w * pos[3 * j + 1];
      sz += w * pos[3 * j + 2];
      sw += w;
    });
    let ux = 0;
    let uy = 0;
    let uz = 0;
    if (sw > 0) {
      ux = px - sx / sw;
      uy = py - sy / sw;
      uz = pz - sz / sw;
    }
    const pl = Math.hypot(px, py, pz) || 1;
    ux += S.coreBias * (px / pl);
    uy += S.coreBias * (py / pl);
    uz += S.coreBias * (pz / pl);
    const tx = T[3 * i];
    const ty = T[3 * i + 1];
    const tz = T[3 * i + 2];
    const dT = dot3(ux, uy, uz, tx, ty, tz);
    ux -= dT * tx;
    uy -= dT * ty;
    uz -= dT * tz;
    const ul = Math.hypot(ux, uy, uz);
    const rx = R0[3 * i];
    const ry = R0[3 * i + 1];
    const rz = R0[3 * i + 2];
    const bx = ty * rz - tz * ry;
    const by = tz * rx - tx * rz;
    const bz = tx * ry - ty * rx;
    alpha[i] = Math.atan2(dot3(ux, uy, uz, bx, by, bz), dot3(ux, uy, uz, rx, ry, rz));
    conf[i] = clamp(ul / 0.8, 0, 1);
  }
  // unwrap along the body (only through confident samples)
  {
    let prev = alpha[0];
    for (let i = 0; i < M; i++) {
      if (conf[i] < 0.12) continue;
      alpha[i] += TAU * Math.round((prev - alpha[i]) / TAU);
      prev = alpha[i];
    }
  }
  // confidence-weighted Gaussian smoothing, then a twist-rate limit
  const psi = new Float64Array(M);
  {
    const sigma = S.rollSigma;
    for (let i = 0; i < M; i++) {
      let num = 0;
      let den = 0;
      for (let j = 0; j < M; j++) {
        const ds = sList[j] - sList[i];
        if (Math.abs(ds) > 3 * sigma) continue;
        const w = Math.exp(-0.5 * (ds / sigma) * (ds / sigma)) * (conf[j] * conf[j] + 1e-4);
        num += w * alpha[j];
        den += w;
      }
      psi[i] = den > 0 ? num / den : 0;
    }
    // m-Lipschitz projection (max-plus envelopes): guarantees |dpsi/ds| <= maxTwist exactly
    const rate = S.maxTwist; // rad per unit length
    const U = Float64Array.from(psi);
    const Lo = Float64Array.from(psi);
    for (let i = 1; i < M; i++) {
      const m = rate * (sList[i] - sList[i - 1]);
      U[i] = Math.max(U[i], U[i - 1] - m);
      Lo[i] = Math.min(Lo[i], Lo[i - 1] + m);
    }
    for (let i = M - 2; i >= 0; i--) {
      const m = rate * (sList[i + 1] - sList[i]);
      U[i] = Math.max(U[i], U[i + 1] - m);
      Lo[i] = Math.min(Lo[i], Lo[i + 1] + m);
    }
    for (let i = 0; i < M; i++) psi[i] = 0.5 * (U[i] + Lo[i]);
  }
  const Nrm = new Float64Array(M * 3);
  let maxTwistSeen = 0;
  for (let i = 0; i < M; i++) {
    const tx = T[3 * i];
    const ty = T[3 * i + 1];
    const tz = T[3 * i + 2];
    const rx = R0[3 * i];
    const ry = R0[3 * i + 1];
    const rz = R0[3 * i + 2];
    const bx = ty * rz - tz * ry;
    const by = tz * rx - tx * rz;
    const bz = tx * ry - ty * rx;
    const c = Math.cos(psi[i]);
    const s = Math.sin(psi[i]);
    Nrm[3 * i] = rx * c + bx * s;
    Nrm[3 * i + 1] = ry * c + by * s;
    Nrm[3 * i + 2] = rz * c + bz * s;
    if (i > 0) maxTwistSeen = Math.max(maxTwistSeen, Math.abs(psi[i] - psi[i - 1]) / (sList[i] - sList[i - 1]));
  }
  log(`  roll: max twist rate ${maxTwistSeen.toFixed(2)} rad/unit`);

  // ---- 5. contact facets ----------------------------------------------------------------------
  const facets = new Float64Array(M * 9); // 3 x (phi, depth, width)
  let facetCount = 0;
  let maxDepth = 0;
  for (let i = 0; i < M; i++) {
    const px = pos[3 * i];
    const py = pos[3 * i + 1];
    const pz = pos[3 * i + 2];
    const ri = rad[i];
    if (ri < 0.02) continue;
    const nx = Nrm[3 * i];
    const ny = Nrm[3 * i + 1];
    const nz = Nrm[3 * i + 2];
    const tx = T[3 * i];
    const ty = T[3 * i + 1];
    const tz = T[3 * i + 2];
    const bx = ty * nz - tz * ny;
    const by = tz * nx - tx * nz;
    const bz = tx * ny - ty * nx;
    const cands = [];
    grid.query(px, py, pz, ri + 0.55, (j) => {
      const ex = 1.35 * (rad[i] + rad[j]);
      if (Math.abs(sList[j] - sList[i]) < ex) return;
      const dx = pos[3 * j] - px;
      const dy = pos[3 * j + 1] - py;
      const dz = pos[3 * j + 2] - pz;
      const d = Math.hypot(dx, dy, dz);
      if (d < ri + rad[j] + 0.01) cands.push({ j, d, dx, dy, dz });
    });
    if (!cands.length) continue;
    // every overlapping neighbour ring contributes a candidate facet; keep the 3 deepest, angularly distinct
    const fs = [];
    for (const c of cands) {
      const ov = ri + rad[c.j] - c.d;
      if (ov <= 0) continue;
      const depth = clamp(ov / 2, 0, S.maxFlatten * ri);
      const phi = Math.atan2(dot3(c.dx, c.dy, c.dz, bx, by, bz), dot3(c.dx, c.dy, c.dz, nx, ny, nz));
      const w = clamp(1.6 * Math.sqrt((2 * depth) / ri), 0.3, 0.95);
      fs.push({ phi, depth, w });
    }
    fs.sort((a, b) => b.depth - a.depth);
    const kept = [];
    for (const f of fs) {
      if (kept.length >= 3) break;
      let ok = true;
      for (const k of kept) {
        let da = Math.abs(f.phi - k.phi) % TAU;
        if (da > Math.PI) da = TAU - da;
        if (da < 0.5) ok = false;
      }
      if (ok) kept.push(f);
    }
    kept.forEach((f, k) => {
      facets[9 * i + 3 * k] = f.phi;
      facets[9 * i + 3 * k + 1] = f.depth;
      facets[9 * i + 3 * k + 2] = f.w;
      maxDepth = Math.max(maxDepth, f.depth / ri);
    });
    if (kept.length) facetCount++;
  }
  log(`  contacts: ${facetCount}/${M} rings have facets, max flatten ${(maxDepth * 100).toFixed(1)}% of radius`);

  // ---- 6. baked proximity AO ------------------------------------------------------------------
  const B = S.aoBins;
  const ao = new Uint8Array(B * M);
  const stride = 3;
  const sphPos = [];
  const sphIdx = [];
  for (let j = 0; j < M; j += stride) {
    sphIdx.push(j);
  }
  const sphFlat = new Float64Array(sphIdx.length * 3);
  sphIdx.forEach((j, k) => {
    sphFlat[3 * k] = pos[3 * j];
    sphFlat[3 * k + 1] = pos[3 * j + 1];
    sphFlat[3 * k + 2] = pos[3 * j + 2];
  });
  const sgrid = new Grid(sphFlat, sphIdx.length, 2.0);
  const K = S.aoRays;
  const maxD = S.aoDist;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const local = [];
  for (let k = 0; k < K; k++) {
    const xi = (k + 0.5) / K;
    const z = Math.sqrt(1 - xi);
    const rr = Math.sqrt(xi);
    local.push([rr * Math.cos(k * golden), rr * Math.sin(k * golden), z]);
  }
  for (let i = 0; i < M; i++) {
    const px = pos[3 * i];
    const py = pos[3 * i + 1];
    const pz = pos[3 * i + 2];
    const ri = rad[i];
    const nx = Nrm[3 * i];
    const ny = Nrm[3 * i + 1];
    const nz = Nrm[3 * i + 2];
    const tx = T[3 * i];
    const ty = T[3 * i + 1];
    const tz = T[3 * i + 2];
    const bx = ty * nz - tz * ny;
    const by = tz * nx - tx * nz;
    const bz = tx * ny - ty * nx;
    // candidate occluders
    const cs = [];
    sgrid.query(px, py, pz, maxD + 0.6, (k) => {
      const j = sphIdx[k];
      if (Math.abs(sList[j] - sList[i]) < 2.5) return;
      cs.push(k);
    });
    for (let b = 0; b < B; b++) {
      const ph = (b / B) * TAU;
      const ux = Math.cos(ph) * nx + Math.sin(ph) * bx;
      const uy = Math.cos(ph) * ny + Math.sin(ph) * by;
      const uz = Math.cos(ph) * nz + Math.sin(ph) * bz;
      const qx = px + (ri + 0.015) * ux;
      const qy = py + (ri + 0.015) * uy;
      const qz = pz + (ri + 0.015) * uz;
      // e2 = u x T
      const e2x = uy * tz - uz * ty;
      const e2y = uz * tx - ux * tz;
      const e2z = ux * ty - uy * tx;
      let occ = 0;
      for (let k = 0; k < K; k++) {
        const L0 = local[k];
        const dx = L0[0] * tx + L0[1] * e2x + L0[2] * ux;
        const dy = L0[0] * ty + L0[1] * e2y + L0[2] * uy;
        const dz = L0[0] * tz + L0[1] * e2z + L0[2] * uz;
        let hit = 0;
        for (const kk of cs) {
          const j = sphIdx[kk];
          const R = rad[j] * 0.98;
          const ocx = qx - sphFlat[3 * kk];
          const ocy = qy - sphFlat[3 * kk + 1];
          const ocz = qz - sphFlat[3 * kk + 2];
          const bb = ocx * dx + ocy * dy + ocz * dz;
          const cc = ocx * ocx + ocy * ocy + ocz * ocz - R * R;
          const disc = bb * bb - cc;
          if (disc <= 0) continue;
          const sq = Math.sqrt(disc);
          let t = -bb - sq;
          if (t < 0) {
            if (-bb + sq < 0) continue;
            t = 0;
          }
          if (t >= maxD) continue;
          const w = 1 - t / maxD;
          if (w > hit) hit = w;
        }
        occ += hit;
      }
      ao[b * M + i] = Math.round(clamp(1 - occ / K, 0, 1) * 255);
    }
  }

  // cumulative scale-row coordinate: rows per unit length = cols / (aspect * 2 pi * r)
  const rowU = new Float64Array(M);
  for (let i = 1; i < M; i++)
    rowU[i] = rowU[i - 1] + ((sList[i] - sList[i - 1]) * SCALE.cols) / (SCALE.aspect * 2 * Math.PI * Math.max(rad[i], SCALE.rMin));

  // ---- 7. pack --------------------------------------------------------------------------------
  const data = new Float32Array(6 * M * 4);
  const set = (row, i, a, b, c, d) => {
    const o = (row * M + i) * 4;
    data[o] = a;
    data[o + 1] = b;
    data[o + 2] = c;
    data[o + 3] = d;
  };
  for (let i = 0; i < M; i++) {
    set(0, i, pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], rad[i]);
    set(1, i, T[3 * i], T[3 * i + 1], T[3 * i + 2], sList[i]);
    set(2, i, Nrm[3 * i], Nrm[3 * i + 1], Nrm[3 * i + 2], hf[i]);
    const f = (k, c) => facets[9 * i + 3 * k + c];
    set(3, i, f(0, 0), f(0, 1), f(0, 2), f(1, 0));
    set(4, i, f(1, 1), f(1, 2), f(2, 0), f(2, 1));
    set(5, i, f(2, 2), rowU[i], 0, 0);
  }
  const min = [1e9, 1e9, 1e9];
  const max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < M; i++)
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], pos[3 * i + c] - rad[i]);
      max[c] = Math.max(max[c], pos[3 * i + c] + rad[i]);
    }
  return {
    count: M,
    length: Ltot,
    data,
    ao,
    aoBins: B,
    bounds: { min, max },
    stats: { facetRings: facetCount, maxFlattenPct: +(maxDepth * 100).toFixed(1), maxTwist: +maxTwistSeen.toFixed(2) },
  };
}
