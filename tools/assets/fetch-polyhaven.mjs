// tools/assets/fetch-polyhaven.mjs - download Poly Haven (CC0) models or
// surface texture sets at 1k through the public API into a raw folder that
// lives OUTSIDE the repo. Nothing here is committed: tools/assets/optimize-models.mjs
// and tools/assets/finishes.mjs turn the raw files into what ships.
//
//   node tools/assets/fetch-polyhaven.mjs --kind model   --out <rawDir> slug [slug ...]
//   node tools/assets/fetch-polyhaven.mjs --kind texture --out <rawDir> slug [slug ...]
//
// Per slug it writes <rawDir>/<slug>/ (the .gltf, .bin and textures/ for a
// model; diff, nor_gl and arm JPEGs for a texture) and <rawDir>/<slug>.record.json
// with the source URLs, authors, md5 (checked against the API) and sha256 of
// every raw file. Files already on disk with the right md5 are not fetched again.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const UA = 'threejs-asset-fetch/1.0';
const API = 'https://api.polyhaven.com';
const RES = '1k';

const args = process.argv.slice(2);
const opt = { kind: 'model', out: null };
const slugs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--kind') opt.kind = args[++i];
  else if (args[i] === '--out') opt.out = args[++i];
  else slugs.push(args[i]);
}
if (!opt.out || !slugs.length || !['model', 'texture'].includes(opt.kind)) {
  console.error('usage: fetch-polyhaven.mjs --kind model|texture --out <rawDir> slug [slug ...]');
  process.exit(2);
}

const hash = (algo, buf) => createHash(algo).update(buf).digest('hex');

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(res.status + ' ' + url);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

// The list of raw files for one asset: [{ path, url, md5 }]
function wanted(slug, files) {
  if (opt.kind === 'model') {
    const g = files.gltf?.[RES]?.gltf;
    if (!g) throw new Error(slug + ': no ' + RES + ' gltf in the API');
    const list = [{ path: g.url.split('/').pop(), url: g.url, md5: g.md5 }];
    for (const [path, f] of Object.entries(g.include || {})) list.push({ path, url: f.url, md5: f.md5 });
    return list;
  }
  const maps = { diff: 'Diffuse', nor_gl: 'nor_gl', arm: 'arm' };
  return Object.entries(maps).map(([suffix, key]) => {
    const f = files[key]?.[RES]?.jpg;
    if (!f) throw new Error(slug + ': no ' + RES + ' jpg for ' + key);
    return { path: slug + '_' + suffix + '_' + RES + '.jpg', url: f.url, md5: f.md5 };
  });
}

async function fetchOne(slug) {
  const files = JSON.parse(await get(API + '/files/' + slug));
  const info = JSON.parse(await get(API + '/info/' + slug));
  const dir = join(opt.out, slug);
  const record = {
    slug,
    title: info.name,
    kind: opt.kind,
    authors: Object.keys(info.authors || {}),
    license: 'CC0-1.0',
    sourceUrl: 'https://polyhaven.com/a/' + slug,
    api: [API + '/files/' + slug, API + '/info/' + slug],
    dateChecked: new Date().toISOString().slice(0, 10),
    polycount: info.polycount ?? null,
    dimensionsMm: info.dimensions ?? null,
    category: info.category ?? null,
    tags: info.tags ?? [],
    files: [],
  };
  for (const f of wanted(slug, files)) {
    const dest = join(dir, f.path);
    let buf = await readFile(dest).catch(() => null);
    if (!buf || hash('md5', buf) !== f.md5) {
      buf = await get(f.url);
      if (hash('md5', buf) !== f.md5) throw new Error(slug + ': md5 mismatch on ' + f.path);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, buf);
    }
    record.files.push({ path: f.path, url: f.url, bytes: buf.length, md5: f.md5, sha256: hash('sha256', buf) });
  }
  record.rawBytes = record.files.reduce((n, f) => n + f.bytes, 0);
  await writeFile(join(opt.out, slug + '.info.json'), JSON.stringify(info, null, 1));
  await writeFile(join(opt.out, slug + '.record.json'), JSON.stringify(record, null, 1));
  return record;
}

await mkdir(opt.out, { recursive: true });
let failed = 0;
const queue = [...slugs];
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let slug; (slug = queue.shift());) {
    try {
      const r = await fetchOne(slug);
      console.log('ok  ', slug, (r.rawBytes / 1e6).toFixed(2) + ' MB', r.files.length + ' files');
    } catch (err) {
      failed++;
      console.error('FAIL', slug, err.message);
    }
  }
}));
process.exit(failed ? 1 : 0);
