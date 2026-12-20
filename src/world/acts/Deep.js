import * as THREE from 'three';
import { SnakeAct } from '../Act.js';
import { DynSnake } from '../../serpent/DynSnake.js';
import { Poly, smooth01 } from '../Path.js';

/**
 * ACT IV - THE DEEP. A banded sea serpent far larger than anything near it, swimming by a travelling wave that grows from nothing at the
 * head to a long, lazy sweep at the paddle-shaped tail. The head holds a steady course (so the camera can keep it in frame); the body is
 * integrated from the head backwards, heading by heading, so it keeps its length however it bends.
 */
const L = 128;
const SPEED = 1.15;

export class Deep extends SnakeAct {
  constructor(ctx, center = [-320, 0, 0]) {
    super('deep', center, {
      key: [0.55, 0.86, 1.0], rim: [0.1, 0.48, 0.7], rim2: [0.05, 0.3, 0.5], sky: [0.05, 0.19, 0.3], ground: [0.0, 0.03, 0.06],
      fog: [0.004, 0.03, 0.052], fogK: 0.02, vig: 0.32, keyI: 1.6, rimI: 1.3, fillI: 1.8, shaft: 1.0, glow: 0,
      keyOff: [-9, 9, 13], rimOff: [8, 3, -12],
      mcol: [0.5, 0.78, 0.95], mwind: [0.03, -0.1, 0.02], msize: 2.8, mflick: 0.2, mturb: 1.3, mdens: 0.85, dof: 1,
    });
    this.snake = new DynSnake({ L, species: 'seasnake', seed: 73, spacing: 0.07, clearcoat: 0.5, clearcoatRoughness: 0.2 });
    this.snake.uniforms.uBody2.value.set(1, 0, 0, 0);
    ctx.lights.addSkin(this.snake.uniforms);
    this.group.add(this.snake.mesh);
    this.poly = new Poly(14000);
    this.head = new THREE.Vector3();
    this.snake.hint = null;
    this.snake.up = [0, 1, 0];
  }

  headAt(t, out) {
    const C = this.center;
    // the head cruises along +x with a slow, small climb and weave
    return out.set(C.x + SPEED * (t - 190) * 1.0, C.y + 1.4 * Math.sin(t * 0.11) + 0.6 * Math.sin(t * 0.27 + 1), C.z + 1.6 * Math.sin(t * 0.083 + 0.5));
  }

  pose(t) {
    const poly = this.poly;
    poly.reset();
    const h = this.headAt(t, this.head);
    const k = (Math.PI * 2) / 36; // wavelength 36 D
    const w = 2.1; // the wave runs backwards along the body at about 2.1 D/s... a lazy sweep, not a whip
    let x = h.x;
    let y = h.y;
    let z = h.z;
    const ds = 0.04;
    poly.push(x, y, z);
    for (let s = 0; s < L + 8; s += ds) {
      const a = 0.05 + 0.62 * smooth01(0, L, s) ** 1.35; // heading amplitude (rad): none at the head, wide at the tail
      const psi = a * Math.sin(k * s - w * (t * 0.22 * 2 + 0)) + 0.06 * Math.sin(t * 0.07);
      const phi = 0.22 * a * Math.sin(k * 0.7 * s - w * t * 0.2 + 1.7);
      x -= Math.cos(psi) * Math.cos(phi) * ds;
      y -= Math.sin(psi) * ds;
      z -= Math.cos(psi) * Math.sin(phi) * ds;
      poly.push(x, y, z);
    }
    poly.fill(this.snake);
    this.snake.commit();
  }

  update(t, dt) {
    this.pose(t);
    this.snake.update(dt);
  }

  frame(t, out) {
    return this.headAt(t, out).addScaledVector(new THREE.Vector3(1, 0, 0), -6);
  }
}
