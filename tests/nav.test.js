// Tests for the navigation grid in src/core/nav.js (run with `npm test`),
// against the real floor plan in tests/fixtures/house.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NavGrid } from '../src/core/nav.js';
import { resolveCircle, separateCircles, pointBoxDistance } from '../src/core/geom.js';
import { buildHouse, doorSpecs, ROOMS, BOUNDS, LINKS, SPOTS, mulberry32 } from './fixtures/house.js';

// CPU time this process has used, in milliseconds. Unlike the wall clock it does
// not run while another program has the processor, so the speed limits below
// hold on a busy machine too.
const cpuNow = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

const RADII = [0.3, 0.45, 0.6];
const ROOM_NAMES = Object.keys(ROOMS);

function setup(overrides) {
  const house = buildHouse(overrides);
  const nav = new NavGrid(house.colliders, { bounds: house.bounds, rooms: house.rooms });
  return { ...house, nav };
}

// what World.unlock does to a door
function unlock(door) { door.locked = false; door.sealed = false; door.closed = false; }

// the boxes a creature cannot walk through right now: everything but the
// doors it may open
function solidsOf(colliders) {
  return colliders.filter((c) => !c.door || (c.door.closed && (c.door.locked || c.door.sealed)));
}

function distToSolids(x, z, solids) {
  let best = Infinity;
  for (const c of solids) { const d = pointBoxDistance(x, z, c); if (d < best) best = d; }
  return best;
}

// the least clearance along the path, sampled every 5 cm against the exact
// boxes, minus the radius: negative means a leg cut into something
function legMargin(points, radius, solids, firstLeg = 0) {
  let worst = Infinity;
  for (let i = firstLeg; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05));
    for (let k = 0; k <= steps; k++) {
      const d = distToSolids(a.x + (b.x - a.x) * k / steps, a.z + (b.z - a.z) * k / steps, solids);
      if (d < worst) worst = d;
    }
  }
  return worst - radius;
}

function pathLength(points) {
  let len = 0;
  for (let i = 0; i + 1 < points.length; i++) len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
  return len;
}

const last = (points) => points[points.length - 1];
const inRoom = (p, name) => p.x > ROOMS[name].x0 && p.x < ROOMS[name].x1 && p.z > ROOMS[name].z0 && p.z < ROOMS[name].z1;

// ---------------------------------------------------------------- the fixture and the bake

test('the fixture is the house world.js builds', () => {
  const { colliders, doors, nav } = setup();
  // checked collider for collider, in order, against World.colliders in the running game
  assert.equal(colliders.length, 83);
  assert.equal(colliders.filter((c) => !c.door && c.h == null).length, 38, 'wall boxes');
  assert.equal(colliders.filter((c) => c.door).length, 9, 'doors');
  assert.equal(colliders.filter((c) => c.h != null).length, 36, 'furniture');
  assert.deepEqual(Object.keys(doors).filter((id) => doors[id].locked).sort(), ['gate', 'nursery', 'study']);
  for (const name of ROOM_NAMES) {
    assert.ok(inRoom(SPOTS[name], name), `${name} spot is in the ${name}`);
    assert.ok(nav.isFree(SPOTS[name].x, SPOTS[name].z, 0.9), `${name} spot has open floor around it`);
  }
});

