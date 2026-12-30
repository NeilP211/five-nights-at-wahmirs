// Tests for the plan-view geometry in src/core/geom.js (run with `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  segmentHit, losClear, resolveCircle, pointSegmentDistance, pointBoxDistance,
  segmentBoxDistance, separateCircles,
} from '../src/core/geom.js';
import { buildHouse, ROOMS, mulberry32 } from './fixtures/house.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const box = (minX, maxX, minZ, maxZ, extra) => ({ minX, maxX, minZ, maxZ, ...extra });
const isWall = (c) => !c.door && c.h == null;

// ---------------------------------------------------------------- segmentHit

test('segmentHit returns where the segment enters the box', () => {
  const b = box(2, 3, -1, 1);
  assert.ok(near(segmentHit(0, 0, 4, 0, b), 0.5));
  assert.ok(near(segmentHit(4, 0, 0, 0, b), 0.25));
  assert.ok(near(segmentHit(2.5, -3, 2.5, 3, b), 1 / 3));
  assert.equal(segmentHit(2.5, 0, 9, 9, b), 0, 'starting inside is a hit at 0');
  assert.equal(segmentHit(2.5, 0, 2.5, 0, b), 0, 'a point inside the box');
});

test('segmentHit misses what it should miss', () => {
  const b = box(2, 3, -1, 1);
  assert.equal(segmentHit(0, 0, 1.9, 0, b), -1, 'stops short');
  assert.equal(segmentHit(0, 2, 4, 2, b), -1, 'runs past the side');
  assert.equal(segmentHit(0, 0, 0, 5, b), -1, 'parallel and outside');
  assert.equal(segmentHit(0, 3, 3.9, 1.1, b), -1, 'clips past the corner');
  assert.equal(segmentHit(5, 5, 5, 5, b), -1, 'a point outside the box');
});

test('segmentHit counts touching as a hit and grows the box by pad', () => {
  const b = box(2, 3, -1, 1);
  assert.ok(near(segmentHit(0, 0, 2, 0, b), 1), 'ends on the face');
  assert.ok(segmentHit(0, 1, 4, 1, b) >= 0, 'slides along the face');
  assert.equal(segmentHit(0, 1.4, 4, 1.4, b), -1);
  assert.ok(near(segmentHit(0, 1.4, 4, 1.4, b, 0.5), 0.375), 'pad 0.5 reaches it at x = 1.5');
});

test('segmentHit cannot step over a wall, however thin or however long the segment', () => {
  const rnd = mulberry32(11);
  for (let i = 0; i < 5000; i++) {
    const half = 0.0005 + rnd() * 0.15;
    const wall = box(-half, half, -3, 3);
    const z = (rnd() - 0.5) * 5.9;
    const slope = (rnd() - 0.5) * 6;
    const reach = 0.2 + rnd() * 200;
    const t = segmentHit(-reach, z - slope * reach, reach, z + slope * reach, wall);
    assert.ok(t > 0 && t < 0.5, `case ${i}: crossed the wall center, got ${t}`);
  }
});

// ---------------------------------------------------------------- distances

test('pointSegmentDistance gives the distance and where along the segment', () => {
  let r = pointSegmentDistance(1, 2, 0, 0, 4, 0);
  assert.ok(near(r.d, 2) && near(r.t, 0.25));
  r = pointSegmentDistance(-3, 4, 0, 0, 4, 0);
  assert.ok(near(r.d, 5) && r.t === 0, 'clamped to the start');
  r = pointSegmentDistance(7, 4, 0, 0, 4, 0);
  assert.ok(near(r.d, 5) && r.t === 1, 'clamped to the end');
  r = pointSegmentDistance(3, 4, 0, 0, 0, 0);
  assert.ok(near(r.d, 5) && r.t === 0, 'a segment with no length');
});

test('pointBoxDistance is zero inside and exact outside', () => {
  const b = box(0, 2, 0, 1);
  assert.equal(pointBoxDistance(1, 0.5, b), 0);
  assert.ok(near(pointBoxDistance(3, 0.5, b), 1));
  assert.ok(near(pointBoxDistance(5, 5, b), 5));
});

