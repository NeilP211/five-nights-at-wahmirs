// Attacks on src/core/nav.js: paths against a 5 cm flood fill and its shortest
// ways, doors flipped at random against a freshly built grid, bad input, and
// discs that chase a walking target out of every awkward spot of the house.
// `npm test` runs a slice; ATTACK_FULL=1 npm test runs every count in full.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NavGrid } from '../src/core/nav.js';
import { resolveCircle, segmentBoxDistance, pointBoxDistance } from '../src/core/geom.js';
import { buildHouse, doorSpecs, SPOTS, mulberry32 } from './fixtures/house.js';
import { FULL, FineFlood, buildLayoutHouse, houses } from './fixtures/attack.js';

// CPU time this process has used, in milliseconds. Unlike the wall clock it does
// not run while another program has the processor, so the speed limits below
// hold on a busy machine too.
const cpuNow = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

const RADII = [0.3, 0.45, 0.6];
const gridOf = (h) => new NavGrid(h.colliders, { bounds: h.bounds, rooms: h.rooms });
const shut = (d) => d.closed && (d.locked || d.sealed);
const solidsOf = (h) => h.colliders.filter((c) => !c.door || shut(c.door));
const last = (list) => list[list.length - 1];
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];

function distToSolids(x, z, solids) {
  let best = Infinity;
  for (const c of solids) best = Math.min(best, pointBoxDistance(x, z, c));
  return best;
}

// how much closer than the radius the path comes to a solid, at worst (exact)
function deepestCut(points, radius, solids, firstLeg = 0) {
  let worst = -Infinity;
  for (let i = firstLeg; i + 1 < points.length; i++) {
    for (const c of solids) {
      worst = Math.max(worst, radius - segmentBoxDistance(points[i].x, points[i].z, points[i + 1].x, points[i + 1].z, c));
    }
  }
  return worst;
}

// no NaN, no stray numbers, and the length is the length
function assertSane(path, label) {
  assert.ok(path.points.length >= 2, `${label}: ${path.points.length} points`);
  let len = 0;
  path.points.forEach((p, i) => {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `${label}: point ${i} is (${p.x}, ${p.z})`);
    if (i > 0) len += Math.hypot(p.x - path.points[i - 1].x, p.z - path.points[i - 1].z);
  });
  assert.ok(Math.abs(len - path.length) < 1e-9, `${label}: length ${path.length}, legs add up to ${len}`);
}

// ---------------------------------------------------------------- 2. paths

