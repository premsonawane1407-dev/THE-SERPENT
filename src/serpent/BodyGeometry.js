import * as THREE from 'three';

/**
 * The body is NOT a baked mesh: it is a rings x radial grid whose only per-vertex data is
 * aRP = (ring index, angle phi). The vertex shader extrudes it along the baked spine
 * (see SkinMaterial.js), so animation changes spine data instead of re-meshing.
 *
 * phi runs from PI to 3PI so the texture seam sits on the VENTRAL midline (phi = PI), where the belly rests
 * against the pile and the pattern is plates anyway.
 */
export function buildBodyGeometry(spine, radial = 96) {
  const rings = spine.count;
  const stride = radial + 1;
  const verts = rings * stride;

  const aRP = new Float32Array(verts * 2);
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k <= radial; k++) {
      const v = i * stride + k;
      aRP[v * 2] = i;
      aRP[v * 2 + 1] = Math.PI + (k / radial) * Math.PI * 2;
    }
  }

  const index = new Uint32Array((rings - 1) * radial * 6);
  let o = 0;
  for (let i = 0; i < rings - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const a = i * stride + k;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // outward-facing (normal = dP/dphi x dP/ds)
      index[o++] = a;
      index[o++] = b;
      index[o++] = c;
      index[o++] = b;
      index[o++] = d;
      index[o++] = c;
    }
  }

  const g = new THREE.BufferGeometry();
  // `position` is a required attribute but unused: the real position is evaluated from the spine.
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
  g.setAttribute('aRP', new THREE.BufferAttribute(aRP, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = spine.sphere.clone();
  g.boundingBox = spine.box.clone();
  g.userData = { rings, radial, verts, tris: index.length / 3 };
  return g;
}
