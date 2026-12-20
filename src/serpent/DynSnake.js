import * as THREE from 'three';
import { Serpent } from './Serpent.js';
import { HEAD, SCALE, radiusAt, headFactor } from './profile.js';
import { speciesIndex, SPECIES } from './species.js';

/**
 * A snake whose spine is built every frame on the CPU, in exactly the layout of the baked spine (see Spine.js), so the SAME
 * skin shader, head, eyes, tongue and animator draw it. The baked pile never moves; these snakes slither, rear, coil and swim.
 *
 * Rings keep a fixed arclength spacing (a snake does not stretch): the caller fills `P` (ring centres, in world space) with points that
 * are `spacing` apart along the body (a path that is walked by arclength guarantees it), then calls `commit()`, which derives tangents,
 * a continuous dorsal normal (parallel transport pulled towards an optional "which way is up" hint), uploads the texture and re-seats the head,
 * tongue and eyes on the new frames.
 */

const DEFAULT_SPACING = 0.05;

export function ringList(L, spacing = DEFAULT_SPACING) {
  const s = [0];
  for (let x = 0; x < L; ) {
    const r = radiusAt(x, L);
    x += Math.min(Math.max(0.25 * r + 0.004, 0.004), x < HEAD.ringUntil ? Math.min(spacing, HEAD.ringStep) : spacing);
    s.push(Math.min(x, L));
    if (x >= L) break;
  }
  return Float64Array.from(s);
}

let whiteAO = null;
const getWhiteAO = () => {
  if (!whiteAO) {
    whiteAO = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    whiteAO.minFilter = whiteAO.magFilter = THREE.LinearFilter;
    whiteAO.wrapS = THREE.ClampToEdgeWrapping;
    whiteAO.wrapT = THREE.RepeatWrapping;
    whiteAO.generateMipmaps = false;
    whiteAO.needsUpdate = true;
  }
  return whiteAO;
};

export class DynSnake {
  /**
   * @param {object} o
   * @param {number} o.L        body length in body diameters
   * @param {string} o.species  id from species.js
   * @param {number} [o.girth]  multiplies the body radius (1 = the standard 0.5 D)
   */
  constructor({ L, species = 'python', girth = 1, spacing = DEFAULT_SPACING, clearcoat, clearcoatRoughness, seed } = {}) {
    this.L = L;
    this.sList = ringList(L, spacing);
    const M = (this.M = this.sList.length);
    this.P = new Float64Array(M * 3);
    this.T = new Float64Array(M * 3);
    this.Nn = new Float64Array(M * 3);
    this.rad = new Float64Array(M);
    for (let i = 0; i < M; i++) {
      const s = this.sList[i];
      this.rad[i] = radiusAt(s, L) * (s > 4 ? girth : 1);
    }
    // cumulative scale-row coordinate (as in the bake)
    this.rowU = new Float64Array(M);
    for (let i = 1; i < M; i++) {
      this.rowU[i] = this.rowU[i - 1] + ((this.sList[i] - this.sList[i - 1]) * SCALE.cols) / (SCALE.aspect * 2 * Math.PI * Math.max(this.rad[i], SCALE.rMin));
    }

    const data = new Float32Array(6 * M * 4);
    const tex = new THREE.DataTexture(data, M, 6, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;

    const sphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.spine = {
      meta: { aoBins: 1 },
      count: M,
      length: L,
      data,
      spineTex: tex,
      aoTex: getWhiteAO(),
      box: new THREE.Box3(new THREE.Vector3(-1e4, -1e4, -1e4), new THREE.Vector3(1e4, 1e4, 1e4)),
      sphere,
    };
    // rows that never change: radius, arclength, head factor, scale-row coordinate
    for (let i = 0; i < M; i++) {
      data[(0 * M + i) * 4 + 3] = this.rad[i];
      data[(1 * M + i) * 4 + 3] = this.sList[i];
      data[(2 * M + i) * 4 + 3] = headFactor(this.sList[i]);
      data[(5 * M + i) * 4 + 1] = this.rowU[i];
    }

    const sp = SPECIES[speciesIndex(species)];
    this.species = species;
    this.serpent = new Serpent(this.spine, { species: speciesIndex(species), rim: sp.rim, clearcoat, clearcoatRoughness, seed });
    this.mesh = this.serpent.mesh;
    this.uniforms = this.serpent.uniforms;
    this.anim = this.serpent.anim;
    this._a = new THREE.Vector3();
    this.hint = null;
    this.up = [0, 1, 0];
  }

  /** index of the ring nearest arclength s */
  indexAt(s) {
    const L = this.sList;
    let lo = 0;
    let hi = L.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (L[mid] <= s) lo = mid;
      else hi = mid;
    }
    return s - L[lo] < L[hi] - s ? lo : hi;
  }

