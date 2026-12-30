// tools/assets/finishes.mjs - stage Poly Haven surface sets (fetched with
// fetch-polyhaven.mjs --kind texture) in the layout of the repo's textures/
// folder: <out>/<slug>/<slug>_diff_1k.jpg, _nor_gl_1k.jpg and _arm_1k.jpg.
// Each JPEG is re-encoded at quality 80 (progressive, optimized) and the
// smaller of the original and the re-encode is kept. Normal maps keep full
// chroma so the blue channel does not smear.
//
//   node tools/assets/finishes.mjs --raw <rawDir> --out <outDir> [--report file.json] slug [slug ...]
//
// Needs djpeg and cjpeg (libjpeg-turbo) on the PATH.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = {};
const slugs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
  else slugs.push(args[i]);
}
if (!opt.raw || !opt.out || !slugs.length) {
  console.error('usage: finishes.mjs --raw <rawDir> --out <outDir> [--report file.json] slug [slug ...]');
  process.exit(2);
}

const report = [];
for (const slug of slugs) {
  mkdirSync(join(opt.out, slug), { recursive: true });
  for (const map of ['diff', 'nor_gl', 'arm']) {
    const name = `${slug}_${map}_1k.jpg`;
    const raw = readFileSync(join(opt.raw, slug, name));
    const pixels = execFileSync('djpeg', [join(opt.raw, slug, name)], { maxBuffer: 64 << 20 });
    const sampling = map === 'nor_gl' ? ['-sample', '1x1'] : [];
    const again = execFileSync('cjpeg', ['-quality', '80', '-optimize', '-progressive', ...sampling],
      { input: pixels, maxBuffer: 64 << 20 });
    const best = again.length < raw.length ? again : raw;
    writeFileSync(join(opt.out, slug, name), best);
    report.push({ slug, file: `${slug}/${name}`, rawBytes: raw.length, bytes: best.length, reencoded: best === again });
  }
  const sum = report.filter((r) => r.slug === slug).reduce((n, r) => n + r.bytes, 0);
  console.log('ok  ', slug.padEnd(28), (sum / 1024).toFixed(0).padStart(5), 'KB');
}
if (opt.report) writeFileSync(opt.report, JSON.stringify(report, null, 1));
console.log(slugs.length + ' sets, ' + (report.reduce((n, r) => n + r.bytes, 0) / 1e6).toFixed(2) + ' MB');
