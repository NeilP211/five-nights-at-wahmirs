// Tests for the third-party files under assets/ and textures/: every one has a
// license record and a credit, and the download stays inside its size budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from '../tools/assets/build-manifest.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(root + path, 'utf8');
const files = ['assets', 'textures'].flatMap((dir) => readdirSync(root + dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && !e.name.startsWith('.'))
  .map((e) => `${e.parentPath}/${e.name}`.slice(root.length)));
const isText = (file) => /\.(json|md|html|txt)$/.test(file);
const binaries = files.filter((f) => !isText(f));
const manifest = JSON.parse(read('assets/manifest.json'));
const credits = read('CREDITS.md');

test('every binary has exactly one record and every record has a file', () => {
  assert.ok(binaries.length > 200);
  assert.deepEqual(manifest.map((r) => r.file).sort(), [...binaries].sort());
});

test('every record is complete and its license is CC0 or CC-BY', () => {
  for (const r of manifest) {
    assert.match(r.license, /^CC(0|-BY)-\d\.\d$/, r.file);
    assert.match(r.checked, /^\d{4}-\d{2}-\d{2}$/, r.file);
    assert.ok(r.title && r.author, r.file);
    const sources = r.source.split(' | ');
    for (const url of sources) assert.match(url, /^https:\/\/\S+$/, r.file);
    assert.equal(r.title.split(' | ').length, sources.length, r.file);
    assert.equal(r.author.split(' | ').length, sources.length, r.file);
  }
});

test('every CC-BY record is credited on one line: author, source, license and change note', () => {
  const lines = credits.split('\n');
  const owed = manifest.filter((r) => r.license.startsWith('CC-BY'));
  assert.ok(owed.length > 0);
  for (const r of owed) {
    const line = lines.find((l) => l.includes(`(${r.source})`));
    assert.ok(line, r.file + ' is not in CREDITS.md');
    for (const part of [r.author, 'https://creativecommons.org/licenses/by/', 'optimized and resized']) assert.ok(line.includes(part), `${r.file}: credit has no ${part}`);
  }
});

test('manifest.json and CREDITS.md are what build-manifest.mjs writes today', () => {
  const fresh = build();
  assert.ok(fresh.manifest === read('assets/manifest.json'), 'run node tools/assets/build-manifest.mjs');
  assert.ok(fresh.credits === credits, 'run node tools/assets/build-manifest.mjs');
});

test('no model carries a Mixamo skeleton', () => {
  for (const f of binaries.filter((b) => b.endsWith('.glb'))) assert.ok(!readFileSync(root + f).includes('mixamorig'), f);
});

test('files stay inside the size budget', () => {
  const total = { models: 0, audio: 0, textures: 0 };
  for (const f of binaries) {
    const { size } = statSync(root + f);
    assert.ok(size <= 3e6, `${f} is ${size} bytes`);
    total[f.startsWith('textures/') ? 'textures' : f.startsWith('assets/audio/') ? 'audio' : 'models'] += size;
  }
  assert.ok(total.models < 45e6, `models ${total.models}`);
  assert.ok(total.audio < 8e6, `audio ${total.audio}`);
  assert.ok(total.textures < 30e6, `textures ${total.textures}`);
});

test('no text file under assets/ names a home directory', () => {
  for (const f of files.filter((t) => t.startsWith('assets/') && isText(t))) {
    const text = read(f).replaceAll('\\/', '/');   // some saved JSON escapes its slashes
    assert.doesNotMatch(text, /\/Users\/|\/home\/\w|[A-Z]:\\+Users\\/, f);
  }
});
