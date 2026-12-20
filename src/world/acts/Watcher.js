import * as THREE from 'three';
import { SnakeAct } from '../Act.js';
import { DynSnake } from '../../serpent/DynSnake.js';
import { radiusAt } from '../../serpent/profile.js';
import { Poly, smooth01, makeNoise } from '../Path.js';
import { createLimb, createLeaves } from '../Branch.js';

/**
 * ACT I - THE WATCHER. A green tree python coiled on a mossy limb in a night forest, head resting forward on its own coils. Slow,
 * heavy, patient: the only movements are breath, a head that rises a little and settles, an eye that finds the lens, a tongue.
 * The body is a helix round the limb (each turn as wide as the body there is thick), the head is the helix's loose end.
 */
const L = 54;
const RB = 1.3; // limb radius where it is coiled, with the bark's relief

export class Watcher extends SnakeAct {
  constructor(ctx, center = [-800, 0, 0]) {
    super('watcher', center, {
      key: [1.0, 0.93, 0.8], rim: [0.184, 0.722, 0.549], rim2: [0.153, 0.498, 0.424], sky: [0.26, 0.376, 0.29], ground: [0.027, 0.035, 0.039],
      fog: [0.002, 0.006, 0.004], fogK: 0.003, vig: 0.28, keyI: 1, rimI: 1, fillI: 1, shaft: 0.12, glow: 0,
      keyOff: [-9, 11, 15], rimOff: [8, 5, -12],
      mcol: [0.85, 1.0, 0.45], mwind: [0.012, 0.05, 0.0], msize: 3.2, mflick: 0.85, mturb: 0.9, mdens: 0.55, dof: 1,
    });
    const C = this.center;
    this.snake = new DynSnake({ L, species: 'python', seed: 7 });
    this.snake.hint = (i, s, P, T, out) => {
      out[0] = 0;
      out[1] = P[3 * i + 1] - C.y;
      out[2] = P[3 * i + 2] - C.z;
    };
    ctx.lights.addSkin(this.snake.uniforms);
    this.group.add(this.snake.mesh);
    this.poly = new Poly(6000);

    // ---- the limb and its twigs
    const V = (x, y, z) => new THREE.Vector3(x + C.x, y + C.y, z + C.z);
    const main = createLimb(
      [V(-30, -3.2, -1.6), V(-14, -1.3, 0.5), V(-3.5, -0.1, 0.1), V(4, 0.0, 0.0), V(11, 0.3, -0.2), V(20, 1.3, 0.6), V(32, 3.0, -0.4)],
      [1.95, 1.6, RB - 0.05, RB - 0.05, 1.2, 1.1, 0.9],
      { seed: 3, knots: 0.06 }
    );
    const twigA = createLimb([V(8.5, 0.6, -0.4), V(11, 3.0, -1.6), V(14.5, 5.5, -2.7), V(18.5, 7.2, -4.0), V(22, 8.0, -5.2)], [0.8, 0.58, 0.38, 0.22, 0.1], { seed: 5, segs: 120, radial: 24, knots: 0.09 });
    const twigB = createLimb([V(-9.2, -0.9, 0.5), V(-10.6, 1.0, 3.0), V(-12.2, 2.6, 5.8), V(-13.4, 3.5, 8.6), V(-14.0, 3.9, 11)], [0.62, 0.45, 0.3, 0.18, 0.08], { seed: 9, segs: 120, radial: 24, knots: 0.09 });
    const twigC = createLimb([V(-6, 0.9, -1.2), V(-8, 3.2, -4.0), V(-11, 5.8, -7.0), V(-14, 7.6, -9.6)], [0.55, 0.4, 0.25, 0.1], { seed: 11, segs: 100, radial: 20, knots: 0.08 });
    this.limbs = { main, twigA, twigB, twigC };
    for (const l of Object.values(this.limbs)) this.group.add(l.mesh);

    // ---- leaves: on the twigs, and a few drooping from the limb, deliberately in the foreground too (they will be out-of-focus shapes)
    const rnd = makeNoise(21);
    let k = 0;
    const rr = () => {
      k++;
      return rnd(k * 1.37, k * 0.71);
    };
    const leaves = [];
    for (const [limb, n, from, size] of [
      [twigA, 20, 0.3, 1.0],
      [twigB, 24, 0.25, 1.15],
      [twigC, 14, 0.3, 1.0],
    ]) {
      for (let i = 0; i < n; i++) {
        const t = from + (1 - from) * (i / n) * (0.8 + 0.2 * rr());
        const p = limb.curve.getPointAt(Math.min(1, t));
        const tg = limb.curve.getTangentAt(Math.min(1, t));
        const side = new THREE.Vector3(rr() - 0.5, rr() - 0.35, rr() - 0.5).normalize();
        const dir = tg.clone().multiplyScalar(0.5).add(side).add(new THREE.Vector3(0, -0.45, 0)).normalize();
        leaves.push({ pos: p.clone().addScaledVector(side, limb.radiusAt(t) * 0.6), dir, size: size * (0.8 + 0.7 * rr()), hue: 0.2 + 0.08 * rr(), light: 0.07 + 0.09 * rr(), roll: rr() * 6.28 });
      }
    }
    // far, dark leaves that only ever appear as soft shapes
    for (let i = 0; i < 26; i++) {
      const a = rr() * 6.28;
      const rad = 9 + rr() * 14;
      leaves.push({
        pos: new THREE.Vector3(C.x + Math.cos(a) * rad * 1.4, C.y + 3 + rr() * 9, C.z - 5 - Math.abs(Math.sin(a)) * rad),
        dir: new THREE.Vector3(rr() - 0.5, -0.3 - rr() * 0.5, rr() - 0.5).normalize(),
        size: 1.6 + rr() * 1.6,
        hue: 0.22 + 0.07 * rr(),
        light: 0.05 + 0.06 * rr(),
        roll: rr() * 6.28,
      });
    }
    this.group.add(createLeaves(leaves));
    this.tmp = new THREE.Vector3();
  }

