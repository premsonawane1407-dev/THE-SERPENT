// THE SERPENT - offline spine bake.
//   node tools/bake-spine.mjs [--seed=7] [--relax.iters=2600] [--L=80] ...
// guide path (art-directed arc walk)  ->  relaxation (growing tubes)  ->  frames / contacts / AO  ->  public/models/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeGuide } from './lib/guide.js';
import { composeGuide } from './lib/compose.js';
import { relax } from './lib/relax.js';
import { buildSpine } from './lib/spine.js';
import { BODY } from '../src/serpent/profile.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((c) => c / l);
};

export function defaultConfig() {
  const L = 100; // mythic length in body diameters (approved range 70-100; the solver lands at ~96 after relaxation)
  const h = 0.1;
  const facing = norm([-0.93, -0.12, 0.1]); // where the snout points
  return {
    seed: 3, // chosen from a 24-seed search, then judged in the real renderer against reference R1
    out: null,
    L,
    h,
    N: Math.round(L / h) + 1,
    ringSpacing: 0.06,
    // semi-axes of the lumpy envelope (world units; 1 = body diameter)
    A: [4.3, 3.2, 1.2],
    envExp: 4, // superellipsoid exponent: 2 = ball, 4 = rounded-box slab (the packed rectangular heap of reference R1)
    head: {
      tip: [-0.6, 0.35, 1.25],
      facing,
      tangent: facing.map((c) => -c), // path runs from snout towards the tail
      nPin: 22, // 2.2 units of straight, pinned head
    },
    guide: {
      K: 400,
      exclLen: 3.0,
      clear: 0.62,
      densR: 1.6,
      wEnv: 300,
      wClear: 150,
      wDens: 0.03,
      wFace: 6,
      pHelix: 0.55,
      pitch: [1.05, 1.3],
      // volutes: broad flat rolls that tighten (shrinking radius, same axis/handedness) toward a small dark eyelet
      pVolute: 0.75,
      voluteRho: [1.55, 2.1],
      voluteShrink: [0.7, 0.84],
      voluteMin: 0.95,
      pitchVol: [0.55, 0.95],
      wCore: 8,
      wBack: 3,
      zAmp: 0.25,
      zWave: [5, 9],
      wZ: 1.2,
      wTail: 60,
      tailCore: 0.62,
      tailFrac: 0.14,
      pMacro: 0.62,
      pMedium: 0.2,
      pTight: 0.0,
      macro: [1.3, 2.1],
      medium: [0.85, 1.3],
      tight: [0.78, 0.95],
      gentle: [2.5, 5.0],
    },
    relax: {
      iters: 2000,
      growth0: 0.5,
      env0: 1.12,
      growEnd: 0.6,
      settleStart: 0.78,
      pull: 0.01,
      smooth: 0.05,
      passes: 2,
      polish: 80,
      finalSmooth: 8,
      gravity: 0.002, // heap settles toward -z (camera looks down on it)
      floorK: 1.0,
      collisionFactor: 0.92,
      bendK: 1.6,
      bendStiff: 1.0,
      bendSpans: [1, 2, 4, 8],
      collideStiff: 0.9,
      exclK: 1.35,
      lumpAmp: 0.05,
      logEvery: 250,
    },
    spine: {
      denseSub: 8,
      coreBias: 0.6,
      rollSigma: 2.4,
      maxTwist: 0.9,
      maxFlatten: 0.22,
      aoBins: 16,
      aoRays: 16,
      aoDist: 3.0,
    },
  };
}

function applyOverrides(cfg, argv) {
  for (const a of argv) {
    const m = /^--([\w.]+)=(.*)$/.exec(a);
    if (!m) continue;
    const keys = m[1].split('.');
    let o = cfg;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    let v = m[2];
    try {
      v = JSON.parse(v);
    } catch {
      /* keep string */
    }
    o[keys[keys.length - 1]] = v;
  }
  cfg.N = Math.round(cfg.L / cfg.h) + 1;
  cfg.head.tangent = norm(cfg.head.facing).map((c) => -c);
  cfg.head.facing = norm(cfg.head.facing);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = defaultConfig();
  applyOverrides(cfg, process.argv.slice(2));
  // --layout=photo : use the AUTHORED composition tools/layouts/photo.js instead of the random arc-walk guide
  let layout = null;
  if (cfg.layout) {
    layout = await import(pathToFileURL(path.join(root, 'tools', 'layouts', cfg.layout + '.js')).href);
    layout.configure(cfg);
    applyOverrides(cfg, process.argv.slice(2).filter((a) => !a.startsWith('--layout='))); // CLI wins over the layout
    cfg.N = Math.round(cfg.L / cfg.h) + 1;
  }
  const t0 = Date.now();
  console.log(`BAKE ${layout ? 'layout=' + cfg.layout : 'seed=' + cfg.seed} L=${cfg.L} N=${cfg.N} h=${cfg.h}`);
  console.log('1/3 guide path');
  const guide = layout ? composeGuide(cfg, layout) : makeGuide(cfg);
  console.log(`2/3 relaxation (${cfg.relax.iters} iterations)`);
  const relaxed = relax(guide.positions, cfg);
  console.log('3/3 spine (frames, contacts, AO)');
  const spine = buildSpine(relaxed.positions, cfg);

  const outDir = cfg.out ? path.resolve(cfg.out) : path.join(root, 'public', 'models');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'serpent-spine.bin'), Buffer.from(spine.data.buffer));
  fs.writeFileSync(path.join(outDir, 'serpent-ao.bin'), Buffer.from(spine.ao.buffer));
  const meta = {
    version: 1,
    seed: cfg.seed,
    count: spine.count,
    rows: 6,
    aoBins: spine.aoBins,
    length: spine.length,
    bounds: spine.bounds,
    head: { tip: cfg.head.tip, facing: cfg.head.facing },
    bake: { guideArcs: guide.arcs, residualOverlap: +relaxed.residualOverlap.toFixed(4), seconds: +((Date.now() - t0) / 1000).toFixed(1) },
    stats: spine.stats,
  };
  fs.writeFileSync(path.join(outDir, 'serpent-spine.json'), JSON.stringify(meta, null, 2));
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${path.relative(root, outDir)}`);
}
