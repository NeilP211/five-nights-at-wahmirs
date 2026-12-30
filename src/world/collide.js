// world/collide.js - collision against the wall, door and furniture boxes, line
// of sight, room lookup, and the room graph the creatures path over.

import * as THREE from 'three';
import { ROOMS, LINKS } from './layout.js';

export function collide(world, x, z, r, opts = {}) {
  const forEnemy = !!opts.forEnemy;
  let px = x, pz = z;
  for (let iter = 0; iter < 3; iter++) {
    for (const c of world.colliders) {
      const door = c.door;
      if (door) {
        if (!door.closed) continue;                  // open door does not block
        if (forEnemy && !door.locked && !door.sealed) continue; // enemies pass unlocked doors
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
          // center inside the box: push out along least penetration axis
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

export function lineBlocked(world, a, b) {
  // sample the segment against wall colliders (ignore doors/furniture for LOS)
  const steps = Math.max(2, Math.ceil(a.distanceTo(b) / 0.6));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    for (const c of world.colliders) {
      if (c.door) continue;
      if (x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05) return true;
    }
  }
  return false;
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