test('random trips: a path wherever a flood fill finds one, clear, whole and short', (t) => {
  const starts = FULL ? 500 : 12, goals = FULL ? 10 : 25;   // 5,000 pairs per house and radius, or 300
  for (const [name, h] of Object.entries(houses())) {
    h.doors.study.locked = false;      // the gate and the nursery stay shut
    const nav = gridOf(h), solids = solidsOf(h);
    for (const radius of RADII) {
      const flood = new FineFlood(h, radius, solids);
      const rnd = mulberry32(6000 + radius * 100);
      // a free point anywhere, off the grid, and the grid point it belongs to
      const pick = () => {
        for (;;) {
          const cell = flood.cells[Math.floor(rnd() * flood.cells.length)], at = flood.at(cell);
          const x = at.x + (rnd() - 0.5) * 0.05, z = at.z + (rnd() - 0.5) * 0.05;
          if (distToSolids(x, z, solids) >= radius) return { x, z, cell };
        }
      };
      let joined = 0, apart = 0, long = 0, longest = 0, worst = -Infinity, ratios = 0;
      for (let s = 0; s < starts; s++) {
        const a = pick(), dist = flood.distances(a.cell);
        for (let g = 0; g < goals; g++) {
          const b = pick();
          const label = `${name}, radius ${radius}, (${a.x}, ${a.z}) to (${b.x}, ${b.z})`;
          const path = nav.findPath(a.x, a.z, b.x, b.z, { radius });
          assert.ok(path, `${label}: no path at all`);
          assertSane(path, label);
          assert.deepEqual(path.points[0], { x: a.x, z: a.z }, `${label}: starts elsewhere`);
          const cut = deepestCut(path.points, radius, solids);
          worst = Math.max(worst, cut);
          assert.ok(cut < 1e-6, `${label}: a leg cuts ${cut} m into a solid`);
          const end = last(path.points);
          if (dist[b.cell] < Infinity) {
            joined++;
            assert.equal(path.partial, false, `${label}: partial, but the flood fill gets there`);
            assert.deepEqual(end, { x: b.x, z: b.z }, `${label}: stops short of a goal that is free`);
            const ref = dist[b.cell];
            ratios += path.length / Math.max(ref, 0.05);
            // a corner is taken 0.2 m wide of the jamb, which is a large share of a
            // short trip: past 15% only when it is that, and never by much
            if (path.length > ref * 1.15 + 0.1) { long++; longest = Math.max(longest, path.length - ref); }
          } else {
            apart++;
            assert.equal(path.partial, true, `${label}: not partial, but the flood fill does not get there`);
            // as close as the flood fill gets, give or take the spacing of the nodes
            if (g > 4) continue;
            let best = Infinity;
            for (const c of flood.cells) if (dist[c] < Infinity) { const p = flood.at(c); best = Math.min(best, Math.hypot(p.x - b.x, p.z - b.z)); }
            const off = Math.hypot(end.x - b.x, end.z - b.z);
            assert.ok(off < best + 0.45, `${label}: ends ${off} m from the goal, ${best} m was possible`);
          }
        }
      }
      t.diagnostic(`${name}, radius ${radius}: ${joined} joined, ${apart} apart, deepest cut ${worst.toExponential(1)} m, mean length ${(ratios / joined).toFixed(3)} of the 5 cm grid's, ${long} over 15% (by ${longest.toFixed(2)} m at most)`);
      assert.ok(joined > starts * goals / 3 && apart > 0);
      assert.ok(long <= joined * 0.01, `${name}, radius ${radius}: ${long} of ${joined} paths are over 15% longer than need be`);
      assert.ok(longest < 2, `${name}, radius ${radius}: a detour of ${longest} m`);
    }
  }
});

test('a gap that falls between two rows of nodes is found, down to the width of the walker', () => {
  const bounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 8 };
  for (const radius of RADII) {
    for (const spare of [0.3, 0.1, 0.02, 1e-6]) {
      for (let c = 3; c < 3.5; c += 0.03) {
        for (const thick of [0.3, 2.1]) {
          const half = radius + spare / 2;
          const wall = [
            { minX: 5 - thick / 2, maxX: 5 + thick / 2, minZ: 0, maxZ: c - half },
            { minX: 5 - thick / 2, maxX: 5 + thick / 2, minZ: c + half, maxZ: 8 },
          ];
          const label = `radius ${radius}, ${spare} m to spare, centered on ${c}, wall ${thick} m thick`;
          const nav = new NavGrid(wall, { bounds });
          const path = nav.findPath(2, 6.5, 8, 6.5, { radius });
          assert.equal(path.partial, false, label);
          assert.ok(deepestCut(path.points, radius, wall) < 1e-6, `${label}: cuts a corner`);
          assert.equal(nav.findPath(2, 6.5, 8, 6.5, { radius: half + 0.001 }).partial, true, `${label}: and a wider walker does not fit`);
        }
      }
    }
  }
});

