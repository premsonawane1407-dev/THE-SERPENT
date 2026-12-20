import * as THREE from 'three';
import { SnakeAct } from '../Act.js';
import { DynSnake } from '../../serpent/DynSnake.js';
import { Poly, smooth01 } from '../Path.js';

/**
 * ACT V - THE RING. The oldest picture of a serpent: it closes a circle by taking its own tail. Black glass with gold V-lines that
 * glow and travel; the ring turns slowly in its plane and a little about its axis, with a corona behind it. The head rides over the
 * tail on the outside of the circle, the tail tucks under it (a radial and a depth offset that fade in over the last ten diameters).
 */
const L = 82;
const OVER = 1.5; // how far past its own snout the tail reaches (D)
export const RING_R = (L + OVER) / (2 * Math.PI);

/** the point of the ring at arclength s from the snout at film time t, relative to the ring's centre */
export function ringPoint(t, s, out = [0, 0, 0]) {
  const R = RING_R;
  const th = 0.35 + 0.05 * t - s / R; // the head's angle round the ring: it slowly chases its tail
  const tilt = 0.32 * Math.sin(t * 0.045 + 0.7); // the plane turns a little about the vertical axis...
  const nod = 0.12 * Math.sin(t * 0.031); // ...and nods
  // the head rides on the outside, the tail tucks behind it
  const rr = R + 0.3 * (1 - smooth01(0, 9, s)) - 0.15 * smooth01(L - 12, L - 3, s);
  const zz = 0.4 * (1 - smooth01(0, 8, s)) - 1.1 * smooth01(L - 11, L - 2, s);
  const x = rr * Math.cos(th);
  const y = rr * Math.sin(th);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const x1 = x * ct + zz * st;
  const z1 = -x * st + zz * ct;
  out[0] = x1;
  out[1] = y * Math.cos(nod) - z1 * Math.sin(nod);
  out[2] = y * Math.sin(nod) + z1 * Math.cos(nod);
  return out;
}

export class Ring extends SnakeAct {
  constructor(ctx, center = [-160, 0, 0]) {
    super('ring', center, {
      key: [1.0, 0.8, 0.5], rim: [0.85, 0.5, 0.12], rim2: [0.5, 0.3, 0.08], sky: [0.11, 0.065, 0.02], ground: [0.02, 0.01, 0.0],
      fog: [0.01, 0.005, 0.001], fogK: 0.004, vig: 0.34, keyI: 1.25, rimI: 1.35, fillI: 1, shaft: 0.08, glow: 1,
      keyOff: [-6, 7.5, 17], rimOff: [8, 5, -13],
      mcol: [1.0, 0.76, 0.3], mwind: [0.0, 0.05, 0.0], msize: 2.9, mflick: 0.6, mturb: 1.1, mdens: 0.75, dof: 1,
    });
    this.snake = new DynSnake({ L, species: 'mythic', seed: 91, clearcoat: 0.55, clearcoatRoughness: 0.2 });
    ctx.lights.addSkin(this.snake.uniforms);
    this.group.add(this.snake.mesh);
    this.poly = new Poly(9000);
    this.snake.hint = (i, s, P, T, out) => {
      // dorsal faces outward from the ring's centre
      out[0] = P[3 * i] - this.center.x;
      out[1] = P[3 * i + 1] - this.center.y;
      out[2] = P[3 * i + 2] - this.center.z;
    };
  }

  pose(t) {
    const C = this.center;
    const poly = this.poly;
    poly.reset();
    const ds = 0.04;
    const p = [0, 0, 0];
    for (let s = 0; s <= L + 4; s += ds) {
      ringPoint(t, s, p);
      poly.push(C.x + p[0], C.y + p[1], C.z + p[2]);
    }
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
}
