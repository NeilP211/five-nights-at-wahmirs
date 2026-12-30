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

// ---------------------------------------------------------------------------
// the shell's data: windows, door swings, the wall core, built-ins, the stairs
// ---------------------------------------------------------------------------
import { readFileSync } from 'node:fs';
import {
  DOOR_HANG, WINDOWS, FRONT_DOOR, STAIR, roomFaces, windowSpecs, frontDoorSpec, wallPieces, doorHang,
  builtIns, stairColliders, floorY, descentZone, boxFootprint,
} from '../src/world/layout.js';
import { FINISH, SURFACES } from '../src/world/finishes.js';

const roomOf = (x, z) => Object.keys(ROOMS).find((n) => x > ROOMS[n].x0 && x < ROOMS[n].x1 && z > ROOMS[n].z0 && z < ROOMS[n].z1) || null;

test('the wall colliders are the ones the house had before it got windows', () => {
  const before = JSON.parse(readFileSync(new URL('./fixtures/wall-colliders.json', import.meta.url)));
  assert.deepEqual(wallColliders().map((c) => [c.minX, c.maxX, c.minZ, c.maxZ]), before);
});

test('every window is on an outside wall, in solid wall, clear of everything else on its face', () => {
  const cols = wallColliders(), specs = windowSpecs();
  assert.ok(specs.length >= 10 && specs.length <= 14, `${specs.length} windows`);
  assert.equal(new Set(specs.map((w) => w.id)).size, specs.length, 'window ids are unique');
  for (const w of specs) {
    const [fx, fz] = w.facing;
    assert.equal(roomOf(w.x - fx * 0.5, w.z - fz * 0.5), w.room, `${w.id} is on a wall of the ${w.room}`);
    assert.equal(roomOf(w.x + fx * 0.5, w.z + fz * 0.5), null, `${w.id} looks outdoors`);
    // solid for collision and sight: one wall collider covers the whole opening
    const half = w.w / 2 + 0.01;
    const ends = w.isH ? [[w.x - half, w.z], [w.x + half, w.z]] : [[w.x, w.z - half], [w.x, w.z + half]];
    assert.ok(cols.some((c) => ends.every(([x, z]) => x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ)), `${w.id} is in one solid run of wall`);
    assert.ok(w.sill > 0.5 && w.sill + w.h < DOOR_H + 0.2, `${w.id} sits between sill and head height`);
  }
});

test('the openings on every room face fit the face and do not overlap', () => {
  let windows = 0, doors = 0;
  for (const name in ROOMS) {
    const faces = roomFaces(name);
    assert.deepEqual(faces.map((f) => f.side), ['N', 'S', 'W', 'E']);
    for (const f of faces) {
      let cursor = 0.04;   // an opening needs a little wall beside it for its casing
      for (const o of f.openings) {
        assert.ok(o.from >= cursor - 1e-9, `${name} ${f.side}: ${o.id} starts clear of what is before it`);
        assert.ok(o.to <= f.length - 0.04 + 1e-9, `${name} ${f.side}: ${o.id} ends inside the face`);
        assert.ok(o.top > o.bottom && o.top <= H);
        cursor = o.to + 0.25;
        if (o.kind === 'window') windows++;
        if (o.kind === 'door' || o.kind === 'arch' || o.kind === 'gate') doors++;
      }
    }
  }
  assert.equal(windows, WINDOWS.length, 'every window is cut in exactly one face');
  assert.equal(doors, 2 * Object.keys(doorSpecs()).length, 'every doorway is cut in the two faces it joins');
  assert.equal(roomFaces('foyer').find((f) => f.side === FRONT_DOOR.side).openings.filter((o) => o.kind === 'frontDoor').length, 1);
});

test('the wall core has a hole for every window and the front door, and none in a doorway', () => {
  const pieces = wallPieces();
  const covers = (p, x, y, z) => {
    const { cx, cz, w, d } = boxFootprint(p);
    return Math.abs(x - cx) < w / 2 && Math.abs(z - cz) < d / 2 && y > p.y0 && y < p.y1;
  };
  for (const w of windowSpecs()) {
    assert.ok(!pieces.some((p) => covers(p, w.x, w.sill + w.h / 2, w.z)), `${w.id} is open`);
    assert.ok(pieces.some((p) => covers(p, w.x, w.sill / 2, w.z)), `${w.id} has wall under its sill`);
    assert.ok(pieces.some((p) => covers(p, w.x, (w.sill + w.h + H) / 2, w.z)), `${w.id} has wall over its head`);
  }
  const fd = frontDoorSpec();
  assert.ok(!pieces.some((p) => covers(p, fd.x, 1, fd.z)), 'the front door is set into the wall');
  for (const s of Object.values(doorSpecs())) {
    const x = s.isH ? s.c : s.fixed, z = s.isH ? s.fixed : s.c;
    assert.ok(!pieces.some((p) => covers(p, x, 1, z)), `the ${s.id} doorway is open`);
    assert.ok(pieces.some((p) => covers(p, x, (DOOR_H + H) / 2, z)), `the ${s.id} doorway has its lintel`);
  }
  // every piece lies inside a wall box (the core never sticks out of a wall)
  const boxes = wallBoxes();
  for (const p of pieces) assert.ok(boxes.some((b) => b.isH === p.isH && b.fixed === p.fixed && p.c - p.len / 2 >= b.c - b.len / 2 - 1e-9 && p.c + p.len / 2 <= b.c + b.len / 2 + 1e-9));
});

