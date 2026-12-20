import * as THREE from 'three';
import gsap from 'gsap';
import { catmull, pchipPrepare, pchip } from './Spline.js';
import { buildStory } from './Story.js';

/**
 * STAGE 6: the director. One playhead `t` (seconds of film time) drives EVERYTHING as a pure function of t:
 *
 *   camera position + look-at   non-uniform Catmull-Rom through the keyframes (velocity is continuous: no jerks)
 *   lens                        monotone cubic, so the focal length changes as slowly and smoothly as the dolly
 *   depth of field              focus distance follows the subject, aperture is keyed
 *   lighting                    pool of light (key / rim / fill / spread) and where it is aimed
 *   text                        the six lines, faded in and out
 *   creature cues               head attention to the lens, blinks, tongue flicks, a ripple
 *   acts                        which creatures are on screen (weights), and the frame the camera follows (World.frame)
 *
 * Because the pose is a function of t alone, the visitor can move the playhead in either direction (scroll, arrow keys,
 * chapter marks) and the camera simply flies along its path: there are no cuts. The playhead itself is eased: its speed
 * ramps up from rest at the start, never changes abruptly, and comes to rest at the end.
 *
 * Camera shake and random rotation are deliberately absent. The only extra motion is a slow breathing-scale sway
 * (a few thousandths of the distance) and a cursor parallax, both damped.
 */
const AUTO_SPEED = 1; // film seconds per real second

