import * as THREE from 'three';

/**
 * The baked spine: the serpent's single source of truth (see tools/bake-spine.mjs).
 * Planar float texture, 6 rows x `count` rings x RGBA32F:
 *   row0 pos.xyz, radius | row1 T.xyz, s | row2 N.xyz, headFactor | rows3-5 contact facets
 * plus an R8 ambient-occlusion texture (aoBins rows x count).
 * 32-bit float + NEAREST + texelFetch: no reliance on float-linear filtering (robust on mobile).
 */
export async function loadSpine(base = 'models/') {
  const url = (f) => new URL(base + f, document.baseURI).href;
  const [meta, spineBuf, aoBuf] = await Promise.all([
    fetch(url('serpent-spine.json')).then((r) => r.json()),
    fetch(url('serpent-spine.bin')).then((r) => r.arrayBuffer()),
    fetch(url('serpent-ao.bin')).then((r) => r.arrayBuffer()),
  ]);
  const count = meta.count;
  const data = new Float32Array(spineBuf);
  if (data.length !== count * meta.rows * 4) throw new Error('serpent-spine.bin does not match its metadata');

  const spineTex = new THREE.DataTexture(data, count, meta.rows, THREE.RGBAFormat, THREE.FloatType);
  spineTex.minFilter = spineTex.magFilter = THREE.NearestFilter;
  spineTex.generateMipmaps = false;
  spineTex.flipY = false;
  spineTex.needsUpdate = true;

  const ao = new Uint8Array(aoBuf);
  const aoTex = new THREE.DataTexture(ao, count, meta.aoBins, THREE.RedFormat, THREE.UnsignedByteType);
  aoTex.minFilter = aoTex.magFilter = THREE.LinearFilter;
  aoTex.wrapS = THREE.ClampToEdgeWrapping;
  aoTex.wrapT = THREE.RepeatWrapping; // the section wraps around
  aoTex.generateMipmaps = false;
  aoTex.flipY = false;
  aoTex.needsUpdate = true;

  const b = meta.bounds;
  const min = new THREE.Vector3(...b.min);
  const max = new THREE.Vector3(...b.max);
  const box = new THREE.Box3(min, max);
  const sphere = box.getBoundingSphere(new THREE.Sphere());

  return { meta, count, length: meta.length, data, spineTex, aoTex, box, sphere };
}
