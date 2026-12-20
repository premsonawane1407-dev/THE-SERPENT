import { createRenderer } from './core/Renderer.js';
import { createScene } from './core/Scene.js';
import { createCamera } from './core/Camera.js';
import { loadSpine } from './serpent/Spine.js';
import { createOverlay } from './ui/Overlay.js';
import { PLATE } from './serpent/plate.js';
import { heroView } from './serpent/hero.js';
import { createPost } from './core/Post.js';
import { createDirector } from './experience/Director.js';
import { CHAPTER_DEFS, DURATION } from './experience/Story.js';
import { createFilm } from './ui/Film.js';
import { createCallouts } from './ui/Callouts.js';
import { createWorld } from './world/World.js';
import { Watcher } from './world/acts/Watcher.js';
import { Crossing } from './world/acts/Crossing.js';
import { Rising } from './world/acts/Rising.js';
import { Deep } from './world/acts/Deep.js';
import { Ring } from './world/acts/Ring.js';
import { createEpilogue } from './epilogue/Epilogue.js';

// the free camera and the inspection keys exist for development only (npm run dev, or add ?dev to the address)
const DEV = import.meta.env.DEV || new URLSearchParams(location.search).has('dev');

async function boot() {
  const canvas = document.getElementById('stage');
  const { renderer } = createRenderer(canvas);
  const spine = await loadSpine('models/');
  const { scene, serpent, lights } = createScene(spine);
  const cam = createCamera(canvas, spine);
  const hud = createOverlay(spine, serpent);
  const post = createPost(renderer);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let director;
  const film = createFilm({
    chapters: CHAPTER_DEFS.map((c) => ({ name: c.name, t: c.t })),
    duration: DURATION,
    onSeekChapter: (i) => director.jumpChapter(i),
    onRestart: () => director.restart(),
  });
  const callouts = createCallouts();
  const world = createWorld({ scene, lights, post, serpent, spine, camera: cam.camera, factories: [(c) => new Watcher(c), (c) => new Crossing(c), (c) => new Rising(c), (c) => new Deep(c), (c) => new Ring(c)] });
  callouts.setResolver((act, name, camPos) => world.anchor(act, name, camPos));
  // the hidden epilogue (THE EYE IN THE ABYSS): a separate scene that takes the screen after the film's last line has faded
  const epilogue = createEpilogue({ renderer, post, reducedMotion: reduced, onDone: () => film.setEnded(true), onActive: (a) => { film.setQuiet(a); callouts.setHidden(a); } });
  director = createDirector({ camera: cam.camera, post, lights, serpent, spine, ui: film, callouts, heroView, world, reducedMotion: reduced, epilogue });

  const keys = { Digit1: 'hero', Digit2: 'left34', Digit3: 'right34', Digit4: 'top', Digit5: 'low', Digit6: 'back', Digit7: 'head', Digit8: 'full', Digit9: 'headside', Digit0: 'tail' };
  // lighting mood per camera preset: the pool of light opens up for wide views and close-ups (see Lighting.js setMood)
  const MOODS = { hero: { spread: 1 }, full: { spread: 1.7 }, left34: { spread: 1.3 }, right34: { spread: 1.3 }, top: { spread: 1.4 }, low: { spread: 1.3 }, back: { spread: 1.4 }, head: { spread: 1.8 }, headside: { spread: 1.8 }, tail: { spread: 1.8 } };
  const mood = (n) => lights.setMood({ key: 1, rim: 1, fill: 1, ...(MOODS[n] || { spread: 1.3 }) });
  let debug = false;
  // free camera (dev): hands the lens to the orbit controls; P gives it back to the film at the same film time
  const freeCam = () => {
    director.setActive(false);
    serpent.anim.attend(0, 0, 0);
    lights.aimAt(null, 0);
    post.setFocus(10, 0);
    post.setFade(1);
  };
  window.addEventListener('keydown', (e) => {
    // the film
    if (e.code === 'Space') { e.preventDefault(); director.togglePlay(); return; }
    if (e.code === 'ArrowRight' || e.code === 'PageDown') { director.nextChapter(); return; }
    if (e.code === 'ArrowLeft' || e.code === 'PageUp') { director.prevChapter(); return; }
    if (e.code === 'Home' || e.code === 'KeyR' || (e.code === 'Enter' && director.state.ended)) { director.restart(); return; }
    if (!DEV) return;
    if (e.code === 'KeyP') { director.setActive(true); return; }
    if (keys[e.code]) { freeCam(); cam.goTo(keys[e.code]); mood(keys[e.code]); }
    else if (e.code === 'KeyD') serpent.setDebug((debug = !debug));
    else if (e.code === 'KeyH') hud.toggle();
    else if (e.code === 'KeyL') lights.toggleLinked();
    else if (e.code === 'KeyF') serpent.anim.flick(e.shiftKey);
    else if (e.code === 'KeyB') serpent.anim.blink();
  });

  // DEV ONLY (stripped from production builds): O toggles the reference photograph over the render, [ ] change its opacity.
  // The photo is served from /references by the dev server only; it is never copied into public/ or dist.
  if (import.meta.env.DEV) {
    const img = document.createElement('img');
    img.src = '/references/ref-01-primary-coil-pile.webp';
    img.style.cssText = 'position:fixed;pointer-events:none;opacity:.5;display:none;z-index:5;max-width:none';
    const placeImg = () => {
      // the hero shows the plate CROP (src/serpent/plate.js) covering the window: place the full photo so the crop fills it
      const { x0, x1, y0, y1 } = PLATE.crop;
      const k = Math.max(innerWidth / (x1 - x0), innerHeight / (y1 - y0));
      const w = 2000 * k;
      const h = 1585 * k;
      img.style.width = w + 'px';
      img.style.height = h + 'px';
      img.style.left = (innerWidth - (x1 - x0) * k) / 2 - x0 * k + 'px';
      img.style.top = (innerHeight - (y1 - y0) * k) / 2 - y0 * k + 'px';
    };
    placeImg();
    window.addEventListener('resize', placeImg);
    document.body.appendChild(img);
    let op = 0.5;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyO') img.style.display = img.style.display === 'none' ? 'block' : 'none';
      else if (e.code === 'BracketRight') img.style.opacity = String((op = Math.min(1, op + 0.1)));
      else if (e.code === 'BracketLeft') img.style.opacity = String((op = Math.max(0, op - 0.1)));
    });
    window.__refImg = img;
    // strand plot: the baked centreline (rainbow by arclength, width = projected body width) over the photo, so each
    // authored formation can be compared with the plate. __plot(false) removes it.
    window.__plot = (on = true, photoOpacity = 0.8, foot = false) => {
      document.getElementById('plot')?.remove();
      if (!on) return 'removed';
      const W = innerWidth;
      const H = innerHeight;
      const cv = document.createElement('canvas');
      cv.id = 'plot';
      cv.width = W;
      cv.height = H;
      cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:6;background:#000';
      document.body.appendChild(cv);
      const g = cv.getContext('2d');
      g.globalAlpha = photoOpacity;
      // object-fit: contain
      g.drawImage(img, parseFloat(img.style.left), parseFloat(img.style.top), parseFloat(img.style.width), parseFloat(img.style.height));
      g.globalAlpha = 1;
      const cam2 = cam.camera;
      cam2.updateMatrixWorld();
      const d = spine.data;
      const n = spine.count;
      const v = new (cam2.position.constructor)();
      const proj = (i) => {
        v.set(d[4 * i], d[4 * i + 1], d[4 * i + 2]).project(cam2);
        return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H, v.z];
      };
      const scale = H / (2 * Math.tan((cam2.fov * Math.PI) / 360) * cam2.position.distanceTo(cam.controls.target));
      g.lineCap = 'round';
      g.lineJoin = 'round';
      // footprint (back to front would be nicer, but plain alpha shows overlaps as darker)
      for (let i = 1; foot && i < n; i += 2) {
        const a = proj(i - 1);
        const b = proj(i);
        const r = d[4 * i + 3] * 2 * scale * (cam2.position.z / Math.max(0.5, cam2.position.z - d[4 * i + 2]));
        g.strokeStyle = `hsla(${(i / n) * 300},90%,55%,0.16)`;
        g.lineWidth = r;
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }
      for (let i = 1; i < n; i++) {
        const a = proj(i - 1);
        const b = proj(i);
        g.strokeStyle = `hsl(${(i / n) * 300},95%,${50 + 25 * Math.max(-1, Math.min(1, d[4 * i + 2] / 1.5))}%)`;
        g.lineWidth = 3.2;
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }
      return 'plotted ' + n + ' rings';
    };
    // tone / colour statistics of the render vs the photograph over the same inner region (identical code for both)
    window.__stats = () => {
      const gl = renderer.getContext();
      renderer.render(scene, cam.camera);
      const W = gl.drawingBufferWidth;
      const H = gl.drawingBufferHeight;
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ref = document.createElement('canvas');
      ref.width = W;
      ref.height = H;
      const rc = ref.getContext('2d', { willReadFrequently: true });
      rc.drawImage(img, parseFloat(img.style.left) * (W / innerWidth), parseFloat(img.style.top) * (H / innerHeight), parseFloat(img.style.width) * (W / innerWidth), parseFloat(img.style.height) * (H / innerHeight));
      const rp = rc.getImageData(0, 0, W, H).data;
      const x0 = Math.floor(W * 0.07);
      const x1 = Math.floor(W * 0.93);
      const y0 = Math.floor(H * 0.07);
      const y1 = Math.floor(H * 0.93);
      const measure = (get) => {
        const bins = new Array(10).fill(0);
        let n = 0;
        let dark6 = 0;
        let dark12 = 0;
        let lit = 0;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cream = 0;
        let teal = 0;
        let h3060 = 0;
        let h6090 = 0;
        for (let y = y0; y < y1; y += 2)
          for (let x = x0; x < x1; x += 2) {
            const [r, g, b] = get(x, y);
            const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            n++;
            bins[Math.min(9, Math.floor(L * 10))]++;
            if (L < 0.06) dark6++;
            if (L < 0.12) dark12++;
            if (L >= 0.12) {
              lit++;
              sr += r;
              sg += g;
              sb += b;
              const mx = Math.max(r, g, b);
              const mn = Math.min(r, g, b);
              const d = mx - mn;
              let h = 0;
              if (d > 1e-6) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
              h *= 60;
              if (h >= 30 && h < 60) h3060++;
              if (h >= 60 && h < 90) h6090++;
              if (L > 0.55 && d / mx < 0.45) cream++;
              if (h > 150 && h < 210 && d / mx > 0.3 && L > 0.18) teal++;
            }
          }
        const f = (v) => +(v / n).toFixed(3);
        return {
          dark6: f(dark6),
          dark12: f(dark12),
          lit: f(lit),
          meanLitRGB: [Math.round(sr / lit), Math.round(sg / lit), Math.round(sb / lit)],
          bins: bins.map(f),
          hue30_60: +(h3060 / lit).toFixed(2),
          hue60_90: +(h6090 / lit).toFixed(2),
          cream: f(cream),
          teal: f(teal),
        };
      };
      return {
        render: measure((x, y) => {
          const k = ((H - 1 - y) * W + x) * 4;
          return [px[k], px[k + 1], px[k + 2]];
        }),
        photo: measure((x, y) => {
          const k = (y * W + x) * 4;
          return [rp[k], rp[k + 1], rp[k + 2]];
        }),
      };
    };
    // silhouette comparison against the photograph as an ASCII map (X both lit, . both dark, r render only, p photo only)
    window.__compare = (cols = 80, thr = 30) => {
      const gl = renderer.getContext();
      renderer.render(scene, cam.camera);
      const W = gl.drawingBufferWidth;
      const H = gl.drawingBufferHeight;
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ref = document.createElement('canvas');
      ref.width = W;
      ref.height = H;
      const rc = ref.getContext('2d', { willReadFrequently: true });
      rc.drawImage(img, parseFloat(img.style.left) * (W / innerWidth), parseFloat(img.style.top) * (H / innerHeight), parseFloat(img.style.width) * (W / innerWidth), parseFloat(img.style.height) * (H / innerHeight));
      const rp = rc.getImageData(0, 0, W, H).data;
      const rows = Math.round((cols * H) / W / 1.0);
      const cw = W / cols;
      const ch = H / rows;
      let out = '';
      let litR = 0;
      let litP = 0;
      let both = 0;
      for (let j = 0; j < rows; j++) {
        let line = '';
        for (let i = 0; i < cols; i++) {
          let a = 0;
          let b = 0;
          let n = 0;
          for (let y = Math.floor(j * ch); y < Math.floor((j + 1) * ch); y += 3)
            for (let x = Math.floor(i * cw); x < Math.floor((i + 1) * cw); x += 3) {
              const k = ((H - 1 - y) * W + x) * 4; // readPixels is bottom-up
              const L = 0.3 * px[k] + 0.59 * px[k + 1] + 0.11 * px[k + 2];
              const k2 = (y * W + x) * 4;
              const L2 = 0.3 * rp[k2] + 0.59 * rp[k2 + 1] + 0.11 * rp[k2 + 2];
              n++;
              if (L > thr) a++;
              if (L2 > thr) b++;
            }
          const r = a / n > 0.5;
          const p = b / n > 0.5;
          litR += r;
          litP += p;
          both += r && p;
          line += r && p ? 'X' : r ? 'r' : p ? 'p' : '.';
        }
        out += line + '\n';
      }
      const total = cols * rows;
      return `render lit ${((litR / total) * 100).toFixed(1)}%  photo lit ${((litP / total) * 100).toFixed(1)}%  overlap(IoU) ${((both / (litR + litP - both)) * 100).toFixed(1)}%\n${out}`;
    };
  }

  // handy for automated inspection / screenshots
  if (DEV) import('./experience/devtools.js').then((m) => m.installDevTools({ renderer, scene, post, director, cam, lights, serpent, spine, world }));
  if (DEV) window.__serpent = { renderer, scene, serpent, cam, spine, lights, post, director, film, world, epilogue, setView: (n) => { freeCam(); cam.jump(n); mood(n); } };
  // dev: __epi(u) draws a still of the epilogue at sequence time u (seconds); __epiRun() jumps the film to its end to play it for real
  if (DEV) {
    window.__epi = (u, opts = {}) => {
      window.__hold = true;
      if (opts.size) renderer.setSize(opts.size[0], opts.size[1], false);
      const r = epilogue.preview(u, opts.cam || null);
      return JSON.stringify(r);
    };
    window.__epiRun = () => { window.__hold = false; director.seek(director.duration - 1, { instant: true }); director.state.t = director.duration; };
  }

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = (now - last) / 1000;
    last = now;
    if (window.__hold) return; // dev: a still shot is being inspected
    if (!director.state.active) serpent.update(dt); // under the film, the world updates the coil itself
    director.update(dt);
    if (epilogue.active) {
      epilogue.update(dt);
      epilogue.render();
      return;
    }
    if (director.state.active) cam.controls.enabled = false;
    else cam.controls.update();
    lights.update(cam.camera, dt);
    post.render(scene, cam.camera);
    hud.update(dt, renderer, `\nfilm t ${director.state.t.toFixed(1)} / ${director.duration}   chapter ${director.chapterAt(director.state.t) + 1}   speed ${director.state.v.toFixed(2)}${director.state.active ? '' : '   (free camera, P = back to the film)'}`);
  });
  document.body.dataset.ready = '1';
}

boot().catch((err) => {
  console.error('THE SERPENT failed to start:', err);
  document.body.dataset.error = String(err?.message ?? err);
});