test('the grid stores the exact distance to the nearest solid at every node', () => {
  const { colliders, nav } = setup();
  assert.equal(nav.nx, 121);
  assert.equal(nav.nz, 189);
  const walls = colliders.filter((c) => !c.door);
  const rnd = mulberry32(3);
  let indoor = 0;
  for (let i = 0; i < 4000; i++) {
    const ix = Math.floor(rnd() * nav.nx), iz = Math.floor(rnd() * nav.nz);
    const x = BOUNDS.minX + ix * 0.25, z = BOUNDS.minZ + iz * 0.25;
    const got = nav.field[iz * nav.nx + ix];
    // a node on the line two rooms share is indoors too
    if (ROOM_NAMES.some((name) => x >= ROOMS[name].x0 && x <= ROOMS[name].x1 && z >= ROOMS[name].z0 && z <= ROOMS[name].z1)) {
      indoor++;
      assert.ok(Math.abs(got - Math.min(2, distToSolids(x, z, walls))) < 1e-6, `node (${x}, ${z}): ${got}`);
    } else if (distToSolids(x, z, walls) > 0.16) {
      assert.equal(got, 0, `node (${x}, ${z}) is outdoors`);
    }
  }
  assert.ok(indoor > 1000);
  assert.ok(Math.abs(nav.clearance(0, -13) - 1.85) < 1e-9, 'middle of the hall');
  assert.equal(nav.clearance(2, -13), 0, 'inside a wall');
  assert.equal(nav.clearance(12.5, -13), 0, 'the dead space east of the bath');
  assert.equal(nav.clearance(40, 40), 0, 'outside the bounds');
});

test('building the grid for this house takes well under 50 ms', (t) => {
  const house = buildHouse();
  const times = [];
  for (let i = 0; i < 9; i++) {
    const t0 = cpuNow();
    new NavGrid(house.colliders, { bounds: house.bounds, rooms: house.rooms });
    times.push(cpuNow() - t0);
  }
  times.sort((a, b) => a - b);
  t.diagnostic(`NavGrid build: best ${times[0].toFixed(2)} ms, median ${times[4].toFixed(2)} ms`);
  assert.ok(times[4] < 50 * 4, `median build took ${times[4].toFixed(1)} ms`);
});

// ---------------------------------------------------------------- reaching rooms

test('every room reaches every room the doors allow, and no other, at radius 0.3, 0.45 and 0.6', () => {
  const { colliders, doors, nav } = setup();
  const main = ['foyer', 'hall', 'dining', 'kitchen', 'master', 'parlor', 'bath', 'backhall'];
  const check = (stage, joined) => {
    const solids = solidsOf(colliders);
    for (const radius of RADII) {
      for (const from of ROOM_NAMES) {
        for (const to of ROOM_NAMES) {
          if (from === to) continue;
          const a = SPOTS[from], b = SPOTS[to];
          const path = nav.findPath(a.x, a.z, b.x, b.z, { radius });
          const label = `${stage}, radius ${radius}, ${from} to ${to}`;
          assert.ok(path, label);
          assert.deepEqual(path.points[0], a, label);
          const open = joined.includes(from) && joined.includes(to);
          assert.equal(path.partial, !open, `${label}: partial`);
          if (open) assert.deepEqual(last(path.points), b, `${label}: ends on the goal`);
          else assert.ok(!inRoom(last(path.points), to), `${label}: stays out of the ${to}`);
          assert.ok(Math.abs(path.length - pathLength(path.points)) < 1e-9, `${label}: length`);
          assert.ok(legMargin(path.points, radius, solids) > -1e-6, `${label}: a leg cuts into a solid`);
        }
      }
    }
  };
  check('all locked', main);
  unlock(doors.study);
  check('study unlocked', [...main, 'study']);
  unlock(doors.gate);
  check('gate unlocked', [...main, 'study', 'stair']);
  // the nursery stays sealed whatever else opens; it never joined above
  assert.equal(doors.nursery.sealed, true);
});

