// Tests for the room dressing tables (src/world/rooms/<room>/dressing.js) and the
// placement sums behind them (src/world/placement.js): every table is well formed,
// no piece of furniture stands in a wall, in a doorway or in another piece, and
// the things the story needs are all placed. Kit pieces (rugs, sheets, fittings)
// are measured from their geometry, so their colliders are checked in the browser
// by the dress-colliders-clear scenario instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ROOMS, wallColliders } from '../src/world/layout.js';
import { MODELS, modelBox } from '../src/world/models.js';
import { tableColliders, doorClearances, overlap, resolve, footprint, collides } from '../src/world/placement.js';
import { build as buildModels } from '../tools/assets/build-models.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tables = [];
for (const room of Object.keys(ROOMS)) tables.push((await import(`../src/world/rooms/${room}/dressing.js`)).default);
const items = tables.flatMap((t) => t.items.map((item) => ({ room: t.room, item })));

test('models.js is what build-models.mjs writes from the catalogs today', () => {
  assert.ok(buildModels() === readFileSync(root + 'src/world/models.js', 'utf8'), 'run node tools/assets/build-models.mjs');
});

test('every model of the table exists as a file and has a sane box', () => {
  assert.ok(Object.keys(MODELS).length > 100);
  for (const [name, m] of Object.entries(MODELS)) {
    assert.ok(readFileSync(root + 'assets/models/' + m.file).length > 1000, name);
    const b = modelBox(name);
    for (let i = 0; i < 3; i++) assert.ok(b.max[i] > b.min[i], name);
  }
});

test('there is one table per room and each names its own room', () => {
  assert.deepEqual(tables.map((t) => t.room).sort(), Object.keys(ROOMS).sort());
});

test('every item is one kind of thing, names a known model and resolves to a place inside its room', () => {
  for (const table of tables) {
    const R = { name: table.room }, byId = new Map(), room = ROOMS[table.room];
    for (const item of table.items) {
      const kinds = ['model', 'kit', 'pickup', 'note'].filter((k) => item[k]);
      const what = `${table.room}: ${JSON.stringify(item).slice(0, 80)}`;
      if (item.hide && !item.model) {
        assert.equal(kinds.length, 0, what);
        assert.ok(Array.isArray(item.at) && Array.isArray(item.enter), what);
        continue;
      }
      assert.equal(kinds.length, 1, what);
      if (item.model) assert.ok(MODELS[item.model], what + ' (no such model)');
      if (item.id) assert.ok(!byId.has(item.id), what + ' (id used twice)');
      const r = resolve(R, item, byId);      // throws when it stands on something not yet placed
      if (item.id) byId.set(item.id, r);
      for (const v of [r.x, r.y, r.z, r.yaw]) assert.ok(Number.isFinite(v), what);
      const span = item.from ? [item.from, item.to].map((p) => ({ x: p[0], z: p[2] })) : [r];   // strands give both ends
      for (const p of span) assert.ok(p.x >= room.x0 && p.x <= room.x1 && p.z >= room.z0 && p.z <= room.z1, what + ' (outside its room)');
      assert.ok(r.y > -0.3 && r.y < 3.4, what + ' (height ' + r.y + ')');
    }
  }
});

test('no furniture collider overlaps a wall, a doorway clearance or another by more than 5 cm', () => {
  const cols = tableColliders(tables);
  assert.ok(cols.length > 60);
  const walls = wallColliders();
  const clear = doorClearances();
  const bad = [];
  cols.forEach((a, i) => {
    walls.forEach((w, k) => { if (overlap(a, w) > 0.05) bad.push(`${a.dress} ${a.what} is ${overlap(a, w).toFixed(2)} m into wall ${k}`); });
    for (const c of clear) if (overlap(a, c) > 0.05) bad.push(`${a.dress} ${a.what} is ${overlap(a, c).toFixed(2)} m into the clearance of doorway ${c.id}`);
    for (const b of cols.slice(i + 1)) if (overlap(a, b) > 0.05) bad.push(`${a.dress} ${a.what} overlaps ${b.what} by ${overlap(a, b).toFixed(2)} m`);
  });
  assert.deepEqual(bad, []);
});