test('every door that has a leaf swings into one of the two rooms it joins', () => {
  const specs = doorSpecs();
  for (const id in specs) {
    if (DOORS.open.includes(id)) { assert.equal(DOOR_HANG[id], undefined, `${id} is an open archway`); continue; }
    const h = doorHang(id), s = specs[id];
    assert.ok(h, `${id} has a hang`);
    assert.ok(['lo', 'hi'].includes(h.hinge));
    const x = s.isH ? s.c : s.fixed + h.side * 0.5, z = s.isH ? s.fixed + h.side * 0.5 : s.c;
    const into = id === DOORS.gate ? 'stair' : roomOf(x, z);
    assert.equal(into, h.into, `${id} opens into the ${h.into}`);
  }
});

test('the fireplace and the bookcases stand against their walls, inside their rooms, clear of the openings', () => {
  for (const f of builtIns()) {
    const r = ROOMS[f.room], c = f.collider;
    assert.ok(c.minX >= r.x0 && c.maxX <= r.x1 && c.minZ >= r.z0 && c.maxZ <= r.z1, `${f.kind} is inside the ${f.room}`);
    assert.ok(c.maxX - c.minX > 0.3 && c.maxZ - c.minZ > 0.3);
    const face = roomFaces(f.room).find((x) => x.side === f.side);
    assert.ok(f.from >= 0 && f.to <= face.length, `${f.kind} fits its wall`);
    for (const o of face.openings) assert.ok(o.to <= f.from || o.from >= f.to, `${f.kind} is clear of ${o.id}`);
  }
});

test('the stairs go down one riser per tread from the landing to the cellar', () => {
  const { topX, steps, rise, run, mouth, vestibule } = STAIR, r = ROOMS.stair;
  assert.ok(rise <= 0.19 && rise >= 0.15, 'a riser a person can walk');
  assert.ok(topX + steps * run < r.x1 - WT / 2, 'the flight ends inside the stair room');
  assert.ok(vestibule.x0 === r.x0 && vestibule.z0 === r.z0 && vestibule.z1 === r.z1 && vestibule.x1 < r.x1);
  assert.equal(floorY(topX - 0.3, mouth.c), 0, 'the landing is level');
  assert.equal(floorY(PLAYER_START.pos.x, PLAYER_START.pos.z), 0);
  let last = 0;
  for (let i = 0; i < steps; i++) {
    const y = floorY(topX + (i + 0.5) * run, mouth.c);
    assert.ok(Math.abs(y - (last - rise)) < 1e-9, `tread ${i} is one riser below the one before`);
    last = y;
  }
  assert.ok(Math.abs(floorY(r.x1 - 0.3, mouth.c) + steps * rise) < 1e-9, 'the cellar landing is at the bottom');
  // the win zone is at the bottom, reachable, and nowhere near the floor above
  const z = descentZone(), cx = (z.minX + z.maxX) / 2, cz = (z.minZ + z.maxZ) / 2;
  assert.ok(floorY(cx, cz) <= -(steps - 2) * rise);
  assert.ok(!stairColliders().some((c) => inside(c, cx, cz)) && !wallColliders().some((c) => inside(c, cx, cz)));
  // the flight is a slot between two solid blocks, as wide as its mouth
  const [north, south] = stairColliders();
  assert.ok(Math.abs(south.minZ - north.maxZ - mouth.w) < 1e-9);
});

test('every room has a finish made of known surfaces', () => {
  for (const name in ROOMS) {
    const f = FINISH[name];
    assert.ok(f, `${name} has a finish`);
    for (const key of [f.wall, f.floor, f.ceiling, f.dado && f.dado.surface].filter(Boolean)) assert.ok(SURFACES[key], `${name}: ${key} is a surface`);
  }
  for (const [key, s] of Object.entries(SURFACES)) {
    assert.ok(s.scan || s.pattern || s.flat != null, `${key} says what it is made of`);
    if (!s.flat) assert.ok(s.tile, `${key} has a tile size in meters`);
  }
  for (const w of WINDOWS) if (w.drapes) assert.ok(FINISH[w.room].drapes != null, `${w.room} names a drape colour`);
});