  /** the python's pose at film time t */
  pose(t) {
    const C = this.center;
    const poly = this.poly;
    poly.reset();
    const breathe = 0.5 + 0.5 * Math.sin(t * 0.35);
    // the head lifts and settles; the first turns tighten and ease by a hair
    const headUp = 0.1 + 0.08 * Math.sin(t * 0.21) + 0.7 * (smooth01(44, 54, t) - smooth01(58, 68, t));
    let th = -0.3 + 0.04 * Math.sin(t * 0.17);
    let x = 0;
    const ds = 0.02;
    for (let s = 0; s <= L + 6; s += ds) {
      const r = radiusAt(Math.min(s, L), L);
      // the head and the first stretch of neck rest on TOP of the stack (one body diameter above the coils), in the middle of it; behind the limb
      // (where the camera cannot see) the neck sinks into the helix
      const tr = 1 - smooth01(4.2, 10, s);
      const lift = 0.97 * tr;
      const rho = RB + r + 0.04 + lift + headUp * (1 - smooth01(0, 8.5, s)) * 1.1;
      const yExtra = 0;
      poly.push(C.x + x + 2.1 * tr, C.y + rho * Math.cos(th) + yExtra, C.z - rho * Math.sin(th));
      const pitch = Math.max(0.55, 2.0 * r * 1.0 + 0.035);
      const dth = ds / rho;
      th += dth;
      x += (pitch / (2 * Math.PI)) * dth;
    }
    void breathe;
    poly.fill(this.snake);
    this.snake.commit();
  }

  update(t, dt) {
    this.pose(t);
    this.snake.update(dt);
  }

  frame(t, out) {
    return out.copy(this.center);
  }

  anchor(name, camPos) {
    if (name === 'limb') return { p: this.center.clone().add(new THREE.Vector3(7, 1.2, 1.55)), n: new THREE.Vector3(0.2, 0.3, 1).normalize() };
    return super.anchor(name, camPos);
  }
}
