// Attacks on src/core/geom.js: line of sight against a brute-force reference
// that walks every segment in 1 mm steps, and resolveCircle with the corners,
// seams and bad numbers a game will feed it sooner or later.
// `npm test` runs a slice; ATTACK_FULL=1 npm test runs all 200,000 segments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  segmentHit, losClear, resolveCircle, pointSegmentDistance, separateCircles, segmentBoxDistance, pointBoxDistance,
  EYE_HEIGHT,
} from '../src/core/geom.js';
import { mulberry32 } from './fixtures/house.js';
import { FULL, houses, boxSoup } from './fixtures/attack.js';

const SEGMENTS = FULL ? 200000 : 6000;
const EPS = 1e-9;   // a sample this close to a face may round to either side

function blocks(c) { return !(c.h != null && c.h < EYE_HEIGHT) && !(c.door && !c.door.closed); }

// Buckets of 0.5 m, so the reference only has to look at the boxes near a sample.
function bucketed(colliders) {
  const map = new Map();
  for (const c of colliders) {
    if (!blocks(c)) continue;
    for (let i = Math.floor(c.minX * 2) - 1; i <= Math.floor(c.maxX * 2) + 1; i++) {
      for (let j = Math.floor(c.minZ * 2) - 1; j <= Math.floor(c.maxZ * 2) + 1; j++) {
        const key = i * 4096 + j;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(c);
      }
    }
  }
  return map;
}

// How deep the deepest 1 mm sample of the segment sits in a box, up to the
// first one that is clearly inside: negative when no sample is in any box.
function sampledDepth(ax, az, bx, bz, map) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.001));
  let deepest = -Infinity;
  for (let k = 0; k <= n; k++) {
    const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
    const near = map.get(Math.floor(x * 2) * 4096 + Math.floor(z * 2));
    if (!near) continue;
    for (const c of near) {
      const d = Math.min(x - c.minX, c.maxX - x, z - c.minZ, c.maxZ - z);
      if (d > deepest) { deepest = d; if (d > EPS) return d; }
    }
  }
  return deepest;
}

// Does the segment touch the box? Another way than a slab test: the two overlap
// along x and along z, and the corners of the box are not all on one side.
function clips(ax, az, bx, bz, c) {
  if (Math.max(ax, bx) < c.minX - EPS || Math.min(ax, bx) > c.maxX + EPS) return false;
  if (Math.max(az, bz) < c.minZ - EPS || Math.min(az, bz) > c.maxZ + EPS) return false;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  const side = (x, z) => ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / len;
  const s = [side(c.minX, c.minZ), side(c.maxX, c.minZ), side(c.minX, c.maxZ), side(c.maxX, c.maxZ)];
  return Math.min(...s) <= EPS && Math.max(...s) >= -EPS;
}

const pickOf = (rnd, list) => list[Math.floor(rnd() * list.length)];

// one segment of each nasty kind, by turns
const KINDS = {
  free: (rnd, c, any) => [...any(), ...any()],
  short: (rnd, c, any) => { const [x, z] = any(); return [x, z, x + (rnd() - 0.5) * 2, z + (rnd() - 0.5) * 2]; },
  'along x': (rnd, c, any) => { const [x, z] = any(); return [x, z, any()[0], z]; },
  'along z': (rnd, c, any) => { const [x, z] = any(); return [x, z, x, any()[1]]; },
  'on a face': (rnd, c, any) => {
    const [p, q] = [any(), any()];
    if (rnd() < 0.5) { const x = rnd() < 0.5 ? c.minX : c.maxX; return [x, p[1], x, q[1]]; }
    const z = rnd() < 0.5 ? c.minZ : c.maxZ; return [p[0], z, q[0], z];
  },
  'past a corner': (rnd, c) => {
    // through a corner, give or take anything from nothing to 2 mm
    const off = pickOf(rnd, [0, 1e-12, 1e-6, 1e-3, 2e-3]) * (rnd() < 0.5 ? -1 : 1);
    const x = (rnd() < 0.5 ? c.minX : c.maxX) + off, z = rnd() < 0.5 ? c.minZ : c.maxZ;
    const a = rnd() * Math.PI * 2, u = rnd() * 6, v = rnd() * 6;
    return [x - Math.cos(a) * u, z - Math.sin(a) * u, x + Math.cos(a) * v, z + Math.sin(a) * v];
  },
  'from inside': (rnd, c, any) => [c.minX + rnd() * (c.maxX - c.minX), c.minZ + rnd() * (c.maxZ - c.minZ), ...any()],
  'zero length': (rnd, c, any) => {
    const [x, z] = rnd() < 0.5 ? any() : [c.minX + rnd() * (c.maxX - c.minX), c.minZ + rnd() * (c.maxZ - c.minZ)];
    return [x, z, x, z];
  },
  'almost along an axis': (rnd, c, any) => {
    const [x, z] = any(), tiny = pickOf(rnd, [5e-324, 1e-300, 1e-16, 1e-9]);
    return rnd() < 0.5 ? [x, z, x + tiny, any()[1]] : [x, z, any()[0], z + tiny];
  },
};

