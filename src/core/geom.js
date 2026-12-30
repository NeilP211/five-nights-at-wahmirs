// core/geom.js - plan-view geometry for collision, line of sight and crowd
// separation. Nothing here imports three.js or touches the DOM, so `npm test`
// (node --test) can load it. Every test is exact: no sampling along a segment.
//
// A collider is an axis-aligned box seen from above:
//   { minX, maxX, minZ, maxZ, door?, h? }
//   door  the door object ({ closed, locked, sealed }) when the box is a door
//   h     top height in meters; missing means full height (a wall)

export const EYE_HEIGHT = 1.2;

// separateCircles leaves a pair this far past touching, so rounding cannot
// make it read as overlapping again
const SEPARATION_SLOP = 1e-6;

// Where the segment a->b first enters the box grown by pad on every side.
// Returns the entry t in [0, 1] (0 when a is already inside) or -1 on a miss.
// A slab test, so it cannot step over a thin wall. Touching counts as a hit.
export function segmentHit(ax, az, bx, bz, box, pad = 0) {
  const minX = box.minX - pad, maxX = box.maxX + pad;
  const minZ = box.minZ - pad, maxZ = box.maxZ + pad;
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  if (dx === 0) {
    if (ax < minX || ax > maxX) return -1;
  } else {
    let ta = (minX - ax) / dx, tb = (maxX - ax) / dx;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  if (dz === 0) {
    if (az < minZ || az > maxZ) return -1;
  } else {
    let ta = (minZ - az) / dz, tb = (maxZ - az) / dz;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  return t0;
}

// Can a see b? Exact against every collider.
//   opts.eyeHeight   a collider with h below this never blocks (default 1.2);
//                    pass the lower of the two eyes when one of them crouches
//   opts.doorsBlock  closed doors block (default true); an open door never does
//   opts.ignore(c)   return true to skip a collider
export function losClear(ax, az, bx, bz, colliders, opts = {}) {
  const eye = opts.eyeHeight === undefined ? EYE_HEIGHT : opts.eyeHeight;
  const doorsBlock = opts.doorsBlock !== false;
  const ignore = opts.ignore;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.h != null && c.h < eye) continue;
    if (c.door && (!doorsBlock || !c.door.closed)) continue;
    if (ignore && ignore(c)) continue;
    if (segmentHit(ax, az, bx, bz, c) >= 0) return false;
  }
  return true;
}

// Push a circle out of the colliders: three relaxation passes over the list.
// Open doors do not block. With opts.forEnemy a closed door that is neither
// locked nor sealed does not block either (creatures open those themselves).
export function resolveCircle(x, z, r, colliders, opts = {}) {
  const forEnemy = !!opts.forEnemy;
  let px = x, pz = z;
  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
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
          // center inside the box: push out along the least penetration axis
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

// Squared distance from p to the segment a->b.
function pointSegDist2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

// Distance from p to the segment a->b, and t in [0, 1] of the nearest point.
export function pointSegmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  return { d: Math.hypot(ax + dx * t - px, az + dz * t - pz), t };
}

// Squared distance from p to a box given as four numbers (0 when inside).
export function pointBoxDist2(px, pz, minX, maxX, minZ, maxZ) {
  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
  const dz = pz < minZ ? minZ - pz : pz > maxZ ? pz - maxZ : 0;
  return dx * dx + dz * dz;
}

export function pointBoxDistance(px, pz, box) {
  return Math.sqrt(pointBoxDist2(px, pz, box.minX, box.maxX, box.minZ, box.maxZ));
}

// Squared distance between the segment a->b and a box (0 when they touch).
// Two convex shapes that do not touch are closest at a corner of one of them,
// so the answer is the smaller of: an end of the segment to the box, a corner
// of the box to the segment.
export function segBoxDist2(ax, az, bx, bz, minX, maxX, minZ, maxZ) {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1, hit = true;
  if (dx === 0) {
    if (ax < minX || ax > maxX) hit = false;
  } else {
    let ta = (minX - ax) / dx, tb = (maxX - ax) / dx;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) hit = false;
  }
  if (hit) {
    if (dz === 0) {
      if (az < minZ || az > maxZ) hit = false;
    } else {
      let ta = (minZ - az) / dz, tb = (maxZ - az) / dz;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) hit = false;
    }
    if (hit) return 0;
  }
  let best = pointBoxDist2(ax, az, minX, maxX, minZ, maxZ);
  let d = pointBoxDist2(bx, bz, minX, maxX, minZ, maxZ); if (d < best) best = d;
  d = pointSegDist2(minX, minZ, ax, az, bx, bz); if (d < best) best = d;
  d = pointSegDist2(maxX, minZ, ax, az, bx, bz); if (d < best) best = d;
  d = pointSegDist2(minX, maxZ, ax, az, bx, bz); if (d < best) best = d;
  d = pointSegDist2(maxX, maxZ, ax, az, bx, bz); if (d < best) best = d;
  return best;
}

export function segmentBoxDistance(ax, az, bx, bz, box) {
  return Math.sqrt(segBoxDist2(ax, az, bx, bz, box.minX, box.maxX, box.minZ, box.maxZ));
}

// Push overlapping circles apart, in place. list holds { x, z, r, weight? }.
// A heavier circle gives less ground (weight defaults to 1; Infinity pins it).
// Each pass visits every pair once and stops early when nothing overlaps.
export function separateCircles(list, iterations = 4) {
  const n = list.length;
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < n - 1; i++) {
      const a = list[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        const min = a.r + b.r;
        let dx = b.x - a.x, dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const wa = a.weight === undefined ? 1 : a.weight;
        const wb = b.weight === undefined ? 1 : b.weight;
        if (wa === Infinity && wb === Infinity) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-9) {
          // same spot: pick a direction from the pair so the result is repeatable
          const ang = (i * 7 + j * 13) * 2.399963;
          dx = Math.cos(ang); dz = Math.sin(ang); d = 0;
        } else {
          dx /= d; dz /= d;
        }
        const push = min - d + SEPARATION_SLOP;
        const shareA = wa === Infinity ? 0 : wb === Infinity ? 1 : wb / (wa + wb);
        a.x -= dx * push * shareA; a.z -= dz * push * shareA;
        b.x += dx * push * (1 - shareA); b.z += dz * push * (1 - shareA);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return list;
}
