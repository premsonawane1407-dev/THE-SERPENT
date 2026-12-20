import * as THREE from 'three';
import { createCaveUniforms, buildCave, buildFigures, buildAtmosphere, NT } from './Cave.js';
import { buildEye, ES } from './Eye.js';
import { createAbyssAudio, T_LID, T_BANG } from '../audio/AbyssAudio.js';

/**
 * THE EYE IN THE ABYSS. A hidden continuation of the film: when "UNTIL WE MEET AGAIN." has gone and the playhead has reached the end, the
 * screen holds in black for two seconds, then a cavern fades up around a stone bridge over nothing. Seven people with torches cross it.
 * Something that is far larger than the bridge opens an eye behind them.
 *
 * It is a separate scene with its own camera and a clock `u` (seconds since the cave began). EVERYTHING that moves is a pure function of u
 * (the walkers, the flames, the lids, the pupil, the gaze, the camera), so a still can be rendered at any u, and the picture can follow the
 * audio clock without ever drifting from it: while the sound is running, u is read from the audio context; otherwise it is frame time.
 *
 *   0 - 3     black, then the first sounds of the cave
 *   3 - 31    the walkers come into the light, one by one, from the left; the cavern is given back to the eye slowly
 *   31 - 46   the tension: grit falls, a flame stutters, the bridge creaks, the torches dim as if something were drinking the light, then a hush
 *   47.0      the lid twitches. 47.5 it opens. 47.82 the pupil: the impact, the growl, the shake. The walkers stop.
 *   48 - 77   the eye turns, narrows, finds them; it watches. Fade to black.
 */
export const HOLD = 2.0; // seconds of black between the film and the cave
export const END = 77.0;

const S = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const FINAL_X = [11.0, 7.5, 3.7, 0.4, -3.3, -6.8, -10.4]; // where each walker stands when the eye opens
const WALK_V = [0.3, 0.9, 0.1, 0.6, 0.8, 0.2, 0.5].map((h) => 0.8 * (0.93 + 0.14 * h)); // m/s: slow, and not the same
const STOP_AT = [48.25, 48.5, 48.35, 48.9, 48.55, 49.0, 48.7]; // when each notices that something has happened
const X0 = FINAL_X.map((x, i) => x - WALK_V[i] * STOP_AT[i]);
const walkX = (i, u) => X0[i] + WALK_V[i] * Math.min(u, STOP_AT[i]);

// flames that stutter as if something drew on them: [torch, from, to]
const STUTTER = [[2, 33.0, 33.8], [4, 38.2, 38.95], [2, 42.6, 43.3], [5, 42.7, 43.45]];

/** how open the upper lid is: a twitch, a pause, then the real opening with a little overshoot, then small movements of its own */
function lidOpen(u) {
  const tw = clamp((u - T_LID) / 0.26, 0, 1);
  const twitch = 0.09 * Math.pow(Math.sin(Math.PI * tw), 1.5);
  const x = clamp((u - 47.5) / 1.2, 0, 1);
  const main = 1 - Math.pow(1 - x, 3);
  const over = 0.06 * Math.sin(Math.PI * clamp((u - 48.0) / 1.6, 0, 1));
  let o = twitch + main + over;
  o *= 1 + 0.012 * Math.sin(u * 0.9) * S(50, 52, u) + 0.008 * Math.sin(u * 2.3 + 1.0) * S(50, 52, u);
  o -= 0.09 * S(54.8, 56.2, u); // it narrows its eyes when it finds them
  o *= 1 - 0.5 * (S(60.9, 61.25, u) - S(61.25, 62.1, u)); // one slow half-blink
  return o;
}

