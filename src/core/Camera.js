import * as THREE from 'three';
import gsap from 'gsap';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { heroView } from '../serpent/hero.js';

/**
 * GATE 1 camera: named composition presets with eased GSAP moves + an orbit tool for inspecting the sculpture.
 * The orbit controls are a DEV tool only; the final experience uses a directed camera (experience/CameraDirector).
 */
export function createCamera(canvas, spine) {
  const camera = new THREE.PerspectiveCamera(24, window.innerWidth / window.innerHeight, 0.02, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.5;
  controls.zoomSpeed = 0.6;
  controls.minDistance = 0.4;
  controls.maxDistance = 60;

  const c = spine.sphere.center;
  const tip = new THREE.Vector3(...spine.meta.head.tip);
  const fac = new THREE.Vector3(...spine.meta.head.facing);

  // ring frame of the baked spine at arclength s (position, tangent T toward the tail, dorsal N, lateral B = T x N)
  const frameAt = (s) => {
    const M = spine.count;
    const d = spine.data;
    const at = (r, i) => new THREE.Vector3(d[(r * M + i) * 4], d[(r * M + i) * 4 + 1], d[(r * M + i) * 4 + 2]);
    let best = 0;
    for (let i = 0, bd = 1e9; i < M; i++) {
      const e = Math.abs(d[(1 * M + i) * 4 + 3] - s);
      if (e < bd) { bd = e; best = i; }
    }
    const C = at(0, best);
    const T = at(1, best);
    const N = at(2, best);
    return { C, T, N, B: new THREE.Vector3().crossVectors(T, N) };
  };
  const rel = (F, a, b, n) => F.C.clone().addScaledVector(F.T, -a).addScaledVector(F.B, b).addScaledVector(F.N, n); // a in front of the snout, b to the side, n above
  const HF = frameAt(0.75); // head centre (snout at s = 0)
  const TF = frameAt(0.93 * spine.length); // the tapering tail

  const P = (x, y, z, tx = c.x, ty = c.y, tz = c.z) => ({ pos: new THREE.Vector3(x, y, z), target: new THREE.Vector3(tx, ty, tz) });
  const presets = {
    // hero: fixed frontal camera on the pile's centre, 24 deg lens, COVER-fitted to the window (see src/serpent/hero.js) so the
    // serpent fills the whole screen. Position is set in resolve().
    hero: { pos: new THREE.Vector3(0, 0, 10), target: new THREE.Vector3(0, 0, 0), plate: true },
    full: P(c.x, c.y + 0.3, c.z + 12.6), // the whole heap, floating in the void
    left34: P(c.x - 8.2, c.y + 2.4, c.z + 9.8),
    right34: P(c.x + 8.2, c.y + 2.4, c.z + 9.8),
    top: P(c.x + 0.4, c.y + 11.4, c.z + 4),
    low: P(c.x + 2.4, c.y - 7.4, c.z + 9.8),
    back: P(c.x, c.y + 0.8, c.z - 12.6),
    // GATE 2: the head, three-quarter from in front and above / in profile / the tapering tail from behind the pile
    head: { pos: rel(HF, 2.6, 0.9, 1.7), target: HF.C.clone() },
    headside: { pos: rel(HF, 1.3, -1.9, 1.7), target: HF.C.clone() },
    tail: { pos: TF.C.clone().add(new THREE.Vector3(0, 0.2, -2.6)), target: TF.C.clone() },
  };

  // The presets are composed for a ~4:3 / 16:10 window. On narrower windows (portrait phones, tall panes) the
  // pile would be cropped, so the camera dollies back along its own view ray until the pile fits horizontally.
  // the presets were composed for a 32 deg lens; the reference photograph reads as a longer lens (flatter, more sculptural)
  const LENS = Math.tan(THREE.MathUtils.degToRad(16)) / Math.tan(THREE.MathUtils.degToRad(12));
  const REF_ASPECT = 1.4;
  const fitScale = (name) =>
    LENS * ((name === 'head' || name === 'headside' || name === 'tail') ? 1 : THREE.MathUtils.clamp(REF_ASPECT / camera.aspect, 1, 2.8));
  const resolve = (name) => {
    const p = presets[name];
    if (p.plate) {
      const h = heroView(spine, camera.aspect);
      return { pos: new THREE.Vector3(h.cx, h.cy, h.cz + h.dist), target: new THREE.Vector3(h.cx, h.cy, h.cz) };
    }
    const k = fitScale(name);
    return { pos: p.target.clone().addScaledVector(p.pos.clone().sub(p.target), k), target: p.target };
  };
  let current = 'hero';

  let tween = null;
  function goTo(name, duration = 2.2) {
    if (!presets[name]) return;
    current = name;
    const p = resolve(name);
    tween?.kill();
    controls.enabled = false;
    const state = { t: 0 };
    const p0 = camera.position.clone();
    const t0 = controls.target.clone();
    tween = gsap.to(state, {
      t: 1,
      duration,
      ease: 'power3.inOut',
      onUpdate: () => {
        camera.position.lerpVectors(p0, p.pos, state.t);
        controls.target.lerpVectors(t0, p.target, state.t);
        camera.lookAt(controls.target);
      },
      onComplete: () => {
        controls.enabled = true;
        controls.update();
      },
    });
  }

  function jump(name) {
    if (!presets[name]) return;
    current = name;
    const p = resolve(name);
    tween?.kill();
    controls.enabled = true;
    camera.position.copy(p.pos);
    controls.target.copy(p.target);
    camera.lookAt(p.target);
    controls.update();
  }

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    if (!tween?.isActive()) jump(current); // re-frame the current composition for the new aspect
  };
  window.addEventListener('resize', onResize);
  onResize();
  return { camera, controls, presets, goTo, jump };
}
