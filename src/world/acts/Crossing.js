import * as THREE from 'three';
import { SnakeAct } from '../Act.js';
import { DynSnake } from '../../serpent/DynSnake.js';
import { Poly, smooth01, makeNoise } from '../Path.js';
import { createGround, terrainH } from '../Ground.js';

/**
 * ACT II - THE CROSSING. A banded ground snake crosses a moonlit dune: true serpentine locomotion. Every point of the body follows the
 * path the head laid down (the track is a fixed curve; the body is that curve sampled at head-position minus arclength), so the
 * body never slides sideways and never stretches. The head leads on a slow rise and a turn; dust lives in the air above it.
 */
const L = 46;
const SPEED = 2.3; // body diameters per second

export class Crossing extends SnakeAct {
  constructor(ctx, center = [-640, 0, 0]) {
    super('crossing', center, {
      key: [0.78, 0.86, 1.0], rim: [0.34, 0.44, 0.74], rim2: [0.22, 0.28, 0.5], sky: [0.075, 0.105, 0.19], ground: [0.06, 0.045, 0.03],
      fog: [0.004, 0.008, 0.018], fogK: 0.005, vig: 0.3, keyI: 1.05, rimI: 1, fillI: 1, shaft: 0, glow: 0,
      keyOff: [-11, 8.5, 14], rimOff: [10, 4, -14],
      mcol: [0.85, 0.8, 0.7], mwind: [0.9, 0.06, 0.22], msize: 2.4, mflick: 0.0, mturb: 0.55, mdens: 0.65, dof: 1,
    });
    const C = this.center;
    this.snake = new DynSnake({ L, species: 'tricolour', seed: 31, clearcoat: 0.16 });
    ctx.lights.addSkin(this.snake.uniforms);
    this.group.add(this.snake.mesh);
    this.ground = createGround({ size: 230, segs: 170, tile: 9, tint: 0xa8a8a8 });
    this.ground.position.copy(C);
    this.group.add(this.ground);

    // the track: a wandering sine across the sand, as a dense polyline in local space (x travels, z weaves), walked by arclength
    const noise = makeNoise(5);
    const track = (this.track = new Poly(40000));
    const dx = 0.02;
    for (let x = -120; x <= 120; x += dx) {
      const amp = 3.5 + 1.0 * (noise(x * 0.02, 2.2) - 0.5);
      const z = amp * Math.sin(x * 0.46 * (1 + 0.04 * Math.sin(x * 0.03))) + 6.5 * Math.sin(x * 0.019) - 1.2;
      track.push(x, 0, z);
    }
    this.tmp3 = [0, 0, 0];
    this.sigma0 = 0;
    // start the head 70 D along the track so the whole body is on it from t = 0
    this.sigStart = 88;
    this.rocks = this.makeRocks(C);
    this.group.add(this.rocks);
  }

  makeRocks(C) {
    const g = new THREE.Group();
    const noise = makeNoise(9);
    const mat = new THREE.MeshStandardMaterial({ color: 0x52504c, roughness: 0.95, metalness: 0 });
    for (let k = 0; k < 16; k++) {
      const geo = new THREE.IcosahedronGeometry(1, 3);
      const p = geo.attributes.position;
      const sx = 0.8 + noise(k * 3.1, 1) * 1.6;
      const sy = 0.5 + noise(k * 1.7, 4) * 0.9;
      const sz = 0.8 + noise(k * 2.3, 8) * 1.5;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const n = 0.78 + 0.45 * noise(x * 1.9 + k * 7, y * 1.9 + z * 1.4);
        p.setXYZ(i, x * n * sx, y * n * sy, z * n * sz);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      const a = noise(k * 5.1, 2) * 6.283;
      const rx = -95 + noise(k * 1.3, 5) * 190;
      const rz = (k % 2 ? 1 : -1) * (13 + noise(k * 4.4, 3) * 26);
      m.position.set(C.x + rx, terrainH(rx, rz) + 0.15, C.z + rz);
      m.rotation.y = a;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  /** arclength along the track of the head at film time t */
  sigmaHead(t) {
    return this.sigStart + SPEED * (t - 64);
  }

  pose(t) {
    const sn = this.snake;
    const { P, sList, M } = sn;
    const track = this.track;
    const C = this.center;
    const sh = this.sigmaHead(t);
    const p = this.tmp3;
    for (let i = 0; i < M; i++) {
      track.at(sh - sList[i], p, 0);
      const x = p[0];
      const z = p[2];
      const r = sn.rad[i];
      let y = terrainH(x, z) + r * 0.93;
      // the head and neck rise off the sand: a held-up head that scans, easing to a low glide
      const up = 0.55 * (1 - smooth01(0, 5.5, sList[i])) * (0.6 + 0.4 * Math.sin(t * 0.6));
      y += up;
      P[3 * i] = C.x + x;
      P[3 * i + 1] = C.y + y;
      P[3 * i + 2] = C.z + z;
    }
    sn.commit();
  }

  update(t, dt) {
    this.pose(t);
    this.snake.update(dt);
  }

  /** the camera rides with the head (a little ahead of the middle of the body) */
  frame(t, out) {
    const p = this.tmp3;
    this.track.at(this.sigmaHead(t) - 7, p, 0);
    return out.set(this.center.x + p[0], this.center.y + terrainH(p[0], p[2]), this.center.z + p[2]);
  }
}
