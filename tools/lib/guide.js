// Art-directed GUIDE path: a greedy, stochastic "arc walk".
//
// The serpent leaves its (pinned) head and winds through a lumpy envelope as a chain of
// constant-curvature arcs of three loop sizes (macro / medium / tight) plus gentle connectors.
// Each arc is the best of K random candidates under a cost that rewards: staying inside the
// envelope, keeping clearance from the body already laid, filling under-used space, loops that face the
// hero camera (+z), and, near the end, diving into the core so the tail tip is hidden.
// The result is G1-continuous, non-intersecting and irregular; the relaxation (relax.js) then settles it.

import { mulberry32 } from './rng.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function makeGuide(cfg, log = console.log) {
  const { N, h, A, head, seed, guide } = cfg;
  const rnd = mulberry32(seed);
  const pts = []; // array of [x,y,z]
  const flat = new Float64Array(N * 3); // same data, flat, for the hot loops
  const pushPt = (q) => {
    flat[pts.length * 3] = q[0];
    flat[pts.length * 3 + 1] = q[1];
    flat[pts.length * 3 + 2] = q[2];
    pts.push(q);
  };
  const T0 = head.tangent;

  // pinned, straight head
  for (let i = 0; i < head.nPin; i++) pushPt(add(head.tip, mul(T0, i * h)));
  let p = pts[pts.length - 1];
  let t = T0;

  const zWave = guide.zWave[0] + rnd() * (guide.zWave[1] - guide.zWave[0]);
  const zPhase = rnd() * Math.PI * 2;
  const excl = Math.round(guide.exclLen / h); // recent points excluded from clearance tests
  // superellipsoid norm: exponent 2 = ellipsoid, ~4 = rounded box (the packed rectangular slab of the reference photo)
  const EX = cfg.envExp || 2;
  const eNorm = (x, y, z) => (Math.abs(x / A[0]) ** EX + Math.abs(y / A[1]) ** EX + Math.abs(z / A[2]) ** EX) ** (1 / EX);
  const inEnv = (q) => eNorm(q[0], q[1], q[2]) - 1;

  function pickType() {
    const u = rnd();
    if (u < guide.pMacro) return 0;
    if (u < guide.pMacro + guide.pMedium) return 1;
    if (u < guide.pMacro + guide.pMedium + guide.pTight) return 2;
    return 3;
  }

  // A candidate is a (possibly helical) arc. Helical macro/medium loops stack a coil on top of itself
  // with pitch ~1 body diameter, which seen face-on gives the dark spiral 'eyelet' of reference R1.
  // `vol` = state of a volute in progress (same axis + handedness, shrinking radius); `startVol` = this arc opens one.
  function candidate(type, vol, startVol) {
    let rho, arcLen, helix = false;
    if (vol) {
      rho = Math.max(guide.voluteMin, vol.rho * (guide.voluteShrink[0] + rnd() * (guide.voluteShrink[1] - guide.voluteShrink[0])));
      arcLen = (rho * 2 * Math.PI * (0.8 + rnd() * 0.35));
      helix = true;
    } else if (startVol) {
      rho = guide.voluteRho[0] + rnd() * (guide.voluteRho[1] - guide.voluteRho[0]);
      arcLen = rho * 2 * Math.PI * (0.8 + rnd() * 0.3);
      helix = true;
    } else if (type === 0) {
      rho = guide.macro[0] + rnd() * (guide.macro[1] - guide.macro[0]);
      helix = rnd() < guide.pHelix;
      arcLen = rho * Math.PI * (helix ? 1.4 + rnd() * 1.5 : 0.7 + rnd() * 1.3);
    } else if (type === 1) {
      rho = guide.medium[0] + rnd() * (guide.medium[1] - guide.medium[0]);
      helix = rnd() < guide.pHelix * 0.7;
      arcLen = rho * Math.PI * (helix ? 1.3 + rnd() * 1.4 : 0.55 + rnd() * 1.35);
    } else if (type === 2) {
      rho = guide.tight[0] + rnd() * (guide.tight[1] - guide.tight[0]);
      arcLen = rho * Math.PI * (0.5 + rnd() * 1.0);
    } else {
      rho = guide.gentle[0] + rnd() * (guide.gentle[1] - guide.gentle[0]);
      arcLen = 2 + rnd() * 3.5;
    }
    arcLen = Math.min(Math.max(arcLen, 2.2), 17);
    let m0;
    if (vol) {
      // keep the volute's axis (made perpendicular to the current tangent)
      const ap = sub(vol.axis, mul(t, dot(vol.axis, t)));
      m0 = len(ap) > 0.25 ? cross(norm(ap), t) : norm(sub([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1], mul(t, 0)));
      if (len(ap) <= 0.25) m0 = norm(sub(m0, mul(t, dot(m0, t))));
    } else if (startVol) {
      // axis roughly along +/-z (a flat roll seen from above), jittered
      const az = [0.35 * (rnd() * 2 - 1), 0.35 * (rnd() * 2 - 1), 1];
      const ap = sub(az, mul(t, dot(az, t)));
      m0 = len(ap) > 0.25 ? cross(norm(ap), t) : norm(sub([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1], mul(t, 0)));
      if (len(ap) <= 0.25) m0 = norm(sub(m0, mul(t, dot(m0, t))));
    } else {
      // random direction perpendicular to t
      let a = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
      a = sub(a, mul(t, dot(a, t)));
      m0 = norm(a);
    }
    m0 = norm(sub(m0, mul(t, dot(m0, t))));
    const n0 = cross(t, m0);
    let gam = 0;
    let gsign = rnd() < 0.5 ? 1 : -1;
    if (helix) {
      const pr = vol || startVol ? guide.pitchVol : guide.pitch;
      const pitch = pr[0] + rnd() * (pr[1] - pr[0]);
      if (vol) gsign = vol.gsign;
      else if (startVol) {
        // climb away from the nearer face of the slab so the roll stays inside it
        const upDown = p[2] > 0 ? -1 : 1;
        gsign = (n0[2] >= 0 ? 1 : -1) * upDown;
      }
      gam = Math.atan(pitch / (2 * Math.PI * rho)) * gsign;
    }
    const cg = Math.cos(gam);
    const sg = Math.sin(gam);
    const n = add(mul(n0, cg), mul(t, sg)); // helix axis
    const et = add(mul(t, cg), mul(n0, -sg)); // in-plane unit tangent at start
    let m = cross(n, et); // direction towards the axis (centre)
    const flip = vol ? vol.flip : rnd() < 0.5;
    if (flip) m = mul(m, -1);
    // for a negative-m choice the axis must be flipped too so that the handedness stays consistent
    return { rho, arcLen, m, et, n, n0, cg, sg, nrm: n, flip, gsign, isVol: !!(vol || startVol) };
  }

  function arcAt(p0, t0, c, lam) {
    const ph = (lam * c.cg) / c.rho;
    const co = Math.cos(ph);
    const si = Math.sin(ph);
    const pos = add(p0, add(add(mul(c.m, c.rho * (1 - co)), mul(c.et, c.rho * si)), mul(c.n, c.sg * lam)));
    const tan = add(add(mul(c.et, c.cg * co), mul(c.m, c.cg * si)), mul(c.n, c.sg));
    return { pos, tan };
  }

  function cost(c, progress) {
    let cst = 0;
    const step = 0.3;
    const n = Math.ceil(c.arcLen / step);
    const samples = [];
    for (let k = 1; k <= n; k++) samples.push(arcAt(p, t, c, Math.min(c.arcLen, k * step)));
    const last = samples[samples.length - 1];
    const look = { pos: add(last.pos, mul(last.tan, 1.6)), tan: last.tan };
    const all = [...samples, look];
    const nExist = pts.length - excl;
    for (let si = 0; si < all.length; si++) {
      const q = all[si].pos;
      const e = inEnv(q);
      if (e > 0) cst += guide.wEnv * e * e;
      let dens = 0;
      let dmin = 1e9;
      for (let j = 0; j < nExist; j += 1) {
        const dx = q[0] - flat[3 * j];
        const dy = q[1] - flat[3 * j + 1];
        const dz = q[2] - flat[3 * j + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < dmin) dmin = d;
        if (d < guide.densR) dens++;
      }
      if (dmin < guide.clear) cst += guide.wClear * (guide.clear - dmin) * (guide.clear - dmin);
      cst += guide.wDens * dens;
      // self clearance inside the arc (arc samples >= 3 units apart along the arc)
      for (let sj = 0; sj < si - Math.ceil(3 / step); sj++) {
        const d = len(sub(q, all[sj].pos));
        if (d < guide.clear) cst += guide.wClear * (guide.clear - d) * (guide.clear - d);
      }
    }
    // gentle depth oscillation along the strand: it dives under and rises over its own coils (over/under weave)
    // and keeps the thin tail inside the core
    const inTailNow = progress > 1 - guide.tailFrac;
    for (let si = 0; si < samples.length; si++) {
      const q = samples[si].pos;
      const lamAbs = pts.length * h + Math.min(c.arcLen, (si + 1) * step);
      const zt = guide.zAmp * A[2] * Math.sin((2 * Math.PI * lamAbs) / zWave + zPhase);
      if (!inTailNow) cst += (guide.wZ * (q[2] - zt) * (q[2] - zt)) / (A[2] * A[2]);
      else {
        const ru = eNorm(q[0], q[1], q[2]);
        if (ru > guide.tailCore) cst += guide.wTail * (ru - guide.tailCore) * (ru - guide.tailCore) * all.length;
      }
    }
    cst /= all.length;
    // loops should face the hero camera (+z)
    cst += guide.wFace * (c.isVol ? 3 : 1) * (1 - c.nrm[2] * c.nrm[2]);
    // tail: dive into the core near the end
    if (progress > 1 - guide.tailFrac) {
      const q = last.pos;
      const f = (progress - (1 - guide.tailFrac)) / guide.tailFrac;
      cst += guide.wCore * f * eNorm(q[0], q[1], q[2] * 1.2);
      cst += guide.wBack * Math.max(0, q[2] + 0.2);
    }
    return cst + rnd() * 0.01;
  }

  let arcs = 0;
  let vol = null;
  while (pts.length < N) {
    const progress = pts.length / N;
    let best = null;
    let bestCost = Infinity;
    const inTail = progress > 1 - guide.tailFrac;
    const type = inTail ? 1 : vol ? 0 : pickType();
    const startVol = !inTail && !vol && type === 0 && rnd() < guide.pVolute;
    for (let k = 0; k < guide.K; k++) {
      const c = candidate(type, vol, startVol);
      const cc = cost(c, progress);
      if (cc < bestCost) {
        bestCost = cc;
        best = c;
      }
    }
    if (startVol) vol = { axis: best.n0, flip: best.flip, gsign: best.gsign, rho: best.rho };
    else if (vol) vol.rho = best.rho;
    const volEnds = !!vol && best.rho <= guide.voluteMin * 1.04;
    // lay down the chosen arc at spacing h
    const nPts = Math.min(N - pts.length, Math.round(best.arcLen / h));
    const p0 = p;
    const t0 = t;
    for (let k = 1; k <= nPts; k++) {
      const r = arcAt(p0, t0, best, k * h);
      pushPt(r.pos);
      p = r.pos;
      t = norm(r.tan);
    }
    if (volEnds) vol = null;
    arcs++;
    log(
      `  guide arc ${String(arcs).padStart(2)}: rho=${best.rho.toFixed(2)} len=${best.arcLen.toFixed(1)} ` +
        `cost=${bestCost.toFixed(1)} progress=${((pts.length / N) * 100).toFixed(0)}%`
    );
  }

  const out = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) {
    out[3 * i] = pts[i][0];
    out[3 * i + 1] = pts[i][1];
    out[3 * i + 2] = pts[i][2];
  }
  return { positions: out, arcs };
}
