// tools/assets/build-manifest.mjs - merge the per-track asset manifests into
// assets/manifest.json (one record per committed binary) and write CREDITS.md
// from the same records, so the two cannot drift apart.
//
//   node tools/assets/build-manifest.mjs
//
// Fails, and writes nothing, if a binary has no record or two, a record has no
// file, a field is missing, a license is not CC0 or CC-BY, or a file is not the
// build its record describes. Where one file was made from several works, title,
// author and source each list them in the same order, split by " | ".

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const TEXT = /\.(json|md|html|txt)$/;
const LICENSES = {
  'CC0-1.0': ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  'CC-BY-4.0': ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
};

// Every track manifest has its own shape. Read them all into
// { file, bytes, sha256, works: [{ title, author, authorUrl, license, source, checked }] }.
function readTracks() {
  const polyhaven = (r) => ({
    file: r.kind === 'model' ? 'assets/' + r.file : r.file, bytes: r.bytes, sha256: r.sha256,
    works: [{ title: r.title, author: r.authors.join(', '), license: r.license, source: r.sourceUrl, checked: r.dateChecked }],
  });
  const license = (text) => text.replace('CC0 1.0', 'CC0-1.0');
  return [
    ...json('assets/manifest-furniture.json').files.map(polyhaven),
    ...json('assets/manifest-textures.json').files.map(polyhaven),
    ...json('assets/manifest-hero.json').map((r) => ({
      file: 'assets/models/' + r.file, bytes: r.bytes, sha256: r.sha256,
      works: [{ title: r.title, author: r.author, authorUrl: r.authorUrl, license: r.license, source: r.source, checked: r.checked }],
    })),
    ...json('assets/manifest-creatures.json').files.map((r) => ({
      file: 'assets/creatures/' + r.file, bytes: r.bytes, sha256: r.sha256,
      works: r.sources.map((s) => ({ title: s.title, author: s.author, license: license(s.license), source: s.url, checked: s.checked })),
    })),
    ...json('assets/manifest-audio.json').files.map((r) => ({
      file: 'assets/audio/' + r.file, bytes: r.bytes,
      works: r.sources.map((s) => ({ title: s.title, author: s.author, license: license(s.license), source: s.source_url, checked: r.date_checked })),
    })),
  ];
}

function binaries(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).flatMap((e) => {
    const path = dir + '/' + e.name;
    return e.isDirectory() ? binaries(path) : TEXT.test(e.name) ? [] : [path];
  });
}

const SECTIONS = [
  { title: 'Poly Haven models', test: (w) => w.source.startsWith('https://polyhaven.com/') && w.files[0].endsWith('.glb'),
    about: 'Furniture and props, all CC0 1.0. Converted to one compressed file each, with smaller textures.' },
  { title: 'Poly Haven textures and HDRI', test: (w) => w.source.startsWith('https://polyhaven.com/'),
    about: 'Wall, floor, fabric, wood, metal and tile surfaces and the night sky light, all CC0 1.0.' },
  { title: 'Sketchfab models', files: true, test: (w) => w.source.startsWith('https://sketchfab.com/'), change: 'optimized and resized',
    about: 'These need credit under their license. Every file here is a changed copy of the original: optimized and resized, and in some cases recolored, cropped or split so that doors and lids can move. The authors do not endorse this game.' },
  { title: 'Khronos glTF sample models', files: true, test: (w) => w.source.startsWith('https://github.com/KhronosGroup/'), about: 'From the glTF Sample Assets collection.' },
  { title: 'Quaternius', files: true, test: (w) => w.source.startsWith('https://quaternius.itch.io/'), about: 'The human bodies and most of their movement.' },
  { title: 'OpenGameArt', files: true, test: (w) => w.source.startsWith('https://opengameart.org/'), about: 'The hunter model and part of the sound.' },
  { title: 'Freesound', files: true, test: (w) => w.source.startsWith('https://freesound.org/'), about: 'Recordings, cut and mixed for the game.' },
  { title: 'Kenney', files: true, test: (w) => w.source.startsWith('https://kenney.nl/'), about: 'Sound packs, cut and mixed for the game.' },
];

