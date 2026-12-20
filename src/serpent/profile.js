// Shared anatomical profile of the serpent. PURE functions, no imports:
// used by the offline bake tool (tools/) AND the runtime (src/).
//
// World units: 1 unit = body diameter at mid-body (so mid-body radius = 0.5).
// s = arclength from the snout tip (s = 0) towards the tail tip (s = L).

export const BODY = {
  L: 80, // total length in body diameters (architecture target 70-100)
};

export const HEAD = {
  capLen: 0.3, // rounded snout cap length (blunt, shovel-like snout)
  rSnout: 0.21, // half-width where the cap ends
  rHead: 0.35, // half-width behind the eyes / at the jaw hinge
  rNeck: 0.27, // half-width at the narrowest point of the neck
  sHeadMax: 1.05, // s of maximum head width
  sNeck0: 2.4, // s where the neck reaches its minimum
  sEnd: 3.7, // the head cross-section model blends out into the plain body section by here (the neck)
  ringStep: 0.018, // bake: ring spacing over the head (the body uses cfg.ringSpacing): the eyes and nostrils need rings
  ringUntil: 3.8,
};

/**
 * Head cross-section (GATE 2). The spine runs through the middle of the head; at arclength s the section is a
 * super-ellipse whose lateral half-width is radiusAt(s) and whose dorsal / ventral half-heights are kD / kV TIMES that
 * half-width, with the exponent ex (2/n: smaller = squarer, a flat skull roof and near-vertical cheeks).
 * A snake head is much lower than wide, the lower jaw is shallower than the skull, and the neck rounds up again.
 * Knots: [s, kD, kV, ex]. Sampled at HEAD_TABLE_DS for the shader (shared single source of truth).
 */
export const HEAD_TABLE_DS = 0.1;
const HEAD_SECTION_KNOTS = [
  [0.0, 0.92, 0.82, 0.62],
  [0.25, 0.86, 0.74, 0.6],
  [0.5, 0.8, 0.68, 0.6],
  [0.8, 0.78, 0.64, 0.6],
  [1.1, 0.78, 0.62, 0.64],
  [1.5, 0.8, 0.66, 0.72],
  [2.0, 0.86, 0.76, 0.8],
  [2.4, 0.92, 0.86, 0.85],
  [3.0, 0.98, 0.96, 0.88],
  [3.7, 1.0, 1.0, 0.88],
];

// Scale lattice shared by the bake (row coordinate) and the skin shader. A snake keeps a FIXED number of scale
// columns around its body, so scales shrink smoothly with the radius. Gate 3 first pass.
export const SCALE = {
  cols: 64, // scale columns around the circumference (even: rows are staggered by half a column)
  aspect: 1.2, // scale length / scale width
  rMin: 0.14, // below this radius the lattice stops shrinking (keeps the row coordinate finite at the tail tip)
};

const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Monotone cubic (Fritsch-Carlson) through knots, no overshoot, C1.
function makePchip(knots) {
  const n = knots.length;
  const xs = knots.map((k) => k[0]);
  const ys = knots.map((k) => k[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}

/** Table of the head section knots resampled at HEAD_TABLE_DS from s = 0 to HEAD.sEnd (+ one guard sample). */
export function headSectionTable() {
  const n = Math.round(HEAD.sEnd / HEAD_TABLE_DS) + 2;
  const col = (c) => makePchip(HEAD_SECTION_KNOTS.map((k) => [k[0], k[c]]));
  const fns = [col(1), col(2), col(3)];
  const out = { kD: [], kV: [], ex: [] };
  for (let i = 0; i < n; i++) {
    const s = i * HEAD_TABLE_DS;
    out.kD.push(fns[0](s));
    out.kV.push(fns[1](s));
    out.ex.push(fns[2](s));
  }
  return out;
}

const bodyCache = new Map();
function bodyCurve(L) {
  if (!bodyCache.has(L)) {
    bodyCache.set(
      L,
      makePchip([
        [HEAD.sNeck0, HEAD.rNeck],
        [5.0, 0.38],
        [0.12 * L, 0.46],
        [0.2 * L, 0.5],
        [0.74 * L, 0.5],
        [0.86 * L, 0.34],
        [0.95 * L, 0.15],
      ])
    );
  }
  return bodyCache.get(L);
}

/**
 * Variable girth: a muscular snake is not a uniform pipe. Slow swells (fed / flexed stretches) and waists run along the
 * body, up to about +-12% of the radius. Faded out over the neck and the tapering tail so the anatomy still reads.
 * Shared with the bake: the relaxation packs the pile with the SAME widths the renderer draws.
 */
export function girth(s, L = BODY.L) {
  const w = smoothstep(HEAD.sNeck0 + 1.5, HEAD.sNeck0 + 7, s) * (1 - smoothstep(0.8 * L, 0.93 * L, s));
  const swell = 0.075 * Math.sin((s / 15.7) * Math.PI * 2 + 0.6) + 0.045 * Math.sin((s / 6.3) * Math.PI * 2 + 2.2) + 0.03 * Math.sin((s / 3.1) * Math.PI * 2 + 4.1);
  return 1 + w * swell;
}

/** Visible half-width of the body at arclength s. */
export function radiusAt(s, L = BODY.L) {
  const H = HEAD;
  if (s <= 0) return 0;
  if (s >= L) return 0;
  if (s < H.capLen) {
    const u = 1 - s / H.capLen;
    return H.rSnout * Math.sqrt(Math.max(0, 1 - u * u));
  }
  if (s < H.sHeadMax) return H.rSnout + (H.rHead - H.rSnout) * smoothstep(H.capLen, H.sHeadMax, s);
  if (s < H.sNeck0) return H.rHead + (H.rNeck - H.rHead) * smoothstep(H.sHeadMax, H.sNeck0, s);
  const tailStart = 0.95 * L;
  if (s < tailStart) return bodyCurve(L)(s) * girth(s, L);
  const u = (s - tailStart) / (L - tailStart);
  return 0.15 * Math.pow(Math.max(0, 1 - u), 0.6); // rounded, blunt tip (an exponent below 1 closes it with a round cap)
}

/** 1 in the head, fading to 0 in the neck. Drives the (temporary) head cross-section. */
export function headFactor(s) {
  return 1 - smoothstep(1.4, 3.0, s);
}

/** Radius used for tube-tube collision during relaxation (before growth scaling). */
export function collisionRadius(s, L = BODY.L, factor = 0.9) {
  return Math.max(0.012, radiusAt(s, L) * (1 - 0.2 * headFactor(s)) * factor);
}
