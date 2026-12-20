import * as THREE from 'three';

/**
 * STAGE 6 floating notes: a small dot on a particular part of the creature, a fine line, and a few quiet words, as if the
 * serpent's story and traits were being told as the camera passes them. Each note is an anchor in WORLD space (so it sticks to
 * the body as the camera moves), a film-time window, and a label offset. Notes that would sit on the far side of the body,
 * off-screen or behind the camera fade out by themselves instead of pointing at nothing.
 *
 *   data: { t0, t1, title, text, anchor: [x, y, z], normal?: [x, y, z], follow?: boolean (moves with the head), dx, dy (label offset,
 *           fraction of the window width/height) }
 */
const NS = 'http://www.w3.org/2000/svg';

export function createCallouts() {
  const root = document.createElement('div');
  root.id = 'callouts';
  const css = document.createElement('style');
  css.textContent = `
    #callouts { position: fixed; inset: 0; pointer-events: none; z-index: 9; font-family: "Segoe UI Light", "Helvetica Neue", "Avenir Next", Inter, system-ui, sans-serif; font-weight: 300; color: #e6efe2; }
    #callouts svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    #callouts .note { position: absolute; left: 0; top: 0; opacity: 0; will-change: transform, opacity; max-width: min(250px, 58vw); }
    #callouts .note .ttl { font-size: 10.5px; letter-spacing: .42em; text-transform: uppercase; color: #f1f8ee; text-shadow: 0 0 10px #000, 0 0 2px #000; padding-bottom: 6px; }
    #callouts .note .txt { font-size: 12.5px; line-height: 1.55; letter-spacing: .02em; color: rgba(232,242,228,.84); text-shadow: 0 0 12px #000, 0 0 3px #000, 0 0 1px #000; }
    #callouts .note::before { content: ""; position: absolute; inset: -22px -34px; z-index: -1; background: radial-gradient(closest-side, rgba(0,0,0,.55), rgba(0,0,0,.28) 60%, rgba(0,0,0,0)); }
    #callouts .note.l { text-align: right; }
    #callouts .ln { fill: none; stroke: rgba(226,238,222,.75); stroke-width: 1; vector-effect: non-scaling-stroke; }
    #callouts .dot { fill: #f4faf1; }
    #callouts .halo { fill: none; stroke: rgba(226,238,222,.6); stroke-width: 1; vector-effect: non-scaling-stroke; }
    @media (max-width: 720px) { #callouts .note .txt { font-size: 11.5px; } }
  `;
  document.head.appendChild(css);
  const svg = document.createElementNS(NS, 'svg');
  root.appendChild(svg);
  document.body.appendChild(root);

  let items = [];
  let resolver = null;
  const v = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const smooth = (x) => x * x * (3 - 2 * x);

  const make = (c) => {
    const g = document.createElementNS(NS, 'g');
    g.style.opacity = '0';
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('class', 'ln');
    path.setAttribute('pathLength', '1');
    const halo = document.createElementNS(NS, 'circle');
    halo.setAttribute('class', 'halo');
    halo.setAttribute('r', '8');
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('class', 'dot');
    dot.setAttribute('r', '2.6');
    g.append(path, halo, dot);
    svg.appendChild(g);
    const note = document.createElement('div');
    note.className = 'note';
    note.innerHTML = `<div class="ttl"></div><div class="txt"></div>`;
    note.querySelector('.ttl').textContent = c.title;
    note.querySelector('.txt').textContent = c.text;
    root.appendChild(note);
    return { c, g, path, halo, dot, note, vis: 0 };
  };

  return {
    /** hidden while the epilogue plays: the film is not updating, so the last note would stay frozen over the cave */
    setHidden(h) {
      root.style.display = h ? 'none' : '';
    },
    /** (actId, anchorName, cameraPosition) -> { p: Vector3, n: Vector3 } | null: for notes that sit on a moving body */
    setResolver(fn) {
      resolver = fn;
    },
    set(list) {
      for (const it of items) {
        it.g.remove();
        it.note.remove();
      }
      items = list.map(make);
    },
    /** called every frame by the director after the camera is placed. headDelta = how far the head has moved from its rest pose */
    update(t, camera, headDelta, dt = 1 / 60) {
      const W = window.innerWidth;
      const H = window.innerHeight;
      for (const it of items) {
        const c = it.c;
        let a = Math.min((t - c.t0) / 1.6, (c.t1 - t) / 1.6, 1);
        a = Math.max(0, a);
        let want = 0;
        let sx = 0;
        let sy = 0;
        if (a > 0.001) {
          let live = true;
          let facing = 1;
          if (c.act) {
            const r = resolver ? resolver(c.act, c.name, camera.position) : null;
            if (r) {
              v.copy(r.p);
              nrm.copy(r.n);
            } else live = false;
          } else v.set(c.anchor[0], c.anchor[1], c.anchor[2]);
          if (!c.act && c.follow && headDelta) v.add(headDelta);
          toCam.copy(camera.position).sub(v);
          const dist = toCam.length();
          toCam.multiplyScalar(1 / Math.max(dist, 1e-6));
          if (c.act) facing = live ? nrm.dot(toCam) : 0;
          else if (c.normal) {
            nrm.set(c.normal[0], c.normal[1], c.normal[2]);
            facing = nrm.dot(toCam);
          }
          v.project(camera);
          const inside = live && v.z > -1 && v.z < 1 && Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.86;
          if (inside && facing > 0.12) want = 1;
          sx = (v.x * 0.5 + 0.5) * W;
          sy = (-v.y * 0.5 + 0.5) * H;
        }
        // ease the visibility so a note never pops: it fades with the window and when its anchor turns away
        it.vis += (want - it.vis) * (1 - Math.exp(-dt * 6));
        const o = smooth(a) * it.vis;
        if (o < 0.004) {
          if (it.g.style.opacity !== '0') {
            it.g.style.opacity = '0';
            it.note.style.opacity = '0';
          }
          continue;
        }
        // label placement: a diagonal stroke out of the dot, then a short horizontal run under the title
        const right = (c.dx ?? 0.14) >= 0;
        let lx = sx + (c.dx ?? 0.14) * W;
        let ly = sy + (c.dy ?? -0.12) * H;
        lx = Math.min(W * 0.94 - (right ? 0 : 0), Math.max(W * 0.06, lx));
        ly = Math.min(H * 0.84, Math.max(H * 0.1, ly));
        const run = 26 * (right ? 1 : -1);
        const ex = lx - run; // elbow
        const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ly.toFixed(1)} L ${lx.toFixed(1)} ${ly.toFixed(1)}`;
        it.path.setAttribute('d', d);
        it.path.style.strokeDasharray = '1';
        it.path.style.strokeDashoffset = String((1 - Math.min(1, smooth(Math.min(1, o * 1.25)))).toFixed(3));
        it.dot.setAttribute('cx', sx.toFixed(1));
        it.dot.setAttribute('cy', sy.toFixed(1));
        it.halo.setAttribute('cx', sx.toFixed(1));
        it.halo.setAttribute('cy', sy.toFixed(1));
        const pulse = (t * 0.9) % 1;
        it.halo.setAttribute('r', (4 + pulse * 9).toFixed(1));
        it.halo.style.opacity = (1 - pulse).toFixed(2);
        it.g.style.opacity = o.toFixed(3);
        it.note.classList.toggle('l', !right);
        it.note.style.opacity = o.toFixed(3);
        const bw = it.note.offsetWidth;
        const bh = it.note.offsetHeight;
        const tx = right ? lx + 8 : lx - 8 - bw;
        it.note.style.transform = `translate(${tx.toFixed(1)}px, ${(ly - 9).toFixed(1)}px)`;
        void bh;
      }
    },
    root,
  };
}
