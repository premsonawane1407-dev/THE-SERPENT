// AUTHORED layout traced from reference R1 (the green-python heap) and EXTENDED to a wide screen. ONE continuous strand
// tours the nine formations of the plate and two chains of twisting coils that fill the left and right of a wide window:
//
//   head/neck -> F5 centre spiral -> F4 middle-left coil -> F7 lower-left fold -> bottom sweep -> F6 right coil
//   -> RIGHT CHAIN (ring RA, far-right lane, ring RB, top-right corner) -> F3 upper-right loop -> F1 dominant coil
//   -> F2 upper-left loop -> LEFT CHAIN (corner, ring LA, left lane, ring LB) -> thin tail curled into the core
//
// Coordinates are PIXELS of the 2000 x 1585 plate (x right, y down; the left/right chains extend beyond the photograph,
// x < 0 and x > 2000); z is depth in body diameters (+ toward the camera). perD pixels = 1 body diameter (plate.js).
// Rings are deliberately cut by the screen edges, like the coils cut by the frame in the photograph.
import { spiral } from '../lib/compose.js';
import { PLATE, referenceDist } from '../../src/serpent/plate.js';

export const px = { perD: PLATE.perD, cx: PLATE.cx, cy: PLATE.cy, camD: referenceDist() }; // shared with the camera (src/serpent/plate.js)

export function configure(cfg) {
  cfg.L = 89.5;
  cfg.N = Math.round(cfg.L / cfg.h) + 1;
  cfg.A = [6.5, 4.3, 2.8]; // only bounds the spatial hash / a never-binding envelope here
  cfg.envExp = 4;
  const kz = (px.camD - 1.0) / px.camD; // perspective compensation for a body at z = +1
  const tip = [((880 - px.cx) / px.perD) * kz, ((px.cy - 575) / px.perD) * kz, 1.0];
  const facing = [-1, 0.05, 0];
  const l = Math.hypot(...facing);
  cfg.head = { tip, facing: facing.map((v) => v / l), tangent: facing.map((v) => -v / l), nPin: 12 };
  Object.assign(cfg.relax, {
    iters: 1100,
    growth0: 0.55,
    env0: 1.2,
    growEnd: 0.5,
    settleStart: 0.7,
    pull: 0,
    gravity: 0,
    anchorK: 0.05,
    anchorSettle: 0.012,
    polish: 140,
    bendK: 1.4,
    lumpAmp: 0,
  });
  cfg.spine.coreBias = 0.3; // less belly turned toward the core: the photo shows cream only in sparse bands
}

// Smooth, low-frequency displacement of every anchor (<= ~55 px, <= 0.15 D in depth): the perfect circles of the
// formations become lumpy, twisted, interlocking curves like the animal in the photograph. The head/neck are left alone.
export const warpSkip = 8;
export function warp([x, y, z]) {
  const dx = 36 * Math.sin(y * 0.0105 + 1.1) + 22 * Math.sin(x * 0.0072 + 0.4 + y * 0.003);
  const dy = 31 * Math.sin(x * 0.0098 + 2.0) + 20 * Math.sin(y * 0.0081 + 0.9 + x * 0.002);
  const dz = 0.13 * Math.sin(x * 0.006 + y * 0.004 + 1.7);
  return [x + dx, y + dy, z + dz];
}