// The spots the first version of the grid got wrong.
test('goals and starts behind the furniture', () => {
  const h = buildHouse(), nav = gridOf(h), solids = solidsOf(h);
  const cases = [
    [0.45, 4.7, -11, 13.4, -9.1, 'behind the parlor wardrobe'],
    [0.45, -0.3, -21.1, -2.6, -24.45, 'behind the bedroom wardrobe'],
    [0.6, 5.9, -5.75, 9.5, -1.95, 'behind the sofa'],
    [0.6, -12.75, -24.75, -8.75, -24.85, 'past the head of the bed'],
    [0.45, 13.4, -8.95, -13.1, -6.6, 'out from behind the parlor wardrobe'],
    [0.6, 6.25, -27, 11.9, -4.85, 'out of the corner behind the note in the back hall'],
  ];
  for (const [radius, ax, az, bx, bz, label] of cases) {
    const path = nav.findPath(ax, az, bx, bz, { radius });
    assert.equal(path.partial, false, label);
    assert.deepEqual(last(path.points), { x: bx, z: bz }, label);
    assert.ok(deepestCut(path.points, radius, solids) < 1e-6, `${label}: a leg cuts into the furniture`);
  }
  assert.ok(nav.findPath(-12.75, -24.75, -8.75, -24.85, { radius: 0.6 }).length < 5, 'not all the way round the bed');
});

// ---------------------------------------------------------------- 3. doors

test('door flags flipped at random: every answer is the one a new grid gives', (t) => {
  let crossings = 0;
  for (const [name, h] of Object.entries(houses())) {
    const nav = gridOf(h), ids = Object.keys(h.doors), rooms = Object.keys(SPOTS);
    const rnd = mulberry32(99);
    for (let i = 0; i < (FULL ? 3000 : 250); i++) {
      const door = h.doors[ids[Math.floor(rnd() * ids.length)]];
      const flag = ['closed', 'locked', 'sealed'][Math.floor(rnd() * 3)];
      door[flag] = !door[flag];
      const able = new Set(ids.filter(() => rnd() < 0.5));
      const canPassDoor = i % 3 === 0 ? (d) => able.has(d.id) : undefined;
      const passes = canPassDoor || ((d) => !d.locked && !d.sealed);
      const radius = RADII[i % 3];
      const a = SPOTS[rooms[Math.floor(rnd() * rooms.length)]], b = SPOTS[rooms[Math.floor(rnd() * rooms.length)]];
      const label = `${name}, flip ${i} (${door.id}.${flag} = ${door[flag]}), (${a.x}, ${a.z}) to (${b.x}, ${b.z})`;
      const path = nav.findPath(a.x, a.z, b.x, b.z, { radius, canPassDoor });
      assert.deepEqual(path, gridOf(h).findPath(a.x, a.z, b.x, b.z, { radius, canPassDoor }), label);
      const blocking = h.colliders.filter((c) => !c.door || (c.door.closed && !passes(c.door)));
      assert.ok(deepestCut(path.points, radius, blocking) < 1e-6, `${label}: goes through a door that is shut to it`);
      for (const c of h.colliders) if (c.door && deepestCut(path.points, radius, [c]) > radius - 1e-9) crossings++;
    }
  }
  t.diagnostic(`${crossings} doorways crossed on the way`);
  assert.ok(crossings > 100);
});

test('each flag of each door counts on the very next query', () => {
  const links = { dining: ['hall', 'dining'], parlor: ['hall', 'parlor'], kitchen: ['dining', 'kitchen'], bath: ['parlor', 'bath'], masterK: ['kitchen', 'master'], masterB: ['master', 'backhall'], study: ['study', 'backhall'], gate: ['foyer', 'stair'], nursery: ['backhall', 'nursery'] };
  for (const [name, h] of Object.entries(houses())) {
    const nav = gridOf(h);
    for (const [id, [from, to]] of Object.entries(links)) {
      const d = h.doors[id], c = h.colliders.find((k) => k.door === d), a = SPOTS[from], b = SPOTS[to];
      const uses = (opts) => deepestCut(nav.findPath(a.x, a.z, b.x, b.z, { radius: 0.3, ...opts }).points, 0.3, [c]) > 0.3 - 1e-9;
      const before = { ...d };
      // radius 0.3: a chair leaves no more than that beside the nursery door
      for (const [closed, locked, sealed] of [[1, 0, 0], [1, 1, 0], [0, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 0]]) {
        d.closed = !!closed; d.locked = !!locked; d.sealed = !!sealed;
        const label = `${name}, ${id}: closed ${closed}, locked ${locked}, sealed ${sealed}`;
        const open = !closed || (!locked && !sealed);
        assert.equal(uses(), open, label);
        assert.equal(uses({ canPassDoor: () => false }), !closed, `${label}, for a walker that opens nothing`);
        assert.equal(uses({ canPassDoor: (k) => k === d }), true, `${label}, for a walker with a way through this one`);
        assert.equal(nav.segmentClear(a.x, a.z, a.x, a.z), true);
      }
      Object.assign(d, before);
    }
  }
});

