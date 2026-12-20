// Offline coverage / gap map of a baked spine as seen by the plate camera (no WebGL needed).
//   node tools/gapmap.mjs [--dir=public/models] [--aspect=1.295] [--deep=-0.8] [--cols=120] [--map]
// Reports the fraction of the screen covered by body, and the largest gaps (centre in PLATE pixels, so they can be
// aimed at directly in tools/layouts/photo.js). "front" coverage ignores rings deeper than --deep (they sit in shadow
// and read as black), "any" counts every ring (what is geometrically visible through gaps).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLATE, cropAspect, plateView } from '../src/serpent/plate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => {
  const a = process.argv.find((x) => x.startsWith('--' + k + '='));
  return a ? a.split('=').slice(1).join('=') : d;
};
const dir = path.resolve(root, arg('dir', 'public/models'));
const aspect = +arg('aspect', cropAspect());
const deep = +arg('deep', -0.8);
const cols = +arg('cols', 120);
const rows = Math.round(cols / aspect);
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'serpent-spine.json'), 'utf8'));
const f32 = new Float32Array(fs.readFileSync(path.join(dir, 'serpent-spine.bin')).buffer.slice(0));
const M = meta.count;
const g = (row, i, c) => f32[(row * M + i) * 4 + c];
const { visW, visH, dist } = plateView(aspect);
const tanH = Math.tan((PLATE.fovDeg * Math.PI) / 360);

const any = new Uint8Array(cols * rows);
const front = new Uint8Array(cols * rows);
function disc(grid, gx, gy, r) {
  const r2 = r * r;
  for (let y = Math.max(0, Math.floor(gy - r)); y <= Math.min(rows - 1, Math.ceil(gy + r)); y++)
    for (let x = Math.max(0, Math.floor(gx - r)); x <= Math.min(cols - 1, Math.ceil(gx + r)); x++) if ((x + 0.5 - gx) ** 2 + (y + 0.5 - gy) ** 2 <= r2) grid[y * cols + x] = 1;
}
for (let i = 0; i < M; i++) {
  const x = g(0, i, 0);
  const y = g(0, i, 1);
  const z = g(0, i, 2);
  const r = g(0, i, 3);
  const depth = dist - z;
  const gx = ((x / depth / (tanH * aspect) + 1) / 2) * cols;
  const gy = ((1 - y / depth / tanH) / 2) * rows;
  const rc = (r / depth / tanH) * (rows / 2);
  disc(any, gx, gy, rc);
  if (z >= deep) disc(front, gx, gy, rc);
}

const frac = (grid) => 1 - grid.reduce((a, b) => a + b, 0) / grid.length;
function blobs(grid) {
  const seen = new Uint8Array(grid.length);
  const out = [];
  for (let s = 0; s < grid.length; s++) {
    if (grid[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let n = 0;
    let sx = 0;
    let sy = 0;
    while (stack.length) {
      const p = stack.pop();
      const x = p % cols;
      const y = (p / cols) | 0;
      n++;
      sx += x;
      sy += y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const q = ny * cols + nx;
        if (!grid[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    const cx = (sx / n + 0.5) / cols;
    const cy = (sy / n + 0.5) / rows;
    out.push({
      area: n / grid.length,
      px: Math.round(PLATE.cx + (cx - 0.5) * visW * PLATE.perD),
      py: Math.round(PLATE.cy + (cy - 0.5) * visH * PLATE.perD),
      D2: (n / grid.length) * visW * visH,
    });
  }
  return out.sort((a, b) => b.area - a.area);
}

const report = (name, grid) => {
  const bl = blobs(grid);
  console.log(`${name}: ${(frac(grid) * 100).toFixed(1)}% of the screen is GAP   (${bl.length} gaps)`);
  for (const b of bl.slice(0, 8)) console.log(`   gap ${(b.area * 100).toFixed(2)}% of screen  ${b.D2.toFixed(2)} D^2  centre plate px (${b.px}, ${b.py})`);
};
console.log(`screen aspect ${aspect.toFixed(3)}  visible ${visW.toFixed(2)} x ${visH.toFixed(2)} D  camera dist ${dist.toFixed(2)}  ${M} rings, length ${meta.length.toFixed(1)} D`);
report('ANY body  ', any);
report(`FRONT (z>=${deep})`, front);
if (process.argv.includes('--map')) {
  const step = 2;
  for (let y = 0; y < rows; y += step) {
    let line = '';
    for (let x = 0; x < cols; x += step) {
      let a = 0;
      let f = 0;
      for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) {
        const k = (y + dy) * cols + x + dx;
        if (k < any.length) {
          a += any[k];
          f += front[k];
        }
      }
      line += a < 2 ? '#' : f < 2 ? '+' : ' ';
    }
    console.log(line);
  }
  console.log("'#' = open gap (nothing behind), '+' = only deep rear strand behind, ' ' = covered");
}