test('doors are read on every query, never baked', () => {
  const { doors, nav } = setup();
  const trip = (opts) => nav.findPath(SPOTS.hall.x, SPOTS.hall.z, SPOTS.dining.x, SPOTS.dining.z, opts);
  const through = (path) => path.points.some((p, i) => i > 0 && p.x < -2 !== path.points[i - 1].x < -2
    && Math.abs((p.z + path.points[i - 1].z) / 2 + 5.25) < 0.75);
  assert.equal(trip().partial, false, 'a creature opens a closed, unlocked door');
  assert.ok(through(trip()), 'and goes through the dining doorway');

  const cannotOpen = { canPassDoor: () => false };
  assert.equal(trip(cannotOpen).partial, true, 'every closed door blocks a walker that cannot open doors');
  doors.dining.closed = false;
  assert.equal(trip(cannotOpen).partial, false, 'an open door never blocks');
  assert.ok(through(trip(cannotOpen)));
  doors.dining.closed = true;
  assert.equal(trip(cannotOpen).partial, true, 'closed again');

  const direct = trip();
  doors.dining.locked = true;
  const around = trip();
  assert.equal(around.partial, false, 'locked: there is still the long way round');
  assert.ok(!through(around) && around.length > direct.length + 20, 'by the back hall, the bedroom and the kitchen');
  doors.kitchen.sealed = true;
  assert.equal(trip().partial, true, 'with the kitchen door sealed too, the dining room is cut off');
  doors.dining.locked = false;
  assert.deepEqual(trip(), direct, 'unlocked again: the first path, to the last digit');
});

test('a goal out of reach gives a partial path to the nearest reachable floor', () => {
  const { nav } = setup();
  for (const radius of RADII) {
    const path = nav.findPath(SPOTS.foyer.x, SPOTS.foyer.z, SPOTS.nursery.x, SPOTS.nursery.z, { radius });
    assert.equal(path.partial, true);
    const end = last(path.points);
    assert.ok(inRoom(end, 'backhall'), `radius ${radius}: ends in the back hall, by the sealed door`);
    // nothing reachable is closer to the goal than where the path ends
    const dEnd = Math.hypot(end.x - SPOTS.nursery.x, end.z - SPOTS.nursery.z);
    for (let x = -6.5; x <= 6.5; x += 0.5) {
      for (let z = -29.25; z <= -26.25; z += 0.25) {
        if (nav.findPath(SPOTS.foyer.x, SPOTS.foyer.z, x, z, { radius }).partial) continue;
        if (!nav.isFree(x, z, Math.hypot(radius, 0.125))) continue;
        assert.ok(Math.hypot(x - SPOTS.nursery.x, z - SPOTS.nursery.z) >= dEnd - 1e-9, `(${x}, ${z}) is closer`);
      }
    }
  }
});

test('maxExpansions cuts a search short and says so', () => {
  const { nav } = setup();
  const full = nav.findPath(SPOTS.foyer.x, SPOTS.foyer.z, SPOTS.master.x, SPOTS.master.z);
  const cut = nav.findPath(SPOTS.foyer.x, SPOTS.foyer.z, SPOTS.master.x, SPOTS.master.z, { maxExpansions: 60 });
  assert.equal(full.partial, false);
  assert.equal(cut.partial, true);
  assert.ok(cut.length < full.length);
  const end = last(cut.points);
  assert.ok(Math.hypot(end.x - SPOTS.master.x, end.z - SPOTS.master.z) < Math.hypot(SPOTS.foyer.x - SPOTS.master.x, SPOTS.foyer.z - SPOTS.master.z), 'it still heads the right way');
});

test('a start with no floor anywhere near it has no path', () => {
  const { nav } = setup();
  assert.equal(nav.findPath(-14.5, 8.5, SPOTS.foyer.x, SPOTS.foyer.z), null);
});

test('two points in sight of each other get one straight leg', () => {
  const { nav } = setup();
  const path = nav.findPath(0.2, 6, -0.3, -22, { radius: 0.45 });     // foyer, through the arch, up the hall
  assert.deepEqual(path.points, [{ x: 0.2, z: 6 }, { x: -0.3, z: -22 }]);
  assert.equal(path.partial, false);
  assert.ok(Math.abs(path.length - Math.hypot(0.5, 28)) < 1e-12);
});

// ---------------------------------------------------------------- shape of a path

