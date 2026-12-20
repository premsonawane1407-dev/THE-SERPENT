// The reference PLATE framing, shared by the camera (src/core/Camera.js), the authored layout (tools/layouts/photo.js)
// and the offline gap-map tool (tools/gapmap.mjs). PURE: no imports.
//
// The reference photograph is 2000 x 1585 plate pixels. `perD` pixels = 1 body diameter at mid-body. The visible
// picture inside its black print border is the `crop` rectangle; the hero camera COVERS the viewport with it, so the
// serpent fills the whole screen edge to edge (the photograph's mass is cropped by the frame, not floating in black).
export const PLATE = {
  perD: 300,
  cx: 1000, // plate pixel that becomes the world origin
  cy: 795,
  crop: { x0: -255, x1: 2255, y0: 150, y1: 1444 },
  fovDeg: 24,
  minCropFrac: 0.58, // portrait windows: never show less than this fraction of the crop width (dolly back instead)
};

export const cropAspect = () => (PLATE.crop.x1 - PLATE.crop.x0) / (PLATE.crop.y1 - PLATE.crop.y0);

/** Visible size (body diameters, at z = 0) and camera distance that cover a viewport of the given aspect. */
export function plateView(aspect) {
  const cw = (PLATE.crop.x1 - PLATE.crop.x0) / PLATE.perD;
  const ch = (PLATE.crop.y1 - PLATE.crop.y0) / PLATE.perD;
  let visH;
  if (aspect >= cw / ch) visH = cw / aspect; // wide window: fit the crop width, crop top and bottom
  else visH = Math.max(ch, (cw * PLATE.minCropFrac) / aspect); // tall window: fit the height (crop the sides), but keep >= minCropFrac of the width
  const visW = visH * aspect;
  const dist = visH / 2 / Math.tan((PLATE.fovDeg * Math.PI) / 360);
  return { visW, visH, dist };
}

/** Camera distance of the reference-aspect plate (what the layout's perspective correction assumes). */
export const referenceDist = () => plateView(cropAspect()).dist;