function writeCredits(records) {
  const works = new Map();
  for (const r of records) for (const w of r.works) {
    if (!works.has(w.source)) works.set(w.source, { ...w, files: [] });
    works.get(w.source).files.push(r.file);
  }
  const text = (s) => s.replace(/[\\[\]*<`]/g, '\\$&');
  const line = (w, s) => {
    const [name, url] = LICENSES[w.license];
    const author = w.authorUrl ? `[${text(w.author)}](${w.authorUrl})` : text(w.author);
    const used = s.files ? ` Used in: ${[...new Set(w.files)].map((f) => f.split('/').pop()).join(', ')}.` : '';
    return `- "[${text(w.title)}](${w.source})" by ${author}, [${name}](${url})${s.change ? ', ' + s.change : ''}.${used}`;
  };
  const out = ['# Credits', '',
    'Five Nights at Wahmirs is built on work that other people chose to share. Thank you to all of them.', '',
    'Everything below is either CC0 (public domain, credit given as a courtesy) or CC BY (credit required). '
    + 'The full record for each file, with its checksum and the date its license was checked, is in [assets/manifest.json](assets/manifest.json). '
    + 'This page is written by `node tools/assets/build-manifest.mjs`; do not edit it by hand.', ''];
  const left = new Set(works.values());
  for (const s of SECTIONS) {
    const mine = [...left].filter(s.test).sort((a, b) => byText(a.title.toLowerCase(), b.title.toLowerCase()) || byText(a.source, b.source));
    for (const w of mine) left.delete(w);
    if (mine.length) out.push('## ' + s.title, '', s.about, '', ...mine.map((w) => line(w, s)), '');
  }
  if (left.size) throw new Error('no credits section for ' + [...left].map((w) => w.source).join(', '));
  out.push('## Engine', '', '- [three.js](https://threejs.org/) r160 by the three.js authors, [MIT License](https://github.com/mrdoob/three.js/blob/r160/LICENSE). Copyright 2010-2023 three.js authors. Loaded from a CDN, not included in this repo.', '');
  out.push('## Fonts', '',
    '- [Cormorant Garamond](https://fonts.google.com/specimen/Cormorant+Garamond) by Christian Thalmann (Catharsis Fonts), [SIL Open Font License 1.1](https://openfontlicense.org/). Loaded from Google Fonts, not included in this repo.',
    '- [Inter](https://fonts.google.com/specimen/Inter) by Rasmus Andersson, [SIL Open Font License 1.1](https://openfontlicense.org/). Loaded from Google Fonts, not included in this repo.', '');
  return out.join('\n');
}

export function build() {
  const problems = [];
  const records = readTracks().sort((a, b) => byText(a.file, b.file));
  const onDisk = new Set([...binaries('assets'), ...binaries('textures')]);
  const seen = new Set();
  const manifest = [];
  for (const r of records) {
    if (seen.has(r.file)) { problems.push(r.file + ': more than one record'); continue; }
    seen.add(r.file);
    if (!onDisk.has(r.file)) { problems.push(r.file + ': has a record but no file'); continue; }
    if (!r.works.length) problems.push(r.file + ': names no source');
    for (const w of r.works) {
      for (const key of ['title', 'author', 'license', 'source', 'checked']) if (!w[key]) problems.push(`${r.file}: no ${key}`);
      if (!LICENSES[w.license]) problems.push(`${r.file}: license ${w.license} is not allowed`);
    }
    const data = readFileSync(join(root, r.file));
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (data.length !== r.bytes || (r.sha256 && sha256 !== r.sha256)) problems.push(r.file + ': not the build its record describes');
    const all = (key) => r.works.map((w) => w[key]).join(' | ');
    const licenses = new Set(r.works.map((w) => w.license));
    if (licenses.size > 1) problems.push(r.file + ': mixes licenses');
    manifest.push({ file: r.file, bytes: data.length, sha256, title: all('title'), author: all('author'), license: [...licenses][0], source: all('source'), checked: r.works.map((w) => w.checked).sort(byText)[0] });
  }
  for (const file of onDisk) if (!seen.has(file)) problems.push(file + ': has no record');
  if (problems.length) throw new Error('asset records are not clean:\n  ' + problems.join('\n  '));
  return { manifest: JSON.stringify(manifest, null, 1) + '\n', credits: writeCredits(records), records: manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { manifest, credits, records } = build();
  writeFileSync(join(root, 'assets/manifest.json'), manifest);
  writeFileSync(join(root, 'CREDITS.md'), credits);
  const tally = (key) => Object.entries(records.reduce((n, r) => { const k = key(r); n[k] = (n[k] || 0) + 1; return n; }, {})).map(([k, n]) => `${k} ${n}`).join(', ');
  console.log(`${records.length} records, ${(records.reduce((n, r) => n + r.bytes, 0) / 1e6).toFixed(2)} MB`);
  console.log('by license: ' + tally((r) => r.license));
  console.log('by source: ' + tally((r) => [...new Set(r.source.split(' | ').map((s) => new URL(s).hostname))].join(' + ')));
}
