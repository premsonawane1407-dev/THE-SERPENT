// Software "clay" preview of the baked spine (no WebGL, no dependencies).
// Splats exact ray-traced spheres per ring into a z-buffer, shaded with Lambert + baked AO.
//   node tools/preview-clay.mjs [--out=<dir>] [--rainbow]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? a.split('=').slice(1).join('=') : d;
};
const outDir = arg('out', path.join(root, 'tools', 'out'));
const rainbow = process.argv.includes('--rainbow');
fs.mkdirSync(outDir, { recursive: true });

const dir = path.resolve(arg('dir', path.join(root, 'public/models')));
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'serpent-spine.json'), 'utf8'));
const M = meta.count;
const f32 = new Float32Array(fs.readFileSync(path.join(dir, 'serpent-spine.bin')).buffer.slice(0));
const ao = fs.readFileSync(path.join(dir, 'serpent-ao.bin'));
const B = meta.aoBins;
const px = (row, i, c) => f32[(row * M + i) * 4 + c];

const P = [];
for (let i = 0; i < M; i++) {
  P.push({
    c: [px(0, i, 0), px(0, i, 1), px(0, i, 2)],
    r: px(0, i, 3),
    T: [px(1, i, 0), px(1, i, 1), px(1, i, 2)],
    s: px(1, i, 3),
    N: [px(2, i, 0), px(2, i, 1), px(2, i, 2)],
  });
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

function hsv(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

function render(view, W = 640, H = 512) {
  const f = nrm(sub(view.target, view.eye));
  const r = nrm(cross(f, view.up || [0, 1, 0]));
  const u = cross(r, f);
  const focal = H / 2 / Math.tan((view.fov * Math.PI) / 360);
  const zbuf = new Float32Array(W * H).fill(1e9);
  const hit = new Int32Array(W * H).fill(-1);
  const hn = new Float32Array(W * H * 3);
  for (let i = 0; i < M; i++) {
    const p = P[i];
    if (p.r < 0.004) continue;
    const v = sub(p.c, view.eye);
    const z = dot(v, f);
    if (z < p.r * 0.8) continue;
    const sx = W / 2 + (dot(v, r) / z) * focal;
    const sy = H / 2 - (dot(v, u) / z) * focal;
    const pr = (p.r / z) * focal * 1.1 + 1;
    const x0 = Math.max(0, Math.floor(sx - pr));
    const x1 = Math.min(W - 1, Math.ceil(sx + pr));
    const y0 = Math.max(0, Math.floor(sy - pr));
    const y1 = Math.min(H - 1, Math.ceil(sy + pr));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const d = nrm(add(add(mul(f, focal), mul(r, x + 0.5 - W / 2)), mul(u, -(y + 0.5 - H / 2))));
        const oc = sub(view.eye, p.c);
        const b = dot(oc, d);
        const cc = dot(oc, oc) - p.r * p.r;
        const disc = b * b - cc;
        if (disc <= 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t <= 0 || t >= zbuf[y * W + x]) continue;
        zbuf[y * W + x] = t;
        hit[y * W + x] = i;
        const pt = add(view.eye, mul(d, t));
        const n = nrm(sub(pt, p.c));
        hn[(y * W + x) * 3] = n[0];
        hn[(y * W + x) * 3 + 1] = n[1];
        hn[(y * W + x) * 3 + 2] = n[2];
      }
  }
  const img = Buffer.alloc(W * H * 3);
  const L = nrm(add(add(mul(r, -0.45), mul(u, 0.6)), mul(f, -0.65)));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      const i = hit[y * W + x];
      if (i < 0) continue;
      const p = P[i];
      const n = [hn[o], hn[o + 1], hn[o + 2]];
      // AO from the sample's local frame
      const Bv = cross(p.T, p.N);
      const phi = Math.atan2(dot(n, Bv), dot(n, p.N));
      const fb = ((phi / (Math.PI * 2) + 1) % 1) * B;
      const b0 = Math.floor(fb) % B;
      const b1 = (b0 + 1) % B;
      const w = fb - Math.floor(fb);
      const aoV = ((ao[b0 * M + i] * (1 - w) + ao[b1 * M + i] * w) / 255) ** 1.4;
      const dView = dot(n, mul(f, -1));
      const diff = Math.max(0, dot(n, L));
      const rim = Math.pow(1 - Math.max(0, dView), 3) * 0.35;
      let alb = [0.3, 0.37, 0.11];
      if (rainbow) alb = hsv(p.s / meta.length, 0.8, 0.9);
      const fog = Math.exp(-Math.max(0, zbuf[y * W + x] - 12) / 14);
      const lit = (0.06 + 0.95 * diff) * aoV * fog;
      const col = [alb[0] * lit + 0.05 * rim * aoV, alb[1] * lit + 0.35 * rim * aoV * fog, alb[2] * lit + 0.18 * rim * aoV];
      for (let c = 0; c < 3; c++) img[o + c] = Math.min(255, Math.round(255 * Math.pow(Math.min(1, col[c] * 1.25), 1 / 2.2)));
    }
  return { W, H, img };
}

function crcTable() {
  return zlib.crc32 ? null : null;
}
function png({ W, H, img }) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    img.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const tip = meta.head.tip;
const fac = meta.head.facing;
const views = {
  hero: { eye: [0, 0.4, 15.5], target: [0, 0, 0], fov: 32 },
  left34: { eye: [-10, 3, 12], target: [0, 0, 0], fov: 32 },
  right34: { eye: [10, 3, 12], target: [0, 0, 0], fov: 32 },
  top: { eye: [0.5, 14, 5], target: [0, 0, 0], fov: 32 },
  low: { eye: [3, -9, 12], target: [0, 0, 0], fov: 32 },
  back: { eye: [0, 1, -15.5], target: [0, 0, 0], fov: 32 },
  headclose: {
    eye: add(add(tip, mul(fac, 3.6)), [0, 1.0, 2.2]),
    target: add(tip, mul(fac, -0.8)),
    fov: 38,
  },
};
const sheetNames = ['hero', 'left34', 'right34', 'top', 'low', 'back'];
const W = 640;
const H = 512;
const imgs = sheetNames.map((n) => render(views[n], W, H));
const sheet = { W: W * 3, H: H * 2, img: Buffer.alloc(W * 3 * H * 2 * 3) };
imgs.forEach((im, k) => {
  const ox = (k % 3) * W;
  const oy = Math.floor(k / 3) * H;
  for (let y = 0; y < H; y++) im.img.copy(sheet.img, ((oy + y) * sheet.W + ox) * 3, y * W * 3, (y + 1) * W * 3);
});
const tag = rainbow ? '-rainbow' : '';
fs.writeFileSync(path.join(outDir, `sheet${tag}.png`), png(sheet));
fs.writeFileSync(path.join(outDir, `hero${tag}.png`), png(render(views.hero, 1100, 880)));
fs.writeFileSync(path.join(outDir, `headclose${tag}.png`), png(render(views.headclose, 900, 700)));
console.log(`clay previews written to ${outDir}`);
