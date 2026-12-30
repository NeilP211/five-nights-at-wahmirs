// Tests for the floor plan in src/world/layout.js (run with `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { H, WT, DOOR_H, ROOMS, LINKS, WALLS, DOORS, PLAYER_START, wallBoxes, wallColliders, doorSpecs } from '../src/world/layout.js';

const inside = (c, x, z) => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ;

test('every nav link joins two rooms at a point on both of their edges', () => {
  for (const [a, b, [x, z]] of LINKS) {
    for (const name of [a, b]) {
      const r = ROOMS[name];
      assert.ok(r, `${name} is a room`);
      assert.ok(x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1, `${a}-${b} link touches ${name}`);
    }
  }
});

test('the doorways come out of the wall list in wall order', () => {
  const specs = doorSpecs();
  assert.deepEqual(Object.keys(specs), ['dining', 'parlor', 'gate', 'kitchen', 'bath', 'masterK', 'masterB', 'archHB', 'study', 'nursery', 'archFH']);
  assert.deepEqual(specs.gate, { id: 'gate', isH: false, fixed: 7, c: 3.5, w: 3 });
  assert.deepEqual(specs.study, { id: 'study', isH: true, fixed: -26, c: 4.5, w: 1.5 });
});

test('the door table only names doorways that exist', () => {
  const ids = Object.keys(doorSpecs());
  for (const id of [...DOORS.open, ...Object.keys(DOORS.locked), ...DOORS.sealed, DOORS.gate]) assert.ok(ids.includes(id), id);
});

test('each wall is a lintel per gap plus the solid runs between them', () => {
  const boxes = wallBoxes();
  const gaps = WALLS.reduce((n, w) => n + (w.gaps || []).length, 0);
  assert.equal(boxes.filter((b) => !b.solid).length, gaps);
  assert.equal(boxes.filter((b) => b.solid).length, 38);
  for (const b of boxes) {
    assert.ok(b.len > 0, 'a wall box has length');
    assert.deepEqual([b.y0, b.y1], b.solid ? [0, H] : [DOOR_H, H]);
  }
  // the hall's west wall: 26.5 long with one 1.5 doorway
  const [south, north] = wallBoxes([WALLS[1]]).filter((b) => b.solid);
  assert.equal(south.len + north.len, 26.5 - 1.5);
});

test('wall colliders are as thick as a wall and leave every doorway clear', () => {
  const cols = wallColliders();
  assert.equal(cols.length, 38);
  assert.deepEqual(cols[0], { minX: -14 - WT / 2, maxX: -14 + WT / 2, minZ: -26, maxZ: -1 });
  for (const s of Object.values(doorSpecs())) {
    const x = s.isH ? s.c : s.fixed, z = s.isH ? s.fixed : s.c;
    assert.ok(!cols.some((c) => inside(c, x, z)), `the ${s.id} doorway is open`);
  }
});

test('the player starts in the foyer, clear of the walls', () => {
  const { x, z } = PLAYER_START.pos, r = ROOMS.foyer;
  assert.ok(x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  assert.ok(!wallColliders().some((c) => inside(c, x, z)));
});