export function anchors() {
  const A = [];
  const add = (...pts) => pts.forEach((p) => A.push(p));

  // ---- head + neck: lies ON TOP of the pile, neck curls right, dives and returns beneath the head (z 1.0 -> 0.5)
  add([880, 575, 1.0], [990, 581, 1.0], [1100, 588, 1.0], [1195, 600, 1.0], [1290, 612, 0.95], [1365, 665, 0.75], [1370, 740, 0.6], [1310, 800, 0.55]);

  // ---- F5 middle-centre compact spiral (CCW): thick, front-middle focal coil with the small inward hollow
  add(...spiral({ c: [1150, 950], R: [185, 172], a0: 60, turns: 1.1, dir: 1, z: [0.55, -0.65] }));
  add([1000, 800, -0.7], [880, 850, -0.65], [775, 905, -0.6]); // link west beneath F5's rim

  // ---- F4 middle-left thick folded coil (CW, east point heading south)
  add(...spiral({ c: [520, 930], R: [190, 175], a0: 3, turns: 1.15, dir: -1, z: [-0.6, 0.6] }));

  // ---- F7 lower-left tightly folded S: rides over F4's lower rim, hairpins down and back east along the bottom
  add([560, 1150, 0.9], [470, 1215, 1.0], [370, 1255, 1.0], [310, 1280, 0.8], [290, 1312, 0.4], [318, 1338, 0.0]);

  // ---- bottom sweep (foreground), rising into the middle-right coil
  add([420, 1342, -0.25], [600, 1346, -0.1], [770, 1344, 0.15], [920, 1338, 0.45], [1080, 1330, 0.75], [1250, 1328, 0.95], [1400, 1300, 1.0]);

  // ---- F6 middle-right upright coil: ring entered at its bottom heading east (CCW), crossing its own entry
  add(...spiral({ c: [1545, 1085], R: [170, 165], a0: 270, turns: 1.05, dir: 1, z: [1.0, -0.1] }));

  // ---- RIGHT CHAIN: ring RA, then up the far-right lane through ring RB, round the top-right corner
  add([1700, 1282, 0.1], [1840, 1292, 0.45]);
  add(...spiral({ c: [1985, 1085], R: [170, 165], a0: 270, turns: 1.05, dir: 1, z: [0.9, -0.1] }));
  add([2120, 1292, -0.1], [2215, 1250, 0.0], [2228, 1120, -0.1], [2228, 985, -0.2]);
  add(...spiral({ c: [2030, 700], R: [180, 172], a0: 0, turns: 1.05, dir: 1, z: [0.8, -0.4] }));
  add([2232, 540, -0.4], [2236, 395, -0.3], [2170, 262, -0.1], [2040, 215, 0.1], [1900, 212, 0.3], [1760, 222, 0.4], [1625, 238, 0.45], [1535, 252, 0.45]);

  // ---- F3 upper-right loop with its open eyelet (CCW), elevated behind the centre formations
  add(...spiral({ c: [1410, 418], R: [185, 178], a0: 75, turns: 1.0, dir: 1, z: [0.6, -0.4] }));
  add([1330, 240, -0.4], [1245, 300, -0.35], [1150, 305, -0.1], [1040, 275, 0.25], [940, 240, 0.45]);

  // ---- F1 dominant upper-centre coil (CCW): the near-circular mass with the irregular dark hollow
  add(...spiral({ c: [815, 428], R: [200, 188], a0: 65, turns: 1.15, dir: 1, z: [0.5, -0.5] }));
  add([590, 285, -0.4], [470, 268, -0.35]);

  // ---- F2 upper-left backward loop (CCW), cream belly on its inner bend
  add(...spiral({ c: [335, 470], R: [195, 185], a0: 90, turns: 1.0, dir: 1, z: [0.35, -0.65] }));

  // ---- LEFT CHAIN: along the top to the top-left corner, down the far-left lane through rings LA and LB
  add([190, 262, -0.6], [30, 222, -0.5], [-140, 214, -0.45], [-270, 290, -0.4]);
  add(...spiral({ c: [5, 560], R: [200, 195], a0: 180, turns: 1.05, dir: 1, z: [-0.6, 0.15] }));
  add([-215, 770, 0.15], [-170, 860, 0.2], [-85, 925, 0.15]); // swings in under the ring, then S-turns into the opposite direction
  add(...spiral({ c: [10, 1185], R: [190, 175], a0: 90, turns: 1.05, dir: -1, z: [0.25, -0.8] }));

  // ---- thin tail: dives behind the lower-left folds and curls into the core (hidden)
  add([205, 1060, -0.95], [350, 1110, -1.2], [500, 1170, -1.35], [650, 1200, -1.4], [850, 1225, -1.42]);
  add(...spiral({ c: [1250, 1235], R: [190, 30], a0: 180, turns: 4.1, dir: 1, z: [-1.45, -1.65], step: 35 }));
  return A;
}
