import * as THREE from 'three';
import { Act, blendMoods } from './Act.js';
import { createMotes } from './Motes.js';
import { createShafts, createHalo } from './Light.js';
import { RING_R } from './acts/Ring.js';

/**
 * THE WORLD: the acts, the motes, and the one place that turns "how much of each act is on screen" (weights, keyed by the film) into the
 * light colours, the air, the particles and which vignettes are drawn at all.
 */

/** the original coil, wrapped as an act: the baked pile never moves, only its skin and its breath */
class PileAct extends Act {
  constructor(serpent, spine, lights) {
    super('pile', [spine.sphere.center.x, spine.sphere.center.y, spine.sphere.center.z], {
      key: [1.0, 0.941, 0.863], rim: [0.184, 0.722, 0.549], rim2: [0.153, 0.498, 0.424], sky: [0.259, 0.376, 0.29], ground: [0.027, 0.035, 0.039],
      fog: [0, 0, 0], fogK: 0, vig: 0.22, keyI: 1, rimI: 1, fillI: 1, shaft: 0, glow: 0,
      keyOff: [-9, 11, 15], rimOff: [8, 5, -12],
      mcol: [0.55, 0.78, 0.7], mwind: [0.01, 0.02, 0.0], msize: 2.4, mflick: 0.2, mturb: 0.7, mdens: 0.25, dof: 1,
    });
    this.serpent = serpent;
    this.spine = spine;
    this.lights = lights;
    // the pile is a child of the scene already; this act only gates it
    this.group.visible = true;
    serpent.mesh.visible = false;
  }
  setWeight(w) {
    this.weight = w;
    const v = w > 0.0005;
    if (this.serpent.mesh.visible !== v) this.serpent.mesh.visible = v;
    this.group.visible = v;
  }
  update(t, dt) {
    this.serpent.update(dt);
  }
}

export function createWorld({ scene, lights, post, serpent, spine, camera, factories = [] }) {
  const ctx = { scene, lights, post, camera };
  const acts = [];
  for (const make of factories) {
    const a = make(ctx);
    acts.push(a);
    scene.add(a.group);
  }
  const pile = new PileAct(serpent, spine, lights);
  acts.push(pile);
  const byId = Object.fromEntries(acts.map((a) => [a.id, a]));

  const motes = createMotes(3400);
  scene.add(motes.points);
  const shafts = createShafts();
  scene.add(shafts.mesh);
  const halo = createHalo();
  scene.add(halo.mesh);

  const mood = {};
  const fr = new THREE.Vector3();
  const cen = new THREE.Vector3();
  const _a = new THREE.Vector3();
  const pal = { key: [1, 1, 1], rim: [0, 0, 0], rim2: [0, 0, 0], sky: [0, 0, 0], ground: [0, 0, 0], keyOff: [0, 0, 0], rimOff: [0, 0, 0] };
  let time = 0;

  const world = {
    acts,
    byId,
    motes,
    mood,
    /**
     * @param {number} t film time
     * @param {number} dt wall dt
     * @param {Object<string, number>} weights act id -> 0..1
     */
    update(t, dt, weights, camera, focus = 10, aperture = 0) {
      time += dt;
      for (const a of acts) a.setWeight(weights[a.id] ?? 0);
      for (const a of acts) if (a.visible) a.update(t, dt, camera);
      blendMoods(acts, weights, mood);

      // the pool of light goes where the (blended) subject is
      cen.set(0, 0, 0);
      let sum = 0;
      for (const a of acts) {
        const w = weights[a.id] ?? 0;
        if (w <= 0) continue;
        a.frame(t, fr);
        cen.addScaledVector(fr, w);
        sum += w;
      }
      if (sum > 0) cen.multiplyScalar(1 / sum);
      else cen.copy(pile.center);
      lights.setSubject(cen);
      pal.key = mood.key;
      pal.rim = mood.rim;
      pal.rim2 = mood.rim2;
      pal.sky = mood.sky;
      pal.ground = mood.ground;
      pal.keyOff = mood.keyOff;
      pal.rimOff = mood.rimOff;
      lights.setPalette(pal);
      post.setAtmosphere(mood.fog, mood.fogK, mood.vig);

      // motes
      const mu = motes.uniforms;
      mu.uCol.value.setRGB(mood.mcol[0], mood.mcol[1], mood.mcol[2]);
      mu.uWind.value.set(mood.mwind[0], mood.mwind[1], mood.mwind[2]);
      mu.uStyle.value.set(mood.msize, mood.mflick, mood.mturb, mood.mdens);
      shafts.set(lights.key, mood.shaft, [mood.key[0] * 0.8 + 0.1, mood.key[1] * 0.8 + 0.1, mood.key[2] * 0.8 + 0.1], time);
      const ring = byId.ring;
      if (ring) halo.set(mood.glow, RING_R, camera, ring.center, 9);
      const H = post.rt ? post.rt.height : innerHeight;
      motes.update(time, camera, lights.key, focus, aperture, H);
      return mood;
    },
    /** the point the camera follows: the weighted frame of the acts on screen */
    frame(t, weights, out) {
      out.set(0, 0, 0);
      let sum = 0;
      for (const a of acts) {
        const w = weights[a.id] ?? 0;
        if (w <= 0) continue;
        a.frame(t, fr);
        out.addScaledVector(fr, w);
        sum += w;
      }
      if (sum > 0) out.multiplyScalar(1 / sum);
      else out.copy(pile.center);
      return out;
    },
    /** where the notes should point: {p, n} in world space, or null */
    anchor(actId, name, camPos) {
      return byId[actId]?.anchor(name, camPos) ?? null;
    },
  };
  return world;
}
