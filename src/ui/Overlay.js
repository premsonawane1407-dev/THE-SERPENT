/**
 * Dev-only inspection HUD (toggle with H). Hidden by default: the experience itself has no interface.
 */
export function createOverlay(spine, serpent) {
  const el = document.createElement('pre');
  el.id = 'hud';
  Object.assign(el.style, {
    position: 'fixed',
    left: '14px',
    bottom: '12px',
    margin: '0',
    font: '11px/1.5 ui-monospace, Consolas, monospace',
    color: 'rgba(170, 200, 170, 0.75)',
    pointerEvents: 'none',
    whiteSpace: 'pre',
    display: 'none',
    textShadow: '0 0 4px #000',
  });
  document.body.appendChild(el);
  const m = spine.meta;
  const g = serpent.geometry.userData;
  const header =
    `THE SERPENT - Stage 6 (the film)   [dev HUD, H to hide]\n` +
    `body: ONE continuous strand - ${m.count} rings, length ${m.length.toFixed(1)} body diameters, seed ${m.seed}\n` +
    `mesh: ${g.verts.toLocaleString()} verts, ${g.tris.toLocaleString()} tris (GPU-extruded from the baked spine)\n` +
    `Gate 2: procedural head/neck/tail.  skin: Gate 3 procedural scales.  camera: the director (Stage 6); keys 1-9,0 take the free camera, P gives it back\n` +
    `keys: 1 hero(plate)  8 full pile  2 left  3 right  4 top  5 low  6 back  7 head  9 head side  0 tail   D strand colours   L rig follows camera on/off   F tongue flick (shift: double)   B blink   H HUD\n`;
  let visible = false;
  let frames = 0;
  let acc = 0;
  let fps = 0;
  return {
    toggle() {
      visible = !visible;
      el.style.display = visible ? 'block' : 'none';
    },
    get visible() {
      return visible;
    },
    update(dt, renderer, extra = '') {
      frames++;
      acc += dt;
      if (acc >= 0.5) {
        fps = frames / acc;
        frames = 0;
        acc = 0;
        if (visible) {
          const i = renderer.info;
          el.textContent = header + `fps ${fps.toFixed(0)}   draw calls ${i.render.calls}   triangles ${i.render.triangles.toLocaleString()}${extra}`;
        }
      }
    },
  };
}
