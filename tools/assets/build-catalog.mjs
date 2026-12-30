// tools/assets/build-catalog.mjs - write the furniture catalog (what the room
// dressers read) and the provenance manifest (what the lead checks before
// committing assets) from:
//   - tools/assets/furniture-library.json and finishes-library.json (the picks
//     and the hand-checked notes: front, mount, parts, scale, description)
//   - the staged files themselves (bytes, sha256, node names)
//   - the measurements sheets.mjs took in three r160 (bounding box, triangles,
//     node pivots) and the report optimize-models.mjs wrote (what it changed)
//   - the records fetch-polyhaven.mjs kept beside the raw downloads
//
//   node tools/assets/build-catalog.mjs --models <dir> --textures <dir> \
//        --raw-models <dir> --raw-textures <dir> --measure <measure.json> \
//        --report <optimize-report.json> \
//        --catalog <catalog.json> --manifest <manifest.json> [--info <info.json>]
//
// Exits non-zero if a file in the lists has no complete record, a budget is
// broken, or a note names a node the file does not have.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb } from './glb.mjs';

const BUDGET = { models: 26e6, textures: 12e6, file: 3e6 };
const here = (name) => fileURLToPath(new URL('./' + name, import.meta.url));
const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
for (const need of ['models', 'textures', 'raw-models', 'raw-textures', 'measure', 'report', 'catalog', 'manifest']) {
  if (!opt[need]) { console.error('build-catalog: missing --' + need); process.exit(2); }
}

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const round = (n, places = 3) => Math.round(n * 10 ** places) / 10 ** places;
const problems = [];

const library = json(here('furniture-library.json'));
const finishes = json(here('finishes-library.json'));
const measured = new Map(json(opt.measure).map((m) => [m.file, m]));
const optimized = new Map(json(opt.report).map((r) => [r.file, r]));
const info = {};

function provenance(rawDir, slug) {
  const record = json(join(rawDir, slug + '.record.json'));
  info[slug] = json(join(rawDir, slug + '.info.json'));
  return record;
}

// Where the origin sits, in words, checked against the measured box.
function originOf(entry, min, max) {
  const size = max.map((v, i) => v - min[i]);
  const offset = [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2];   // origin from the bottom center of the box
  const near = (v, span) => Math.abs(v) <= Math.max(0.02, span * 0.05);
  const close = (v, span) => Math.abs(v) <= span * 0.12;
  const signed = (axis, v) => `${axis} ${v > 0 ? '+' : ''}${round(v, 2)}`;
  let text;
  if (entry.origin) {
    text = entry.origin;   // hand-written for the odd ones
  } else if (entry.mount === 'ceiling' && Math.abs(max[1]) <= 0.02 && near(offset[0], size[0]) && near(offset[2], size[2])) {
    text = 'top center (the ceiling mount)';
  } else if (entry.mount === 'wall' && Math.abs(min[2]) <= 0.02 && near(offset[0], size[0])) {
    text = `on the wall plane at the back, centered in X, ${round(offset[1], 2)} m above the bottom edge`;
  } else if (Math.abs(min[1]) <= 0.02 && near(offset[0], size[0]) && near(offset[2], size[2])) {
    text = 'base center';
  } else {
    const parts = [];
    if (!near(offset[0], size[0])) parts.push(signed('x', offset[0]));
    if (Math.abs(offset[1]) > 0.02) parts.push(signed('y', offset[1]));
    if (!near(offset[2], size[2])) parts.push(signed('z', offset[2]));
    text = Math.abs(min[1]) <= 0.02 && close(offset[0], size[0]) && close(offset[2], size[2])
      ? `base center of the body (overhangs put it ${parts.join(', ')} m from the middle of the bounding box)`
      : `NOT the base center: the origin is ${parts.join(', ')} m from the bottom center of the bounding box`;
  }
  return { text, offset: offset.map((v) => round(v)) };
}

function mountOf(entry, min, max) {
  if (entry.mount === 'ceiling') return { type: 'ceiling', point: [0, round(max[1]), 0], note: 'fix this local point to the ceiling' };
  if (entry.mount === 'wall') return { type: 'wall', point: [0, 0, 0], note: `back of the piece is the plane z = ${round(min[2], 2)}; it faces +Z, out from the wall` };
  if (entry.mount === 'hand') return { type: 'hand', point: [0, 0, 0], note: 'held at the origin' };
  return { type: entry.mount, point: [0, round(min[1]), 0], note: entry.mount === 'tabletop' ? 'sits on a surface' : 'stands on the floor' };
}

