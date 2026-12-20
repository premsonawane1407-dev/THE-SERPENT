import * as THREE from 'three';
import { POSE_GLSL } from './SkinMaterial.js';
import { ringFrame } from './Animation.js';

/**
 * The forked tongue: a thin tube pair generated entirely in the vertex shader (like the body) from a few uniforms, and moved by the
 * SAME head pose as the skin (applyPose), so it always leaves the mouth of the head as it is right now. It is an organ, not a body
 * segment: it only exists while a flick is under way (the mesh is hidden otherwise).
 *
 * Local frame (rest pose): x forward out of the snout, y up (dorsal), z to the side.
 */
const SEG = 28; // rings along the tongue
const SIDES = 8; // around the tube

const TONGUE_VERT = /* glsl */ `
attribute vec3 aT;          // x = 0..1 along the tongue, y = angle round the tube, z = prong (-1 / +1)
uniform vec3 uTRoot;        // rest position where the tongue leaves the mouth
uniform vec3 uTF; uniform vec3 uTU; uniform vec3 uTS;   // rest frame: forward, up, side
uniform vec4 uTongue;       // extension 0..1, flutter phase (rad), fork spread 0..1, vertical bend 0..1
uniform float uJaw;
${POSE_GLSL}
const float T_LEN = 0.95;   // fully extended length (D)
void tongueEval(out vec3 P, out vec3 N) {
  float u = aT.x;
  float ext = uTongue.x;
  float L = T_LEN * ext;
  float x = u * L;
  float fork = smoothstep(0.52, 1.0, u);
  float flutter = sin(uTongue.y - u * 6.0) * uTongue.w * u * u;
  vec3 c = vec3(x, 0.07 * L * flutter + 0.03 * L * u * u * uTongue.w, aT.z * fork * (0.05 + 0.20 * uTongue.z) * L * 0.55);
  float r = mix(0.024, 0.0095, smoothstep(0.0, 0.6, u)) * (1.0 - 0.75 * smoothstep(0.86, 1.0, u));
  r *= smoothstep(0.0, 0.05, ext);
  vec3 rad = cos(aT.y) * uTU + sin(aT.y) * uTS;
  vec3 root = uTRoot - uTU * (uJaw * 0.028);
  P = root + uTF * c.x + uTU * c.y + uTS * c.z + rad * r;
  N = rad;
  vec3 T = uTF;
  applyPose(P, N, T, 0.0);
}
`;

export function createTongue(spineIn, uniforms) {
  let spine = spineIn;
  // ---- geometry: two prongs sharing the trunk (co-located, so they look like one); positions come from the shader ----
  const n = 2 * (SEG + 1) * SIDES;
  const aT = new Float32Array(n * 3);
  const pos = new Float32Array(n * 3);
  const idx = [];
  let v = 0;
  for (const prong of [-1, 1]) {
    const base = v;
    for (let i = 0; i <= SEG; i++) {
      for (let j = 0; j < SIDES; j++) {
        aT[v * 3] = i / SEG;
        aT[v * 3 + 1] = (j / SIDES) * Math.PI * 2;
        aT[v * 3 + 2] = prong;
        v++;
      }
    }
    for (let i = 0; i < SEG; i++) {
      for (let j = 0; j < SIDES; j++) {
        const a = base + i * SIDES + j;
        const b = base + i * SIDES + ((j + 1) % SIDES);
        const c = base + (i + 1) * SIDES + j;
        const d = base + (i + 1) * SIDES + ((j + 1) % SIDES);
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aT', new THREE.BufferAttribute(aT, 3));
  geo.setIndex(idx);

  // ---- rest frame at the snout ----
  const F = new THREE.Vector3();
  const U = new THREE.Vector3();
  const S = new THREE.Vector3();
  const root = new THREE.Vector3();
  const seat = () => {
    const f = ringFrame(spine, 0.0);
    F.copy(f.T).negate().normalize();
    U.copy(f.N).normalize();
    S.crossVectors(F, U).normalize();
    root.copy(f.C).addScaledVector(U, -TONGUE_ROOT.drop).addScaledVector(F, TONGUE_ROOT.fwd);
  };
  seat();

  const tu = {
    uTRoot: { value: root },
    uTF: { value: F },
    uTU: { value: U },
    uTS: { value: S },
    uTongue: { value: new THREE.Vector4() },
  };

  // dark plum-black, wet
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x2a0f18, roughness: 0.34, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  mat.name = 'SerpentTongue';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, tu);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + TONGUE_VERT)
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 tP; vec3 tN;
         tongueEval(tP, tN);
         vec3 objectNormal = tN;
         #ifdef USE_TANGENT
           vec3 objectTangent = vec3( tangent.xyz );
         #endif`
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = tP;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.a = 1.0 / (1.0 + vViewPosition.z);');
  };
  mat.customProgramCacheKey = () => 'serpent-tongue-v2';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'SerpentTongue';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;

  return {
    mesh,
    /** a moving snake: re-seat the tongue on the head as it is now */
    rebase(sp) {
      spine = sp;
      seat();
    },
    set(t) {
      tu.uTongue.value.set(t.ext, t.wave, t.spread, t.bend);
      mesh.visible = t.ext > 0.004;
    },
  };
}

/** where the tongue leaves the mouth, relative to the snout tip ring (D); tuned by eye on the head close-up */
export const TONGUE_ROOT = { drop: 0.06, fwd: 0.02 };