// ---------------------------------------------------------------- 4. bad input

test('starts and goals in walls, in furniture, out of the house, and not even numbers', () => {
  const spots = [
    ['the hall', 0, -13], ['a wall', 2, -13], ['a wall corner', -14, -26], ['the seam of two walls', 11, -9.7], ['the dining table', -8, -5],
    ['the bed', -11, -22.5], ['the sealed doorway', 0, -29.5], ['the sealed room', 2.5, -33], ['the dead space by the bath', 12.5, -13],
    ['a gap too tight to stand in', -8, -4.1], ['behind the sink', 2.4, -10.1], ['outside', -14.5, 8.5], ['far away', 1e4, -1e4], ['very far away', 1e300, 1e300],
    ['the edge of the grid', -15, -38], ['the corner of the grid', 15, 9], ['minus zero', -0, -0],
    ['NaN', NaN, -13], ['NaN z', 0, NaN], ['Infinity', Infinity, 0], ['minus Infinity', 0, -Infinity], ['nothing', undefined, undefined],
  ];
  for (const [name, h] of Object.entries(houses())) {
    const nav = gridOf(h), solids = solidsOf(h);
    for (const [from, ax, az] of spots) {
      for (const [to, bx, bz] of spots) {
        for (const radius of [0, ...RADII, 1.4, 5]) {
          for (const maxExpansions of [undefined, 1e15, Infinity, 1, 0, -1, NaN]) {
            const label = `${name}, radius ${radius}, ${maxExpansions} expansions, from ${from} to ${to}`;
            const t0 = cpuNow();
            const path = nav.findPath(ax, az, bx, bz, { radius, maxExpansions });
            assert.ok(cpuNow() - t0 < 400, `${label}: hangs`);
            if (!Number.isFinite(ax + az + bx + bz)) { assert.equal(path, null, label); continue; }
            if (!path) continue;
            assertSane(path, label);
            assert.deepEqual(path.points[0], { x: ax, z: az }, label);
            if (radius) assert.ok(deepestCut(path.points, radius, solids, 1) < 1e-6, `${label}: a leg after the first cuts into a solid`);
            const end = last(path.points);
            if (!path.partial && distToSolids(bx, bz, solids) >= radius && nav.isFree(bx, bz, radius)) {
              assert.deepEqual(end, { x: bx, z: bz }, `${label}: says it gets there, and does not`);
            }
          }
        }
      }
      for (const bad of [nav.nearestFree(ax, az, 0.45), nav.nearestFree(ax, az, 0.45, Infinity)]) {
        assert.ok(bad === null || nav.isFree(bad.x, bad.z, 0.45), `${name}: nearestFree from ${from}`);
      }
      assert.equal(typeof nav.isFree(ax, az, 0.45), 'boolean');
    }
    // from the hall every spot that is a number has an answer, however far
    const far = nav.findPath(0, -13, 1e4, -1e4);
    assert.equal(far.partial, true);
    assert.ok(last(far.points).x > 6 && last(far.points).z < -25, `${name}: heads for the far corner, not (${last(far.points).x}, ${last(far.points).z})`);
    assert.equal(nav.randomFree({ minX: NaN, maxX: 1, minZ: 0, maxZ: 1 }), null);
    assert.equal(nav.randomFree({ minX: 50, maxX: 60, minZ: 50, maxZ: 60 }), null);
  }
});