const models = [];
const manifest = [];
const staged = readdirSync(opt.models).filter((f) => f.endsWith('.glb')).sort();
for (const entry of library) {
  const file = entry.slug.toLowerCase() + '.glb';
  const path = join(opt.models, file);
  const m = measured.get(file);
  const built = optimized.get(file);
  if (!staged.includes(file) || !m || !built) { problems.push(file + ': in the library but not staged, measured or in the optimize report'); continue; }
  const record = provenance(opt['raw-models'], entry.slug);
  const bytes = statSync(path).size;
  if (bytes !== m.bytes) problems.push(file + ': measured before the last rebuild, run sheets.mjs again');
  if (bytes !== built.bytes) problems.push(file + ': the optimize report is from another build, run optimize-models.mjs with --report again');
  if (!m.loaded || m.errors.length) problems.push(file + ': did not load clean in three r160');
  const { min, max } = m.bbox;
  const origin = originOf(entry, min, max);

  // Source nodes keep their names; their meshes hang on "<name>_geo" children.
  const names = readGlb(path).json.nodes.map((n) => n.name).filter((n) => !n.endsWith('_geo'));
  for (const node of Object.keys(entry.parts || {})) {
    if (!names.includes(node)) problems.push(`${file}: note names node ${node}, which the file does not have`);
  }
  const pivot = (name) => (m.nodes.find((n) => n.name === name) || {}).origin || null;
  const movableParts = names.length > 1
    ? names.map((node) => ({ node, pivot: pivot(node), note: (entry.parts || {})[node] || '' }))
    : [];

  models.push({
    file, slug: entry.slug, title: record.title, category: entry.category, rooms: entry.rooms,
    description: entry.description,
    bytes, triangles: Math.round(m.triangles), sourceTriangles: built.sourceTriangles, tier: entry.tier,
    textureSize: m.maxTexture, textures: m.textures, materials: m.materials, blendedMaterials: m.transparent,
    size: max.map((v, i) => round(v - min[i])), bbox: { min, max },
    origin: origin.text, originOffset: origin.offset,
    front: entry.front, mount: mountOf(entry, min, max),
    scale: entry.scale ? { wrong: !!entry.scale.wrong, suggested: entry.scale.factor, why: entry.scale.why } : { wrong: false, suggested: 1 },
    movableParts, notes: entry.notes || '',
    source: record.sourceUrl, authors: record.authors, license: 'CC0-1.0',
  });
  manifest.push({
    file: 'models/' + file, kind: 'model', bytes, sha256: sha256(path),
    slug: entry.slug, title: record.title, sourceUrl: record.sourceUrl, authors: record.authors,
    license: 'CC0-1.0', licenseUrl: 'https://polyhaven.com/license', dateChecked: record.dateChecked, api: record.api,
    changes: ['packed to one glb', 'textures resized to ' + m.maxTexture + ' px WebP',
      ...(built.triangles < built.sourceTriangles ? [`mesh simplified from ${built.sourceTriangles} to ${built.triangles} triangles`] : []),
      'meshopt compressed',
      ...(entry.drop ? ['nodes dropped: ' + entry.drop.join(' ')] : []),
      ...built.materialNotes.map((note) => 'material ' + note)].join('; '),
    rawBytes: record.rawBytes, raw: record.files.map(({ path: p, url, bytes: b, sha256: s }) => ({ path: p, url, bytes: b, sha256: s })),
  });
}
// The staging folders are shared: files that are not in these lists belong to
// another manifest and are left alone.
const others = staged.filter((file) => !library.some((e) => e.slug.toLowerCase() + '.glb' === file)).length;

const surfaces = [];
for (const entry of finishes) {
  const record = provenance(opt['raw-textures'], entry.slug);
  const files = {};
  let total = 0;
  for (const map of ['diff', 'nor_gl', 'arm']) {
    const name = `${entry.slug}_${map}_1k.jpg`;
    const path = join(opt.textures, entry.slug, name);
    const bytes = statSync(path).size;
    const raw = record.files.find((f) => f.path === name);
    if (!raw) { problems.push(name + ': no raw record'); continue; }
    files[map] = `${entry.slug}/${name}`;
    total += bytes;
    manifest.push({
      file: `textures/${entry.folder}/${entry.slug}/${name}`, kind: 'texture', bytes, sha256: sha256(path),
      slug: entry.slug, title: record.title, sourceUrl: record.sourceUrl, authors: record.authors,
      license: 'CC0-1.0', licenseUrl: 'https://polyhaven.com/license', dateChecked: record.dateChecked, api: record.api,
      changes: bytes < raw.bytes ? 're-encoded as JPEG quality 80' : 'none',
      rawBytes: raw.bytes, raw: [{ path: raw.path, url: raw.url, bytes: raw.bytes, sha256: raw.sha256 }],
    });
  }
  surfaces.push({
    slug: entry.slug, title: record.title, files, bytes: total,
    repoFolder: `textures/${entry.folder}/${entry.slug}/`, tileMeters: entry.tileMeters,
    use: entry.use, rooms: entry.rooms, description: entry.description,
    source: record.sourceUrl, authors: record.authors, license: 'CC0-1.0',
  });
}