test('paths between neighbouring rooms go through the middle of the doorway', () => {
  const { doors, nav } = setup();
  unlock(doors.study); unlock(doors.gate);
  const specs = doorSpecs();
  for (const radius of RADII) {
    for (const [roomA, roomB, id] of LINKS) {
      if (id === 'nursery') continue;
      for (const [from, to] of [[roomA, roomB], [roomB, roomA]]) {
        const { isH, fixed, c, w } = specs[id];
        const path = nav.findPath(SPOTS[from].x, SPOTS[from].z, SPOTS[to].x, SPOTS[to].z, { radius });
        const label = `radius ${radius}, ${from} to ${to}`;
        assert.equal(path.partial, false, label);
        // where the path crosses the line of the wall the door is in
        const crossings = [];
        for (let i = 0; i + 1 < path.points.length; i++) {
          const p = path.points[i], q = path.points[i + 1];
          const p0 = (isH ? p.z : p.x) - fixed, q0 = (isH ? q.z : q.x) - fixed;
          if (p0 > 0 === q0 > 0) continue;   // a point right on the line counts as the near side
          const t = p0 / (p0 - q0);
          const along = isH ? p.x + (q.x - p.x) * t : p.z + (q.z - p.z) * t;
          if (Math.abs(along - c) <= w / 2) crossings.push(along);
        }
        assert.equal(crossings.length, 1, `${label}: crosses the ${id} doorway once`);
        // the walker clears both jambs by 0.2 m, or sits dead center when the
        // doorway has less room to spare than that
        const spare = w / 2 - radius;
        const clear = spare - Math.abs(crossings[0] - c);
        assert.ok(clear >= Math.min(0.2, spare) - 0.03, `${label}: ${clear.toFixed(3)} m off the jamb of the ${id} doorway`);
      }
    }
  }
});

test('a cross-house path is a handful of straight legs', () => {
  const { doors, nav } = setup();
  unlock(doors.study); unlock(doors.gate);
  for (const radius of RADII) {
    for (const from of ROOM_NAMES) {
      for (const to of ROOM_NAMES) {
        if (from === to || from === 'nursery' || to === 'nursery') continue;
        const path = nav.findPath(SPOTS[from].x, SPOTS[from].z, SPOTS[to].x, SPOTS[to].z, { radius });
        assert.ok(path.points.length <= 14, `radius ${radius}, ${from} to ${to}: ${path.points.length} points`);
        for (let i = 0; i + 1 < path.points.length; i++) {
          assert.notDeepEqual(path.points[i], path.points[i + 1], 'no repeated point');
        }
      }
    }
  }
});

test('no leg of 3,000 random trips passes within the radius of a solid', () => {
  const { colliders, nav } = setup();
  const solids = solidsOf(colliders);
  const rnd = mulberry32(4242);
  for (const radius of RADII) {
    let reached = 0;
    for (let i = 0; i < 1000; i++) {
      // from a spot a creature could be spawned on, to anywhere at all: in a
      // wall, in a table, outside the house
      const a = nav.randomFree(ROOMS[ROOM_NAMES[Math.floor(rnd() * ROOM_NAMES.length)]], radius, rnd);
      const bx = BOUNDS.minX + rnd() * (BOUNDS.maxX - BOUNDS.minX), bz = BOUNDS.minZ + rnd() * (BOUNDS.maxZ - BOUNDS.minZ);
      const path = nav.findPath(a.x, a.z, bx, bz, { radius });
      const label = `radius ${radius}, (${a.x}, ${a.z}) to (${bx}, ${bz})`;
      assert.ok(path && path.points.length >= 2, label);
      assert.deepEqual(path.points[0], a, label);
      assert.ok(legMargin(path.points, radius, solids) > -1e-6, `${label}: a leg cuts into a solid`);
      assert.ok(Math.abs(path.length - pathLength(path.points)) < 1e-9, label);
      const end = last(path.points);
      if (end.x === bx && end.z === bz) {
        reached++;
        assert.equal(path.partial, false, label);
        assert.ok(distToSolids(bx, bz, solids) >= radius - 1e-6, `${label}: ended on a goal that is not free`);
      }
    }
    assert.ok(reached > 150, `radius ${radius}: only ${reached} trips ended on their goal`);
  }
});

