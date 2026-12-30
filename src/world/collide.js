// world/collide.js - the World's side of core/geom.js and core/nav.js: collision
// against the wall, door and furniture boxes, line of sight, the walkable grid
// and free spots on it, room lookup, and the room graph creatures path over.

import * as THREE from 'three';
import { ROOMS, LINKS, PLAYER_START } from './layout.js';
import { EYE_HEIGHT, losClear, resolveCircle, segmentHit } from '../core/geom.js';
import { NavGrid } from '../core/nav.js';

const CREATURE_RADII = [0.3, 0.45, 0.6];
const DOOR_REACH = 0.2;     // how far a door's box sticks out into a room, and a bit
const SPAWN_TRIES = 40;

export function collide(world, x, z, r, opts) {
  return resolveCircle(x, z, r, world.colliders, opts);
}

// Can (ax, az) see (bx, bz)? Walls and closed doors block. An open door does
// not, nor does a collider with a height h below eye level (1.2 m); one without
// h is full height. opts are those of losClear.
export function los(world, ax, az, bx, bz, opts) {
  return losClear(ax, az, bx, bz, world.colliders, opts);
}

// Where the segment from a to b first meets something los() stops at: t in
// [0, 1], or Infinity when it gets all the way.
export function firstHit(world, ax, az, bx, bz) {
  let first = Infinity;
  for (const c of world.colliders) {
    if ((c.door && !c.door.closed) || (c.h != null && c.h < EYE_HEIGHT)) continue;
    const t = segmentHit(ax, az, bx, bz, c);
    if (t >= 0 && t < first) first = t;
  }
  return first;
}

// the older question, asked with two vectors
export function lineBlocked(world, a, b) {
  return !los(world, a.x, a.z, b.x, b.z);
}

export function roomAt(x, z) {
  for (const name in ROOMS) {
    const r = ROOMS[name];
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return name;
  }
  return null;
}

// Bake world.nav from the colliders as they are now. Call it again after adding
// or moving furniture; doors need no rebake, their state is read live.
export function rebuildNav(world) {
  const rooms = Object.values(ROOMS);
  world.nav = new NavGrid(world.colliders, {
    rooms,
    bounds: {
      minX: Math.min(...rooms.map((r) => r.x0)) - 1, maxX: Math.max(...rooms.map((r) => r.x1)) + 1,
      minZ: Math.min(...rooms.map((r) => r.z0)) - 1, maxZ: Math.max(...rooms.map((r) => r.z1)) + 1,
    },
  });
  // the first path of each size is the slow one: take that hit now
  const from = PLAYER_START.pos, to = roomCenter('kitchen');
  for (const radius of CREATURE_RADII) world.nav.findPath(from.x, from.z, to.x, to.z, { radius });
}

// A random { x, z } in a room where a circle of `radius` fits, clear of walls,
// furniture and the doors in its doorways. With opts.minDistFrom { x, z, d } it
// is at least d away from (x, z); when no try manages that, the farthest one.
export function spawnPoint(world, name, radius = 0.45, opts = {}) {
  const r = ROOMS[name], inset = radius + DOOR_REACH;
  const rect = { x0: r.x0 + inset, x1: r.x1 - inset, z0: r.z0 + inset, z1: r.z1 - inset };
  const away = opts.minDistFrom;
  let best = null, bestD = -1;
  for (let i = 0; i < SPAWN_TRIES; i++) {
    const p = world.nav.randomFree(rect, radius);
    if (!p || !away) return p;
    const d = Math.hypot(p.x - away.x, p.z - away.z);
    if (d >= away.d) return p;
    if (d > bestD) { bestD = d; best = p; }
  }
  return best;
}

// How far a circle of `radius` walks from a to b; Infinity when it cannot.
export function pathDistance(world, ax, az, bx, bz, radius = 0.45) {
  const path = world.nav.findPath(ax, az, bx, bz, { radius });
  return path && !path.partial ? path.length : Infinity;
}

// a spot on the floor of a room with space for the biggest creature
export function randomPoint(world, name) {
  const room = ROOMS[name] ? name : 'hall';
  const p = spawnPoint(world, room, Math.max(...CREATURE_RADII));
  return p ? new THREE.Vector3(p.x, 0, p.z) : roomCenter(room);
}

export function roomCenter(name) {
  const r = ROOMS[name];
  return new THREE.Vector3((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
}

export function buildNav(world) {
  world.graph = {};
  world.linkPoint = {};
  for (const name in ROOMS) world.graph[name] = [];
  for (const [a, b, p, blocked] of LINKS) {
    if (blocked) continue;
    world.graph[a].push(b); world.graph[b].push(a);
    world.linkPoint[a + '|' + b] = new THREE.Vector3(p[0], 0, p[1]);
    world.linkPoint[b + '|' + a] = new THREE.Vector3(p[0], 0, p[1]);
  }
}

// BFS for the next room on the path; return the doorway point to steer to.
export function nextWaypoint(world, from, to) {
  const fr = roomAt(from.x, from.z) || nearestRoom(from);
  const tr = roomAt(to.x, to.z) || nearestRoom(to);
  if (fr === tr) return to.clone();
  // BFS (head pointer instead of Array.shift to stay linear)
  const prev = { [fr]: null }; const q = [fr]; let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    if (cur === tr) break;
    for (const nb of world.graph[cur]) if (!(nb in prev)) { prev[nb] = cur; q.push(nb); }
  }
  if (!(tr in prev)) return to.clone();
  // walk back from tr to find the first step out of fr
  let step = tr, parent = prev[tr];
  while (parent && parent !== fr) { step = parent; parent = prev[parent]; }
  const pt = world.linkPoint[fr + '|' + step];
  return pt ? pt.clone() : to.clone();
}

function nearestRoom(v) {
  let best = 'hall', bd = Infinity;
  for (const name in ROOMS) {
    const c = roomCenter(name);
    const d = c.distanceToSquared(v);
    if (d < bd) { bd = d; best = name; }
  }
  return best;
}