test('start equals goal, and goals in pockets the walker does not fit', () => {
  const h = buildHouse(), nav = gridOf(h);
  for (const radius of RADII) {
    for (const s of Object.values(SPOTS)) {
      const path = nav.findPath(s.x, s.z, s.x, s.z, { radius });
      assert.deepEqual(path, { points: [{ x: s.x, z: s.z }, { x: s.x, z: s.z }], length: 0, partial: false });
    }
    // between the table and the chair 0.5 m from it: stop where the gap opens
    const path = nav.findPath(0, -13, -8, -4.1, { radius });
    const end = last(path.points);
    assert.ok(nav.isFree(end.x, end.z, radius));
    assert.ok(Math.hypot(end.x + 8, end.z + 4.1) < 3, `radius ${radius}: ends at (${end.x}, ${end.z})`);
  }
  // a pocket with room to stand and no way in: 1 x 1 m inside, walled round
  const box = [
    { minX: 4, maxX: 6, minZ: 4, maxZ: 4.5 }, { minX: 4, maxX: 6, minZ: 5.5, maxZ: 6 },
    { minX: 4, maxX: 4.5, minZ: 4, maxZ: 6 }, { minX: 5.5, maxX: 6, minZ: 4, maxZ: 6 },
  ];
  const shutIn = new NavGrid(box, { bounds: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 } });
  for (const radius of [0.3, 0.45, 0.5]) {
    assert.equal(shutIn.findPath(1, 1, 5, 5, { radius }).partial, true, `radius ${radius}: in`);
    assert.equal(shutIn.findPath(5, 5, 1, 1, { radius }).partial, true, `radius ${radius}: out`);
  }
});

// ---------------------------------------------------------------- 5. the chase

const LOOP = ['foyer', 'hall', 'parlor', 'bath', 'parlor', 'hall', 'dining', 'kitchen', 'master', 'backhall', 'study', 'backhall', 'hall'];

// where a target walking the loop at 1 m/s is on every frame, from stop `first`
function targetTrack(nav, first, hz, seconds) {
  const track = [];
  let stop = first, { x, z } = SPOTS[LOOP[stop]], path = null, next = 1;
  for (let f = 0; f <= seconds * hz; f++) {
    track.push({ x, z });
    for (let left = 1 / hz; left > 1e-9;) {
      if (!path) {
        stop = (stop + 1) % LOOP.length;
        path = nav.findPath(x, z, SPOTS[LOOP[stop]].x, SPOTS[LOOP[stop]].z, { radius: 0.3 }).points; next = 1;
      }
      const w = path[next], d = Math.hypot(w.x - x, w.z - z), step = Math.min(left, d);
      if (d > 0) { x += (w.x - x) / d * step; z += (w.z - z) / d * step; }
      left -= step;
      if (step === d && ++next === path.length) path = null;
    }
  }
  return track;
}

// Every awkward place to start from: pressed against both jambs of each doorway
// on both sides and inside it, in room corners, around and inside every piece of
// furniture, on the lines rooms share.
function awkwardStarts(h, r) {
  const starts = [];
  for (const name in SPOTS) starts.push([name, SPOTS[name].x, SPOTS[name].z]);
  for (const { id, isH, fixed, c, w } of Object.values(doorSpecs())) {
    const add = (along, across) => starts.push([`${id} doorway`, isH ? along : across, isH ? across : along]);
    add(c, fixed);
    for (const s of [-1, 1]) {
      for (const side of [-1, 1]) {
        for (const [across, along] of [[r + 0.15, 0], [r + 0.15, 0.3], [r + 0.1, -0.1], [0, -r], [0.15, 0.05 - r], [0.15 + r * 0.7, -r * 0.7]]) {
          add(c + s * (w / 2 + along), fixed + side * across);
        }
      }
    }
  }
  for (const [name, q] of Object.entries(h.rooms)) {
    const g = 0.15 + r;
    for (const x of [q.x0 + g, q.x1 - g]) for (const z of [q.z0 + g, q.z1 - g]) starts.push([`${name} corner`, x, z]);
    for (const x of [q.x0, q.x1, (q.x0 + q.x1) / 2]) for (const z of [q.z0, q.z1, (q.z0 + q.z1) / 2]) starts.push([`${name} boundary`, x, z]);
  }
  for (const c of h.colliders) {
    if (c.h == null) continue;
    for (const x of [c.minX - r, c.maxX + r, (c.minX + c.maxX) / 2]) {
      for (const z of [c.minZ - r, c.maxZ + r, (c.minZ + c.maxZ) / 2]) starts.push([`beside a ${c.kind}`, x, z]);
    }
  }
  return starts;
}

