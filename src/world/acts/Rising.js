import * as THREE from 'three';
import { SnakeAct } from '../Act.js';
import { DynSnake } from '../../serpent/DynSnake.js';
import { Poly, smooth01 } from '../Path.js';
import { createGround, terrainH } from '../Ground.js';

/**
 * ACT III - THE RISING. A cobra lifts a third of its length off the sand, turns to the lens and spreads its hood; the rest of the body
 * trails behind it in slow S-curves. One column (head hook, neck, a quarter-turn on the ground) plus a swaying trail, rotated about the
 * foot, so the display can turn from the back of the hood (the pale mark) round to the front (the throat).
 */
const L = 52;
const HEIGHT = 17.5;

export class Rising extends SnakeAct {
  constructor(ctx, center = [-480, 0, 0]) {
    super('rising', center, {
      key: [1.0, 0.58, 0.26], rim: [0.7, 0.2, 0.06], rim2: [0.4, 0.12, 0.04], sky: [0.13, 0.055, 0.03], ground: [0.07, 0.03, 0.012],
      fog: [0.014, 0.005, 0.002], fogK: 0.008, vig: 0.36, keyI: 0.7, rimI: 1.15, fillI: 1, shaft: 0.1, glow: 0,
      keyOff: [-5, 5.5, 14], rimOff: [9, 5, -13],
      mcol: [1.0, 0.42, 0.1], mwind: [0.12, 0.6, 0.05], msize: 3.4, mflick: 0.9, mturb: 0.9, mdens: 0.7, dof: 1,
    });
    const C = this.center;
    this.snake = new DynSnake({ L, species: 'cobra', seed: 57, clearcoat: 0.3 });
    ctx.lights.addSkin(this.snake.uniforms);
    this.group.add(this.snake.mesh);
    this.ground = createGround({ size: 200, segs: 150, tile: 8, tint: 0x8a6a52 });
    this.ground.position.copy(C);
    this.group.add(this.ground);
    this.poly = new Poly(9000);
    this.t0 = 130; // film time at which this act begins (set by the timeline: used for the hood)
    this.timing = { turn0: 134, turn1: 148, hood0: 146, hood1: 151, strike: 163 };
    this.v = new THREE.Vector3();
    // dorsal: up while the body is horizontal (head, trail); away from the lens while it is vertical (the raised column)
    this.hint = (i, s, P, T, out) => {
      const w = Math.min(1, Math.max(0, (Math.abs(T[3 * i + 1]) - 0.35) / 0.4));
      const f = this._facing;
      out[0] = -Math.sin(f) * w;
      out[1] = 1 - w;
      out[2] = -Math.cos(f) * w;
    };
    this.snake.hint = this.hint;
    this._facing = 0;
  }

  pose(t) {
    const sn = this.snake;
    const C = this.center;
    const poly = this.poly;
    const tm = this.timing;
    poly.reset();
    // 0 = facing the camera (+z), PI = turned away
    const face = Math.PI * (1 - smooth01(tm.turn0, tm.turn1, t));
    this._facing = face;
    const sway = 0.7 * Math.sin(t * 0.42) + 0.35 * Math.sin(t * 0.97 + 1.3);
    const lunge = Math.exp(-(((t - tm.strike) / 0.55) ** 2)) * 2.6;
    const rise = smooth01(tm.turn0 - 8, tm.turn0 + 3, t); // it comes up out of its coil as the camera arrives
    const H = 3 + (HEIGHT - 3) * rise;
    const ca = Math.cos(face);
    const sa = Math.sin(face);
    // the column is built in its own frame (x = sway, y = up, z = forward) and rotated about the foot by the facing angle
    const place = (x, y, z) => {
      const wx = x * ca + z * sa;
      const wz = -x * sa + z * ca;
      poly.push(C.x + wx, C.y + y, C.z + wz);
    };
    const ds = 0.02;
    const hookR = 2.3;
    const Zc = 3.1 + lunge; // how far the top of the column leans towards the lens
    const yTip = H;
    const yEnd = yTip - hookR; // where the hook meets the column
    const xTop = sway;
    // 1. the head hook: leaves the snout heading back, turns down into the column
    for (let a = 0; a <= Math.PI / 2 + 1e-6; a += ds / hookR) {
      place(xTop, yTip - hookR + hookR * Math.cos(a), Zc + hookR - hookR * Math.sin(a));
    }
    // 2. the column down to the foot: a gentle S
    const gr = 0.5;
    const bendR = 2.2;
    const yBend = gr + bendR;
    for (let y = yEnd; y >= yBend; y -= ds) {
      const u = Math.max(0, (y - yBend) / Math.max(yEnd - yBend, 1e-3));
      place(xTop * u ** 1.5, y, Zc * u ** 1.6);
    }
    // 3. the foot: a quarter-turn into the trail; the turn of the column is unwound along the bend, so the trail on the sand stays where it lies
    for (let a = 0; a <= Math.PI / 2 + 1e-6; a += ds / bendR) {
      const f = face * (1 - a / (Math.PI / 2));
      const cf = Math.cos(f);
      const sf = Math.sin(f);
      const z = -bendR + bendR * Math.cos(a);
      poly.push(C.x + z * sf, C.y + yBend - bendR * Math.sin(a), C.z + z * cf);
    }
    // 4. the trail: slow S-curves on the sand, heading away from the camera
    const z0 = -bendR;
    for (let d = 0; d <= L; d += ds) {
      const amp = 3.6 * smooth01(0, 9, d);
      const x = amp * Math.sin(d * 0.36 + 0.6 + 0.12 * Math.sin(t * 0.3));
      const z = z0 - d * 0.92;
      poly.push(C.x + x, C.y + Math.max(terrainH(x, z), 0) + 0.46, C.z + z);
    }
    poly.fill(sn);
    sn.commit();

    // the hood spreads as it turns to face the camera
    const hood = smooth01(tm.hood0, tm.hood1, t) * (1 - 0.22 * Math.exp(-(((t - tm.strike) / 0.7) ** 2))) * (0.96 + 0.04 * Math.sin(t * 1.3));
    sn.uniforms.uBody.value.set(hood, 1.5, 8.5, 1.2);
  }

  update(t, dt) {
    this.pose(t);
    this.snake.update(dt);
  }

  frame(t, out) {
    return out.set(this.center.x, this.center.y + 12.5, this.center.z + 3);
  }
}
