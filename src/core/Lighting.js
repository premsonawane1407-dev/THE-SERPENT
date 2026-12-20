import * as THREE from 'three';

/**
 * STAGE 4 lighting: an infinite black void; the creature emerges from darkness instead of being evenly lit.
 *
 *   key   - ONE shadow-casting spot, warm, upper-left front. A deliberately narrow cone with a full penumbra, so the
 *           pile is a pool of light that falls away into black towards the edges of the frame.
 *   rim   - emerald, from behind-right. Two parts: (a) a faint directional light for real specular glints on scale
 *           edges, and (b) a shader rim (see SkinMaterial.js: uRimColor / uRimK / uRimDirV) that only glows on grazing
 *           surfaces facing the rim and is damped by the baked self-occlusion, so it never leaks into deep pockets
 *           the way an unshadowed directional light does.
 *   fill  - very low cool hemisphere light, just enough that the shadow side keeps a trace of form.
 *
 * The whole rig is camera-linked: it turns around the pile with the camera's azimuth (the key partly, the rim fully, so
 * the rim is always BEHIND the subject as seen from the camera) and is damped so a fast orbit never makes the light
 * flicker. At the hero view the azimuth is 0, which is the calibrated look.
 *
 * `setMood({ key, rim, fill, spread })` is the hook the camera chapters will use to change the lighting over time:
 * each is a multiplier, tweened smoothly. `spread` widens or narrows the pool of light.
 *
 * STAGE 6 adds what the director needs to light a SHOT rather than a pile: `drive(m)` sets the multipliers immediately (the
 * director already supplies a smooth curve, so no second smoothing), and `aimAt(point, w)` slides the pool of light from its
 * default place towards a subject (the macro patch, the head) with weight w.
 */