// Chase the track from one start. Returns the time it came within 1.5 m (or
// null) and the first time it stalled: 2 s with under 0.3 m of ground covered
// while its path was longer than 2 m all along.
function chase(nav, h, start, track, r, speed, hz) {
  let { x, z } = start, path = null, next = 1, sincePlan = Infinity, caught = null, stalled = null;
  const past = [];
  for (let f = 0; f < track.length; f++) {
    const goal = track[f];
    if (sincePlan >= 0.4 - 1e-9) {
      path = nav.findPath(x, z, goal.x, goal.z, { radius: r }); next = 1; sincePlan = 0;
      assert.ok(path, `no path from (${x}, ${z})`);
    }
    sincePlan += 1 / hz;
    const w = path.points[next], d = Math.hypot(w.x - x, w.z - z), step = Math.min(speed / hz, d);
    if (d > 0) { x += (w.x - x) / d * step; z += (w.z - z) / d * step; }
    if (step === d && next < path.points.length - 1) next++;
    ({ x, z } = resolveCircle(x, z, r, h.colliders, { forEnemy: true }));
    let ahead = Math.hypot(path.points[next].x - x, path.points[next].z - z);
    for (let i = next; i + 1 < path.points.length; i++) ahead += Math.hypot(path.points[i + 1].x - path.points[i].x, path.points[i + 1].z - path.points[i].z);
    past.push({ x, z, ahead });
    if (past.length > 2 * hz + 1) past.shift();
    if (stalled === null && past.length > 2 * hz && Math.hypot(x - past[0].x, z - past[0].z) < 0.3 && past.every((p) => p.ahead > 2)) stalled = { t: f / hz, x, z };
    if (caught === null && Math.hypot(goal.x - x, goal.z - z) < 1.5) caught = f / hz;
    if (caught !== null && f / hz > caught + 3) break;
  }
  return { caught, stalled };
}

test('a disc chases a walking target down from every awkward spot, at 60 and at 20 Hz, and never stalls', (t) => {
  const every = FULL ? 1 : 9;
  for (const [name, h] of Object.entries(houses())) {
    h.doors.study.locked = false; h.doors.gate.locked = false;
    const nav = gridOf(h), solids = solidsOf(h);
    for (const hz of [60, 20]) {
      const tracks = [0, 3, 6, 9].map((first) => targetTrack(nav, first, hz, 40));
      for (const [radius, speed] of [[0.3, 5.3], [0.3, 2], [0.45, 2], [0.6, 2], [0.6, 1.45]]) {
        const flood = new FineFlood(h, radius, solids), home = flood.island(SPOTS.hall.x, SPOTS.hall.z);
        const all = awkwardStarts(h, radius);
        let ran = 0, moved = 0, shutIn = 0, slowest = 0, missed = 0;
        for (let i = hz === 60 ? 0 : 4; i < all.length; i += every) {
          const [what, sx, sz] = all[i];
          const label = `${name}, radius ${radius} at ${speed} m/s and ${hz} Hz, ${what} (${sx}, ${sz})`;
          let start = { x: sx, z: sz };
          // A disc that lands in a wall, or is still wedged once it has been
          // pushed out, is no start a creature has: spawn code uses nearestFree
          const out = resolveCircle(sx, sz, radius, h.colliders, { forEnemy: true });
          if (distToSolids(sx, sz, solids) < radius - 0.1 || distToSolids(out.x, out.z, solids) < radius - 1e-3) {
            start = nav.nearestFree(sx, sz, radius); moved++;
            assert.ok(start && nav.isFree(start.x, start.z, radius), `${label}: nearestFree has nothing`);
          }
          // in the sealed nursery, or in a pocket this disc cannot walk out of
          const at = resolveCircle(start.x, start.z, radius, h.colliders, { forEnemy: true });
          let island = 0;
          for (const ox of [0, 0.03, -0.03]) for (const oz of [0, 0.03, -0.03]) island = island || flood.island(at.x + ox, at.z + oz);
          if (island !== home) {
            assert.equal(nav.findPath(start.x, start.z, SPOTS.hall.x, SPOTS.hall.z, { radius }).partial, true, `${label}: shut in, and not told so`);
            shutIn++;
            continue;
          }
          const run = chase(nav, h, start, tracks[i % 4], radius, speed, hz);
          assert.equal(run.stalled, null, `${label}: stalled, ${JSON.stringify(run.stalled)}`);
          // at 1.45 m/s, half a meter a second faster than its prey, it may take
          // longer than this to close a lead; it still has to keep going
          if (run.caught === null) missed++;
          assert.ok(speed < 2 || run.caught !== null, `${label}: never came within 1.5 m`);
          slowest = Math.max(slowest, run.caught);
          ran++;
        }
        t.diagnostic(`${name}, radius ${radius} at ${speed} m/s, ${hz} Hz: ${ran} chases, none stalled, ${ran - missed} caught within 40 s, the slowest after ${slowest.toFixed(1)} s (${moved} starts moved by nearestFree, ${shutIn} shut in)`);
        assert.ok(ran > all.length / every / 2);
      }
    }
  }
});