// Every staged file needs a complete record.
for (const row of manifest) {
  for (const key of ['file', 'bytes', 'sha256', 'sourceUrl', 'authors', 'license', 'dateChecked']) {
    if (row[key] === undefined || row[key] === null || row[key].length === 0) problems.push(`${row.file}: manifest has no ${key}`);
  }
  if (!row.raw.length || row.raw.some((r) => !r.sha256 || !r.url)) problems.push(`${row.file}: raw download record is incomplete`);
  if (row.bytes > BUDGET.file) problems.push(`${row.file}: ${row.bytes} bytes is over the 3 MB file limit`);
}
const sum = (kind) => manifest.filter((r) => r.kind === kind).reduce((n, r) => n + r.bytes, 0);
const totals = { models: sum('model'), textures: sum('texture') };
if (totals.models > BUDGET.models) problems.push('models are over the 26 MB budget');
if (totals.textures > BUDGET.textures) problems.push('textures are over the 12 MB budget');

const count = (list) => list.reduce((acc, k) => ({ ...acc, [k]: (acc[k] || 0) + 1 }), {});
const byRoom = {};
for (const m of models) for (const room of m.rooms) (byRoom[room] ||= []).push(m.file);
const largest = [...manifest].sort((a, b) => b.bytes - a.bytes)[0];
const generated = new Date().toISOString().slice(0, 10);

writeFileSync(opt.catalog, JSON.stringify({
  generated,
  about: 'Furniture and finishes library for the mansion. All Poly Haven, all CC0. Built by tools/assets in the repo.',
  conventions: {
    units: 'meters, as loaded by three (Y up)',
    loading: 'GLTFLoader with setMeshoptDecoder(MeshoptDecoder) from three/addons/libs/meshopt_decoder.module.js (r160). Textures are WebP.',
    placing: 'Add gltf.scene and move, rotate and scale that. bbox, size and pivots are in the local space of gltf.scene at scale 1.',
    nodes: 'Every node of the source file keeps its name and its pivot. Its mesh hangs on a child named "<name>_geo", so getObjectByName(name) returns an Object3D you can rotate or hide, not a Mesh.',
    front: 'The direction the face of the piece looks. "+Z" faces +Z at rotation 0, so rotate y by 180 degrees to face -Z. "any" means it reads the same from all sides.',
    origin: 'originOffset is the origin measured from the bottom center of the bounding box (0, 0, 0 means base center).',
    scale: 'scale.wrong is true where the modelled size is simply wrong for the object: multiply by scale.suggested. Where wrong is false but suggested is not 1, the size is real but a different one suits the house better (see scale.why).',
    glass: 'Glass is a plain alpha blend (no transmission), so it costs nothing extra. blendedMaterials counts them.',
    tiers: 'hero: 1024 px textures, up to 35k triangles. ordinary: up to 12k. small: up to 3k. textureSize is what the file really holds.',
  },
  totals: { models: models.length, modelBytes: totals.models, surfaceSets: surfaces.length, textureBytes: totals.textures },
  categoryCounts: count(models.map((m) => m.category)),
  roomCounts: Object.fromEntries(Object.entries(byRoom).map(([room, list]) => [room, list.length])),
  byRoom,
  models,
  finishes: surfaces,
}, null, 1));

writeFileSync(opt.manifest, JSON.stringify({
  generated,
  source: 'Poly Haven (https://polyhaven.com), fetched through https://api.polyhaven.com',
  license: 'CC0 1.0 for every file (https://polyhaven.com/license); no attribution required, credit given as a courtesy',
  totals: { files: manifest.length, modelBytes: totals.models, textureBytes: totals.textures, largest: { file: largest.file, bytes: largest.bytes } },
  files: manifest,
}, null, 1));
if (opt.info) writeFileSync(opt.info, JSON.stringify(info, null, 1));

console.log(`models: ${models.length} files, ${(totals.models / 1e6).toFixed(2)} MB of 26 MB` + (others ? ` (${others} other .glb in the folder are not in this library)` : ''));
console.log(`textures: ${surfaces.length} sets, ${manifest.length - models.length} files, ${(totals.textures / 1e6).toFixed(2)} MB of 12 MB`);
console.log(`largest file: ${largest.file} ${(largest.bytes / 1e6).toFixed(2)} MB`);
console.log('per room: ' + Object.entries(byRoom).map(([room, list]) => `${room} ${list.length}`).join(', '));
console.log('per category: ' + Object.entries(count(models.map((m) => m.category))).map(([k, n]) => `${k} ${n}`).join(', '));
console.log(`manifest: ${manifest.length} records, ${problems.length ? problems.length + ' PROBLEMS' : 'all complete'}`);
for (const p of problems) console.error('PROBLEM ' + p);
process.exit(problems.length ? 1 : 0);