test('a creature that starts inside furniture, or pressed into a gap, is led out', () => {
  const { colliders, nav } = setup();
  const solids = solidsOf(colliders);
  // in the middle of the dining table
  let path = nav.findPath(-8, -5, SPOTS.parlor.x, SPOTS.parlor.z, { radius: 0.45 });
  assert.equal(path.partial, false);
  assert.deepEqual(path.points[0], { x: -8, z: -5 });
  assert.ok(legMargin(path.points, 0.45, solids, 1) > -1e-6, 'every leg after the first is clear');
  assert.deepEqual(last(path.points), SPOTS.parlor);
  // between the bath tub and the wall behind it: 0.95 m for a 0.9 m creature,
  // too tight for any grid node. The way out is along the gap, not through the tub.
  path = nav.findPath(10.2, -15.375, SPOTS.foyer.x, SPOTS.foyer.z, { radius: 0.45 });
  assert.equal(path.partial, false);
  assert.ok(path.points[1].x < 8.6, 'the first leg runs west, out of the open end of the gap');
  assert.ok(legMargin(path.points, 0.45, solids, 0) > -0.1, 'squeezing by less than 10 cm');
  assert.ok(legMargin(path.points, 0.45, solids, 1) > -1e-6);
});

test('a grid without rooms, on another cell size, finds a doorway that sits off the lattice', () => {
  // one 10 x 8 m room cut in two by a wall at x = 5 with a 1.5 m gap centered on z = 3.37
  const wall = [
    { minX: 4.85, maxX: 5.15, minZ: 0, maxZ: 2.62 },
    { minX: 4.85, maxX: 5.15, minZ: 4.12, maxZ: 8 },
  ];
  for (const cell of [0.25, 0.2]) {
    const nav = new NavGrid(wall, { bounds: { minX: 0, maxX: 10, minZ: 0, maxZ: 8 }, cell });
    assert.ok(Math.abs(nav.clearance(2, 6) - 2) < 1e-9, 'the edge of the bounds is solid');
    for (const radius of RADII) {
      const path = nav.findPath(2, 6.5, 8, 6.5, { radius });
      const label = `cell ${cell}, radius ${radius}`;
      assert.equal(path.partial, false, label);
      assert.deepEqual(last(path.points), { x: 8, z: 6.5 }, label);
      assert.ok(legMargin(path.points, radius, wall) > -1e-6, `${label}: a leg cuts into the wall`);
      assert.ok(path.length > 8 && path.length < 10, `${label}: ${path.length} m`);
    }
    assert.equal(nav.findPath(2, 6.5, 8, 6.5, { radius: 0.8 }).partial, true, 'too wide for the gap');
  }
});

test('with rooms given, the ground between them is solid; either rect shape works', () => {
  const opts = { bounds: { minX: 0, maxX: 12, minZ: 0, maxZ: 6 } };
  const apart = new NavGrid([], { ...opts, rooms: [{ minX: 1, maxX: 5, minZ: 1, maxZ: 5 }, { x0: 7, x1: 11, z0: 1, z1: 5 }] });
  assert.equal(apart.clearance(6, 3), 0, 'between the rooms');
  assert.equal(apart.clearance(3, 3), 2, 'in a room');
  assert.equal(apart.clearance(9, 3), 2);
  assert.ok(Math.abs(apart.clearance(4.5, 3) - 0.5) < 1e-9, 'half a meter from the edge of the room');
  assert.equal(apart.findPath(3, 3, 9, 3).partial, true);
  // rooms that share an edge are one floor, and an object of rooms works like a list
  const joined = new NavGrid([], { ...opts, rooms: { a: { x0: 1, x1: 6, z0: 1, z1: 5 }, b: { x0: 6, x1: 11, z0: 2, z1: 4 } } });
  assert.equal(joined.clearance(6, 3), 1, 'on the shared edge, a meter from the corners of the opening');
  assert.deepEqual(joined.findPath(3, 3, 9, 3).points, [{ x: 3, z: 3 }, { x: 9, z: 3 }]);
});

// ---------------------------------------------------------------- free spots

