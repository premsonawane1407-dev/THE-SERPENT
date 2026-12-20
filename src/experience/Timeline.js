/**
 * STAGE 6: the film. Chapters, camera keyframes, lighting, depth of field, text and creature cues, all in one table.
 * Everything is authored in film seconds; Director.js plays it back.
 *
 * Units: 1 = the body diameter at mid-body (see src/serpent/profile.js). The pile spans x -4.8..4.9, y -2.9..2.7, z -1.9..1.6.
 * Positions are written either as plain world coordinates or relative to the baked spine (`surf`, `ring`), so a re-bake of the
 * spine moves the macro shots with it. Camera paths are checked by tools/validate-camera (in the dev console: __camcheck()).
 */

import { catmull, pchipPrepare, pchip } from './Spline.js';

export const DURATION = 240;

export const CHAPTER_DEFS = [
  { name: 'THE PRESENCE', t: 0 },
  { name: 'THE ENCOUNTER', t: 34 },
  { name: 'THE REVELATION', t: 68 },
  { name: 'THE INFINITE FORM', t: 102 },
  { name: 'THE CONNECTION', t: 162 },
  { name: 'THE DISAPPEARANCE', t: 204 },
];

// the six lines of the brief. `in` / `out` = fade seconds.
export const TEXTS = [
  { t0: 7, t1: 22, text: 'SOMETHING HAS BEEN HERE.', in: 3.2, out: 3 },
  { t0: 53, t1: 65, text: 'IT SEES YOU.', in: 2.6, out: 2.6 },
  { t0: 82, t1: 97, text: 'YOU HAVE ONLY SEEN A FRAGMENT.', in: 3, out: 3 },
  { t0: 126, t1: 143, text: 'ONE BODY. ENDLESS FORMS.', in: 3, out: 3 },
  { t0: 219, t1: 238, text: 'UNTIL WE MEET AGAIN.', in: 3.4, out: 2.2 },
];

// creature cues (fire once as the playhead passes them)
export const CUES = [
  { t: 9, do: 'ripple', s: 'macro', amp: 0.02, speed: 0.7 },
  { t: 16, do: 'ripple', s: 'macro-2', amp: 0.016, speed: 0.9 },
  { t: 52.4, do: 'blink' },
  { t: 58.5, do: 'flick' },
  { t: 166, do: 'flick' },
  { t: 190, do: 'blink' },
];