test('losClear agrees with a 1 mm walk along the segment, in both houses and in box soups', (t) => {
  const rnd = mulberry32(20261230);
  const scenes = [];
  for (const [name, h] of Object.entries(houses())) {
    h.doors.dining.closed = false; h.doors.bath.closed = false;
    scenes.push([name, h.colliders, h.bounds]);
  }
  for (let s = 0; s < 6; s++) {
    const boxes = boxSoup(100 + s);
    boxes.forEach((c, i) => { if (i % 7 === 0) c.h = 0.9; if (i % 9 === 0) c.door = { closed: i % 2 === 0 }; });
    scenes.push(['soup ' + s, boxes, { minX: -1, maxX: 23, minZ: -1, maxZ: 23 }]);
  }
  const kinds = Object.keys(KINDS);
  const maps = scenes.map(([, colliders]) => bucketed(colliders));
  const walls = scenes.map(([, colliders]) => colliders.filter(blocks));
  let blocked = 0, clear = 0, falseClear = 0, falseBlocked = 0, grazes = 0, oneWay = 0;
  for (let i = 0; i < SEGMENTS; i++) {
    const s = i % scenes.length, kind = kinds[Math.floor(i / scenes.length) % kinds.length];
    const [name, colliders, b] = scenes[s];
    const any = () => [b.minX + rnd() * (b.maxX - b.minX), b.minZ + rnd() * (b.maxZ - b.minZ)];
    const [ax, az, bx, bz] = KINDS[kind](rnd, pickOf(rnd, walls[s]), any);
    const sees = losClear(ax, az, bx, bz, colliders);
    const label = `${name}, ${kind}: (${ax}, ${az}) to (${bx}, ${bz})`;
    if (sees !== losClear(bx, bz, ax, az, colliders)) {
      // rounding may tip a line through the very point of a corner either way,
      // and nothing else: not a wall it goes into
      const gap = Math.min(...walls[s].map((c) => segmentBoxDistance(ax, az, bx, bz, c)));
      assert.ok(gap <= EPS && sampledDepth(ax, az, bx, bz, maps[s]) <= EPS, `${label}: sight is not the same both ways`);
      oneWay++;
    }
    const depth = sampledDepth(ax, az, bx, bz, maps[s]);
    if (sees) {
      clear++;
      if (depth > EPS) falseClear++;
      assert.ok(depth <= EPS, `${label}: clear, but a sample is ${depth} m inside a wall`);
    } else {
      blocked++;
      if (depth >= 0) continue;
      // no sample inside: only right if the segment clips a box between samples
      grazes++;
      const real = walls[s].some((c) => clips(ax, az, bx, bz, c));
      if (!real) falseBlocked++;
      assert.ok(real, `${label}: blocked, but it touches nothing`);
    }
  }
  t.diagnostic(`${SEGMENTS} segments: ${blocked} blocked, ${clear} clear, false clear ${falseClear}, false blocked ${falseBlocked}, ${grazes} clipped a corner between two samples, ${oneWay} exact corner touches that differ by direction`);
  assert.ok(blocked > SEGMENTS / 5 && clear > SEGMENTS / 5);
});

