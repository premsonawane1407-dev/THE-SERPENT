import * as THREE from 'three';

/**
 * STAGE 5: the creature is alive. Everything here is slow, small and heavy - nothing wobbles.
 *
 *   breathing        an asymmetric cycle (inhale, hold, exhale, rest) of about 5.6 s whose rate drifts a little; the radius change
 *                    rolls along the body with a small lag and is strongest over the chest
 *   muscle ripples   up to three slow travelling bulges with a thinning just behind them, one every few seconds
 *   coil drift       a tiny, very slow shift of the coils, faded out over the head and neck so the head stays seated
 *   head and neck    a gaze target is chosen every 6-14 s; the eyes move first, then the head follows, then the neck follows
 *                    the head with a delay (cascaded exponential filters, so the motion eases in and out and is frame-rate
 *                    independent). The head only ever lifts, never presses into the coil it rests on.
 *   eyes             blinks (a pupil pulse plus a slight retraction of the spectacle - there are no eyelids), a slowly wandering
 *                    pupil, and a small iris drift towards where the head is about to look
 *   jaw and tongue   an occasional single or double flick: the lower jaw drops a hair, the forked tongue runs out, flutters and
 *                    retracts
 *
 * All timing uses the integrated clock (dt is clamped), all random events come from a seeded generator, and every filter is the
 * exact exponential form, so the result does not depend on the frame rate. `setLook(x, y)` is the hook for the cursor (Stage 7).
 * Reduced-motion users get a quarter of the whole-body movement (blinks and flicks stay: they are tiny).
 */

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t) => smooth(0, 1, t);

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** First-order low-pass, exact for any dt. */
class Lag {
  constructor(tau, v = 0) {
    this.tau = tau;
    this.v = v;
  }
  step(target, dt) {
    this.v += (target - this.v) * (1 - Math.exp(-dt / this.tau));
    return this.v;
  }
}

/** Two cascaded lags: eases in AND out (continuous velocity), still exact for any dt. */
class Ease {
  constructor(tau, v = 0) {
    this.a = new Lag(tau, v);
    this.b = new Lag(tau, v);
  }
  step(target, dt) {
    return this.b.step(this.a.step(target, dt), dt);
  }
}

/** ring frame (position, tangent, dorsal normal, lateral) nearest to arclength s, from the baked spine data */
export function ringFrame(spine, s) {
  const M = spine.count;
  const d = spine.data;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < M; i++) {
    const e = Math.abs(d[(1 * M + i) * 4 + 3] - s);
    if (e < bd) {
      bd = e;
      best = i;
    }
  }
  const at = (row) => new THREE.Vector3(d[(row * M + best) * 4], d[(row * M + best) * 4 + 1], d[(row * M + best) * 4 + 2]);
  const C = at(0);
  const T = at(1);
  const N = at(2);
  const B = new THREE.Vector3().crossVectors(T, N);
  return { C, T, N, B, r: d[(0 * M + best) * 4 + 3] };
}

export class Animator {
  constructor(spine, uniforms, { reducedMotion = false, seed = 20261219 } = {}) {
    seed = seed ?? 20261219;
    this.u = uniforms;
    // one random stream per kind of event, and absolute event times, so the schedule does not depend on the frame rate
    this.rnd = mulberry32(seed);
    this.rBlink = mulberry32(seed + 101);
    this.rFlick = mulberry32(seed + 202);
    this.rGaze = mulberry32(seed + 303);
    this.rRip = mulberry32(seed + 404);
    this.t = 0;
    this.k = reducedMotion ? 0.25 : 1; // whole-body movement scale

    // ---- head pivot frame (head/neck junction) ----
    this.rebase(spine);

    // ---- breathing ----
    this.breathPh = this.rnd();
    // ---- ripples ----
    this.rip = [0, 1, 2].map(() => ({ on: false, c0: 0, dir: 1, speed: 1, t0: 0, life: 1, amp: 0, sigma: 1.6 }));
    this.nextRip = 2.5 + this.rRip() * 3; // absolute times from here on
    // ---- head ----
    this.yawT = 0;
    this.pitchT = 0.012;
    this.nextGaze = 3 + this.rGaze() * 3;
    this.look = new THREE.Vector2();
    this.att = { x: 0, y: 0, w: 0 };
    this.headYaw = new Ease(0.55);
    this.headPitch = new Ease(0.55, 0.012);
    this.neckYaw = new Ease(0.5);
    this.neckPitch = new Ease(0.5, 0.012);
    this.eyeX = new Lag(0.14);
    this.eyeY = new Lag(0.14);
    // ---- eyes ----
    this.blinks = []; // start times
    this.nextBlink = 2 + this.rBlink() * 4;
    this.pupil = new Lag(1.2, 0.5);
    // ---- tongue / jaw ----
    this.flicks = []; // { t0, len }
    this.nextFlick = 4 + this.rFlick() * 4;
    this.tongue = { ext: 0, wave: 0, spread: 0, bend: 0 };
    this.jawSlow = new Lag(0.25);

    this.state = { blinkL: 0, blinkR: 0, jaw: 0, ext: 0, yaw: 0, pitch: 0 };
  }

