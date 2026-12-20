// Position-based relaxation of the serpent's centreline ("growing tubes").
//
//  * inextensible chain (fixed segment length h)
//  * multi-scale bend limit  (centreline radius >= bendK * local tube radius)
//  * hard tube-tube collision (spatial hash) -> topology (over/under) can never change
//  * central pull towards a lumpy ellipsoidal envelope (a 3D self-supporting mass, no floor)
//  * tubes START thin and GROW to full radius while the envelope eases in: no tunnelling, no stuck knots
//  * the first nPin particles (the head) are pinned

import { collisionRadius, radiusAt } from '../../src/serpent/profile.js';
import { makeLumps } from './rng.js';

export function relax(initial, cfg, log = console.log) {
  const { N, h, L, A, seed, relax: R, head } = cfg;
  const x = Float64Array.from(initial);
  const tmp = new Float64Array(N * 3);
  const rVis = new Float64Array(N);
  const rCol = new Float64Array(N);
  const im = new Float64Array(N); // inverse mass
  for (let i = 0; i < N; i++) {
    const s = i * h;
    rVis[i] = radiusAt(s, L);
    rCol[i] = collisionRadius(s, L, R.collisionFactor);
    im[i] = i < head.nPin ? 0 : 1;
  }
  const lumps = makeLumps(seed, 5);
  const EX = cfg.envExp || 2;
  const eNorm = (ux, uy, uz) => (Math.abs(ux) ** EX + Math.abs(uy) ** EX + Math.abs(uz) ** EX) ** (1 / EX);
  const rMax = 0.5;

  // ---- spatial hash --------------------------------------------------------------------------
  const cs = 1.25;
  const pad = 4;
  const minB = [-A[0] * 1.4 - pad, -A[1] * 1.4 - pad, -A[2] * 1.4 - pad - 1];
  const maxB = [A[0] * 1.4 + pad, A[1] * 1.4 + pad, A[2] * 1.4 + pad + 2];
  const nx = Math.ceil((maxB[0] - minB[0]) / cs);
  const ny = Math.ceil((maxB[1] - minB[1]) / cs);
  const nz = Math.ceil((maxB[2] - minB[2]) / cs);
  const cellStart = new Int32Array(nx * ny * nz + 1);
  const cellOf = new Int32Array(N);
  const order = new Int32Array(N);
  const cellCoord = (v, k) => Math.min(k === 0 ? nx - 1 : k === 1 ? ny - 1 : nz - 1, Math.max(0, Math.floor((v - minB[k]) / cs)));

  function buildGrid() {
    cellStart.fill(0);
    for (let i = 0; i < N; i++) {
      const cx = cellCoord(x[3 * i], 0);
      const cy = cellCoord(x[3 * i + 1], 1);
      const cz = cellCoord(x[3 * i + 2], 2);
      const c = (cz * ny + cy) * nx + cx;
      cellOf[i] = c;
      cellStart[c + 1]++;
    }
    for (let c = 0; c < nx * ny * nz; c++) cellStart[c + 1] += cellStart[c];
    const fill = new Int32Array(nx * ny * nz);
    for (let i = 0; i < N; i++) {
      const c = cellOf[i];
      order[cellStart[c] + fill[c]++] = i;
    }
  }

  // ---- constraints ---------------------------------------------------------------------------
  function segments() {
    for (let i = 0; i < N - 1; i++) {
      const a = 3 * i;
      const b = 3 * (i + 1);
      const dx = x[b] - x[a];
      const dy = x[b + 1] - x[a + 1];
      const dz = x[b + 2] - x[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      const w = im[i] + im[i + 1];
      if (w === 0) continue;
      const k = (d - h) / d / w;
      x[a] += dx * k * im[i];
      x[a + 1] += dy * k * im[i];
      x[a + 2] += dz * k * im[i];
      x[b] -= dx * k * im[i + 1];
      x[b + 1] -= dy * k * im[i + 1];
      x[b + 2] -= dz * k * im[i + 1];
    }
  }

  const bendSpans = R.bendSpans;
  function bends() {
    for (const k of bendSpans) {
      for (let i = k; i < N - k; i++) {
        const Rm = R.bendK * rVis[i];
        if (Rm < 0.05) continue;
        const half = Math.min((k * h) / Rm, Math.PI / 2);
        const chordMin = 2 * Rm * Math.sin(half);
        const a = 3 * (i - k);
        const b = 3 * (i + k);
        const dx = x[b] - x[a];
        const dy = x[b + 1] - x[a + 1];
        const dz = x[b + 2] - x[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        if (d >= chordMin) continue;
        const wa = im[i - k];
        const wb = im[i + k];
        const w = wa + wb;
        if (w === 0) continue;
        const kk = ((d - chordMin) / d / w) * R.bendStiff;
        x[a] += dx * kk * wa;
        x[a + 1] += dy * kk * wa;
        x[a + 2] += dz * kk * wa;
        x[b] -= dx * kk * wb;
        x[b + 1] -= dy * kk * wb;
        x[b + 2] -= dz * kk * wb;
      }
    }
  }

  let lastMaxOverlap = 0;
  let lastPairs = 0;
  function collide(growth) {
    buildGrid();
    let maxOv = 0;
    let pairs = 0;
    for (let i = 0; i < N; i++) {
      const xi = x[3 * i];
      const yi = x[3 * i + 1];
      const zi = x[3 * i + 2];
      const ri = rCol[i] * growth;
      const c = cellOf[i];
      const cx = c % nx;
      const cy = Math.floor(c / nx) % ny;
      const cz = Math.floor(c / (nx * ny));
      for (let oz = -1; oz <= 1; oz++) {
        const z2 = cz + oz;
        if (z2 < 0 || z2 >= nz) continue;
        for (let oy = -1; oy <= 1; oy++) {
          const y2 = cy + oy;
          if (y2 < 0 || y2 >= ny) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const x2 = cx + ox;
            if (x2 < 0 || x2 >= nx) continue;
            const cc = (z2 * ny + y2) * nx + x2;
            for (let kk = cellStart[cc]; kk < cellStart[cc + 1]; kk++) {
              const j = order[kk];
              if (j <= i) continue;
              const rj = rCol[j] * growth;
              const rr = ri + rj;
              const dj = (j - i) * h;
              if (dj < R.exclK * (rVis[i] + rVis[j])) continue;
              const dx = xi - x[3 * j];
              if (dx > rr || dx < -rr) continue;
              const dy = yi - x[3 * j + 1];
              if (dy > rr || dy < -rr) continue;
              const dz = zi - x[3 * j + 2];
              if (dz > rr || dz < -rr) continue;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 >= rr * rr) continue;
              const d = Math.sqrt(d2) || 1e-9;
              const ov = rr - d;
              if (ov > maxOv) maxOv = ov;
              pairs++;
              const wi = im[i];
              const wj = im[j];
              const w = wi + wj;
              if (w === 0) continue;
              const k = (ov / d / w) * R.collideStiff;
              x[3 * i] += dx * k * wi;
              x[3 * i + 1] += dy * k * wi;
              x[3 * i + 2] += dz * k * wi;
              x[3 * j] -= dx * k * wj;
              x[3 * j + 1] -= dy * k * wj;
              x[3 * j + 2] -= dz * k * wj;
            }
          }
        }
      }
    }
    lastMaxOverlap = maxOv;
    lastPairs = pairs;
  }

  let gScale = 1;
  function envelope(envScale, pullStep) {
    for (let i = 0; i < N; i++) {
      if (im[i] === 0) continue;
      const px = x[3 * i];
      const py = x[3 * i + 1];
      const pz = x[3 * i + 2];
      const ux = px / A[0];
      const uy = py / A[1];
      const uz = pz / A[2];
      const ru = eNorm(ux, uy, uz) || 1e-9;
      // central pull along the ellipsoid gradient (weaker near the middle)
      if (pullStep > 0) {
        // gradient of the superellipsoid norm
        const gx = (Math.sign(ux) * Math.abs(ux) ** (EX - 1)) / A[0];
        const gy = (Math.sign(uy) * Math.abs(uy) ** (EX - 1)) / A[1];
        const gz = (Math.sign(uz) * Math.abs(uz) ** (EX - 1)) / A[2];
        const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1e-9;
        const shell = Math.min(1, Math.max(0, (ru - 0.7) / 0.3));
        const f = pullStep * shell * shell * Math.min(4, Math.max(1, 0.35 / (rVis[i] + 0.04)));
        x[3 * i] -= (gx / gl) * f;
        x[3 * i + 1] -= (gy / gl) * f;
        x[3 * i + 2] -= (gz / gl) * f;
      }
      // hard lumpy envelope
      const pl = Math.sqrt(px * px + py * py + pz * pz) || 1e-9;
      const Renv = (1 + R.lumpAmp * lumps(px / pl, py / pl, pz / pl)) * envScale;
      const ru2 = eNorm(x[3 * i] / A[0], x[3 * i + 1] / A[1], x[3 * i + 2] / A[2]);
      if (ru2 > Renv) {
        const sc = Renv / ru2;
        x[3 * i] *= sc;
        x[3 * i + 1] *= sc;
        x[3 * i + 2] *= sc;
      }
      // gravity toward -z (the camera looks DOWN onto the heap, like the reference photograph) with a hard floor:
      // upper coils sag into the grooves between the lower ones instead of floating in a ball
      if (R.gravity > 0) {
        x[3 * i + 2] -= R.gravity * gScale;
        const fz = -A[2] * R.floorK;
        if (x[3 * i + 2] < fz) x[3 * i + 2] = fz;
      }
    }
  }

  function smooth(lam) {
    tmp.set(x);
    for (let i = 2; i < N - 2; i++) {
      if (im[i] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const m = 0.5 * (tmp[3 * (i - 2) + c] + tmp[3 * (i + 2) + c]);
        x[3 * i + c] += lam * (m - tmp[3 * i + c]);
      }
    }
  }

  // AUTHORED layouts (tools/layouts/*.js): a spring toward the authored position of every particle keeps the
  // hand-placed composition while the constraints (length, bend, collision) clean it up. 0 = off (random guide).
  const anchor = R.anchorK > 0 ? Float64Array.from(initial) : null;
  function springToAnchor(k) {
    for (let i = 0; i < N; i++) {
      if (im[i] === 0) continue;
      x[3 * i] += k * (anchor[3 * i] - x[3 * i]);
      x[3 * i + 1] += k * (anchor[3 * i + 1] - x[3 * i + 1]);
      x[3 * i + 2] += k * (anchor[3 * i + 2] - x[3 * i + 2]);
    }
  }

  const sm = (t) => t * t * (3 - 2 * t);
  const t0 = Date.now();
  for (let it = 0; it < R.iters; it++) {
    const t = it / R.iters;
    const tg = Math.min(1, t / R.growEnd);
    const growth = R.growth0 + (1 - R.growth0) * sm(tg);
    const envScale = R.env0 + (1 - R.env0) * sm(tg);
    const settle = t > R.settleStart; // pull off, constraints only
    const pull = settle ? 0 : R.pull * (0.35 + 0.65 * sm(Math.min(1, t / R.growEnd)));
    gScale = settle ? 0.5 : sm(Math.min(1, t / R.growEnd));
    envelope(envScale, pull);
    if (anchor) springToAnchor(settle ? R.anchorSettle : R.anchorK);
    smooth(R.smooth * (1 - 0.6 * t));
    const passes = settle ? R.passes + 2 : R.passes;
    for (let p = 0; p < passes; p++) {
      segments();
      bends();
      collide(growth);
    }
    segments();
    if (it % R.logEvery === 0 || it === R.iters - 1) {
      log(
        `  relax it=${String(it).padStart(5)} growth=${growth.toFixed(2)} env=${envScale.toFixed(2)} ` +
          `maxOverlap=${lastMaxOverlap.toFixed(3)} pairs=${lastPairs} (${((Date.now() - t0) / 1000).toFixed(1)}s)`
      );
    }
  }
  // final polish at full radius with no external forces
  for (let it = 0; it < R.polish; it++) {
    for (let p = 0; p < 4; p++) {
      segments();
      bends();
      collide(1);
    }
    segments();
  }
  collide(1);
  // final low-pass: removes the particle-scale zigzag left by the collision projections (it would otherwise be
  // amplified into shading bands and beaded thin tails by the analytic normals). Binomial [1 2 1]/4, sigma ~ sqrt(n/2) particles.
  for (let pass = 0; pass < R.finalSmooth; pass++) {
    tmp.set(x);
    for (let i = head.nPin + 1; i < N - 1; i++)
      for (let c = 0; c < 3; c++) x[3 * i + c] = 0.25 * tmp[3 * (i - 1) + c] + 0.5 * tmp[3 * i + c] + 0.25 * tmp[3 * (i + 1) + c];
  }
  log(`  relax done: residual maxOverlap=${lastMaxOverlap.toFixed(4)} pairs=${lastPairs}`);
  return { positions: x, residualOverlap: lastMaxOverlap };
}
