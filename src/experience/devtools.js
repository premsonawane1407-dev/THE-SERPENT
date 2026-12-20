import * as THREE from 'three';

/**
 * DEV ONLY (imported dynamically under import.meta.env.DEV / ?dev, so it is not part of the production bundle).
 *
 *   __sheet([t, t, ...], { cols, w, h, settle })  render the film at those times into one contact sheet shown over the page
 *   __sheet(false)                                remove it
 *   __camcheck(step)                              fly the whole path and report clearance to the body, speed and turn rate per chapter
 *   __film(t)                                     put the playhead at t (instantly), paused
 */
export function installDevTools({ renderer, scene, post, director, cam, lights, serpent, spine, world }) {
  const camera = cam.camera;
  const M = spine.count;
  const d = spine.data;

  const settleLights = () => lights.update(camera, 5);

  // a still of one act: camera given as offsets from the act's frame point; runs the act for `settle` seconds first
  window.__shot = (id, o = {}) => {
    window.__hold = true;
    director.setActive(false);
    document.getElementById('sheet')?.remove();
    const act = world.byId[id];
    const t = o.t ?? 0;
    const F = new THREE.Vector3();
    act.frame(t, F);
    const camera = cam.camera;
    camera.fov = o.fov ?? 30;
    camera.updateProjectionMatrix();
    camera.position.set(...o.pos).add(F);
    camera.lookAt(new THREE.Vector3(...o.tgt).add(F));
    camera.updateMatrixWorld();
    post.setFocus(o.focus ?? 10, o.ap ?? 0);
    post.setFade(1);
    lights.aimAt(null, 0);
    lights.drive({ key: o.key ?? 1, rim: o.rim ?? 1, fill: o.fill ?? 1, spread: o.spread ?? 1.5 });
    const w = { [id]: 1 };
    const n = Math.max(1, Math.round((o.settle ?? 1) * 30));
    for (let i = 0; i < n; i++) {
      world.update(t, 1 / 30, w, camera, o.focus ?? 10, o.ap ?? 0);
      lights.update(camera, 5);
    }
    post.render(scene, camera);
    return 'shot ' + id + ' t=' + t;
  };

  window.__film = (t) => {
    director.setActive(true);
    director.state.playing = false;
    director.state.v = 0;
    director.state.boost = 0;
    director.seek(t, { instant: true });
    director.update(0);
    settleLights();
    return director.state.t;
  };

  window.__sheet = (times, opt = {}) => {
    document.getElementById('sheet')?.remove();
    if (times === false) return 'removed';
    const cols = opt.cols ?? 3;
    const w = opt.w ?? 480;
    const h = opt.h ?? Math.round((w * innerHeight) / innerWidth);
    const rows = Math.ceil(times.length / cols);
    const cv = document.createElement('canvas');
    cv.id = 'sheet';
    cv.width = cols * w;
    cv.height = rows * h;
    cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;z-index:99999;background:#000;pointer-events:none';
    document.body.appendChild(cv);
    const g = cv.getContext('2d');
    g.font = '13px monospace';
    director.setActive(true);
    director.state.playing = false;
    const settle = opt.settle ?? 0; // seconds of creature time to run at each time (the head needs it to turn)
    const out = [];
    times.forEach((t, i) => {
      director.state.v = 0;
      director.state.boost = 0;
      director.seek(t, { instant: true });
      for (let k = 0; k < Math.round(settle * 30); k++) {
        serpent.update(1 / 30);
        director.update(1 / 30);
      }
      director.update(0.0001);
      serpent.update(0.0001);
      settleLights();
      post.render(scene, camera);
      const x = (i % cols) * w;
      const y = Math.floor(i / cols) * h;
      g.drawImage(renderer.domElement, x, y, w, h);
      g.fillStyle = 'rgba(0,0,0,.55)';
      g.fillRect(x, y, 86, 18);
      g.fillStyle = '#9fd';
      g.fillText('t ' + t, x + 5, y + 13);
      out.push(t);
    });
    return `sheet ${cols}x${rows} of ${out.length}`;
  };

  // clearance: how far the camera is from the nearest part of the body surface (negative = inside the body)
  const clearance = (p) => {
    let best = 1e9;
    let bi = 0;
    for (let i = 0; i < M; i++) {
      const dx = d[i * 4] - p.x;
      const dy = d[i * 4 + 1] - p.y;
      const dz = d[i * 4 + 2] - p.z;
      const e = Math.sqrt(dx * dx + dy * dy + dz * dz) - Math.max(d[i * 4 + 3], 0.02);
      if (e < best) {
        best = e;
        bi = i;
      }
    }
    return { c: best, s: d[(M + bi) * 4 + 3] };
  };

  window.__camcheck = (step = 0.25) => {
    const T = director.duration;
    const chapters = director.chapters;
    const stats = chapters.map((c, i) => ({ chapter: c.name, minClear: 1e9, atT: 0, atS: 0, maxSpeed: 0, maxTurn: 0, maxAcc: 0, maxFov: 0, minFov: 1e9 }));
    const pos = new THREE.Vector3();
    const prev = new THREE.Vector3();
    const dirPrev = new THREE.Vector3();
    const dir = new THREE.Vector3();
    let vPrev = null;
    const pose = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), light: {}, aim: new THREE.Vector3() };
    for (let t = 0; t <= T + 1e-6; t += step) {
      director.sample(t, pose);
      pos.copy(pose.pos);
      dir.copy(pose.tgt).sub(pose.pos).normalize();
      const ch = director.chapterAt(t);
      const st = stats[ch];
      const cl = clearance(pos);
      if (cl.c < st.minClear) {
        st.minClear = cl.c;
        st.atT = t;
        st.atS = cl.s;
      }
      st.maxFov = Math.max(st.maxFov, pose.fov);
      st.minFov = Math.min(st.minFov, pose.fov);
      if (t > 0) {
        const v = pos.clone().sub(prev).divideScalar(step);
        st.maxSpeed = Math.max(st.maxSpeed, v.length());
        st.maxTurn = Math.max(st.maxTurn, (Math.acos(Math.min(1, dir.dot(dirPrev))) * 180) / Math.PI / step);
        if (vPrev) st.maxAcc = Math.max(st.maxAcc, v.clone().sub(vPrev).length() / step);
        vPrev = v;
      }
      prev.copy(pos);
      dirPrev.copy(dir);
    }
    return stats.map((s) => ({ ...s, minClear: +s.minClear.toFixed(2), atT: +s.atT.toFixed(1), atS: +s.atS.toFixed(1), maxSpeed: +s.maxSpeed.toFixed(2), maxTurn: +s.maxTurn.toFixed(1), maxAcc: +s.maxAcc.toFixed(2), maxFov: +s.maxFov.toFixed(1), minFov: +s.minFov.toFixed(1) }));
  };
}
