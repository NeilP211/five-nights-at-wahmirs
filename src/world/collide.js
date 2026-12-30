// world/collide.js - collision against the wall, door and furniture boxes, line
// of sight, room lookup, and the room graph the creatures path over.

import * as THREE from 'three';
import { ROOMS, LINKS } from './layout.js';
import { losClear, resolveCircle } from '../core/geom.js';

export function collide(world, x, z, r, opts) {
  return resolveCircle(x, z, r, world.colliders, opts);
}

// Can (ax, az) see (bx, bz)? Walls and closed doors block. An open door does
// not, nor does a collider with a height h below eye level (1.2 m); one without
// h is full height. opts are those of losClear.
export function los(world, ax, az, bx, bz, opts) {
  return losClear(ax, az, bx, bz, world.colliders, opts);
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

export function randomPoint(name) {
  const r = ROOMS[name] || ROOMS.hall;
  return new THREE.Vector3(
    r.x0 + 1 + Math.random() * (r.x1 - r.x0 - 2),
    0,
    r.z0 + 1 + Math.random() * (r.z1 - r.z0 - 2),
  );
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