test('segmentBoxDistance matches a brute force over 2,000 random segments', () => {
  const rnd = mulberry32(23);
  for (let i = 0; i < 2000; i++) {
    const x = (rnd() - 0.5) * 6, z = (rnd() - 0.5) * 6;
    const b = box(x, x + 0.1 + rnd() * 3, z, z + 0.1 + rnd() * 3);
    const ax = (rnd() - 0.5) * 12, az = (rnd() - 0.5) * 12;
    const bx = (rnd() - 0.5) * 12, bz = (rnd() - 0.5) * 12;
    const got = segmentBoxDistance(ax, az, bx, bz, b);
    let brute = Infinity;
    const steps = 4000;
    for (let k = 0; k <= steps; k++) {
      const d = pointBoxDistance(ax + (bx - ax) * k / steps, az + (bz - az) * k / steps, b);
      if (d < brute) brute = d;
    }
    assert.ok(got <= brute + 1e-9, `case ${i}: ${got} is more than the sampled ${brute}`);
    assert.ok(brute - got < 0.005, `case ${i}: ${got} is well under the sampled ${brute}`);
    assert.equal(got === 0, segmentHit(ax, az, bx, bz, b) >= 0, `case ${i}: zero exactly when it hits`);
  }
});

// ---------------------------------------------------------------- line of sight

test('10,000 pairs on opposite sides of a wall are never in line of sight', () => {
  const { colliders } = buildHouse();
  const walls = colliders.filter(isWall);
  const rnd = mulberry32(2024);
  for (let i = 0; i < 10000; i++) {
    const w = walls[Math.floor(rnd() * walls.length)];
    const alongX = w.maxX - w.minX > w.maxZ - w.minZ;
    // a point on the wall's center line, then one point each side of it on a
    // line through that point, at least 0.2 m off the wall
    const s = 0.02 + rnd() * 0.96;
    const cx = alongX ? w.minX + (w.maxX - w.minX) * s : (w.minX + w.maxX) / 2;
    const cz = alongX ? (w.minZ + w.maxZ) / 2 : w.minZ + (w.maxZ - w.minZ) * s;
    const slope = Math.tan((rnd() - 0.5) * 2.6);          // up to 75 degrees off square
    const o1 = 0.2 + rnd() * 6, o2 = 0.2 + rnd() * 6;
    const ax = alongX ? cx + slope * o1 : cx + o1, az = alongX ? cz + o1 : cz + slope * o1;
    const bx = alongX ? cx - slope * o2 : cx - o2, bz = alongX ? cz - o2 : cz - slope * o2;
    // doors open, low furniture ignored: only the walls can be what blocks
    assert.equal(losClear(ax, az, bx, bz, colliders, { doorsBlock: false }), false,
      `pair ${i}: (${ax}, ${az}) sees (${bx}, ${bz}) through a wall`);
    assert.equal(losClear(bx, bz, ax, az, colliders, { doorsBlock: false }), false, `pair ${i}, reversed`);
  }
});

test('pairs in one room with nothing between them always see each other', () => {
  const { colliders } = buildHouse();
  const blockers = colliders.filter((c) => c.h == null || c.h >= 1.2);
  const rnd = mulberry32(77);
  let checked = 0;
  for (const name in ROOMS) {
    const r = ROOMS[name];
    const pick = () => [r.x0 + 0.25 + rnd() * (r.x1 - r.x0 - 0.5), r.z0 + 0.25 + rnd() * (r.z1 - r.z0 - 0.5)];
    for (let i = 0; i < 400; i++) {
      const [ax, az] = pick(), [bx, bz] = pick();
      // the oracle: walk the segment in 1 cm steps and demand 2 cm of air
      // around every step, so nothing that blocks sight can be on the segment
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.01);
      let open = true;
      for (let k = 0; k <= steps && open; k++) {
        const x = ax + (bx - ax) * k / steps, z = az + (bz - az) * k / steps;
        for (const c of blockers) if (pointBoxDistance(x, z, c) < 0.02) { open = false; break; }
      }
      if (!open) continue;
      checked++;
      assert.equal(losClear(ax, az, bx, bz, colliders), true, `${name}: (${ax}, ${az}) cannot see (${bx}, ${bz})`);
    }
  }
  assert.ok(checked > 3000, `only ${checked} open pairs were checked`);
});

