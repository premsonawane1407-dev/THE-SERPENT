import * as THREE from 'three';

/**
 * SPECIES: the palette and pattern table the skin shader reads (SkinMaterial.js). Every snake in the film is the SAME anatomy
 * (one tube, one head model, one scale lattice) wearing a different skin: the story is "one body, endless forms", and the
 * finale shows the original coil's skin running through all of them along its length.
 *
 * Colours are sRGB here and converted to linear when packed. Order of the colour slots is fixed by the shader (C_* constants).
 * Pattern parameters:
 *   p0  (patch, band, chevron, hoodMark)       how much of each pattern layer is painted (0..1)
 *   p1  (bandPeriod D, wideFraction, lineFraction, bellyAmount)   rings round the body: a wide band (bndC) with thin lines (bndB) beside it
 *   p2  (chevPeriod D, lineWidth D, glow, tailTint)               V-shaped lines on the back, their glow, the pale tail tip
 *   p3  (roughness scale, edge-accent weight, 0, 0)
 */
export const NSP = 5;
export const NC = 18;

const C = ['dor', 'fla', 'yel', 'acc', 'cream', 'belA', 'belB', 'belE', 'labA', 'labB', 'iriA', 'iriB', 'bndB', 'bndC', 'infA', 'infB', 'chA', 'chB'];