  /** (re)seat the head pivot and its axes on the spine as it is now: the baked pile calls this once, a moving snake every frame */
  rebase(spine) {
    const uniforms = this.u;
    const pv = ringFrame(spine, 4.0);
    const snout = ringFrame(spine, 0.0);
    this.pivot = pv.C;
    this.yawAx = pv.N.clone().normalize();
    this.pitchAx = pv.B.clone().normalize();
    // make positive pitch LIFT the snout (away from the dorsal-normal's opposite): test it numerically
    const rel = snout.C.clone().sub(pv.C);
    const lifted = rel.clone().applyAxisAngle(this.pitchAx, 0.1);
    if (lifted.dot(pv.N) < rel.dot(pv.N)) this.pitchAx.negate();
    uniforms.uHPivot.value.copy(this.pivot);
    uniforms.uHYawAx.value.copy(this.yawAx);
    uniforms.uHPitchAx.value.copy(this.pitchAx);
  }

  setLook(x, y) {
    this.look.set(clamp(x, -1, 1), clamp(y, -1, 1));
  }

  /**
   * STAGE 6: the visitor's lens. x = how far to the head's side (+ = its own +B, the way positive yaw turns it), y = how far above
   * it (up only: the head never dips into its coil), w = 0..1 how much it cares. The eyes lead (they show the gaze error), the head
   * follows, the neck follows the head: the existing cascade, just with a bigger goal than the idle 4 degrees of `setLook`.
   */
  attend(x, y, w) {
    this.att.x = clamp(x, -1, 1);
    this.att.y = clamp(y, -1, 1);
    this.att.w = clamp(w, 0, 1);
  }

  /** a travelling bulge that reaches arclength s about 2.5 s from now (the director uses it so "a small part moves" exactly where the camera is) */
  ripple(s, amp = 0.018, speed = 0.8) {
    const slot = this.rip.find((r) => !r.on) || this.rip.reduce((a, b) => (a.t0 < b.t0 ? a : b));
    Object.assign(slot, { on: true, c0: s - speed * 2.5, dir: 1, speed, t0: this.t, life: 7.5, amp, sigma: 1.7 });
  }

  blink() {
    this.blinks.push(this.t);
  }

  flick(double = false) {
    this.flicks.push({ t0: this.t, len: 1 });
    if (double) this.flicks.push({ t0: this.t + 0.95, len: 0.8 });
  }

  _blinkShape(tau) {
    if (tau < 0) return 0;
    if (tau < 0.07) return easeInOut(tau / 0.07);
    if (tau < 0.11) return 1;
    if (tau < 0.33) return 1 - easeInOut((tau - 0.11) / 0.22);
    return 0;
  }