test('a closed door blocks sight and the same door open does not', () => {
  const { colliders, doors } = buildHouse();
  // from the hall into the dining room, straight through the dining doorway
  const args = [0, -5.25, -6, -5.25, colliders];
  assert.equal(losClear(...args), false, 'closed');
  assert.equal(losClear(...args, { doorsBlock: false }), true, 'closed, but doors told not to block');
  doors.dining.closed = false;
  assert.equal(losClear(...args), true, 'open');
  // the open arch between the foyer and the hall never had a door
  assert.equal(losClear(0, 4, 0, -10, colliders), true);
});

test('a 0.9 m table does not block sight and a 2.4 m wardrobe does', () => {
  const table = box(-1, 1, -0.5, 0.5, { h: 0.9 });
  const wardrobe = box(-0.7, 0.7, -0.35, 0.35, { h: 2.4 });
  assert.equal(losClear(0, -3, 0, 3, [table]), true);
  assert.equal(losClear(0, -3, 0, 3, [wardrobe]), false);
  assert.equal(losClear(0, -3, 0, 3, [table], { eyeHeight: 0.8 }), false, 'a crouched eye is below the table top');
  assert.equal(losClear(0, -3, 0, 3, [box(-1, 1, -0.5, 0.5, { h: 1.2 })]), false, 'a top at eye height blocks');
  assert.equal(losClear(0, -3, 0, 3, [box(-1, 1, -0.5, 0.5)]), false, 'no h means full height');
});

test('in the house: across the dining table yes, past the parlor wardrobe no', () => {
  const { colliders } = buildHouse();
  assert.equal(losClear(-8, -2.5, -8, -8, colliders), true, 'over the table and two chairs');
  assert.equal(losClear(11, -8.4, 13.5, -8.4, colliders), false, 'the wardrobe stands between');
});

test('losClear skips whatever opts.ignore says to skip', () => {
  const { colliders, doors } = buildHouse();
  const args = [0, 3.5, 10, 3.5, colliders];    // foyer to the stair landing, through the gate
  assert.equal(losClear(...args), false);
  assert.equal(losClear(...args, { ignore: (c) => !!c.door && c.door.isGate }), true, 'bars can be seen through');
  assert.equal(doors.gate.closed, true, 'the gate itself was not touched');
});

// ---------------------------------------------------------------- resolveCircle

// World.collide as it stood in src/world.js before it moved to geom.js
function oldCollide(colliders, x, z, r, opts = {}) {
  const forEnemy = !!opts.forEnemy;
  let px = x, pz = z;
  for (let iter = 0; iter < 3; iter++) {
    for (const c of colliders) {
      const door = c.door;
      if (door) {
        if (!door.closed) continue;
        if (forEnemy && !door.locked && !door.sealed) continue;
      }
      const cx = Math.max(c.minX, Math.min(px, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pz, c.maxZ));
      const dx = px - cx, dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          px = cx + (dx / d) * r; pz = cz + (dz / d) * r;
        } else {
          const toL = px - c.minX, toR = c.maxX - px, toD = pz - c.minZ, toU = c.maxZ - pz;
          const m = Math.min(toL, toR, toD, toU);
          if (m === toL) px = c.minX - r; else if (m === toR) px = c.maxX + r;
          else if (m === toD) pz = c.minZ - r; else pz = c.maxZ + r;
        }
      }
    }
  }
  return { x: px, z: pz };
}

test('resolveCircle gives exactly what World.collide gave, on 20,000 random circles', () => {
  const { colliders, doors } = buildHouse();
  doors.kitchen.closed = false;
  const rnd = mulberry32(5);
  for (let i = 0; i < 20000; i++) {
    const x = -15 + rnd() * 30, z = -38 + rnd() * 47, r = 0.2 + rnd() * 0.5;
    const opts = i % 2 ? { forEnemy: true } : {};
    assert.deepEqual(resolveCircle(x, z, r, colliders, opts), oldCollide(colliders, x, z, r, opts));
  }
});