export const SPECIES = [
  {
    id: 'python', // green tree python: the original skin, byte for byte
    rim: [0.03, 0.15, 0.115],
    col: {
      dor: [0.276, 0.292, 0.125], fla: [0.458, 0.476, 0.17], yel: [0.56, 0.56, 0.15], acc: [0.09, 0.4, 0.38], cream: [0.84, 0.81, 0.54],
      belA: [0.8, 0.7, 0.4], belB: [0.88, 0.83, 0.56], belE: [0.74, 0.54, 0.2], labA: [0.7, 0.68, 0.24], labB: [0.88, 0.84, 0.44],
      iriA: [0.82, 0.66, 0.14], iriB: [0.44, 0.27, 0.04], bndB: [0.84, 0.81, 0.54], bndC: [0.84, 0.81, 0.54],
      infA: [0.82, 0.78, 0.42], infB: [0.9, 0.86, 0.54], chA: [0.86, 0.81, 0.52], chB: [0.91, 0.87, 0.61],
    },
    par: [[1, 0, 0, 0], [4, 0, 0, 0], [3, 0.05, 0, 1], [1, 1, 0, 0]],
  },
  {
    id: 'tricolour', // a banded ground snake: red, black and cream rings (the pattern that lies about being dangerous)
    rim: [0.1, 0.115, 0.16],
    col: {
      dor: [0.03, 0.028, 0.03], fla: [0.045, 0.04, 0.042], yel: [0.07, 0.06, 0.05], acc: [0.2, 0.23, 0.32], cream: [0.7, 0.65, 0.5],
      belA: [0.86, 0.82, 0.68], belB: [0.93, 0.9, 0.78], belE: [0.7, 0.62, 0.45], labA: [0.8, 0.74, 0.58], labB: [0.9, 0.85, 0.7],
      iriA: [0.86, 0.62, 0.12], iriB: [0.4, 0.2, 0.03], bndB: [0.92, 0.82, 0.52], bndC: [0.5, 0.055, 0.032],
      infA: [0.82, 0.77, 0.62], infB: [0.9, 0.86, 0.72], chA: [0.86, 0.82, 0.68], chB: [0.93, 0.9, 0.78],
    },
    par: [[0, 1, 0, 0], [4.4, 0.56, 0.15, 0.7], [3, 0.05, 0, 0], [0.82, 0.12, 0, 0]],
  },
  {
    id: 'cobra', // dark, bronze-edged, with a pale spectacle mark on the hood
    rim: [0.34, 0.14, 0.035],
    col: {
      dor: [0.1, 0.082, 0.052], fla: [0.2, 0.15, 0.08], yel: [0.3, 0.22, 0.1], acc: [0.52, 0.36, 0.14], cream: [0.9, 0.8, 0.6],
      belA: [0.5, 0.36, 0.19], belB: [0.62, 0.47, 0.25], belE: [0.34, 0.2, 0.085], labA: [0.7, 0.56, 0.32], labB: [0.84, 0.72, 0.46],
      iriA: [0.92, 0.5, 0.08], iriB: [0.45, 0.12, 0.02], bndB: [0.88, 0.78, 0.5], bndC: [0.2, 0.14, 0.07],
      infA: [0.55, 0.42, 0.24], infB: [0.66, 0.52, 0.3], chA: [0.58, 0.45, 0.26], chB: [0.66, 0.52, 0.3],
    },
    par: [[0, 0.5, 0, 1], [2.3, 0, 0.1, 0.2], [3, 0.05, 0, 0], [0.7, 0.55, 0, 0]],
  },
  {
    id: 'seasnake', // blue-black and pale rings, wet gloss
    rim: [0.04, 0.2, 0.3],
    col: {
      dor: [0.035, 0.075, 0.11], fla: [0.05, 0.1, 0.145], yel: [0.075, 0.14, 0.19], acc: [0.22, 0.5, 0.68], cream: [0.7, 0.8, 0.85],
      belA: [0.74, 0.82, 0.86], belB: [0.86, 0.91, 0.93], belE: [0.5, 0.6, 0.7], labA: [0.7, 0.78, 0.82], labB: [0.82, 0.88, 0.9],
      iriA: [0.82, 0.76, 0.42], iriB: [0.4, 0.3, 0.1], bndB: [0.6, 0.78, 0.88], bndC: [0.42, 0.6, 0.74],
      infA: [0.72, 0.8, 0.84], infB: [0.84, 0.9, 0.92], chA: [0.76, 0.84, 0.88], chB: [0.86, 0.91, 0.93],
    },
    par: [[0, 1, 0, 0], [3.4, 0.4, 0.0, 0.9], [3, 0.05, 0, 0], [0.62, 0.2, 0, 0]],
  },
  {
    id: 'mythic', // obsidian with gold chevrons that glow: the ring
    rim: [0.42, 0.24, 0.05],
    col: {
      dor: [0.012, 0.013, 0.012], fla: [0.02, 0.021, 0.018], yel: [0.035, 0.03, 0.02], acc: [0.95, 0.66, 0.17], cream: [0.95, 0.8, 0.4],
      belA: [0.11, 0.065, 0.025], belB: [0.17, 0.105, 0.04], belE: [0.2, 0.12, 0.035], labA: [0.8, 0.58, 0.2], labB: [0.95, 0.76, 0.35],
      iriA: [1.0, 0.82, 0.3], iriB: [0.7, 0.35, 0.05], bndB: [1.0, 0.72, 0.2], bndC: [0.6, 0.4, 0.1],
      infA: [0.2, 0.13, 0.05], infB: [0.26, 0.17, 0.07], chA: [0.2, 0.13, 0.05], chB: [0.26, 0.17, 0.07],
    },
    par: [[0, 0, 1, 0], [4, 0, 0, 0], [2.6, 0.13, 1.0, 0], [0.5, 1, 0, 0]],
  },
];

const toLinear = (v) => new THREE.Vector3(Math.pow(v[0], 2.2), Math.pow(v[1], 2.2), Math.pow(v[2], 2.2));

/** the shared uniform entries (one table for every snake) */
export function speciesUniforms() {
  const col = [];
  const par = [];
  for (const sp of SPECIES) {
    for (const k of C) col.push(toLinear(sp.col[k]));
    for (const p of sp.par) par.push(new THREE.Vector4(...p));
  }
  return { uSpCol: { value: col }, uSpPar: { value: par } };
}

export const speciesIndex = (id) => SPECIES.findIndex((s) => s.id === id);