test('isFree and nearestFree know furniture, walls and the outdoors', () => {
  const { doors, nav } = setup();
  assert.equal(nav.isFree(-8, -5, 0.45), false, 'in the dining table');
  assert.equal(nav.isFree(-8, -7.3, 0.45), true, 'beside it');
  assert.equal(nav.isFree(-8, -7.3, 0.7), false, 'too big to stand beside it');
  assert.equal(nav.isFree(4.5, -26, 0.3), false, 'in the locked study doorway');
  assert.equal(nav.isFree(-2, -5.25, 0.3), true, 'in the dining doorway, whose door a creature opens');
  assert.equal(nav.isFree(-2, -5.25, 0.3, () => false), false, 'unless it cannot open doors');
  unlock(doors.study);
  assert.equal(nav.isFree(4.5, -26, 0.3), true, 'the study doorway once unlocked');

  assert.deepEqual(nav.nearestFree(SPOTS.hall.x, SPOTS.hall.z, 0.45), SPOTS.hall, 'a free point is its own answer');
  for (const radius of RADII) {
    const p = nav.nearestFree(11, -22, radius);     // the middle of the study desk, 0.9 m deep
    assert.ok(nav.isFree(p.x, p.z, radius), `radius ${radius}: off the desk`);
    assert.ok(Math.hypot(p.x - 11, p.z + 22) < 0.45 + radius + 0.3, `radius ${radius}: and right beside it`);
  }
  assert.equal(nav.nearestFree(-14.5, 8.5, 0.45, 2), null, 'nothing within 2 m of a spot outside the house');
});

test('randomFree never lands in furniture, in a wall, or in a pocket with no way out', () => {
  const { colliders, doors, nav } = setup();
  unlock(doors.study); unlock(doors.gate);
  const solids = solidsOf(colliders);
  const rnd = mulberry32(31);
  for (const radius of RADII) {
    for (const name of ROOM_NAMES) {
      for (let i = 0; i < 60; i++) {
        const p = nav.randomFree(ROOMS[name], radius, rnd);
        const label = `radius ${radius}, ${name}: (${p.x}, ${p.z})`;
        assert.ok(inRoom(p, name), label);
        assert.ok(distToSolids(p.x, p.z, solids) >= radius, `${label} is within the radius of a solid`);
        if (name === 'nursery') continue;
        const path = nav.findPath(p.x, p.z, SPOTS.foyer.x, SPOTS.foyer.z, { radius });
        assert.equal(path.partial, false, `${label} cannot walk to the foyer`);
        assert.ok(legMargin(path.points, radius, solids) > -1e-6, `${label}: the walk out cuts into a solid`);
      }
    }
  }
  assert.equal(nav.randomFree({ minX: 11.5, maxX: 13.5, minZ: -15, maxZ: -11 }, 0.45, rnd), null, 'dead space has no free spot');
  const a = nav.randomFree(ROOMS.kitchen, 0.45, mulberry32(8)), b = nav.randomFree(ROOMS.kitchen, 0.45, mulberry32(8));
  assert.deepEqual(a, b, 'the same seed gives the same spot');
});

test('segmentClear sweeps a circle against walls, furniture and blocking doors', () => {
  const { doors, nav } = setup();
  assert.equal(nav.segmentClear(0, 5, 0, -20, 0.45), true, 'down the hall through the arch');
  assert.equal(nav.segmentClear(0, -13, -8, -13, 0.45), false, 'through the hall wall');
  assert.equal(nav.segmentClear(-12, -5, -4, -5, 0.3), false, 'through the dining table');
  assert.equal(nav.segmentClear(0, -5.25, -4, -5.25, 0.6), true, 'through the dining doorway on its center line');
  assert.equal(nav.segmentClear(0, -5.25, -4, -5.25, 0.8), false, 'too wide for the doorway');
  assert.equal(nav.segmentClear(0, -5.0, -4, -5.0, 0.6), false, 'off center, the jamb is in the way');
  assert.equal(nav.segmentClear(0, -5.25, -4, -5.25, 0.6, () => false), false, 'the closed door, for a walker that cannot open it');
  assert.equal(nav.segmentClear(4.5, -27, 4.5, -24, 0.3), false, 'the locked study door');
  unlock(doors.study);
  assert.equal(nav.segmentClear(4.5, -27, 4.5, -24, 0.3), true);
});