test('furniture colliders carry a top height, and low pieces can be seen over', () => {
  const cols = tableColliders(tables);
  for (const c of cols) assert.ok(c.h > 0.1 && c.h < 3.4, `${c.dress} ${c.what} h ${c.h}`);
  assert.ok(cols.some((c) => c.h < 1.2) && cols.some((c) => c.h > 1.9));
});

test('every room has at least 10 placed objects, the foyer and the hall at least 15', () => {
  for (const table of tables) {
    const n = table.items.filter((i) => i.model || i.kit).length;
    assert.ok(n >= (table.room === 'foyer' || table.room === 'hall' ? 15 : 10), `${table.room} has ${n}`);
  }
});

test('the story has all it needs: every note once, the keys, the weapons, hiding spots of both kinds', () => {
  const notes = items.filter((e) => e.item.note).map((e) => e.item.note).sort();
  const story = readFileSync(root + 'src/story.js', 'utf8');
  const wanted = [...story.slice(story.indexOf('const NOTES'), story.indexOf('export class Story')).matchAll(/^  (\w+): \{/gm)].map((m) => m[1]).sort();
  assert.deepEqual(notes, wanted);
  const count = (name) => items.filter((e) => e.item.pickup === name).length;
  for (const one of ['studyKey', 'cellarKey', 'pistol', 'shotgun', 'axe']) assert.equal(count(one), 1, one);
  for (const some of ['battery', 'ammo', 'pills', 'shells']) assert.ok(count(some) >= 1, some);
  assert.equal(items.find((e) => e.item.pickup === 'studyKey').room, 'master');
  assert.equal(items.find((e) => e.item.pickup === 'cellarKey').room, 'study');
  const colliders = tableColliders(tables), hides = items.filter((e) => e.item.hide && !e.item.model);
  assert.deepEqual([...new Set(hides.map((e) => e.item.hide))].sort(), ['bed', 'wardrobe']);
  for (const { room, item } of hides) {          // each at a piece that looks the part, and never the painted wardrobe
    const at = colliders.find((c) => c.dress === room && item.at[0] > c.minX && item.at[0] < c.maxX && item.at[1] > c.minZ && item.at[1] < c.maxZ);
    assert.ok(at && ['bed', 'armoire'].includes(at.what), `the hiding spot in the ${room} is at ${at && at.what}`);
  }
  for (const name of ['parlorWardrobe', 'axePickup']) assert.ok(items.some((e) => e.item.expose === name), name);
});

test('pickups and notes rest on furniture or hang on a wall, never on a stand of their own', () => {
  for (const { room, item } of items) {
    if (!item.pickup && !item.note) continue;
    const on = item.on || 'floor';
    if (on === 'floor') assert.ok(item.pickup === 'ammo' && room === 'kitchen', `${room} ${item.pickup || item.note} lies on the floor`);
  }
});

test('a wall-backed model stands just clear of its wall, facing into the room', () => {
  const R = { name: 'foyer' };
  const r = resolve(R, { model: 'classicconsole_01', wall: 'n', at: 3 }, new Map());
  const f = footprint(r);
  assert.ok(collides(r));
  assert.ok(Math.abs(f.minZ - (ROOMS.foyer.z0 + 0.15 + 0.02)) < 1e-6);
  assert.ok(Math.abs(r.yaw) < 1e-9);                 // on the north wall it faces south (+Z)
  const e = resolve(R, { model: 'classicconsole_01', wall: 'e', at: 7 }, new Map());
  assert.ok(Math.abs(footprint(e).maxX - (ROOMS.foyer.x1 - 0.17)) < 1e-6);
});