test('resolveCircle pushes a circle out of a wall and leaves a free one alone', () => {
  const { colliders } = buildHouse();
  assert.deepEqual(resolveCircle(0, -13, 0.4, colliders), { x: 0, z: -13 });
  const p = resolveCircle(1.7, -13, 0.4, colliders);       // the hall's east wall face is at 1.85
  assert.ok(near(p.x, 1.45) && near(p.z, -13));
  const q = resolveCircle(2.05, -13, 0.4, colliders);      // center inside the wall
  assert.ok(near(Math.abs(q.x - 2), 0.55) && near(q.z, -13), 'out through the nearer face');
});

test('resolveCircle: doors stop the player, and stop a creature only when locked or sealed', () => {
  const { colliders, doors } = buildHouse();
  const inDining = [-2, -5.25, 0.4, colliders];   // standing in the dining doorway
  assert.notDeepEqual(resolveCircle(...inDining), { x: -2, z: -5.25 }, 'closed door pushes the player');
  assert.deepEqual(resolveCircle(...inDining, { forEnemy: true }), { x: -2, z: -5.25 }, 'creatures open it');
  doors.dining.closed = false;
  assert.deepEqual(resolveCircle(...inDining), { x: -2, z: -5.25 }, 'open door blocks nobody');
  const inStudy = [4.5, -26, 0.4, colliders];     // the locked study door
  assert.notDeepEqual(resolveCircle(...inStudy, { forEnemy: true }), { x: 4.5, z: -26 });
  doors.study.locked = false;
  assert.deepEqual(resolveCircle(...inStudy, { forEnemy: true }), { x: 4.5, z: -26 });
});

// ---------------------------------------------------------------- separateCircles

test('separateCircles pushes two overlapping circles apart evenly', () => {
  const list = [{ x: 0, z: 0, r: 0.5 }, { x: 0.6, z: 0, r: 0.5 }];
  separateCircles(list);
  assert.ok(near(list[0].x, -0.2, 1e-5) && near(list[1].x, 0.8, 1e-5));
  assert.ok(list[1].x - list[0].x >= 1, 'no longer overlapping');
  assert.equal(list[0].z, 0);
});

test('separateCircles leaves circles that do not overlap alone', () => {
  const list = [{ x: 0, z: 0, r: 0.4 }, { x: 1, z: 0, r: 0.4 }, { x: 0, z: 3, r: 0.4 }];
  separateCircles(list, 8);
  assert.deepEqual(list, [{ x: 0, z: 0, r: 0.4 }, { x: 1, z: 0, r: 0.4 }, { x: 0, z: 3, r: 0.4 }]);
});

test('separateCircles: the heavier circle gives less ground and Infinity pins it', () => {
  const list = [{ x: 0, z: 0, r: 0.5, weight: 3 }, { x: 0.6, z: 0, r: 0.5, weight: 1 }];
  separateCircles(list);
  assert.ok(near(list[0].x, -0.1, 1e-5) && near(list[1].x, 0.9, 1e-5));
  const pinned = [{ x: 0, z: 0, r: 0.5, weight: Infinity }, { x: 0.6, z: 0, r: 0.5 }];
  separateCircles(pinned);
  assert.equal(pinned[0].x, 0);
  assert.ok(pinned[1].x >= 1);
});

test('separateCircles splits circles that sit on the same spot', () => {
  const list = [{ x: 2, z: 2, r: 0.3 }, { x: 2, z: 2, r: 0.3 }, { x: 2, z: 2, r: 0.3 }];
  separateCircles(list, 32);
  for (const c of list) assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z));
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      assert.ok(Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z) >= 0.6, `${i} and ${j} still overlap`);
    }
  }
});

test('separateCircles untangles a crowd of twelve', () => {
  const rnd = mulberry32(9);
  const list = [];
  for (let i = 0; i < 12; i++) list.push({ x: rnd() * 1.5, z: rnd() * 1.5, r: 0.3 + rnd() * 0.3 });
  separateCircles(list, 200);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const d = Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z);
      assert.ok(d >= list[i].r + list[j].r, `${i} and ${j} overlap by ${list[i].r + list[j].r - d}`);
    }
  }
});