export function createDirector({ camera, post, lights, serpent, spine, ui, callouts, heroView, world, reducedMotion = false, epilogue = null }) {
  let aspect = camera.aspect;
  let tl = buildStory({ spine, aspect, heroView, world });
  const state = {
    t: 0,
    v: 0, // current playhead speed
    boost: 0, // extra speed from scrolling
    playing: true,
    active: true, // false while the dev free-camera has the lens
    seeking: false,
    jumpFade: 1, // 1 normally; dips to 0 for a moment while a click on the rail cuts to another stage
    ended: false,
    pointer: new THREE.Vector2(),
    parallax: new THREE.Vector2(),
    attention: 0,
  };
  const pose = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), fov: 24, ap: 0, fk: 1, dist: 10, light: { key: 1, rim: 1, fill: 1, spread: 1 }, aim: new THREE.Vector3(), aimW: 0, fade: 1, chapter: 0, w: {}, F: new THREE.Vector3(), morph: 0, dom: 'pile' };

  const tmp = new Array(6);
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _hd = new THREE.Vector3(); // how far the head has moved from its rest pose this frame

  const rebuild = () => {
    aspect = camera.aspect;
    tl = buildStory({ spine, aspect, heroView, world });
    callouts?.set(tl.callouts);
    tl.scalars = {};
    for (const name of tl.scalarNames) {
      tl.scalars[name] = { keys: tl.scalarKeys[name], m: pchipPrepare(tl.scalarKeys[name]) };
    }
  };
  rebuild();
  const onResize = () => rebuild();
  window.addEventListener('resize', onResize);

  const sc = (name, t) => pchip(tl.scalars[name].keys, tl.scalars[name].m, t);

  /** the whole pose at film time t (pure) */
  function sample(t, out = pose) {
    catmull(tl.cam, t, tmp);
    // which acts are on screen, and the point the camera follows: keys are offsets from it
    let dom = 'pile';
    let dw = -1;
    for (const A of tl.acts) {
      const w = Math.min(1, Math.max(0, sc('w_' + A.id, t)));
      out.w[A.id] = w;
      if (w > dw) {
        dw = w;
        dom = A.id;
      }
    }
    out.dom = dom;
    world.frame(t, out.w, out.F);
    out.pos.set(tmp[0], tmp[1], tmp[2]).add(out.F);
    out.tgt.set(tmp[3], tmp[4], tmp[5]).add(out.F);
    out.morph = sc('morph', t);
    out.fov = sc('fov', t);
    out.ap = Math.max(0, sc('ap', t));
    out.fk = sc('fk', t);
    out.light.key = Math.max(0, sc('key', t));
    out.light.rim = Math.max(0, sc('rim', t));
    out.light.fill = Math.max(0, sc('fill', t));
    out.light.spread = sc('spread', t);
    out.fade = Math.min(1, Math.max(0, sc('fade', t)));
    out.aimW = Math.min(1, Math.max(0, sc('aimW', t)));
    out.aim.set(sc('ax', t), sc('ay', t), sc('az', t)).add(out.F);
    out.attn = Math.min(1, Math.max(0, sc('attn', t)));
    out.tf = Math.min(1, Math.max(0, sc('tf', t)));
    return out;
  }

  const chapterAt = (t) => {
    let i = 0;
    for (let k = 0; k < tl.chapters.length; k++) if (t >= tl.chapters[k].t) i = k;
    return i;
  };

  // ---- creature cues --------------------------------------------------------------------------------------------
  const headFrame = (() => {
    // the head's frame at the ring nearest s = 1 (snout at s = 0): C, forward F (towards the snout, = -T), N dorsal, B lateral
    const M = spine.count;
    const d = spine.data;
    let best = 0;
    let bd = 1e9;
    for (let i = 0; i < M; i++) {
      const e = Math.abs(d[(M + i) * 4 + 3] - 1.0);
      if (e < bd) {
        bd = e;
        best = i;
      }
    }
    const at = (r) => new THREE.Vector3(d[(r * M + best) * 4], d[(r * M + best) * 4 + 1], d[(r * M + best) * 4 + 2]);
    const C = at(0);
    const T = at(1);
    const N = at(2);
    return { C, F: T.clone().multiplyScalar(-1), N, B: new THREE.Vector3().crossVectors(T, N) };
  })();

  const fireCue = (cue) => {
    const act = world.byId[cue.act ?? 'pile'];
    const a = act?.snake ? act.snake.anim : serpent.anim;
    if (!a) return;
    switch (cue.do) {
      case 'ripple':
        a.ripple?.(cue.s, cue.amp, cue.speed);
        break;
      case 'blink':
        a.blink();
        break;
      case 'flick':
        a.flick(!!cue.double);
        break;
      default:
    }
  };

  // ---- text -----------------------------------------------------------------------------------------------------
  const textAlpha = (t, tx) => {
    const fi = tx.in ?? 2.4;
    const fo = tx.out ?? 2.4;
    return Math.min(1, Math.max(0, Math.min((t - tx.t0) / fi, (tx.t1 - t) / fo)));
  };
  const smooth = (x) => x * x * (3 - 2 * x);

  // ---- applying the pose ------------------------------------------------------------------------------------------
  let swayT = 0;
  function apply(dt) {
    sample(state.t);
    // head shots follow the head: when it turns, the look-at (and a little of the camera) moves with it, so the turn reads as the
    // HEAD turning, not as the head sliding out of the frame
    const an = serpent.anim;
    const hdOk = !!an.pivot;
    if (hdOk) _hd.copy(headFrame.C).sub(an.pivot).applyAxisAngle(an.pitchAx, an.state.pitch).applyAxisAngle(an.yawAx, an.state.yaw).add(an.pivot).sub(headFrame.C);
    if (pose.tf > 0.001 && hdOk) {
      const k = pose.tf * (pose.w.pile ?? 0);
      pose.tgt.addScaledVector(_hd, k * 0.9);
      pose.pos.addScaledVector(_hd, k * 0.5);
    }
    swayT += dt;
    const reduce = reducedMotion ? 0 : 1;
    // damped cursor parallax: the camera slides a little in its own right/up plane, the look-at stays
    state.parallax.x += (state.pointer.x - state.parallax.x) * (1 - Math.exp(-dt * 1.6));
    state.parallax.y += (state.pointer.y - state.parallax.y) * (1 - Math.exp(-dt * 1.6));
    _fwd.copy(pose.tgt).sub(pose.pos);
    const dist = _fwd.length();
    pose.dist = dist;
    _fwd.multiplyScalar(1 / dist);
    _right.crossVectors(_fwd, THREE.Object3D.DEFAULT_UP).normalize();
    _up.crossVectors(_right, _fwd);
    const par = 0.03 * dist * reduce;
    const sway = 0.006 * dist * reduce;
    camera.position
      .copy(pose.pos)
      .addScaledVector(_right, state.parallax.x * par + Math.sin(swayT * 0.31) * sway)
      .addScaledVector(_up, state.parallax.y * par * 0.7 + Math.sin(swayT * 0.23 + 1.3) * sway * 0.7);
    camera.lookAt(pose.tgt);
    if (Math.abs(camera.fov - pose.fov) > 1e-4) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    serpent.uniforms.uMorph.value.x = pose.morph;
    world.update(state.t, dt, pose.w, camera, dist * pose.fk, pose.ap);
    callouts?.update(state.t, camera, hdOk ? _hd : null, dt);
    post.setFocus(dist * pose.fk, pose.ap);
    post.setFade(pose.fade * state.jumpFade);
    lights.drive(pose.light);
    lights.aimAt(pose.aim, pose.aimW);

    // head attention: the head and eyes of the creature on screen turn to the lens (see Animation.attend). In the finale the coil's head follows the
    // cursor instead: the point under the cursor at the head's own depth, so the delayed turn is towards what the visitor is pointing at.
    const dom = pose.dom;
    const connect = tl.connect && dom === 'pile' && state.t >= tl.connect[0] && state.t < tl.connect[1] ? smooth(Math.min(1, (state.t - tl.connect[0]) / 6)) * smooth(Math.min(1, (tl.connect[1] - state.t) / 4)) : 0;
    const atMul = reducedMotion ? 0.5 : 1;
    for (const act of world.acts) {
      if (act.id === 'pile') continue;
      const sn = act.snake;
      if (!sn || !sn.anim.attend) continue;
      if (act.id === dom && act.visible) {
        const f = sn.frame(0.75);
        _a.copy(camera.position).sub(f.C).normalize();
        sn.anim.attend(_a.dot(f.B), _a.dot(f.N), pose.attn * atMul);
      } else sn.anim.attend(0, 0, 0);
    }
    if (serpent.anim.attend) {
      if (connect > 0.001) {
        camera.updateMatrixWorld();
        _a.set(state.pointer.x, state.pointer.y, 0.5).unproject(camera).sub(camera.position).normalize();
        _b.copy(headFrame.C).sub(camera.position);
        _a.multiplyScalar(_b.length()).add(camera.position).sub(headFrame.C).normalize();
        serpent.anim.attend(_a.dot(headFrame.B), _a.dot(headFrame.N), connect * atMul);
      } else {
        _a.copy(camera.position).sub(headFrame.C).normalize();
        serpent.anim.attend(_a.dot(headFrame.B), _a.dot(headFrame.N), dom === 'pile' ? pose.attn * atMul : 0);
      }
    }

    // chapter + text
    const ch = chapterAt(state.t);
    if (ch !== pose.chapter) {
      pose.chapter = ch;
      ui?.setChapter(ch);
    }
    let best = null;
    let ba = 0;
    for (const tx of tl.texts) {
      const a = textAlpha(state.t, tx);
      if (a > ba) {
        ba = a;
        best = tx;
      }
    }
    ui?.setText(best?.text ?? '', smooth(ba), best?.pos);
    ui?.setProgress(state.t / tl.duration);
  }

  // ---- the playhead -------------------------------------------------------------------------------------------------
  let cueIdx = 0;
  const resetCues = (t) => {
    cueIdx = 0;
    while (cueIdx < tl.cues.length && tl.cues[cueIdx].t <= t) cueIdx++;
  };
  resetCues(0);

  function advance(t0, t1) {
    if (Math.abs(t1 - t0) > 1.5) {
      resetCues(t1);
      return;
    }
    if (t1 < t0) {
      resetCues(t1);
      return;
    }
    while (cueIdx < tl.cues.length && tl.cues[cueIdx].t <= t1) {
      fireCue(tl.cues[cueIdx]);
      cueIdx++;
    }
  }

  const endEase = (t) => Math.min(1, Math.max(0, (tl.duration - t) / 10)); // slow to rest over the last 10 s

  function update(dt) {
    dt = Math.min(dt, 0.25); // the film keeps (nearly) real time even on a slow frame; the creature clamps its own dt tighter
    if (!state.active) return;
    if (!state.seeking) {
      const want = (state.playing && !state.ended ? AUTO_SPEED * (0.15 + 0.85 * smooth(endEase(state.t))) : 0) + state.boost;
      state.v += (want - state.v) * (1 - Math.exp(-dt * 1.8));
      state.boost *= Math.exp(-dt * 1.2);
      if (Math.abs(state.boost) < 0.005) state.boost = 0;
      const t0 = state.t;
      state.t = Math.min(tl.duration, Math.max(0, state.t + state.v * dt));
      advance(t0, state.t);
      if (state.t >= tl.duration - 0.001 && !state.ended) {
        state.ended = true;
        state.v = 0;
        // the closing line has faded and the film is black: the hidden epilogue takes over (it shows "begin again" when it is over)
        if (epilogue) epilogue.begin();
        else ui?.setEnded(true);
      } else if (state.t < tl.duration - 0.5 && state.ended) {
        state.ended = false;
        epilogue?.stop();
        ui?.setEnded(false);
      }
    }
    if (epilogue?.active) return; // the epilogue has its own scene and camera: nothing of the film needs to be drawn or updated
    apply(dt);
  }

  // ---- control --------------------------------------------------------------------------------------------------
  let seekTween = null;
  function seek(t, { instant = false } = {}) {
    t = Math.min(tl.duration, Math.max(0, t));
    seekTween?.kill();
    state.boost = 0;
    state.ended = false;
    epilogue?.stop();
    ui?.setEnded(false);
    if (instant) {
      state.t = t;
      state.v = 0;
      state.seeking = false;
      resetCues(t);
      return;
    }
    const dist = Math.abs(t - state.t);
    state.seeking = true;
    const o = { t: state.t };
    const t0 = state.t;
    seekTween = gsap.to(o, {
      t,
      duration: Math.min(8, Math.max(2.4, dist / 14)),
      ease: 'power3.inOut',
      onUpdate: () => {
        state.t = o.t;
      },
      onComplete: () => {
        state.seeking = false;
        state.v = 0;
        resetCues(t);
      },
    });
    resetCues(Math.max(t0, t)); // a flight does not replay the cues it passes over
  }
  const seekChapter = (i) => seek(tl.chapters[Math.min(tl.chapters.length - 1, Math.max(0, i))].t + 0.01);
  /**
   * A click on a chapter mark: a direct jump. The picture dips to black (0.3 s), the playhead is placed on the first frame of the chapter
   * while it is dark, and the stage fades up (0.9 s). Nothing in between is drawn, so there is no 8-second flight through the other acts;
   * the keyboard's arrow keys still glide, as before. A second click while one is running takes over from wherever the fade is.
   */
  let jumpTween = null;
  function jumpChapter(i) {
    const t = tl.chapters[Math.min(tl.chapters.length - 1, Math.max(0, i))].t + 0.01;
    jumpTween?.kill();
    seekTween?.kill();
    state.seeking = false;
    state.boost = 0;
    const f = { v: state.jumpFade };
    const set = () => (state.jumpFade = f.v);
    jumpTween = gsap
      .timeline()
      .to(f, { v: 0, duration: 0.3 * Math.max(0.15, f.v), ease: 'power2.in', onUpdate: set })
      .add(() => {
        f.v = 0;
        set();
        seek(t, { instant: true }); // a pause set with Space is kept: the stage simply appears, held
      })
      .to(f, { v: 1, duration: 0.9, ease: 'power2.out', onUpdate: set, onComplete: () => (jumpTween = null) });
  }
  const nextChapter = () => seekChapter(chapterAt(state.t) + 1);
  const prevChapter = () => {
    const c = chapterAt(state.t);
    // first jump to the start of the current chapter, then to the one before
    seekChapter(state.t - tl.chapters[c].t > 4 ? c : c - 1);
  };
  const restart = () => {
    seek(0);
  };

  // wheel / touch: extra speed, either direction, that decays by itself
  const addBoost = (x) => {
    if (!state.active) return;
    if (state.seeking) return;
    state.boost = Math.min(6, Math.max(-4, state.boost + x));
  };
  const onWheel = (e) => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    addBoost(Math.min(300, Math.max(-300, dy)) * 0.03); // one notch of a wheel (100) = +3 speed, worth about 2.5 s of film
  };
  window.addEventListener('wheel', onWheel, { passive: false });
  let touchY = null;
  window.addEventListener('touchstart', (e) => (touchY = e.touches[0].clientY), { passive: true });
  window.addEventListener(
    'touchmove',
    (e) => {
      if (touchY == null) return;
      const y = e.touches[0].clientY;
      addBoost((touchY - y) * 0.05);
      touchY = y;
      state.pointer.set((e.touches[0].clientX / innerWidth) * 2 - 1, -((y / innerHeight) * 2 - 1));
    },
    { passive: true },
  );
  window.addEventListener('touchend', () => (touchY = null), { passive: true });
  window.addEventListener('pointermove', (e) => {
    state.pointer.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
  });

  return {
    state,
    pose,
    get duration() {
      return tl.duration;
    },
    get chapters() {
      return tl.chapters;
    },
    sample,
    update,
    seek,
    seekChapter,
    jumpChapter,
    nextChapter,
    prevChapter,
    restart,
    chapterAt,
    togglePlay() {
      state.playing = !state.playing;
      return state.playing;
    },
    setActive(a) {
      state.active = a;
      seekTween?.kill();
      state.seeking = false;
    },
    get timeline() {
      return tl;
    },
    rebuild,
    dispose() {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('wheel', onWheel);
    },
  };
}
