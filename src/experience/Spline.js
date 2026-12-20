/**
 * Smooth interpolation for the camera director. Two flavours, both C1 (no jerks in velocity at the keyframes):
 *
 *  - `catmull(keys, t, out)`: non-uniform Catmull-Rom (Barry-Goldman form) with the keyframe TIMES as knots, for vectors
 *    (camera position and look-at). The camera passes through every keyframe and its speed is continuous.
 *  - `pchip(keys, t, c)`: monotone cubic Hermite (Fritsch-Carlson) for one scalar channel (lens, aperture, light
 *    levels). Unlike Catmull-Rom it can never overshoot between keys, so a light level never dips below its keys and
 *    an aperture never goes negative.
 *
 * keys: [{ t, v }] sorted by t, v = array of numbers (catmull) or a number (pchip).
 */

function seg(keys, t) {
  const n = keys.length;
  if (t <= keys[0].t) return 0;
  if (t >= keys[n - 1].t) return n - 2;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].t <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** vector spline; `out` is an array of the same length as the key vectors */
export function catmull(keys, t, out) {
  const n = keys.length;
  const i = seg(keys, t);
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const dim = k1.v.length;
  t = Math.min(Math.max(t, k1.t), k2.t);
  // phantom end points: reflect the neighbouring key through the end key
  const t0 = i > 0 ? keys[i - 1].t : k1.t - (k2.t - k1.t);
  const t3 = i + 2 < n ? keys[i + 2].t : k2.t + (k2.t - k1.t);
  // linear blend of A at time ta and B at time tb, evaluated at t
  const a = (ta, tb, A, B) => A + (B - A) * ((t - ta) / (tb - ta));
  for (let d = 0; d < dim; d++) {
    const P1 = k1.v[d];
    const P2 = k2.v[d];
    const P0 = i > 0 ? keys[i - 1].v[d] : 2 * P1 - P2;
    const P3 = i + 2 < n ? keys[i + 2].v[d] : 2 * P2 - P1;
    const A1 = a(t0, k1.t, P0, P1);
    const A2 = a(k1.t, k2.t, P1, P2);
    const A3 = a(k2.t, t3, P2, P3);
    const B1 = a(t0, k2.t, A1, A2);
    const B2 = a(k1.t, t3, A2, A3);
    out[d] = a(k1.t, k2.t, B1, B2);
  }
  return out;
}

/** monotone cubic Hermite through (t, v) keys */
export function pchipPrepare(keys) {
  const n = keys.length;
  const d = new Array(n - 1);
  const m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (keys[i + 1].v - keys[i].v) / (keys[i + 1].t - keys[i].t);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const h0 = keys[i].t - keys[i - 1].t;
      const h1 = keys[i + 1].t - keys[i].t;
      const w1 = 2 * h1 + h0;
      const w2 = h1 + 2 * h0;
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  // the ends: ease to rest (zero slope) so a scalar never starts or stops with a push
  m[0] = 0;
  m[n - 1] = 0;
  return m;
}

export function pchip(keys, m, t) {
  const i = seg(keys, t);
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const h = k2.t - k1.t;
  const s = Math.min(Math.max((t - k1.t) / h, 0), 1);
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * k1.v + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * k2.v + (s3 - s2) * h * m[i + 1];
}
