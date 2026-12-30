// tools/assets/hero/catalog.mjs - write the license manifest and the catalog for
// the staged hero models, and run the size and mixamorig checks.
//
//   node catalog.mjs <cache> <models> <licenses> <report.json from sheet.mjs> <manifest.json> <catalog.json> <YYYY-MM-DD> <object-paths.json>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PIECES } from './pieces.mjs';

const [cache, models, licenses, reportFile, manifestFile, catalogFile, date, pathsFile] = process.argv.slice(2);
const report = JSON.parse(readFileSync(reportFile)).results, paths = JSON.parse(readFileSync(pathsFile));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const CHANGES = 'modified: resized, simplified, retextured to WebP';
const manifest = [], catalog = [];
let total = 0, mixamo = 0;
for (const P of PIECES) {
  const file = `hero_${P.name}.glb`, glb = readFileSync(join(models, file)), raw = readFileSync(join(cache, P.raw || `hero_${P.uid}/${P.uid}.glb`));
  let rec;
  if (P.uid) {
    const j = JSON.parse(readFileSync(join(licenses, P.uid + '.json')));
    if (!['by', 'cc0'].includes(j.license?.slug)) throw new Error(P.name + ' is not CC-BY or CC0');
    const license = j.license.slug === 'by' ? 'CC-BY-4.0' : 'CC0-1.0';
    rec = { title: j.name, source: j.viewerUrl, author: j.user.displayName || j.user.username, authorUrl: j.user.profileUrl, license, licenseUrl: j.license.url,
      download: 'https://huggingface.co/datasets/allenai/objaverse/resolve/main/' + paths[P.uid], record: `licenses/${P.uid}.json`,
      attribution: `"${j.name}" (${j.viewerUrl}) by ${j.user.displayName || j.user.username} (${j.user.profileUrl}), licensed under ${license} (${j.license.url}); ${CHANGES}.` };
  } else {
    const model = P.raw.split('/')[1].replace('.glb', ''), legal = JSON.parse(readFileSync(join(licenses, `khronos_${model}_metadata.json`))).legal[0];
    if (legal.license !== 'CC0-1.0') throw new Error(P.name + ' is not CC0');
    const source = `https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/${model}`;
    rec = { title: model, source, author: legal.artist, license: 'CC0-1.0', licenseUrl: legal.licenseUrl,
      download: `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/${model}/glTF-Binary/${model}.glb`, record: `licenses/khronos_${model}_LICENSE.md`,
      attribution: `"${model}" by ${legal.artist}, Khronos glTF Sample Assets (${source}), CC0 1.0 (credit optional); ${CHANGES}.` };
  }
  if (glb.includes('mixamorig') || raw.includes('mixamorig')) mixamo++;
  total += glb.length;
  const r = report[file], round = (v) => +v.toFixed(3);
  manifest.push({ file, bytes: glb.length, sha256: sha(glb), ...rec, checked: date, rawSha256: sha(raw), rawBytes: raw.length, ...(P.licenseNote && { note: P.licenseNote }) });
  catalog.push({ file, title: rec.title, source: rec.source, author: rec.author, license: rec.license, attribution: rec.attribution, bytes: glb.length, triangles: r.tris, drawCalls: r.draws,
    size: { x: round(r.size[0]), y: round(r.size[1]), z: round(r.size[2]) }, box: { min: r.min.map(round), max: r.max.map(round) },
    ...(P.parts && { parts: Object.keys(P.parts) }), room: P.room, description: P.desc, ...(P.use && { use: P.use }) });
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + '\n');
const big = manifest.filter((m) => m.bytes > 1.5e6).length;
console.log(`${manifest.length} models, ${total} bytes of 9000000, ${big} over 1.5 MB, mixamorig in ${mixamo} files`);
process.exit(total > 9e6 || big || mixamo ? 1 : 0);