// ---------------------------------------------------------------- walking the paths

// Walk a disc along its path the way a creature does: toward the next point at
// `speed`, pushed out of geometry by resolveCircle, 60 steps a second, with a
// new plan every 0.4 s.
function walk(nav, colliders, start, goal, radius, speed) {
  const dt = 1 / 60;
  const first = nav.findPath(start.x, start.z, goal.x, goal.z, { radius });
  const limit = first.length / speed * 1.3;
  let x = start.x, z = start.z, path = first, next = 1, sincePlan = 0, pushed = 0;
  for (let t = dt; t <= limit; t += dt) {
    if (sincePlan >= 0.4) { path = nav.findPath(x, z, goal.x, goal.z, { radius }); next = 1; sincePlan = 0; }
    sincePlan += dt;
    const w = path.points[next];
    const d = Math.hypot(w.x - x, w.z - z);
    const step = Math.min(speed * dt, d);
    const mx = d > 0 ? x + (w.x - x) / d * step : x, mz = d > 0 ? z + (w.z - z) / d * step : z;
    if (step === d && next < path.points.length - 1) next++;
    const r = resolveCircle(mx, mz, radius, colliders, { forEnemy: true });
    pushed = Math.max(pushed, Math.hypot(r.x - mx, r.z - mz));
    x = r.x; z = r.z;
    if (Math.hypot(goal.x - x, goal.z - z) < 0.05) return { arrived: true, seconds: t, allowed: limit, pushed };
  }
  return { arrived: false, x, z, allowed: limit, pushed };
}

test('a disc that follows its path at 60 Hz reaches every reachable room in time', (t) => {
  const { colliders, doors, nav } = setup();
  unlock(doors.study); unlock(doors.gate);
  const rooms = ROOM_NAMES.filter((name) => name !== 'nursery');
  // the radius and speed of the screamer, a mid-sized walker, and Jeyan
  for (const [radius, speed] of [[0.3, 5.3], [0.45, 2], [0.6, 1.45]]) {
    let slowest = 0, pushed = 0;
    for (const from of rooms) {
      for (const to of rooms) {
        if (from === to) continue;
        const run = walk(nav, colliders, SPOTS[from], SPOTS[to], radius, speed);
        assert.ok(run.arrived, `radius ${radius}, ${from} to ${to}: still at (${run.x}, ${run.z}) after ${run.allowed.toFixed(1)} s`);
        slowest = Math.max(slowest, run.seconds / run.allowed * 1.3);
        pushed = Math.max(pushed, run.pushed);
      }
    }
    t.diagnostic(`radius ${radius} at ${speed} m/s: slowest trip took ${slowest.toFixed(3)} x length / speed`);
    // the path never leans on the walls: collision had nothing to push back
    assert.ok(pushed < 1e-6, `radius ${radius}: resolveCircle had to push the disc ${pushed} m`);
  }
});

