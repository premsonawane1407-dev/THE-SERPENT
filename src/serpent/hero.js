// The HERO framing for the baked pile: a fixed frontal camera on the pile's centre, lens 24 deg, that COVERS the window with the
// dense middle of the heap (the pile is a rounded mound now, so the visible rectangle is fitted INSIDE its elliptical silhouette:
// the heap fills the screen edge to edge instead of floating as a block). PURE: no imports.
//
// (src/serpent/plate.js is the old, photograph-specific plate of the first layout; the tools for that layout still use it.)
export const HERO = { fovDeg: 24, fill: 1.0 };

/**
 * @param spine  the loaded spine ({ meta.bounds: {min, max} })
 * @param aspect window aspect (width / height)
 * @returns { dist, cx, cy, cz, visW, visH } camera at (cx, cy, cz + dist) looking at (cx, cy, cz)
 */
export function heroView(spine, aspect) {
  const b = spine.meta.bounds;
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const rx = (b.max[0] - b.min[0]) / 2;
  const ry = (b.max[1] - b.min[1]) / 2;
  // largest rectangle of the window's aspect inside the ellipse (x/rx)^2 + (y/ry)^2 <= fill^2
  const a = HERO.fill / Math.sqrt(1 / (rx * rx) + 1 / (aspect * ry) ** 2); // half width
  const visW = Math.max(2 * a, 3.4);
  const visH = visW / aspect;
  const dist = visH / 2 / Math.tan((HERO.fovDeg * Math.PI) / 360);
  return { dist, cx, cy, cz, visW, visH };
}
