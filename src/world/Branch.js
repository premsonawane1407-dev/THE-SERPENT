import * as THREE from 'three';
import { makeNoise } from './Path.js';
import { envTexture } from './Ground.js';

/**
 * A gnarled limb: a tube along a curve with a swelling, knotted radius, textured with CC0 bark (Poly Haven "Bark Brown 01"),
 * and a little moss on its upward-facing surfaces. Leaves are a single instanced mesh of lens-shaped, drooping, creased blades.
 */
let barkMat = null;
function getBarkMaterial() {
  if (barkMat) return barkMat;
  barkMat = new THREE.MeshStandardMaterial({
    color: 0xa59a8a,
    map: envTexture('bark_diff.jpg', true),
    normalMap: envTexture('bark_nor.jpg'),
    roughnessMap: envTexture('bark_rough.jpg'),
    roughness: 1,
    metalness: 0,
  });
  barkMat.normalScale.set(1.6, 1.6);
  barkMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       {
         // moss and lichen on the upper side: world-up expressed in view space
         vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
         float topness = dot(normalize(vNormal), upV);
         float cl = fract(sin(dot(floor(vMapUv * 7.0), vec2(12.9898, 78.233))) * 43758.5453);
         float moss = smoothstep(0.25, 0.85, topness) * (0.55 + 0.45 * cl);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.085, 0.03) * (0.7 + 0.6 * cl), moss * 0.75);
         diffuseColor.rgb *= 0.78;
       }`
    );
  };
  barkMat.customProgramCacheKey = () => 'serpent-bark-v1';
  return barkMat;
}

/**
 * @param {THREE.Vector3[]} pts centre line (Catmull-Rom through these)
 * @param {number[]} radii radius at each point (interpolated)
 */
export function createLimb(pts, radii, { seed = 3, segs = 260, radial = 44, knots = 0.07 } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const frames = curve.computeFrenetFrames(segs, false);
  const noise = makeNoise(seed);
  const rAt = (t) => {
    const x = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(x));
    const f = x - i;
    const sm = f * f * (3 - 2 * f);
    return radii[i] + (radii[i + 1] - radii[i]) * sm;
  };
  const verts = (segs + 1) * (radial + 1);
  const P = new Float32Array(verts * 3);
  const UV = new Float32Array(verts * 2);
  const len = curve.getLength();
  let o = 0;
  let u2 = 0;
  const c = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    // Frenet frames are given per parameter (not per arclength); good enough for a gently curved limb
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const R0 = rAt(t);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      const bump = 1 + knots * (noise(Math.cos(th) * 1.7 + t * 9, Math.sin(th) * 1.7 + t * 9) - 0.5) * 2 + 0.05 * (noise(t * 3.1 + 40, 7.7) - 0.5) * 2;
      const r = R0 * bump;
      P[o * 3] = c.x + (N.x * Math.cos(th) + B.x * Math.sin(th)) * r;
      P[o * 3 + 1] = c.y + (N.y * Math.cos(th) + B.y * Math.sin(th)) * r;
      P[o * 3 + 2] = c.z + (N.z * Math.cos(th) + B.z * Math.sin(th)) * r;
      UV[o * 2] = (j / radial) * Math.max(1, Math.round((R0 * Math.PI * 2) / 5.2));
      UV[o * 2 + 1] = (t * len) / 5.2;
      o++;
    }
    u2 += 0;
  }
  const idx = [];
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + 1;
      const cc = a + radial + 1;
      const d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, getBarkMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'Limb';
  return { mesh, curve, radiusAt: rAt, length: len };
}

// ---- leaves ---------------------------------------------------------------------------------------------------------------
function leafGeometry() {
  const ST = 9;
  const pos = [];
  const idx = [];
  const L = 3.4;
  const W = 1.15;
  for (let i = 0; i <= ST; i++) {
    const u = i / ST;
    const w = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.78)), 0.9) * 0.5 * W;
    const droop = -0.55 * u * u;
    const z = u * L;
    // left, midrib (a shallow crease), right
    pos.push(-w, droop + 0.10 * w, z, 0, droop - 0.07 * w, z, w, droop + 0.10 * w, z);
  }
  for (let i = 0; i < ST; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** @param {{pos:THREE.Vector3, dir:THREE.Vector3, size:number, hue:number}[]} list */
export function createLeaves(list) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  const inst = new THREE.InstancedMesh(leafGeometry(), mat, list.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  const z = new THREE.Vector3(0, 0, 1);
  list.forEach((l, i) => {
    q.setFromUnitVectors(z, l.dir.clone().normalize());
    const roll = new THREE.Quaternion().setFromAxisAngle(l.dir.clone().normalize(), l.roll ?? 0);
    q.premultiply(roll);
    m.compose(l.pos, q, new THREE.Vector3(l.size, l.size, l.size));
    inst.setMatrixAt(i, m);
    c.setHSL(l.hue ?? 0.25, 0.55, l.light ?? 0.13);
    inst.setColorAt(i, c);
  });
  inst.castShadow = true;
  inst.receiveShadow = true;
  inst.name = 'Leaves';
  return inst;
}
