// AUTHORED composition: turns a hand-placed layout (anchors traced from the reference plate) into the guide path.
//
// Unlike the random arc-walk (guide.js) this is deterministic and art-directed: a layout lists the body's route as
// anchor points (x, y in reference-image pixels, z = relative depth in body diameters) plus spiral "formations".
// One centripetal Catmull-Rom spline runs through everything, so the strand is a single continuous tube whose depth
// changes along its path (it dives behind one coil and re-emerges in front of another). The relaxation solver then
// resolves contacts, bend limits and layering while a spring keeps it near the authored positions.
//
// Layout module contract (tools/layouts/<name>.js):
//   export const px = { perD, cx, cy }   image pixels per body diameter, and the image pixel that becomes the origin
//   export function configure(cfg)       override bake config (L, head, relax ...)
//   export function anchors()            [[px, py, z], ...] in body order, snout first
//   export function warp([px, py, z])    optional smooth displacement (twists the circles); warpSkip = leading anchors left alone

/** Anchors of a spiral / ring / arc: centre c (px), centreline radius R=[start,end] (px), start angle a0 (deg, 0 = +x,
 * counter-clockwise on screen), `turns`, dir (+1 CCW / -1 CW on screen), z=[start,end]; sx/sy make ovals. */
export function spiral({ c, R, a0, turns, dir = 1, z = [0, 0], sx = 1, sy = 1, step = 30 }) {
  const n = Math.max(2, Math.ceil((Math.abs(turns) * 360) / step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ang = ((a0 + dir * turns * 360 * t) * Math.PI) / 180;
    const r = R[0] + (R[1] - R[0]) * t;
    out.push([c[0] + r * Math.cos(ang) * sx, c[1] - r * Math.sin(ang) * sy, z[0] + (z[1] - z[0]) * t]);
  }
  return out;
}

function crSegment(P0, P1, P2, P3, k) {
  const d = (a, b) => Math.max(1e-4, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) ** 0.5);
  const t0 = 0;
  const t1 = t0 + d(P0, P1);
  const t2 = t1 + d(P1, P2);
  const t3 = t2 + d(P2, P3);
  const out = [];
  const mix = (A, B, a, b) => [0, 1, 2].map((i) => A[i] * a + B[i] * b);
  for (let s = 0; s < k; s++) {
    const t = t1 + ((t2 - t1) * s) / k;
    const A1 = mix(P0, P1, (t1 - t) / (t1 - t0), (t - t0) / (t1 - t0));
    const A2 = mix(P1, P2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1));
    const A3 = mix(P2, P3, (t3 - t) / (t3 - t2), (t - t2) / (t3 - t2));
    const B1 = mix(A1, A2, (t2 - t) / (t2 - t0), (t - t0) / (t2 - t0));
    const B2 = mix(A2, A3, (t3 - t) / (t3 - t1), (t - t1) / (t3 - t1));
    out.push(mix(B1, B2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1)));
  }
  return out;
}

/** Resamples the authored route at spacing h. The first head.nPin particles are the pinned straight head. */
export function composeGuide(cfg, layout, log = console.log) {
  const { N, h, head } = cfg;
  const { perD, cx, cy } = layout.px;
  // A body at depth z appears magnified by camD / (camD - z) from the fixed plate camera, so an anchor traced at image
  // position (x, y) must sit at world (x, y) * (camD - z) / camD to PROJECT back onto that image position.
  const camD = layout.px.camD || 1e9;
  const toD = (a) => {
    const k = (camD - a[2]) / camD;
    return [((a[0] - cx) / perD) * k, ((cy - a[1]) / perD) * k, a[2]];
  };
  const anchorsPx = layout.anchors();
  const warped = layout.warp ? anchorsPx.map((a, i) => (i < (layout.warpSkip || 0) ? a : layout.warp(a))) : anchorsPx;
  const raw = warped.map(toD);
  const A = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1], p[2] - raw[i - 1][2]) > 1e-3);
  const ext = [A[0].map((v, i) => 2 * v - A[1][i]), ...A, A[A.length - 1].map((v, i) => 2 * v - A[A.length - 2][i])];
  const dense = [];
  for (let i = 0; i < A.length - 1; i++) {
    const segLen = Math.hypot(A[i + 1][0] - A[i][0], A[i + 1][1] - A[i][1], A[i + 1][2] - A[i][2]);
    dense.push(...crSegment(ext[i], ext[i + 1], ext[i + 2], ext[i + 3], Math.max(4, Math.ceil(segLen / 0.02))));
  }
  dense.push(A[A.length - 1]);
  const cum = [0];
  for (let i = 1; i < dense.length; i++)
    cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1], dense[i][2] - dense[i - 1][2]));
  const total = cum[cum.length - 1];
  const need = (N - 1) * h;
  log(`  compose: ${A.length} anchors, authored path ${total.toFixed(1)} D, body length ${need.toFixed(1)} D` + (total < need ? '  (SHORT: tail is extended)' : total > need + 0.05 ? '  (LONG: tail is cut)' : ''));
  const out = new Float64Array(N * 3);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = Math.min(i * h, total);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const f = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    for (let c = 0; c < 3; c++) out[3 * i + c] = dense[j][c] + (dense[j + 1][c] - dense[j][c]) * f;
  }
  if (total < need) {
    const k = Math.floor(total / h);
    const T = [0, 1, 2].map((c) => out[3 * k + c] - out[3 * (k - 3) + c]);
    const tl = Math.hypot(...T) || 1;
    for (let i = k + 1; i < N; i++) for (let c = 0; c < 3; c++) out[3 * i + c] = out[3 * (i - 1) + c] + (T[c] / tl) * h;
  }
  // the pinned head is exactly straight along the configured tangent
  for (let i = 0; i < head.nPin; i++) for (let c = 0; c < 3; c++) out[3 * i + c] = head.tip[c] + head.tangent[c] * i * h;
  return { positions: out, arcs: A.length, authoredLength: total };
}