// ---------------------------------------------------------------- 6. speed

test('build and query times over random pairs', (t) => {
  const pairs = FULL ? 5000 : 1000;
  for (const [name, h] of Object.entries(houses())) {
    const builds = [];
    let nav;
    for (let i = 0; i < 15; i++) { const t0 = cpuNow(); nav = gridOf(h); builds.push(cpuNow() - t0); }
    builds.sort((a, b) => a - b);
    t.diagnostic(`${name}: grid build p50 ${quantile(builds, 0.5).toFixed(2)} ms, max ${last(builds).toFixed(2)} ms`);
    assert.ok(quantile(builds, 0.5) < 50 * 4);
    const rnd = mulberry32(5), rooms = Object.values(h.rooms);
    for (const radius of RADII) {
      const spot = () => nav.randomFree(rooms[Math.floor(rnd() * rooms.length)], radius, rnd);
      const trips = Array.from({ length: pairs }, () => [spot(), spot()]);
      const times = [];
      for (const [a, b] of trips) {
        const t0 = cpuNow();
        nav.findPath(a.x, a.z, b.x, b.z, { radius });
        times.push(cpuNow() - t0);
      }
      times.sort((a, b) => a - b);
      // the first query after a door changes also works out the floor again
      const first = [];
      for (let i = 0; i < 21; i++) {
        h.doors.study.locked = !h.doors.study.locked;
        nav._floors.clear();
        const t0 = cpuNow();
        nav.findPath(-13, -25, 10, -13, { radius });
        first.push(cpuNow() - t0);
      }
      first.sort((a, b) => a - b);
      t.diagnostic(`${name}, radius ${radius}: ${pairs} queries, p50 ${quantile(times, 0.5).toFixed(3)}, p95 ${quantile(times, 0.95).toFixed(3)}, max ${last(times).toFixed(3)} ms; right after a door change ${quantile(first, 0.5).toFixed(2)} ms`);
      assert.ok(quantile(times, 0.95) < 2 * 5, `p95 ${quantile(times, 0.95)} ms`);
    }
  }
});

test('the layout with the fixture furniture is the fixture', () => {
  const f = buildHouse(), l = buildLayoutHouse(f.colliders.filter((c) => c.h != null));
  const plain = (h) => h.colliders.map((c) => [c.minX, c.maxX, c.minZ, c.maxZ, c.door ? c.door.id : ''].map((v) => (typeof v === 'number' ? v.toFixed(6) : v)).join(' ')).sort();
  assert.deepEqual(plain(l), plain(f));
});
