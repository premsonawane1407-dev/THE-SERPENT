import { buildTimeline } from './Timeline.js';
import { ringPoint } from '../world/acts/Ring.js';

/**
 * THE STORY: six acts, one film. Acts sit far apart in the dark, along +x; the camera flies from one to the next, so the whole thing is a
 * single unbroken journey. Everything here is a table: act windows (when each act is on screen), camera keys, light, lens, text, cues and notes.
 *
 * Camera keys are OFFSETS from the "frame" of the acts that are on screen (World.frame: the weighted sum of each act's frame point). A snake that
 * travels (the one on the sand, the one in the sea) carries its camera with it, and a flight between two acts is just the frame sliding from one to the
 * other while the offsets glide, so there is never a cut. The finale reuses the original film of the coil (Timeline.js), retimed and re-based.
 */

export const DURATION = 408;

// when each act is fully on screen; the gaps between them are the flights
const ACTS = [
  { id: 'watcher', a: 0, b: 52 },
  { id: 'crossing', a: 64, b: 116 },
  { id: 'rising', a: 128, b: 184 },
  { id: 'deep', a: 196, b: 250 },
  { id: 'ring', a: 262, b: 304 },
  { id: 'pile', a: 322, b: DURATION },
];

export const CHAPTER_DEFS = [
  { name: 'THE WATCHER', t: 0 },
  { name: 'THE CROSSING', t: 56 },
  { name: 'THE RISING', t: 120 },
  { name: 'THE DEEP', t: 188 },
  { name: 'THE RING', t: 254 },
  { name: 'THE WHOLE', t: 312 },
];

const TEXTS = [
  { t0: 6, t1: 21, text: 'SOMETHING HAS BEEN HERE.', in: 3.2, out: 3 },
  { t0: 35, t1: 49, text: 'IT SEES YOU.', in: 2.6, out: 2.6 },
  { t0: 67, t1: 82, text: 'IT LEARNED THE GROUND.', in: 3, out: 3 },
  { t0: 95, t1: 111, text: 'ONE LINE, DRAWN IN SAND.', in: 3, out: 3 },
  { t0: 130, t1: 145, text: 'IT LEARNED TO BE FEARED.', in: 3, out: 3 },
  { t0: 164, t1: 180, text: 'IT ONLY RISES TO BE SEEN.', in: 3, out: 3 },
  { t0: 200, t1: 220, text: 'IT WAS HERE BEFORE THE WATER KNEW ITS NAME.', in: 3.4, out: 3.4 },
  { t0: 266, t1: 284, text: 'IT ENDS WHERE IT BEGINS.', in: 3.2, out: 3.2 },
  { t0: 325, t1: 339, text: 'YOU HAVE ONLY SEEN A FRAGMENT.', in: 3, out: 3 },
  { t0: 352, t1: 372, text: 'ONE BODY. ENDLESS FORMS.', in: 3, out: 3 },
  { t0: 392, t1: 407, text: 'UNTIL WE MEET AGAIN.', in: 3.4, out: 2.2 },
];

const CUES = [
  { t: 21, act: 'watcher', do: 'blink' },
  { t: 27, act: 'watcher', do: 'flick' },
  { t: 45, act: 'watcher', do: 'blink' },
  { t: 49, act: 'watcher', do: 'flick', double: true },
  { t: 72, act: 'crossing', do: 'flick' },
  { t: 90, act: 'crossing', do: 'flick', double: true },
  { t: 106, act: 'crossing', do: 'flick' },
  { t: 152, act: 'rising', do: 'flick' },
  { t: 170, act: 'rising', do: 'flick', double: true },
  { t: 214, act: 'deep', do: 'flick' },
  { t: 231, act: 'deep', do: 'blink' },
  { t: 240, act: 'deep', do: 'flick', double: true },
  { t: 281, act: 'ring', do: 'flick' },
  { t: 296, act: 'ring', do: 'flick', double: true },
];

