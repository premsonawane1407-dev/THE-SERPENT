import * as THREE from 'three';

/**
 * An ACT is one vignette of the film: a creature, its props, and the mood (light colours, air, motes) around it. Acts sit far apart in
 * the void; the camera flies from one to the next. Everything an act does is a pure function of the film time `t`, so scrubbing,
 * pausing and scrolling all just work (breathing, blinking and tongue flicks are the only things that run on the wall clock).
 *
 * `mood` is plain numbers so the director can blend two acts while the camera is between them.
 */
export const MOOD_KEYS = ['key', 'rim', 'rim2', 'sky', 'ground', 'fog', 'keyOff', 'rimOff', 'mcol', 'mwind'];
export const MOOD_SCALARS = ['fogK', 'vig', 'keyI', 'rimI', 'fillI', 'msize', 'mflick', 'mturb', 'mdens', 'dof', 'shaft', 'glow'];

export class Act {
  constructor(id, center, mood) {
    this.id = id;
    this.center = new THREE.Vector3(...center);
    this.group = new THREE.Group();
    this.group.name = 'Act:' + id;
    this.group.visible = false;
    this.mood = mood;
    this.weight = 0;
    this._f = new THREE.Vector3();
  }
  /** called by the world before update: show or hide the whole vignette */
  setWeight(w) {
    this.weight = w;
    const v = w > 0.0005;
    if (this.group.visible !== v) {
      this.group.visible = v;
      this.onVisible?.(v);
    }
  }
  get visible() {
    return this.group.visible;
  }
  /** film time t (s), wall dt; subclasses override */
  update() {}
  /** the point the camera keys of this act are measured from (world space) */
  frame(t, out) {
    return out.copy(this.center);
  }
  /** a point on the creature for the notes: {p, n} (world) or null */
  anchor() {
    return null;
  }
}

/** an act built around one DynSnake: the anatomy anchors every note and shot needs */
export class SnakeAct extends Act {
  constructor(id, center, mood) {
    super(id, center, mood);
    this._tmp = new THREE.Vector3();
  }
  anchor(name, camPos) {
    const sn = this.snake;
    if (!sn) return null;
    const a = this._tmp;
    if (name === 'eye') {
      const f = sn.frame(0.43);
      let best = null;
      for (const sg of [1, -1]) {
        const p = f.C.clone().addScaledVector(f.B, sg * f.r * 0.8).addScaledVector(f.N, f.r * 0.4);
        const n = f.B.clone().multiplyScalar(sg * 0.7).addScaledVector(f.N, 0.7);
        const score = camPos ? n.dot(a.copy(camPos).sub(p).normalize()) : 0;
        if (!best || score > best.score) best = { p, n, score };
      }
      return best;
    }
    if (name === 'mouth') {
      const f = sn.frame(0.18);
      const F = f.T.clone().negate();
      return { p: f.C.clone().addScaledVector(f.N, -f.r * 0.45).addScaledVector(F, 0.1), n: F };
    }
    if (name === 'crown') {
      const f = sn.frame(1.2);
      return { p: f.C.clone().addScaledVector(f.N, f.r * 0.85), n: f.N.clone() };
    }
    if (name.startsWith('body:')) {
      const f = sn.frame(parseFloat(name.slice(5)));
      let n = f.N.clone();
      let p = f.C.clone().addScaledVector(f.N, f.r * 0.95);
      if (camPos) {
        // the side of the body that faces the camera
        const side = [f.N, f.N.clone().negate(), f.B, f.B.clone().negate()].map((v) => ({ v, d: v.dot(a.copy(camPos).sub(f.C).normalize()) })).sort((x, y) => y.d - x.d)[0].v;
        n = side.clone();
        p = f.C.clone().addScaledVector(side, f.r * 0.95);
      }
      return { p, n };
    }
    return null;
  }
}

export function blendMoods(acts, weights, out = {}) {
  let sum = 0;
  for (const a of acts) sum += weights[a.id] ?? 0;
  if (sum <= 1e-6) sum = 1;
  const first = acts[0].mood;
  for (const k of MOOD_KEYS) {
    const n = first[k].length;
    const v = out[k] || (out[k] = new Array(n).fill(0));
    for (let i = 0; i < n; i++) v[i] = 0;
    for (const a of acts) {
      const w = (weights[a.id] ?? 0) / sum;
      if (w <= 0) continue;
      for (let i = 0; i < n; i++) v[i] += a.mood[k][i] * w;
    }
  }
  for (const k of MOOD_SCALARS) {
    let v = 0;
    for (const a of acts) v += ((weights[a.id] ?? 0) / sum) * a.mood[k];
    out[k] = v;
  }
  return out;
}