  /** world position of the body centre at arclength s (after the last commit) */
  at(s, out = new THREE.Vector3()) {
    const i = this.indexAt(s);
    return out.set(this.P[3 * i], this.P[3 * i + 1], this.P[3 * i + 2]);
  }
  /** frame at arclength s: position, tangent, dorsal normal */
  frame(s) {
    const i = this.indexAt(s);
    const g = (A) => new THREE.Vector3(A[3 * i], A[3 * i + 1], A[3 * i + 2]);
    const T = g(this.T);
    const N = g(this.Nn);
    return { C: g(this.P), T, N, B: new THREE.Vector3().crossVectors(T, N), r: this.rad[i], i };
  }

  /** after the caller has filled this.P: derive frames, upload, re-seat head and tongue. hint(i, s, P, T, out) = preferred dorsal direction */
  commit(hint = this.hint) {
    const { M, P, T, Nn, spine } = this;
    const d = spine.data;
    for (let i = 0; i < M; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(M - 1, i + 1);
      let tx = P[3 * b] - P[3 * a];
      let ty = P[3 * b + 1] - P[3 * a + 1];
      let tz = P[3 * b + 2] - P[3 * a + 2];
      const l = Math.hypot(tx, ty, tz) || 1;
      T[3 * i] = tx / l;
      T[3 * i + 1] = ty / l;
      T[3 * i + 2] = tz / l;
    }
    const hv = [0, 0, 0];
    let px = this.up[0];
    let py = this.up[1];
    let pz = this.up[2];
    for (let i = 0; i < M; i++) {
      const tx = T[3 * i];
      const ty = T[3 * i + 1];
      const tz = T[3 * i + 2];
      // parallel-transported previous normal, made perpendicular to the new tangent
      let dd = px * tx + py * ty + pz * tz;
      let nx = px - dd * tx;
      let ny = py - dd * ty;
      let nz = pz - dd * tz;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-4) {
        // degenerate: pick anything perpendicular
        nx = ty;
        ny = -tx;
        nz = 0;
        nl = Math.hypot(nx, ny, nz) || 1;
      }
      nx /= nl;
      ny /= nl;
      nz /= nl;
      if (hint) {
        hv[0] = hv[1] = hv[2] = 0;
        hint(i, this.sList[i], P, T, hv);
        dd = hv[0] * tx + hv[1] * ty + hv[2] * tz;
        const hx = hv[0] - dd * tx;
        const hy = hv[1] - dd * ty;
        const hz = hv[2] - dd * tz;
        const hl = Math.hypot(hx, hy, hz);
        if (hl > 1e-3) {
          const w = i === 0 ? 1 : 0.22;
          nx = nx * (1 - w) + (hx / hl) * w;
          ny = ny * (1 - w) + (hy / hl) * w;
          nz = nz * (1 - w) + (hz / hl) * w;
          dd = nx * tx + ny * ty + nz * tz;
          nx -= dd * tx;
          ny -= dd * ty;
          nz -= dd * tz;
          nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl;
          ny /= nl;
          nz /= nl;
        }
      }
      Nn[3 * i] = px = nx;
      Nn[3 * i + 1] = py = ny;
      Nn[3 * i + 2] = pz = nz;
    }
    for (let i = 0; i < M; i++) {
      let o = (0 * M + i) * 4;
      d[o] = P[3 * i];
      d[o + 1] = P[3 * i + 1];
      d[o + 2] = P[3 * i + 2];
      o = (1 * M + i) * 4;
      d[o] = T[3 * i];
      d[o + 1] = T[3 * i + 1];
      d[o + 2] = T[3 * i + 2];
      o = (2 * M + i) * 4;
      d[o] = Nn[3 * i];
      d[o + 1] = Nn[3 * i + 1];
      d[o + 2] = Nn[3 * i + 2];
    }
    spine.spineTex.needsUpdate = true;
    this.serpent.rebase();
  }

  update(dt) {
    this.serpent.update(dt);
  }

  setVisible(v) {
    this.mesh.visible = v;
  }
}
