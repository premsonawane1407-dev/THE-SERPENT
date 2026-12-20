import * as THREE from 'three';

/**
 * Desert floor: a wide sheet of dune, textured with CC0 sand (Poly Haven "Sand 01", see public/textures/env/LICENSE.txt), lit only by the
 * key light, so it exists only inside the pool of light, as if it were part of the void. `terrainH` is the height function the snakes
 * walk on, shared by the mesh and by their paths.
 */
export function terrainH(x, z) {
  return 0.42 * Math.sin(x * 0.043 + 1.3) * Math.cos(z * 0.037 + 0.4) + 0.2 * Math.sin(x * 0.105 - z * 0.088 + 2.0) + 0.05 * Math.sin(x * 0.52 + z * 0.31);
}

const loader = new THREE.TextureLoader();
export function envTexture(name, srgb = false, repeat = 1) {
  const t = loader.load(new URL('textures/env/' + name, document.baseURI).href);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createGround({ size = 220, segs = 150, tile = 11, tint = 0xb9b2a4 } = {}) {
  const g = new THREE.PlaneGeometry(size, size, segs, segs);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrainH(x, z));
    uv.setXY(i, x / tile, -z / tile);
  }
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: tint,
    map: envTexture('sand_diff.jpg', true),
    normalMap: envTexture('sand_nor.jpg'),
    roughnessMap: envTexture('sand_rough.jpg'),
    roughness: 1,
    metalness: 0,
  });
  mat.normalScale.set(1.1, 1.1);
  mat.onBeforeCompile = (sh) => {
    // a second, finer and rotated sample of the same sand breaks the visible tiling and gives grain close to the lens
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           vec2 q = vMapUv * 4.37 + vec2(0.31, 0.17);
           vec4 s2 = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * q);
           diffuseColor.rgb *= mix(vec3(1.0), s2.rgb * 1.55, 0.55);
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(roughnessFactor * 0.95 + 0.05, 0.4, 1.0);`
      );
  };
  mat.customProgramCacheKey = () => 'serpent-ground-v1';
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'Ground';
  return mesh;
}