  update(dtRaw) {
    const dt = Math.min(dtRaw, 0.1);
    if (dt <= 0) return;
    this.t += dt;
    const t = this.t;
    const u = this.u;
    const k = this.k;

    // ---- breathing ----
    const T = 5.6 + 0.5 * Math.sin(t * 0.07) + 0.3 * Math.sin(t * 0.19 + 1);
    this.breathPh += dt / T;
    u.uBreathPh.value = this.breathPh % 1;
    u.uBreathAmp.value = 0.020 * k;
    u.uDrift.value = 0.009 * k;

    // ---- muscle ripples ----
    while (t >= this.nextRip) {
      const slot = this.rip.find((r) => !r.on);
      const r = this.rRip;
      const c0 = 12 + r() * 56;
      const dir = r() < 0.5 ? -1 : 1;
      const speed = 0.9 + r() * 0.5;
      const life = 6.5 + r() * 3;
      const amp = 0.013 + r() * 0.008;
      const sigma = 1.4 + r() * 0.9;
      if (slot) Object.assign(slot, { on: true, c0, dir, speed, t0: this.nextRip, life, amp, sigma });
      this.nextRip += 4.5 + r() * 6;
    }
    const ripU = [u.uRip0.value, u.uRip1.value, u.uRip2.value];
    this.rip.forEach((r, i) => {
      const age = t - r.t0;
      if (r.on && age >= r.life) r.on = false;
      if (r.on) {
        const env = Math.pow(Math.sin((Math.PI * age) / r.life), 2);
        ripU[i].set(r.c0 + r.dir * r.speed * age, r.sigma, r.amp * env * k, r.dir);
      } else {
        ripU[i].set(0, 1, 0, 1);
      }
    });

    // ---- gaze: choose a new target now and then; the eyes lead, the head follows, the neck follows the head ----
    while (t >= this.nextGaze) {
      const r = this.rGaze;
      const roll = r();
      const mag = (roll < 0.4 ? 0.018 : roll < 0.8 ? 0.045 : 0.07) * 1.35; // 1.4, 3.5, 5.4 degrees at most (the head turns less: see the cascade of filters)
      this.yawT = (r() < 0.5 ? -1 : 1) * mag * (0.6 + 0.4 * r());
      this.pitchT = 0.006 + r() * 0.03; // only ever lifts
      this.nextGaze += 6 + r() * 8;
    }
    const aw = this.att.w;
    const lookYaw = this.look.x * 0.07 + this.att.x * 0.2 * aw;
    const lookPitch = Math.max(0, this.look.y) * 0.03 + Math.max(0, this.att.y) * 0.07 * aw;
    const idle = 1 - 0.85 * aw; // while it studies the lens it stops idly wandering
    const yawGoal = (this.yawT * idle + lookYaw) * Math.max(k, aw * 0.8);
    const pitchGoal = (this.pitchT * idle + lookPitch) * Math.max(k, aw * 0.8);
    const bph = (this.breathPh % 1);
    const inhale = smooth(0, 0.38, bph) * (1 - smooth(0.46, 0.92, bph));
    const micro = 0.005 * Math.sin(t * 0.31) + 0.003 * Math.sin(t * 0.77 + 1);
    const hy = this.headYaw.step(yawGoal + micro * k, dt);
    const hp = Math.max(0, this.headPitch.step(pitchGoal + 0.006 * inhale * k, dt));
    const ny = this.neckYaw.step(hy, dt);
    const np = Math.max(0, this.neckPitch.step(hp, dt));
    u.uHPose.value.set(hy, hp, ny, np);

    // ---- eyes ----
    const errX = (yawGoal - hy) / 0.05;
    const errY = (pitchGoal - hp) / 0.03;
    const ex = this.eyeX.step(clamp(errX, -1, 1), dt);
    const ey = this.eyeY.step(clamp(errY, -1, 1), dt);
    u.uEyeLook.value.set(ex, ey);
    while (t >= this.nextBlink) {
      const r = this.rBlink;
      this.blinks.push(this.nextBlink);
      if (r() < 0.25) this.blinks.push(this.nextBlink + 0.42);
      this.nextBlink += 3.5 + r() * 7.5;
    }
    let bl = 0;
    let br = 0;
    this.blinks = this.blinks.filter((b) => t - b < 0.6);
    for (const b of this.blinks) {
      bl = Math.max(bl, this._blinkShape(t - b));
      br = Math.max(br, this._blinkShape(t - b - 0.025));
    }
    u.uBlink.value.set(bl, br);

    // ---- tongue and jaw ----
    while (t >= this.nextFlick) {
      const r = this.rFlick;
      const dbl = r() < 0.55;
      this.flicks.push({ t0: this.nextFlick, len: 1 });
      if (dbl) this.flicks.push({ t0: this.nextFlick + 0.95, len: 0.8 });
      this.nextFlick += 4.5 + r() * 7;
    }
    let ext = 0;
    let jaw = 0;
    let wave = 0;
    this.flicks = this.flicks.filter((f) => t - f.t0 < 1.0);
    for (const f of this.flicks) {
      const tau = t - f.t0;
      if (tau < 0) continue;
      let e;
      if (tau < 0.14) e = easeOutCubic(tau / 0.14);
      else if (tau < 0.5) e = 1;
      else e = 1 - easeInOut((tau - 0.5) / 0.28);
      e = clamp(e, 0, 1) * f.len;
      ext = Math.max(ext, e);
      jaw = Math.max(jaw, smooth(0, 0.1, tau) * (1 - smooth(0.6, 0.86, tau)) * (0.5 + 0.5 * f.len));
      wave = tau;
    }
    const idleJaw = 0.05 * (0.5 + 0.5 * Math.sin(t * 0.23)) * k;
    this.jawSlow.step(Math.max(jaw, idleJaw), dt);
    u.uJaw.value = Math.max(this.jawSlow.v, jaw * 0.98);
    this.tongue.ext = ext;
    this.tongue.wave = t * 40.0;
    this.tongue.spread = ext * (0.55 + 0.45 * Math.sin(wave * 30.0) * 0.5 + 0.2);
    this.tongue.bend = ext * (0.4 + 0.6 * smooth(0.14, 0.3, wave));
    u.uPupil.value = clamp(this.pupil.step(0.5 + 0.22 * Math.sin(t * 0.13) + 0.1 * Math.sin(t * 0.41 + 2) + 0.15 * ext, dt), 0, 1);

    this.state.blinkL = bl;
    this.state.blinkR = br;
    this.state.jaw = u.uJaw.value;
    this.state.ext = ext;
    this.state.yaw = hy;
    this.state.pitch = hp;
  }
}
