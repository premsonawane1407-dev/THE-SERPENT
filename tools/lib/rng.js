// Small deterministic helpers shared by the bake tools.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;

/** Smooth, seeded, low-frequency lump function on the unit sphere: returns about [-1, 1]. */
export function makeLumps(seed, count = 5) {
  const r = mulberry32(seed ^ 0x9e3779b9);
  const comps = [];
  for (let i = 0; i < count; i++) {
    const v = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1];
    const l = Math.hypot(...v) || 1;
    comps.push({ v: v.map((c) => c / l), f: 1.2 + r() * 2.0, p: r() * Math.PI * 2, a: 0.5 + r() * 0.5 });
  }
  const norm = comps.reduce((s, c) => s + c.a, 0);
  return (dx, dy, dz) => {
    let s = 0;
    for (const c of comps) s += c.a * Math.sin(c.f * (dx * c.v[0] + dy * c.v[1] + dz * c.v[2]) * 2.0 + c.p);
    return s / norm;
  };
}