export function createEpilogue({ renderer, post, reducedMotion = false, onDone = () => {}, onActive = () => {} }) {
  const audio = createAbyssAudio();
  let built = null;
  let state = 'idle'; // idle | hold | play | done
  let u = -HOLD;
  let muted = false;
  let override = null; // dev only: a camera for close-up stills

  // ---- the sound button: the only interface the sequence has. A click or a key press anywhere also unlocks the audio.
  const css = document.createElement('style');
  css.textContent = `
    #ep-sound { position: fixed; right: 3vw; bottom: 3.2vh; z-index: 12; font: 300 10px "Segoe UI Light", "Helvetica Neue", system-ui, sans-serif; letter-spacing: .4em; text-indent: .4em;
      color: rgba(226,206,180,.5); background: none; border: 0; padding: 10px 6px; cursor: pointer; opacity: 0; pointer-events: none; transition: opacity 2.5s ease, color .3s; text-shadow: 0 0 8px #000; }
    #ep-sound.on { opacity: 1; pointer-events: auto; }
    #ep-sound:hover { color: rgba(255,232,200,.95); }`;
  document.head.appendChild(css);
  const btn = document.createElement('button');
  btn.id = 'ep-sound';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Toggle sound');
  document.body.appendChild(btn);
  const paintBtn = () => (btn.textContent = audio.running && !muted ? 'SOUND  ON' : 'SOUND  OFF');
  btn.addEventListener('click', () => {
    if (!audio.running) {
      muted = false;
      audio.setMuted(false);
      audio.unlock();
    } else {
      muted = !muted;
      audio.setMuted(muted);
    }
    paintBtn();
  });
  const gesture = () => {
    audio.unlock();
    setTimeout(paintBtn, 80);
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, gesture, { passive: true });
  audio.onUnlock(paintBtn);
  paintBtn();

  // ---- the scene (built on first use, inside the black hold)
  function build() {
    const U = createCaveUniforms();
    const scene = new THREE.Scene();
    const cave = buildCave(U);
    const figs = buildFigures(U);
    const atm = buildAtmosphere(U);
    const eye = buildEye(U);
    eye.group.position.set(0, 4, -96); // the front of the eyeball is closer to the lens than its centre, so it is seated low: the bridge crosses the lower iris
    eye.group.updateMatrixWorld(true);
    scene.add(cave.group, figs.group, atm.group, eye.group);
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 600);
    const tmp = new THREE.Vector3();
    const flames = Array.from({ length: NT }, () => new THREE.Vector3());
    const intensity = new Array(NT).fill(1);
    const lean = new Array(NT).fill(0);
    const frontLocal = new THREE.Vector3(0, 0, 34);
    // what the cornea sees: the cave, from the eye's own position, looking back at the bridge. Re-drawn each frame once the eye can be seen.
    const rt = new THREE.WebGLRenderTarget(384, 384, { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.generateMipmaps = false;
    const reflCam = new THREE.PerspectiveCamera(110, 1, 1, 600);
    eye.group.getWorldPosition(reflCam.position);
    reflCam.lookAt(0, 2, 0);
    reflCam.updateMatrixWorld(true);
    eye.E.uRefl.value = rt.texture;
    eye.E.uReflVP.value.multiplyMatrices(reflCam.projectionMatrix, reflCam.matrixWorldInverse);
    eye.E.uReflO.value.copy(reflCam.position);
    return { U, scene, cave, figs, atm, eye, camera, tmp, flames, intensity, lean, frontLocal, rt, reflCam, px: 600, reflPx: 384 / (2 * Math.tan((55 * Math.PI) / 180)) };
  }

  function reflect() {
    const b = built;
    const prev = renderer.getRenderTarget();
    b.eye.group.visible = false; // the cornea does not see the eye
    b.atm.setPx(b.reflPx);
    // a mirror shows what it shows brightly enough to be seen: lift the cave a little in the reflection only
    const amb = b.U.uAmb.value;
    const avg = b.U.uTorchAvg.value;
    b.U.uAmb.value = amb * 2.2;
    b.U.uTorchAvg.value = avg * 1.8;
    renderer.setRenderTarget(b.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(b.scene, b.reflCam);
    renderer.setRenderTarget(prev);
    b.U.uAmb.value = amb;
    b.U.uTorchAvg.value = avg;
    b.atm.setPx(b.px);
    b.eye.group.visible = true;
  }

  // gaze: aim the eye (in its own frame) at a world point; the angles are what the shader wants
  const aimTmp = new THREE.Vector3();
  const sizeV = new THREE.Vector2();
  function aim(x, y, z, out) {
    aimTmp.set(x, y, z);
    built.eye.group.worldToLocal(aimTmp);
    out[0] = Math.atan2(aimTmp.x, aimTmp.z);
    out[1] = Math.atan2(aimTmp.y, Math.hypot(aimTmp.x, aimTmp.z));
    return out;
  }
  const gA = [0.34, 0.07];
  const gA2 = [0.27, 0.05];
  const gB = [0, 0];
  const gLead = [0, 0];
  const gTail = [0, 0];

  /** the whole picture, as a function of u */
  function pose(uu) {
    const b = built;
    const { U, figs, atm, eye, camera, flames, intensity, lean } = b;
    const aspect = Math.max(0.2, window.innerWidth / Math.max(1, window.innerHeight));
    const k = reducedMotion ? 0.2 : 1;

    // --- walkers and torches
    const stopped = (i) => S(STOP_AT[i] - 0.1, STOP_AT[i] + 0.55, uu);
    for (let i = 0; i < NT; i++) {
      const x = walkX(i, uu);
      figs.pose(i, uu, x, 1 - stopped(i), 1);
      U.uBody.value[i].set(x, figs.figs[i].z);
      figs.flameWorld(i, flames[i]);
    }
    // the flames: a live flicker from incommensurate sines, a dimming as if something were drinking the light, and the stutters
    const drink = 1 - 0.4 * S(39.5, 44.6, uu) + 0.14 * S(47.9, 49.2, uu);
    for (let i = 0; i < NT; i++) {
      let f = 0.84 + 0.07 * Math.sin(uu * 7.3 + i * 1.7) + 0.05 * Math.sin(uu * 13.1 + i * 4.1) + 0.05 * Math.sin(uu * 2.3 + i) + 0.04 * Math.sin(uu * 23.0 + i * 2.2);
      let ln = 0.12 * Math.sin(uu * 1.3 + i * 2.0) + 0.06 * Math.sin(uu * 3.1 + i);
      for (const [ti, a, c] of STUTTER) {
        if (ti === i && uu > a && uu < c) {
          const gate = hash(Math.floor(uu * 16) + i * 7.7);
          f *= gate > 0.5 ? 1 : 0.12 + 0.3 * gate;
          ln += (gate - 0.5) * 1.4;
        }
      }
      const lit = S(0, 1.5, uu) * (0.35 + 0.65 * S(0.5, 3, uu));
      intensity[i] = f * drink * lit;
      lean[i] = ln;
      U.uTorchPos.value[i].copy(flames[i]).y += 0.3;
      U.uTorchI.value[i] = intensity[i] * 1.35;
    }
    // the torches as one soft light for the air between them and the walls
    U.uTorchCen.value.set(0, 0, 0);
    let sumI = 0;
    for (let i = 0; i < NT; i++) {
      U.uTorchCen.value.addScaledVector(flames[i], 1 / NT);
      sumI += intensity[i] / NT;
    }
    U.uTorchAvg.value = sumI * S(0, 2, uu);
    // --- the eye
    const open = lidOpen(uu);
    const openL = 0.85 * lidOpen(uu - 0.11);
    const pupil = mix(0.85, 0.52, S(48.4, 51.0, uu)) * (1 - 0.7 * S(55.2, 56.6, uu)) + 0.02 * Math.sin(uu * 2.1) * S(50, 52, uu);
    // gaze: it is looking at nothing in particular; it drifts; it glances; it finds the first of them, and then scans the group, slowly
    aim(-6.5, 2.5, 0, gB);
    aim(walkX(0, 99), 2.6, 0, gLead);
    aim(walkX(6, 99), 2.6, 0, gTail);
    const s1 = S(52.3, 52.75, uu);
    const s2 = S(55.0, 55.4, uu);
    const s3 = S(59.0, 71.0, uu);
    const drift = S(47.5, 51.5, uu);
    let yaw = mix(gA[0], gA2[0], drift);
    let pitch = mix(gA[1], gA2[1], drift);
    yaw += (gB[0] - gA2[0]) * s1 + (gLead[0] - gB[0]) * s2 + (gTail[0] - gLead[0]) * s3;
    pitch += (gB[1] - gA2[1]) * s1 + (gLead[1] - gB[1]) * s2 + (gTail[1] - gLead[1]) * s3;
    const settle = S(47.6, 50, uu);
    yaw += 0.004 * Math.sin(uu * 3.1) * settle;
    pitch += 0.003 * Math.sin(uu * 2.6 + 1.0) * settle;
    const twitchEnv = Math.pow(Math.sin(Math.PI * clamp((uu - T_LID) / 0.26, 0, 1)), 1.5);
    const glow = (0.35 * twitchEnv + 6.5 * S(47.55, 48.3, uu)) * (1 - 0.66 * S(48.4, 53.0, uu)) + 0.35 * S(53, 56, uu) * (1 + 0.1 * Math.sin(uu * 0.9));
    const iris = (0.1 + 0.3 * S(47.5, 48.5, uu) + 0.14 * S(47.9, 48.3, uu) * (1 - S(48.6, 51, uu))) * (1 + 0.04 * Math.sin(uu * 1.4));
    eye.set({ openU: open, openL, pupil, pupilH: 0.7 + 0.06 * pupil, yaw, pitch, iris, breath: Math.sin(uu * 0.97) * (0.3 + 0.7 * S(47.8, 50, uu)) });
    U.uEyeGlow.value = glow * (1 + 0.04 * Math.sin(uu * 3.7));
    U.uEyePos.value.copy(b.frontLocal).applyMatrix4(eye.group.matrixWorld);
    U.uAmb.value = S(1.5, 22, uu) + 0.8 * S(22, 44, uu);
    U.uTime.value = uu + 100;

    // --- the camera: frontal, wide, nearly still; one small breath of drift, one impact
    const tau = uu - T_BANG;
    const sh = tau > 0 ? Math.exp(-tau * 5.5) : 0;
    const punch = tau > 0 ? Math.exp(-tau * 2.4) * (1 - Math.exp(-tau * 28)) : 0;
    // landscape: 38 degrees vertical. A tall window keeps at least 38 degrees across, which holds all seven torches and the whole iris; the cave and the rim of the head crop.
    const hfov = (38 * Math.PI) / 180;
    const vfov = Math.max(38, ((2 * Math.atan(Math.tan(hfov / 2) / aspect)) * 180) / Math.PI);
    camera.aspect = aspect;
    camera.fov = vfov + 1.2 * punch * k;
    camera.updateProjectionMatrix();
    // the lens sits at the level of the bridge (its top is a hairline, the walkers stand on it) and looks up at the eye
    const z = 40 - 3.4 * S(0, 47.8, uu) - 3.2 * S(52, 76, uu) - 0.5 * punch * k;
    camera.position.set(0.2 * Math.sin(uu * 0.11) * k, 0.9 + 0.04 * Math.sin(uu * 0.17) * k + 0.07 * sh * Math.sin(tau * 37) * k, z);
    camera.lookAt(0.25 * Math.sin(uu * 0.07) * k, 14.2 - 0.6 * S(52, 76, uu), -96);
    camera.rotateX(0.0045 * sh * Math.sin(tau * 41) * k);
    camera.rotateY(0.0032 * sh * Math.sin(tau * 33 + 1) * k);
    camera.rotateZ(0.002 * sh * Math.sin(tau * 27) * k);
    if (override) {
      camera.fov = override.fov ?? camera.fov;
      camera.updateProjectionMatrix();
      camera.position.set(...override.pos);
      camera.lookAt(...override.tgt);
    }
    camera.updateMatrixWorld(true);
    renderer.getDrawingBufferSize(sizeV);
    const pxPerM = sizeV.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
    atm.update(uu, flames, intensity, lean, pxPerM);
    b.px = pxPerM;

    // --- the frame
    const fade = S(0.2, 4.0, uu) * (1 - S(71.5, 76.5, uu));
    post.setFade(fade);
    post.setFocus(10, 0);
    post.setAtmosphere([0, 0, 0], 0, 0.55);
    return fade;
  }

  const api = {
    get active() {
      return state !== 'idle';
    },
    get state() {
      return state;
    },
    get u() {
      return u;
    },
    audio,
    /** the film has ended: two seconds of black, then the cave */
    begin() {
      if (state !== 'idle') return;
      if (!built) built = build();
      state = 'hold';
      u = -HOLD;
      onActive(true);
      btn.classList.add('on');
      paintBtn();
    },
    /** the visitor left (restart, scrubbed back into the film) */
    stop() {
      if (state === 'idle') return;
      state = 'idle';
      audio.stop(0.5);
      btn.classList.remove('on');
      onActive(false);
    },
    update(dt) {
      if (state === 'idle') return;
      dt = Math.min(dt, 0.05);
      if (state === 'hold') {
        u += dt;
        if (u >= 0) {
          state = 'play';
          u = 0;
        }
      } else if (state === 'play') {
        if (audio.running) {
          if (!audio.synced) audio.begin(u);
          u = audio.uNow();
        } else {
          audio.desync();
          u += dt;
        }
        audio.update(u);
        if (u >= END) {
          state = 'done';
          audio.stop(1.0);
          onDone();
        }
      }
      pose(state === 'done' ? END : Math.min(u, END));
      if (state === 'hold') post.setFade(0);
      if (state === 'done') post.setFade(0);
    },
    render() {
      if (state === 'idle') return;
      if (u > 46.8) reflect();
      post.render(built.scene, built.camera);
    },
    /** development: draw the sequence at time uu (a still), whatever state it is in; `cam` = {pos, tgt, fov} replaces the camera (close-ups) */
    preview(uu, cam = null) {
      if (!built) built = build();
      override = cam;
      pose(uu);
      if (uu > 46.8) reflect();
      post.render(built.scene, built.camera);
      return { u: uu, torches: built.U.uTorchPos.value.map((v) => v.x.toFixed(1)).join(' '), glow: built.U.uEyeGlow.value.toFixed(2) };
    },
    get built() {
      return built;
    },
  };
  return api;
}

export { ES };