export function createLighting(scene, spine, skinUniforms) {
  const c = spine.sphere.center;
  const target = new THREE.Object3D();
  target.position.copy(c);
  scene.add(target);

  // base offsets from the subject at azimuth 0 (the hero view); the acts move them (setOffsets)
  const KEY_OFF = new THREE.Vector3(-9, 11, 15);
  const RIM_OFF = new THREE.Vector3(8, 5, -12);
  const RIM2_OFF = new THREE.Vector3(-12, -3, -8);
  const KEY_OFF0 = KEY_OFF.clone();
  const RIM_OFF0 = RIM_OFF.clone();
  const skinSets = skinUniforms ? [skinUniforms] : [];

  const BASE = { key: 2850, rim: 0.18, rim2: 0.09, fill: 0.46, angle: 0.21, rimK: 1.25 };

  // the pool of light is aimed a little towards the head, so the head is the brightest thing in the frame
  const aim = new THREE.Object3D();
  {
    const M = spine.count;
    const d = spine.data;
    let best = 0;
    let bd = 1e9;
    for (let i = 0; i < M; i++) {
      const e = Math.abs(d[(1 * M + i) * 4 + 3] - 0.75);
      if (e < bd) {
        bd = e;
        best = i;
      }
    }
    const head = new THREE.Vector3(d[best * 4], d[best * 4 + 1], d[best * 4 + 2]);
    aim.position.copy(c).lerp(head, 0.3);
  }
  scene.add(aim);
  const baseAim = aim.position.clone();
  const aimGoal = { p: new THREE.Vector3(), w: 0 };

  const key = new THREE.SpotLight(0xfff0dc, BASE.key, 60, BASE.angle, 1.0, 2);
  key.target = aim;
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); // the narrow cone puts the same texel density on the pile as 4096 did with the old wide one
  key.shadow.camera.near = 8;
  key.shadow.camera.far = 45;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 2.5;
  key.shadow.intensity = 0.8; // deep, but not dead-black: the deepest pockets keep a trace of olive
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x2fb88c, BASE.rim);
  rim.target = target;
  scene.add(rim);

  const rim2 = new THREE.DirectionalLight(0x277f6c, BASE.rim2);
  rim2.target = target;
  scene.add(rim2);

  const fill = new THREE.HemisphereLight(0x42604a, 0x07090a, BASE.fill);
  scene.add(fill);

  // ---- camera-linked rig -----------------------------------------------------------------------------------------
  const state = { az: 0, linked: true };
  const mood = { key: 1, rim: 1, fill: 1, spread: 1 };
  const moodTo = { key: 1, rim: 1, fill: 1, spread: 1 };
  const _v = new THREE.Vector3();
  const _d = new THREE.Vector3();
  const KEY_FOLLOW = 0.88; // the key follows 88% of the camera's turn (so it is never more than about 50 degrees off the lens axis), the rim all of it

  const place = (light, off, az) => {
    _v.copy(off).applyAxisAngle(THREE.Object3D.DEFAULT_UP, az);
    light.position.copy(target.position).add(_v);
  };

  const update = (camera, dt = 1 / 60) => {
    // camera azimuth around the pile (0 = on the +Z axis, as at the hero view)
    _d.copy(camera.position).sub(target.position);
    const az = state.linked ? Math.atan2(_d.x, _d.z) : 0;
    let delta = az - state.az;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // shortest way round
    state.az += delta * (1 - Math.exp(-dt * 2.2));

    place(key, KEY_OFF, state.az * KEY_FOLLOW);
    place(rim, RIM_OFF, state.az);
    place(rim2, RIM2_OFF, state.az);

    aim.position.copy(baseAim);
    if (aimGoal.w > 0) aim.position.lerp(aimGoal.p, aimGoal.w);

    // mood tween
    const k = 1 - Math.exp(-dt * 3.0);
    for (const n of Object.keys(mood)) mood[n] += (moodTo[n] - mood[n]) * k;
    key.intensity = BASE.key * mood.key;
    key.angle = BASE.angle * mood.spread;
    rim.intensity = BASE.rim * mood.rim;
    rim2.intensity = BASE.rim2 * mood.rim;
    fill.intensity = BASE.fill * mood.fill;

    if (skinSets.length) {
      // direction towards the rim light, in view space, for the shader rim
      _v.copy(rim.position).sub(target.position).normalize().transformDirection(camera.matrixWorldInverse);
      for (const u of skinSets) {
        u.uRimK.value = BASE.rimK * mood.rim;
        u.uRimDirV.value.copy(_v);
      }
    }
  };

  const setMood = (m) => {
    Object.assign(moodTo, m);
  };
  /** the director's per-frame call: no tween, the curve it samples is already smooth */
  const drive = (m) => {
    Object.assign(moodTo, m);
    Object.assign(mood, m);
  };
  const aimAt = (p, w) => {
    if (p) aimGoal.p.copy(p);
    aimGoal.w = w;
  };
  /** the pool of light moves to a new subject (an act's centre); the aim slides with it */
  const setSubject = (c, aimP) => {
    target.position.copy(c);
    baseAim.copy(aimP || c);
  };
  /** per-act colours and where the key and rim stand (all given as plain arrays, already blended by the director) */
  const setPalette = (p) => {
    key.color.setRGB(p.key[0], p.key[1], p.key[2]);
    rim.color.setRGB(p.rim[0], p.rim[1], p.rim[2]);
    rim2.color.setRGB(p.rim2[0], p.rim2[1], p.rim2[2]);
    fill.color.setRGB(p.sky[0], p.sky[1], p.sky[2]);
    fill.groundColor.setRGB(p.ground[0], p.ground[1], p.ground[2]);
    KEY_OFF.set(p.keyOff[0], p.keyOff[1], p.keyOff[2]);
    RIM_OFF.set(p.rimOff[0], p.rimOff[1], p.rimOff[2]);
  };
  const addSkin = (u) => {
    if (!skinSets.includes(u)) skinSets.push(u);
  };

  return {
    key, rim, rim2, fill, target, update, setMood, drive, aimAt, mood, state, setSubject, setPalette, addSkin, KEY_OFF0, RIM_OFF0,
    /** dev: L toggles whether the rig turns with the camera */
    toggleLinked() {
      state.linked = !state.linked;
    },
  };
}