export function buildTimeline(spine, aspect, heroView) {
  const M = spine.count;
  const d = spine.data;
  const ringAt = (s) => {
    let best = 0;
    let bd = 1e9;
    for (let i = 0; i < M; i++) {
      const e = Math.abs(d[(M + i) * 4 + 3] - s);
      if (e < bd) {
        bd = e;
        best = i;
      }
    }
    const g = (r, k) => d[(r * M + best) * 4 + k];
    const P = [g(0, 0), g(0, 1), g(0, 2)];
    const T = [g(1, 0), g(1, 1), g(1, 2)];
    const N = [g(2, 0), g(2, 1), g(2, 2)];
    const B = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]];
    return { P, T, N, B, r: g(0, 3) };
  };
  /** a point at arclength s: `up` above the surface (in radii of the body there), `along` down the body, `side` across it */
  const surf = (s, up = 0, along = 0, side = 0) => {
    const R = ringAt(s);
    return [0, 1, 2].map((k) => R.P[k] + R.N[k] * (R.r + up) + R.T[k] * along + R.B[k] * side);
  };
  const ring = (s, ox = 0, oy = 0, oz = 0) => {
    const R = ringAt(s);
    return [R.P[0] + ox, R.P[1] + oy, R.P[2] + oz];
  };
  const hv = heroView(spine, aspect);
  const HERO = [hv.cx, hv.cy, hv.cz + hv.dist];
  const HERO_TGT = [hv.cx, hv.cy, hv.cz];
  const fitK = Math.min(2.8, Math.max(1, 1.4 / aspect));

  // ---- the keyframes -----------------------------------------------------------------------------------------------
  // fields not repeated carry forward from the previous key. fit: 0..1 = how far to dolly back on a narrow (portrait) window.
  const K = [];
  const key = (t, o) => K.push({ t, ...o });

  const PILE = [spine.sphere.center.x, spine.sphere.center.y, spine.sphere.center.z];
  /** a point on a sphere round the pile: azimuth (0 = in front, + = towards +x), elevation, distance (degrees) */
  const orbit = (az, el, dist) => {
    const a = (az * Math.PI) / 180;
    const e = (el * Math.PI) / 180;
    return [PILE[0] + dist * Math.sin(a) * Math.cos(e), PILE[1] + dist * Math.sin(e), PILE[2] + dist * Math.cos(a) * Math.cos(e)];
  };
  const HEAD = ring(0.75);
  /** a point at an offset from the middle of the head (world axes: the snout points to -x, the back of the head to +z, up is +y) */
  const hw = (dx, dy, dz) => [HEAD[0] + dx, HEAD[1] + dy, HEAD[2] + dz];

  // the macro patch: the most camera-facing, front-most stretch of body within a few diameters of the head, so chapter 1 ends
  // right beside it (searched, not hand-picked, so a different bake still finds a good patch)
  const pickMacro = () => {
    let best = 29.5;
    let bs = -1e9;
    for (let s = 6; s < 70; s += 0.5) {
      const R = ringAt(s);
      const dist = Math.hypot(R.P[0] - HEAD[0], R.P[1] - HEAD[1], R.P[2] - HEAD[2]);
      if (R.N[2] < 0.85 || R.P[2] < 0.6 || dist < 1.4 || dist > 4) continue;
      const sc = R.N[2] * 2 + R.P[2] - 0.25 * dist;
      if (sc > bs) {
        bs = sc;
        best = s;
      }
    }
    return best;
  };
  const MACRO = pickMacro();

  // CHAPTER 1: THE PRESENCE - a patch of scale in the dark
  key(0, { pos: surf(MACRO, 0.78, -0.1), tgt: surf(MACRO, 0, 0.3), fov: 16, ap: 26, fk: 1, key: 0.05, rim: 0.2, fill: 0.2, spread: 0.55, fade: 0, aimW: 1, aim: surf(MACRO, 0, 0), attn: 0, tf: 0, fit: 0 });
  key(3, { fade: 1 });
  key(12, { pos: surf(MACRO, 1.1, -1.0), tgt: surf(MACRO, 0, -0.6), ap: 24, key: 0.13, rim: 0.4, fill: 0.4, spread: 0.65, aim: surf(MACRO, 0, -0.8) });
  key(24, { pos: hw(-0.35, -1.75, 2.0), tgt: hw(-0.9, -1.35, 0.1), fov: 17, ap: 16, key: 0.3, rim: 0.7, fill: 0.7, spread: 0.85 });
  key(34, { pos: hw(-1.13, -1.88, 2.25), tgt: hw(-1.84, -1.34, 0.5), tf: 0, fov: 18, ap: 12, key: 0.55, rim: 1, fill: 1, spread: 1.2, aimW: 0.6, aim: HEAD });

  // CHAPTER 2: THE ENCOUNTER - up to the head; it turns its eye to the lens
  key(48, { pos: hw(-1.89, 0.08, 2.5), tgt: hw(-0.1, 0.1, 0), tf: 0.9, fov: 18, ap: 16, key: 0.95, spread: 1.7, aimW: 1, aim: HEAD });
  key(62, { pos: hw(-1.45, 1.3, 1.6), tgt: hw(0.2, 0.1, 0), fov: 17, ap: 24, fk: 1, key: 1.1, spread: 1.8, attn: 1 });
  key(68, { pos: hw(-1.5, 1.35, 1.65), tgt: hw(0.2, 0.1, 0), key: 1.1, attn: 1 });

  // CHAPTER 3: THE REVELATION - the long pull back, until the whole body floats in the void
  key(84, { pos: hw(-3.8, 2.6, 5.6), tgt: hw(-1.0, -0.4, -0.6), tf: 0.3, fov: 21, ap: 10, key: 1.05, spread: 1.5, aimW: 0.4, attn: 0.5, fit: 1 });
  key(102, { pos: orbit(2, 4, 13), tgt: PILE, fov: 24, ap: 3, fk: 1, key: 1, rim: 1, fill: 1, spread: 1.7, aimW: 0, attn: 0, tf: 0, fit: 1 });

  // CHAPTER 4: THE INFINITE FORM - around the pile, over it, then alongside the body
  key(112, { pos: orbit(-38, 10, 12), tgt: PILE, fov: 24, ap: 4, spread: 1.5 });
  key(123, { pos: orbit(-30, 52, 10.5), tgt: PILE, fov: 24, ap: 3, spread: 1.4 });
  key(133, { pos: orbit(44, 24, 8.5), tgt: [1.2, 0, 0], fov: 23, ap: 6, spread: 1.3 });
  key(141, { pos: [2.9, 0.1, 3.7], tgt: [2.4, -0.15, 0.3], fov: 22, ap: 22, spread: 1.4, fit: 0.85 });
  key(153, { pos: [-3.0, 0.45, 3.7], tgt: [-3.2, -0.15, 0.3], fov: 22, ap: 22, spread: 1.4 });
  key(162, { pos: HERO, tgt: HERO_TGT, fov: 24, ap: 0, spread: 1, fit: 0 });

  // CHAPTER 5: THE CONNECTION - from the hero framing, a slow push in towards the head; the head follows the cursor
  key(182, { pos: hw(-0.89, 0.28, 5.4), tgt: hw(-0.39, -0.22, -0.4), tf: 0.9, fov: 22, ap: 6, spread: 1.4, aimW: 0.7, aim: HEAD, fit: 0.6 });
  key(204, { pos: hw(-1.29, 0.68, 3.7), tgt: hw(-0.54, -0.12, -0.1), fov: 20, ap: 16, spread: 1.6, aimW: 0.9, aim: HEAD });

  // CHAPTER 6: THE DISAPPEARANCE - it withdraws into the dark
  key(222, { pos: orbit(-4, 6, 9), tgt: PILE, fov: 23, ap: 4, key: 0.55, rim: 0.4, fill: 0.4, spread: 1.4, aimW: 0.3, fit: 1 });
  key(234, { pos: orbit(-2, 4, 13), tgt: PILE, fov: 24, ap: 0, key: 0.03, rim: 0.03, fill: 0.03, spread: 1.0, fade: 1, aimW: 0 });
  key(240, { pos: orbit(-1, 4, 14), tgt: PILE, key: 0, rim: 0, fill: 0, fade: 0 });

  // ---- resolve the carried-forward fields -----------------------------------------------------------------------------
  const fields = ['fov', 'ap', 'fk', 'key', 'rim', 'fill', 'spread', 'fade', 'aimW', 'attn', 'tf', 'fit'];
  let cur = {};
  const cam = [];
  const scalarKeys = { fov: [], ap: [], fk: [], key: [], rim: [], fill: [], spread: [], fade: [], aimW: [], attn: [], tf: [], ax: [], ay: [], az: [] };
  for (const k of K) {
    for (const f of fields) if (k[f] !== undefined) cur[f] = k[f];
    if (k.pos) cur.pos = k.pos;
    if (k.tgt) cur.tgt = k.tgt;
    if (k.aim) cur.aim = k.aim;
    const fit = 1 + (fitK - 1) * cur.fit; // fit = 0..1: how much to dolly back on a narrow window
    const pos = cur.pos.map((p, i) => cur.tgt[i] + (p - cur.tgt[i]) * fit);
    cam.push({ t: k.t, v: [...pos, ...cur.tgt] });
    for (const f of fields) if (f !== 'fit') scalarKeys[f].push({ t: k.t, v: cur[f] });
    scalarKeys.ax.push({ t: k.t, v: cur.aim[0] });
    scalarKeys.ay.push({ t: k.t, v: cur.aim[1] });
    scalarKeys.az.push({ t: k.t, v: cur.aim[2] });
  }
  // ---- the floating notes ---------------------------------------------------------------------------------------------
    // Anchors on the body are PICKED from what the camera really sees at the given film time (front-facing, not hidden behind
    // another coil, near a chosen spot of the frame), so a re-bake still gets notes that point at real, visible places.
    const camTmp = [0, 0, 0, 0, 0, 0];
    const fovKeys = scalarKeys.fov;
    const fovM = pchipPrepare(fovKeys);
    const ringI = (i) => {
      const g = (r, k) => d[(r * M + i) * 4 + k];
      const T = [g(1, 0), g(1, 1), g(1, 2)];
      const N = [g(2, 0), g(2, 1), g(2, 2)];
      return { P: [g(0, 0), g(0, 1), g(0, 2)], T, N, r: g(0, 3), s: g(1, 3) };
    };
    const pickVisible = (time, { side = 1, near = [0, 0], sMin = 4, sMax = 1e9, any = false } = {}) => {
      catmull(cam, time, camTmp);
      const pos = camTmp.slice(0, 3);
      const tgt = camTmp.slice(3);
      const th = Math.tan((pchip(fovKeys, fovM, time) * Math.PI) / 360);
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const norm = (a) => {
        const l = Math.hypot(...a) || 1;
        return [a[0] / l, a[1] / l, a[2] / l];
      };
      const f = norm(sub(tgt, pos));
      const rt = norm([f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]); // f x up(0,1,0)
      const up = [rt[1] * f[2] - rt[2] * f[1], rt[2] * f[0] - rt[0] * f[2], rt[0] * f[1] - rt[1] * f[0]];
      const cands = [];
      for (let i = 0; i < M; i += 3) {
        const R = ringI(i);
        if (R.s < sMin || R.s > sMax) continue;
        for (const sg of any ? [1, -1] : [side]) {
          const n = [R.N[0] * sg, R.N[1] * sg, R.N[2] * sg];
          const q = [R.P[0] + n[0] * R.r, R.P[1] + n[1] * R.r, R.P[2] + n[2] * R.r];
          const w = sub(q, pos);
          const zc = dot(w, f);
          if (zc < 0.6) continue;
          const x = dot(w, rt) / (zc * th * aspect);
          const y = dot(w, up) / (zc * th);
          if (Math.abs(x) > 0.6 || Math.abs(y) > 0.55) continue;
          const facing = dot(n, norm(sub(pos, q)));
          if (facing < 0.55) continue;
          cands.push({ i, q, n, s: R.s, score: (x - near[0]) ** 2 + (y - near[1]) ** 2 });
        }
      }
      cands.sort((a, b) => a.score - b.score);
      for (const c of cands.slice(0, 60)) {
        // occlusion: does any other part of the body cross the line from the camera to the point?
        const seg = sub(c.q, pos);
        const L2 = dot(seg, seg);
        let hidden = false;
        for (let j = 0; j < M && !hidden; j += 2) {
          if (Math.abs(j - c.i) < 40) continue;
          const p = [d[j * 4], d[j * 4 + 1], d[j * 4 + 2]];
          const rj = d[j * 4 + 3];
          if (rj < 0.05) continue;
          const u = dot(sub(p, pos), seg) / L2;
          if (u < 0.02 || u > 0.985) continue;
          const cp = [pos[0] + seg[0] * u, pos[1] + seg[1] * u, pos[2] + seg[2] * u];
          const dd = Math.hypot(...sub(p, cp));
          if (dd < rj * 0.92) hidden = true;
        }
        if (!hidden) return { anchor: c.q, normal: c.n, s: c.s };
      }
      return null;
    };
  
    // anatomy anchors on the head (they move with the head: follow)
    const R43 = ringAt(0.43);
    const UP = R43.B[1] < 0 ? R43.B.map((v) => -v) : R43.B; // the side of the head that faces up (and so the lens, in the head shots)
    const eye = [0, 1, 2].map((k) => R43.P[k] + UP[k] * R43.r * 0.8 + R43.N[k] * R43.r * 0.4);
    const eyeN = [0, 1, 2].map((k) => UP[k] * 0.7 + R43.N[k] * 0.7);
    const R15 = ringAt(0.15);
    const FWD = R15.T.map((v) => -v);
    const mouth = [0, 1, 2].map((k) => R15.P[k] - R15.N[k] * R15.r * 0.5 + FWD[k] * 0.06);
    const R12 = ringAt(1.2);
    const crown = [0, 1, 2].map((k) => R12.P[k] + R12.N[k] * R12.r * 0.85);
    const L = Math.round(spine.length);
  
    const notes = [];
    const add = (n, pick) => {
      if (pick === null) return;
      notes.push({ ...n, ...(pick || {}) });
    };
    add({ t0: 14, t1: 27, title: 'THE SKIN', text: 'Overlapping, keeled scales. No two alike. Each one takes the light at its edge first.', dx: 0.13, dy: -0.15 }, pickVisible(20, { side: 1, near: [0.15, -0.05] }));
    add({ t0: 49, t1: 66, title: 'THE EYE', text: 'No eyelids. A clear scale guards it, so it never closes. It only watches.', anchor: eye, normal: eyeN, follow: true, dx: 0.22, dy: -0.17 });
    add({ t0: 60, t1: 73, title: 'THE TONGUE', text: 'It tastes the air. This is how it knows who is near.', anchor: mouth, normal: FWD, follow: true, dx: 0.2, dy: 0.2 });
    add({ t0: 86, t1: 99, title: 'ONE BODY', text: `${L} body-widths of unbroken muscle. No seam. No joint.`, dx: -0.14, dy: -0.14 }, pickVisible(93, { side: 1, near: [-0.1, 0.0] }));
    add({ t0: 106, t1: 119, title: 'WHERE IT BEGINS', text: 'A small head at the end of an enormous body. It is the only part that looks back.', anchor: crown, normal: R12.N, follow: true, dx: 0.14, dy: -0.17 });
    add({ t0: 110, t1: 123, title: 'WHERE IT ENDS', text: 'The tail tucks itself into the heart of the pile. Follow it and you arrive back at the beginning.', dx: -0.14, dy: 0.16 }, pickVisible(116, { any: true, near: [0, 0], sMin: spine.length - 4, sMax: spine.length - 0.3 }));
    add({ t0: 127, t1: 139, title: 'NOTHING IS TIED', text: 'Every coil holds the next. It has arranged itself this way for longer than anyone has watched.', dx: 0.14, dy: -0.15 }, pickVisible(132, { side: 1, near: [0.2, 0.05] }));
    add({ t0: 142, t1: 153, title: 'THE BELLY', text: 'Broad plates the colour of old ivory. The side it keeps turned away from you.', dx: 0.13, dy: 0.15 }, pickVisible(147, { side: -1, near: [0.1, -0.1] }));
    add({ t0: 176, t1: 201, title: 'IT FOLLOWS MOVEMENT', text: 'Move, and it turns to you a moment late. Acknowledged, never obeyed.', anchor: crown, normal: R12.N, follow: true, dx: 0.2, dy: -0.19 });
    add({ t0: 208, t1: 221, title: 'OLDER THAN THE ROOM', text: 'It was here before you arrived. It will be here after you close this page.', dx: 0.14, dy: -0.14 }, pickVisible(214, { side: 1, near: [0.2, -0.05] }));
  return {
    duration: DURATION,
    cam,
    scalarKeys,
    scalarNames: Object.keys(scalarKeys),
    chapters: CHAPTER_DEFS,
    texts: TEXTS,
    cues: CUES.map((c) => (typeof c.s === 'string' ? { ...c, s: c.s === 'macro' ? MACRO : MACRO - 2 } : c)).sort((a, b) => a.t - b.t),
    macro: MACRO,
    callouts: notes,
    keyTimes: K.map((k) => k.t),
  };
}