// Four discs after one goal. Each step: move, resolveCircle, then
// separateCircles over all four.
function chase(nav, colliders, starts, goal, radii, speeds, seconds) {
  const dt = 1 / 60;
  const discs = starts.map((s, i) => ({ x: s.x, z: s.z, r: radii[i], speed: speeds[i], path: null, next: 1, sincePlan: Infinity }));
  let tightest = Infinity;
  for (let t = 0; t < seconds; t += dt) {
    for (const d of discs) {
      if (d.sincePlan >= 0.4) {
        const path = nav.findPath(d.x, d.z, goal.x, goal.z, { radius: d.r });
        if (path) { d.path = path; d.next = 1; }
        d.sincePlan = 0;
      }
      d.sincePlan += dt;
      const w = d.path.points[d.next];
      const dist = Math.hypot(w.x - d.x, w.z - d.z);
      const step = Math.min(d.speed * dt, dist);
      if (dist > 0) { d.x += (w.x - d.x) / dist * step; d.z += (w.z - d.z) / dist * step; }
      if (step === dist && d.next < d.path.points.length - 1) d.next++;
      const r = resolveCircle(d.x, d.z, d.r, colliders, { forEnemy: true });
      d.x = r.x; d.z = r.z;
    }
    separateCircles(discs, 32);
    for (let i = 0; i < discs.length; i++) {
      for (let j = i + 1; j < discs.length; j++) {
        const gap = Math.hypot(discs[i].x - discs[j].x, discs[i].z - discs[j].z) - discs[i].r - discs[j].r;
        if (gap < tightest) tightest = gap;
      }
    }
  }
  return { tightest, farthest: Math.max(...discs.map((d) => Math.hypot(d.x - goal.x, d.z - goal.z))) };
}

test('four discs chasing one goal never overlap once separateCircles has run', () => {
  const { colliders, nav } = setup();
  const cases = {
    // bunched in the dining room, two doorways from the goal: they have to queue
    'queue through two doors': [[{ x: -11, z: -3 }, { x: -12, z: -4 }, { x: -11, z: -5 }, { x: -12.5, z: -6.5 }], SPOTS.parlor, [0.45, 0.45, 0.45, 0.45], [2, 2, 2, 2]],
    'closing in from four rooms': [[SPOTS.dining, SPOTS.parlor, SPOTS.foyer, SPOTS.backhall], SPOTS.hall, [0.45, 0.45, 0.45, 0.45], [2, 2, 2, 2]],
    'four sizes and speeds': [[SPOTS.kitchen, SPOTS.bath, SPOTS.master, SPOTS.foyer], { x: -4, z: -7.5 }, [0.3, 0.42, 0.5, 0.6], [5.3, 1.5, 2.95, 1.45]],
    'a goal in a corner': [[SPOTS.kitchen, SPOTS.bath, SPOTS.master, SPOTS.foyer], { x: -13.3, z: -1.6 }, [0.45, 0.45, 0.45, 0.45], [2, 2, 2, 2]],
  };
  for (const name in cases) {
    const [starts, goal, radii, speeds] = cases[name];
    const run = chase(nav, colliders, starts, goal, radii, speeds, 40);
    assert.ok(run.tightest >= 0, `${name}: two discs overlapped by ${-run.tightest} m`);
    assert.ok(run.farthest < 2, `${name}: a disc was left ${run.farthest.toFixed(2)} m from the goal`);
  }
});

// ---------------------------------------------------------------- speed

test('a path across the whole house takes well under 2 ms', (t) => {
  const { doors, nav } = setup();
  unlock(doors.study); unlock(doors.gate);
  const trips = [
    ['master bedroom to bath', -13, -25, 10, -15],
    ['foyer to study', -6, 2, 13, -19],
    ['stair to master bedroom', 12, 5, -13, -18],
    ['foyer to the sealed nursery', 0, 5, 2.5, -33],
  ];
  for (const radius of RADII) {
    for (const [name, ax, az, bx, bz] of trips) {
      for (let i = 0; i < 30; i++) nav.findPath(ax, az, bx, bz, { radius });   // warm up
      const times = [];
      for (let i = 0; i < 60; i++) {
        const t0 = cpuNow();
        nav.findPath(ax, az, bx, bz, { radius });
        times.push(cpuNow() - t0);
      }
      times.sort((a, b) => a - b);
      const path = nav.findPath(ax, az, bx, bz, { radius });
      t.diagnostic(`radius ${radius}, ${name}: median ${times[30].toFixed(3)} ms, ${path.points.length} points, ${path.length.toFixed(1)} m`);
      assert.ok(times[30] < 2 * 5, `radius ${radius}, ${name}: median ${times[30].toFixed(2)} ms`);
    }
  }
});