export function buildStory({ spine, aspect, heroView, world }) {
  const old = buildTimeline(spine, aspect, heroView); // the original film of the coil, for the finale
  const pc = world.byId.pile.center;
  const off = (p) => [p[0] - pc.x, p[1] - pc.y, p[2] - pc.z];
  const fitK = Math.min(2.8, Math.max(1, 1.4 / aspect));

  // ---- the keys ----------------------------------------------------------------------------------------------------------------
  const K = [];
  const key = (t, o) => K.push({ t, ...o });

  // I. THE WATCHER: a tree python on a limb, at night. From the dark, to its eye.
  key(0, { pos: [9, 2, 13], tgt: [3.8, 1.4, 0], fov: 28, ap: 5, fk: 1, key: 1, rim: 1, fill: 1, spread: 1.8, fade: 0, aimW: 0, aim: [0, 0, 0], attn: 0, tf: 0, fit: 0.6, morph: 0 });
  key(3, { fade: 1 });
  key(16, { pos: [3.6, 3.4, 11.5], tgt: [2.2, 1.6, 0], fov: 30, ap: 3 });
  key(32, { pos: [2.6, 5.4, 12.5], tgt: [2.2, 2.4, 0], fov: 30, ap: 2 });
  key(44, { pos: [1.9, 5.0, 7.4], tgt: [2.0, 3.7, 0.5], fov: 24, ap: 6, attn: 1, fit: 0.9 });
  key(52, { pos: [2.0, 5.5, 5.8], tgt: [2.0, 3.9, 0.6], fov: 22, ap: 8, attn: 1 });
  key(58, { pos: [-2, 3.5, 10], tgt: [40, 1, 0], fov: 34, ap: 0, attn: 0, fit: 0.2 });

  // II. THE CROSSING: a banded snake and a line drawn in sand
  key(64, { pos: [-6, 2.6, 13], tgt: [4, 0.4, 0], fov: 32, ap: 2, spread: 3.6, fit: 0.7 });
  key(76, { pos: [14, 1.3, 7.5], tgt: [8, 0.6, 0], fov: 28, ap: 4 });
  key(88, { pos: [2, 2.0, 9], tgt: [-6, 0.3, 0], fov: 30, ap: 3 });
  key(100, { pos: [-16, 6, 19], tgt: [-12, 0.3, 0], fov: 34, ap: 1 });
  key(116, { pos: [-28, 13, 26], tgt: [-8, 0, 0], fov: 36, ap: 0 });
  key(122, { pos: [0, 6, 12], tgt: [40, 3, 0], fov: 34, ap: 0, fit: 0.2 });

  // III. THE RISING: a cobra lifts out of its coil, turns, and opens its hood
  key(128, { pos: [12, -7, 28], tgt: [0, -2, -1], fov: 34, ap: 0, spread: 2.2, fit: 0.8 });
  key(138, { pos: [8, -1, 24], tgt: [0, 2.5, 0], fov: 30, ap: 1 });
  key(150, { pos: [4, 4.2, 18], tgt: [0, 4.4, 2.4], fov: 26, ap: 4, attn: 1 });
  key(162, { pos: [2.2, 4.8, 13], tgt: [0, 5, 2.4], fov: 22, ap: 8, attn: 1, fit: 1 });
  key(168, { pos: [2.8, 4.6, 14.5], tgt: [0, 5, 2.4], fov: 23, ap: 8, attn: 1 });
  key(176, { pos: [-8, 1, 22], tgt: [0, 2, 1], fov: 30, ap: 1, attn: 0.4, fit: 0.7 });
  key(184, { pos: [-10, -3, 30], tgt: [0, 1, 0], fov: 34, ap: 0, attn: 0 });
  key(190, { pos: [0, 1, 14], tgt: [40, 0, 0], fov: 34, ap: 0, fit: 0.2 });

  // IV. THE DEEP: a sea serpent, far larger than the water around it
  key(196, { pos: [-22, 6, 34], tgt: [-5, 0, 0], fov: 36, ap: 0, spread: 2.4, fit: 0.8 });
  key(210, { pos: [-2, 2, 16], tgt: [3, 0.3, 0], fov: 30, ap: 2 });
  key(222, { pos: [3, 1.6, 6.5], tgt: [5.6, 0, 0], fov: 32, ap: 6, attn: 0.6, fit: 0.9 });
  key(236, { pos: [16, 1.5, 8], tgt: [6, 0, 0], fov: 28, ap: 6, attn: 1 });
  key(250, { pos: [10, 5, 22], tgt: [-6, 0, 0], fov: 34, ap: 0, attn: 0, fit: 0.6 });
  key(256, { pos: [-4, 2, 12], tgt: [40, 0, 0], fov: 34, ap: 0, fit: 0.2 });

  // V. THE RING: obsidian and gold, closing a circle
  const head = (t, k = 0) => ringPoint(t, k);
  const around = (t, a, b, c, d) => {
    // a camera placed AHEAD of the snout (a along the way it faces, b outward, c towards the lens), looking at the snout
    const h0 = head(t, 0);
    const h1 = head(t, 0.7);
    const fx = h0[0] - h1[0];
    const fy = h0[1] - h1[1];
    const l = Math.hypot(fx, fy) || 1;
    const ux = fx / l;
    const uy = fy / l;
    const ox = h0[0] / Math.hypot(h0[0], h0[1]);
    const oy = h0[1] / Math.hypot(h0[0], h0[1]);
    return {
      pos: [h0[0] + ux * a + ox * b, h0[1] + uy * a + oy * b, h0[2] + c],
      tgt: [h0[0] - ux * d, h0[1] - uy * d, h0[2]],
    };
  };
  key(262, { pos: [0, 0, 62], tgt: [0, 0, 0], fov: 30, ap: 0, spread: 2.4, fit: 0.8 });
  key(274, { pos: [-16, 8, 38], tgt: [-2, 0, 0], fov: 32, ap: 1 });
  key(284, { ...around(284, 7, 2.5, 6.5, 1.5), fov: 24, ap: 6, attn: 1, fit: 0.9 });
  key(296, { ...around(296, 5, 1, 5, 1.8), fov: 22, ap: 8, attn: 1 });
  key(304, { pos: [0, 0, 60], tgt: [0, 0, 0], fov: 30, ap: 0, attn: 0, fit: 0.8 });
  key(313, { pos: [0, 0, 16], tgt: [60, 0, 0], fov: 34, ap: 0, fit: 0.2 });

  // VI. THE WHOLE: the original coil, its film retimed to the end. Its skin becomes every skin in the story.
  const PM = (t) => 322 + (t - 102) * 0.6;
  const oldKeys = old.cam.filter((k) => k.t >= 102);
  for (const k of oldKeys) {
    const at = (name) => old.scalarKeys[name].find((s) => s.t === k.t)?.v;
    const fit = 0; // the old keys already carry their narrow-window dolly
    const pos = off([k.v[0], k.v[1], k.v[2]]);
    const tgt = off([k.v[3], k.v[4], k.v[5]]);
    const aim = off([at('ax'), at('ay'), at('az')]);
    key(PM(k.t), {
      pos,
      tgt,
      fov: at('fov'),
      ap: at('ap'),
      fk: at('fk'),
      key: at('key'),
      rim: at('rim'),
      fill: at('fill'),
      spread: at('spread'),
      fade: at('fade'),
      aimW: at('aimW'),
      aim,
      attn: at('attn'),
      tf: at('tf'),
      fit,
    });
  }

  // ---- resolve the carried-forward fields ----------------------------------------------------------------------------------
  const fields = ['fov', 'ap', 'fk', 'key', 'rim', 'fill', 'spread', 'fade', 'aimW', 'attn', 'tf', 'fit', 'morph'];
  K.sort((p, q) => p.t - q.t);
  const cur = {};
  const cam = [];
  const names = ['fov', 'ap', 'fk', 'key', 'rim', 'fill', 'spread', 'fade', 'aimW', 'attn', 'tf', 'ax', 'ay', 'az', 'morph'];
  const scalarKeys = Object.fromEntries(names.map((n) => [n, []]));
  for (const k of K) {
    for (const f of fields) if (k[f] !== undefined) cur[f] = k[f];
    if (k.pos) cur.pos = k.pos;
    if (k.tgt) cur.tgt = k.tgt;
    if (k.aim) cur.aim = k.aim;
    const fit = 1 + (fitK - 1) * (cur.fit ?? 0);
    const pos = cur.pos.map((p, i) => cur.tgt[i] + (p - cur.tgt[i]) * fit);
    cam.push({ t: k.t, v: [...pos, ...cur.tgt] });
    for (const f of fields) if (f !== 'fit' && f !== 'morph') scalarKeys[f].push({ t: k.t, v: cur[f] });
    scalarKeys.ax.push({ t: k.t, v: cur.aim[0] });
    scalarKeys.ay.push({ t: k.t, v: cur.aim[1] });
    scalarKeys.az.push({ t: k.t, v: cur.aim[2] });
  }
  // the skin morph: the python becomes every skin in the story, head to tail, in "ONE BODY. ENDLESS FORMS."
  scalarKeys.morph = [
    { t: 0, v: 0 },
    { t: PM(120), v: 0 },
    { t: PM(150), v: 1 },
    { t: DURATION, v: 1 },
  ];
  // act weights: 1 while the act is on, easing over the flight to the next one
  for (let i = 0; i < ACTS.length; i++) {
    const A = ACTS[i];
    const prev = ACTS[i - 1];
    const next = ACTS[i + 1];
    const ks = [];
    if (prev) ks.push({ t: prev.b, v: 0 }, { t: A.a, v: 1 });
    else ks.push({ t: 0, v: 1 });
    ks.push({ t: A.b, v: 1 });
    if (next) ks.push({ t: next.a, v: 0 });
    else ks.push({ t: DURATION + 1, v: 1 });
    scalarKeys['w_' + A.id] = ks;
  }

  // ---- the notes: a mark on a part of a creature, a fine line, and a few quiet words --------------------------------------------
  const notes = [
    { act: 'watcher', name: 'limb', t0: 8, t1: 20, title: 'HELD', text: 'It grips the branch with its whole body and its tail. It can hold still for days.', dx: 0.17, dy: -0.18 },
    { act: 'watcher', name: 'eye', t0: 24, t1: 36, title: 'THE EYE', text: 'No eyelids. A clear scale guards it, so it never closes. It only watches.', dx: 0.22, dy: -0.17 },
    { act: 'watcher', name: 'mouth', t0: 38, t1: 50, title: 'HEAT PITS', text: 'Pits along the lip feel warmth. In the dark it still knows exactly where you are.', dx: 0.2, dy: 0.2 },
    { act: 'crossing', name: 'body:22', t0: 71, t1: 85, title: 'NO LEGS', text: 'Each curve of the body pushes against a grain of sand. The curves travel backwards; the animal goes forwards.', dx: 0.13, dy: -0.2 },
    { act: 'crossing', name: 'body:9', t0: 98, t1: 111, title: 'THE BANDS', text: 'Red, black and cream. Bright rings are a warning to those that would hunt it.', dx: -0.15, dy: -0.18 },
    { act: 'rising', name: 'body:7', t0: 149, t1: 162, title: 'THE HOOD', text: 'Long ribs behind the head spread the skin of the neck. It is a bluff: it makes the animal look larger.', dx: 0.17, dy: -0.1 },
    { act: 'rising', name: 'eye', t0: 166, t1: 180, title: 'IT WATCHES MOVEMENT', text: 'It follows motion rather than detail. Stay still, and you are only scenery.', dx: -0.2, dy: -0.16 },
    { act: 'deep', name: 'crown', t0: 206, t1: 220, title: 'THE SURFACE', text: 'It must still rise to breathe. The surface is a long way up, and the dark is where it chooses to be.', dx: 0.16, dy: -0.19 },
    { act: 'deep', name: 'eye', t0: 233, t1: 247, title: 'THE PADDLE', text: 'Sea snakes swim with the whole body, and flatten the tail into an oar. This one is a very old design.', dx: 0.17, dy: -0.18 },
    { act: 'ring', name: 'body:38', t0: 270, t1: 283, title: 'A CIRCLE', text: 'A circle drawn by many hands, in many ages: the serpent that holds its own tail.', dx: 0.14, dy: -0.17 },
    { act: 'ring', name: 'crown', t0: 289, t1: 302, title: 'NO BEGINNING', text: 'Follow it and you arrive back where you started.', dx: -0.17, dy: -0.15 },
  ];
  // the finale keeps the notes of the original film (same anchors, retimed)
  for (const n of old.callouts) if (n.t0 >= 100) notes.push({ ...n, act: undefined, t0: PM(n.t0), t1: PM(n.t1) });

  const cues = [
    ...CUES,
    ...old.cues.filter((c) => c.t >= 102).map((c) => ({ ...c, t: PM(c.t), act: 'pile' })),
  ].sort((a, b) => a.t - b.t);
  const texts = TEXTS;
  // cursor-follow window of the original film's finale (THE CONNECTION): the head follows the pointer
  const connect = [PM(166), PM(204)];

  return {
    duration: DURATION,
    cam,
    scalarKeys,
    scalarNames: Object.keys(scalarKeys),
    chapters: CHAPTER_DEFS,
    texts,
    cues,
    callouts: notes,
    connect,
    acts: ACTS,
    keyTimes: K.map((k) => k.t),
  };
}
