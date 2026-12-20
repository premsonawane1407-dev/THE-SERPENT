// Runs the bake for several seeds into a scratch folder, scores each on the composition metrics, ranks them.
//   node tools/search-seeds.mjs --seeds=1,2,3,4 --out=<scratch dir> [--L=100]
// Then promote the winner:  npm run bake -- --seed=<n> [same overrides]
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? a.split('=').slice(1).join('=') : d;
};
const seeds = arg('seeds', '1,2,3,4').split(',').map(Number);
const out = path.resolve(arg('out', path.join(root, 'tools', 'out', 'seeds')));
const passthrough = process.argv.slice(2).filter((a) => !a.startsWith('--seeds=') && !a.startsWith('--out='));

const rows = [];
for (const seed of seeds) {
  const dir = path.join(out, `seed-${seed}`);
  fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const b = spawnSync('node', [path.join(root, 'tools/bake-spine.mjs'), `--seed=${seed}`, `--out=${dir}`, ...passthrough], { encoding: 'utf8' });
  if (b.status !== 0) {
    console.log(`seed ${seed}: bake failed\n${b.stderr}`);
    continue;
  }
  const v = spawnSync('node', [path.join(root, 'tools/validate-spine.mjs'), `--dir=${dir}`, '--json'], { encoding: 'utf8' });
  const j = JSON.parse(v.stdout);
  const get = (n) => j.results.find((r) => r.name.startsWith(n));
  const void_ = parseFloat(get('hero view: enclosed void').detail);
  const eyelets = parseInt(get('hero view: >= 3 eyelet').detail);
  const alt = parseInt(get('over/under weave: alternation').detail);
  const tail = parseInt(get('tail tip').detail.replace(/[^0-9]/g, ''));
  const headOk = get('head rests').ok;
  // score: hard failures are disqualifying; then reward R1-like density, eyelets, weave, hidden tail, head contact
  let score = j.hardFail ? -100 : 0;
  score += 10 - Math.min(10, Math.abs(void_ - 7) * 1.2); // target ~7% enclosed void
  score += Math.min(eyelets, 6) * 1.5;
  score += 8 - Math.min(8, Math.abs(alt - 60) * 0.25);
  score += tail < 25 ? 3 : 0;
  score += headOk ? 4 : 0;
  rows.push({ seed, score: +score.toFixed(1), void: void_, eyelets, alt, tailVis: tail, head: headOk, hard: j.hardFail, s: ((Date.now() - t0) / 1000).toFixed(0) + 's' });
  console.log(rows[rows.length - 1]);
}
rows.sort((a, b) => b.score - a.score);
console.log('\nRANKING');
for (const r of rows) console.log(`  seed ${r.seed}  score ${r.score}  void ${r.void}%  eyelets ${r.eyelets}  alt ${r.alt}%  tail-visible ${r.tailVis}%  head ${r.head}  hardFail ${r.hard}`);