test('no line of sight slips through the seam where two boxes of a house meet', () => {
  for (const [name, h] of Object.entries(houses())) {
    let seams = 0;
    for (const d of h.colliders) {
      if (!d.door) continue;
      const alongX = d.maxX - d.minX > d.maxZ - d.minZ;
      for (const edge of alongX ? [d.minX, d.maxX] : [d.minZ, d.maxZ]) {
        const mid = alongX ? (d.minZ + d.maxZ) / 2 : (d.minX + d.maxX) / 2;
        // the edge itself, the numbers next to it, and a hair to either side
        for (const off of [0, 1e-15, -1e-15, 1e-13, -1e-13, 1e-9, -1e-9]) {
          const e = edge + off;
          const clear = alongX ? losClear(e, mid - 0.6, e, mid + 0.6, h.colliders) : losClear(mid - 0.6, e, mid + 0.6, e, h.colliders);
          assert.equal(clear, false, `${name}: through the seam at ${e} of the ${d.door.id} door`);
          seams++;
        }
      }
    }
    assert.equal(seams, 9 * 2 * 7);
  }
});

test('a closed door, an open one, and furniture on either side of eye height', () => {
  const door = { closed: true, locked: true, sealed: true };
  const wall = [{ minX: 0, maxX: 0.36, minZ: 0, maxZ: 1.5, door }];
  assert.equal(losClear(-1, 0.7, 1, 0.7, wall), false);
  door.closed = false;   // open wins, whatever else the flags say
  assert.equal(losClear(-1, 0.7, 1, 0.7, wall), true);
  const at = (h) => losClear(-1, 0, 1, 0, [{ minX: 0, maxX: 0.5, minZ: -1, maxZ: 1, h }]);
  assert.deepEqual([at(0), at(EYE_HEIGHT - 1e-9), at(EYE_HEIGHT), at(2.4), at(undefined), at(null)], [true, true, false, false, false, false]);
});

test('bad numbers never read as a clear line through a wall, and nothing throws', () => {
  const { colliders } = houses().fixture;
  for (const bad of [NaN, Infinity, -Infinity]) {
    for (let k = 0; k < 4; k++) {
      const p = [0, -13, -8, -13]; p[k] = bad;
      assert.equal(losClear(...p, colliders), false, `argument ${k} = ${bad}`);
      const hit = segmentHit(...p, colliders[1]);
      assert.ok(hit === -1 || (hit >= 0 && hit <= 1), `segmentHit gave ${hit} for argument ${k} = ${bad}`);
    }
  }
  assert.equal(segmentHit(1, 1, 1, 1, { minX: 0, maxX: 2, minZ: 0, maxZ: 2 }), 0);
  assert.deepEqual(pointSegmentDistance(3, 4, 0, 0, 0, 0), { d: 5, t: 0 });
});

test('resolveCircle leaves a disc clear of the walls from any spot it fits near', (t) => {
  const rnd = mulberry32(77);
  let worst = 0, resting = 0;
  for (const [name, h] of Object.entries(houses())) {
    for (const r of [0.3, 0.45, 0.6]) {
      for (let i = 0; i < (FULL ? 40000 : 4000); i++) {
        // a free spot, then one step of up to 0.27 m (5.3 m/s at 20 Hz) into whatever is there
        const x = h.bounds.minX + rnd() * 30, z = h.bounds.minZ + rnd() * 47;
        if (h.colliders.some((c) => pointBoxDistance(x, z, c) < r)) continue;
        const a = rnd() * Math.PI * 2, step = rnd() * 0.27;
        const p = resolveCircle(x + Math.cos(a) * step, z + Math.sin(a) * step, r, h.colliders);
        const label = `${name}, radius ${r}, (${x}, ${z}) plus ${step} m toward ${a}`;
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), label);
        assert.ok(Math.hypot(p.x - x, p.z - z) < step + 0.6, `${label}: thrown to (${p.x}, ${p.z})`);
        // it never ends up on the far side of anything
        assert.ok(h.colliders.every((c) => segmentHit(x, z, p.x, p.z, c) < 0), `${label}: pushed through to (${p.x}, ${p.z})`);
        worst = Math.max(worst, ...h.colliders.map((c) => r - pointBoxDistance(p.x, p.z, c)));
        resting++;
      }
    }
  }
  t.diagnostic(`${resting} steps, deepest overlap left after one call ${worst.toFixed(4)} m`);
});

test('separateCircles gives finite answers for piles, pins and empty lists', () => {
  assert.deepEqual(separateCircles([]), []);
  const pile = Array.from({ length: 20 }, () => ({ x: 1, z: 1, r: 0.4 }));
  pile[0].weight = Infinity; pile[1].weight = Infinity; pile[2].weight = 0;
  separateCircles(pile, 64);
  for (const c of pile) assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z), JSON.stringify(c));
});
