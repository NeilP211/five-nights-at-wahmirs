// tests/fixtures/attack.js - what the two attack suites share: the houses they
// run on and the brute-force references they compare the core against.
import { buildHouse, BOUNDS, mulberry32 } from './house.js';
import { ROOMS, DOORS, wallColliders, doorSpecs } from '../../src/world/layout.js';

// ATTACK_FULL=1 runs the full fuzz counts (a few minutes)
export const FULL = process.env.ATTACK_FULL === '1';

// The floor plan the game loads, from src/world/layout.js: walls, then doors in
// their starting state. The layout has no furniture; pass the fixture's to add it.
export function buildLayoutHouse(furniture = []) {
  const colliders = wallColliders();
  const doors = {};
  for (const { id, isH, fixed, c, w } of Object.values(doorSpecs())) {
    if (DOORS.open.includes(id)) continue;
    const sealed = DOORS.sealed.includes(id);
    const door = { id, closed: true, locked: !!DOORS.locked[id] || sealed, sealed };
    const h = w / 2;
    colliders.push(isH
      ? { minX: c - h, maxX: c + h, minZ: fixed - 0.18, maxZ: fixed + 0.18, door }
      : { minX: fixed - 0.18, maxX: fixed + 0.18, minZ: c - h, maxZ: c + h, door });
    doors[id] = door;
  }
  return { colliders: [...colliders, ...furniture], doors, rooms: ROOMS, bounds: BOUNDS };
}

export function houses() {
  return { fixture: buildHouse(), layout: buildLayoutHouse() };
}

// Overlapping, touching, sliver-thin and tiny boxes thrown into a size x size field.
export function boxSoup(seed, n = 40, size = 20) {
  const rnd = mulberry32(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const thin = rnd() < 0.3;
    const w = thin ? 0.01 + rnd() * 0.05 : 0.2 + rnd() * 2.5;
    const d = thin || rnd() < 0.7 ? 0.2 + rnd() * 2.5 : 0.01 + rnd() * 0.05;
    const x = rnd() * size, z = rnd() * size;
    out.push({ minX: x, maxX: x + w, minZ: z, maxZ: z + d });
  }
  return out;
}
