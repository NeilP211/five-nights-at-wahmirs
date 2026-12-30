// tools/assets/optimize-models.mjs - pack each raw Poly Haven model (see
// fetch-polyhaven.mjs) into one web-ready .glb with the gltf-transform CLI:
// WebP textures, simplified meshes, meshopt compression, node names kept.
// Glass and other costly materials are flattened first (fixMaterials in glb.mjs)
// and every source node keeps its pivot (keepPivots).
//
//   node tools/assets/optimize-models.mjs --raw <rawDir> --out <outDir> \
//        [--list tools/assets/furniture-library.json] [--only slug,slug] \
//        [--tmp <dir>] [--report <file.json>]
//
// The list is an array of { slug, tier } where tier sets the budget:
//   hero      1024 px textures, at most 35k triangles
//   ordinary   512 px textures, at most 12k triangles
//   small      512 px textures, at most 3k triangles
// An entry may override with "tris" or "texture", remove variant nodes with
// "drop": [node names], and set base colors with "colors": { material: [r, g, b, a] }.
// Output is <outDir>/<slug in lower case>.glb (lower case so a case-sensitive
// web host never 404s).
//
// The CLI is run through npx; set GLTF_TRANSFORM to an installed
// gltf-transform binary to skip the npx start-up on every step.
// The game loads the result with GLTFLoader + MeshoptDecoder (three/addons).

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { countTriangles, dropNodes, fixMaterials, keepPivots, readGlb, writeGlb } from './glb.mjs';

const TIERS = {
  hero: { texture: 1024, tris: 35000 },
  ordinary: { texture: 512, tris: 12000 },
  small: { texture: 512, tris: 3000 },
};
// Simplification error limits (fraction of the mesh radius) tried in order
// until the triangle budget is met. The last one is the most damage we accept.
const ERRORS = [0.001, 0.0025, 0.005, 0.01, 0.02, 0.04];

const args = process.argv.slice(2);
const opt = { list: fileURLToPath(new URL('./furniture-library.json', import.meta.url)) };
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
if (!opt.raw || !opt.out) {
  console.error('usage: optimize-models.mjs --raw <rawDir> --out <outDir> [--list json] [--only a,b] [--tmp dir] [--report file]');
  process.exit(2);
}

function gt(...cliArgs) {
  const bin = process.env.GLTF_TRANSFORM;
  const [cmd, pre] = bin ? [bin, []] : ['npx', ['--yes', '@gltf-transform/cli']];
  execFileSync(cmd, [...pre, ...cliArgs], { stdio: ['ignore', 'ignore', 'pipe'] });
}

const only = opt.only ? new Set(opt.only.split(',')) : null;
const list = JSON.parse(readFileSync(opt.list, 'utf8')).filter((e) => !only || only.has(e.slug));
mkdirSync(opt.out, { recursive: true });
const tmp = mkdtempSync(join(opt.tmp || tmpdir(), 'optimize-'));
const report = [];
let failed = 0;

for (const entry of list) {
  const { slug } = entry;
  const tier = TIERS[entry.tier || 'ordinary'];
  const texture = entry.texture || tier.texture;
  const budget = entry.tris || tier.tris;
  const step = (name) => join(tmp, name + '.glb');
  try {
    gt('copy', join(opt.raw, slug, slug + '_1k.gltf'), step('packed'));
    const packed = readGlb(step('packed'));
    if (entry.drop) dropNodes(packed.json, entry.drop);
    const sourceTris = countTriangles(packed.json);
    const materialNotes = fixMaterials(packed.json, entry.colors);
    writeGlb(step('fixed'), packed.json, packed.bin);
    // prune drops the textures only the removed extensions used
    gt('prune', step('fixed'), step('pruned'), '--keep-leaves', 'true');
    gt('resize', step('pruned'), step('resized'), '--width', String(texture), '--height', String(texture));
    gt('webp', step('resized'), step('webp'), '--quality', '80');
    gt('dedup', step('webp'), step('dedup'));
    gt('weld', step('dedup'), step('welded'));

    let current = step('welded');
    let error = 0;
    if (sourceTris > budget) {
      // Aim a little under the budget: the ratio is in vertices, not triangles.
      // Seams and loose shells can stop the simplifier short of the ratio, so
      // if the largest error is still over budget, ask for less.
      const ratio = (budget / sourceTris) * 0.95;
      const tries = [...ERRORS.map((e) => [ratio, e]), ...[0.6, 0.35, 0].map((k) => [ratio * k, ERRORS.at(-1)])];
      for (const [r, e] of tries) {
        error = e;
        gt('simplify', step('welded'), step('simple'), '--ratio', r.toFixed(4), '--error', String(e));
        if (countTriangles(readGlb(step('simple')).json) <= budget) break;
      }
      current = step('simple');
    }

    const { json, bin } = readGlb(current);
    writeGlb(step('pivots'), keepPivots(json), bin);
    const file = slug.toLowerCase() + '.glb';
    gt('meshopt', step('pivots'), join(opt.out, file), '--level', 'high');

    const done = readGlb(join(opt.out, file)).json;
    const row = {
      slug, file, tier: entry.tier || 'ordinary', texturePx: texture,
      sourceTriangles: sourceTris, triangles: countTriangles(done), budget,
      simplifyError: error, bytes: statSync(join(opt.out, file)).size,
      textures: (done.images || []).length, materials: (done.materials || []).length,
      extensions: done.extensionsUsed || [], materialNotes,
    };
    report.push(row);
    console.log('ok  ', slug.padEnd(30), String(row.sourceTriangles).padStart(7), '->', String(row.triangles).padStart(6),
      'tris', (row.bytes / 1024).toFixed(0).padStart(5), 'KB', row.triangles > budget ? 'OVER BUDGET' : '', error ? 'err ' + error : '');
  } catch (err) {
    failed++;
    console.error('FAIL', slug, String(err.stderr || err.message).trim().split('\n').pop());
  }
}

rmSync(tmp, { recursive: true, force: true });
if (opt.report) writeFileSync(opt.report, JSON.stringify(report, null, 1));
const total = report.reduce((n, r) => n + r.bytes, 0);
console.log(report.length + ' models, ' + (total / 1e6).toFixed(2) + ' MB' + (failed ? ', ' + failed + ' FAILED' : ''));
process.exit(failed ? 1 : 0);
