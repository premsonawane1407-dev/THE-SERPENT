/**
 * A polyline that knows its arclength. Poses are described as a dense walk (x, y, z) and then handed to a DynSnake: ring i of the snake
 * is placed at arclength sList[i] along the walk, so the body keeps its length however the path bends.
 */
export class Poly {
  constructor(cap = 20000) {
    this.p = new Float64Array(cap * 3);
    this.s = new Float64Array(cap);
    this.n = 0;
  }
  reset() {
    this.n = 0;
  }
  push(x, y, z) {
    const n = this.n;
    const p = this.p;
    if (n === 0) this.s[0] = 0;
    else this.s[n] = this.s[n - 1] + Math.hypot(x - p[3 * n - 3], y - p[3 * n - 2], z - p[3 * n - 1]);
    p[3 * n] = x;
    p[3 * n + 1] = y;
    p[3 * n + 2] = z;
    this.n = n + 1;
  }
  get length() {
    return this.n ? this.s[this.n - 1] : 0;
  }
  /** point at arclength s (extrapolates along the end tangents) into out[o..o+2] */
  at(s, out, o = 0) {
    const n = this.n;
    const p = this.p;
    const S = this.s;
    if (s <= 0 || n < 2) {
      const dx = p[3] - p[0];
      const dy = p[4] - p[1];
      const dz = p[5] - p[2];
      const l = Math.hypot(dx, dy, dz) || 1;
      out[o] = p[0] + (dx / l) * s;
      out[o + 1] = p[1] + (dy / l) * s;
      out[o + 2] = p[2] + (dz / l) * s;
      return;
    }
    if (s >= S[n - 1]) {
      const a = 3 * (n - 2);
      const dx = p[a + 3] - p[a];
      const dy = p[a + 4] - p[a + 1];
      const dz = p[a + 5] - p[a + 2];
      const l = Math.hypot(dx, dy, dz) || 1;
      const e = s - S[n - 1];
      out[o] = p[a + 3] + (dx / l) * e;
      out[o + 1] = p[a + 4] + (dy / l) * e;
      out[o + 2] = p[a + 5] + (dz / l) * e;
      return;
    }
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid] <= s) lo = mid;
      else hi = mid;
    }
    const f = (s - S[lo]) / Math.max(1e-12, S[hi] - S[lo]);
    out[o] = p[3 * lo] + (p[3 * hi] - p[3 * lo]) * f;
    out[o + 1] = p[3 * lo + 1] + (p[3 * hi + 1] - p[3 * lo + 1]) * f;
    out[o + 2] = p[3 * lo + 2] + (p[3 * hi + 2] - p[3 * lo + 2]) * f;
  }
  /** place every ring of a DynSnake on this path (ring i at arclength sList[i] + offset) */
  fill(snake, offset = 0) {
    const { sList, P, M } = snake;
    const n = this.n;
    const p = this.p;
    const S = this.s;
    let j = 0;
    for (let i = 0; i < M; i++) {
      const s = sList[i] + offset;
      if (s <= 0 || s >= S[n - 1] || n < 2) {
        this.at(s, P, 3 * i);
        continue;
      }
      while (j < n - 2 && S[j + 1] < s) j++;
      while (j > 0 && S[j] > s) j--;
      const f = (s - S[j]) / Math.max(1e-12, S[j + 1] - S[j]);
      P[3 * i] = p[3 * j] + (p[3 * j + 3] - p[3 * j]) * f;
      P[3 * i + 1] = p[3 * j + 1] + (p[3 * j + 4] - p[3 * j + 1]) * f;
      P[3 * i + 2] = p[3 * j + 2] + (p[3 * j + 5] - p[3 * j + 2]) * f;
    }
  }
}

export const smooth01 = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;

/** small deterministic 2D value noise for props (not for the skin) */
export function makeNoise(seed = 1) {
  const h = (x, y) => {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  };
}
