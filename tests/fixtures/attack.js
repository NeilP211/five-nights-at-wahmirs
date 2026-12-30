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

// A flood fill on a 5 cm grid, tested point by point against the exact boxes:
// which spots can a circle of this radius reach from which others?
export class FineFlood {
  constructor(house, radius, solids) {
    const step = this.step = 0.05, b = house.bounds;
    this.minX = b.minX; this.minZ = b.minZ;
    const nx = this.nx = Math.round((b.maxX - b.minX) / step) + 1;
    const nz = this.nz = Math.round((b.maxZ - b.minZ) / step) + 1;
    const ok = new Uint8Array(nx * nz);
    const each = (x0, x1, z0, z1, fn) => {
      for (let j = Math.max(1, Math.ceil((z0 - b.minZ) / step - 1e-6)); j <= Math.min(nz - 2, (z1 - b.minZ) / step + 1e-6); j++) {
        for (let i = Math.max(1, Math.ceil((x0 - b.minX) / step - 1e-6)); i <= Math.min(nx - 2, (x1 - b.minX) / step + 1e-6); i++) fn(j * nx + i);
      }
    };
    for (const r of Object.values(house.rooms)) each(r.x0, r.x1, r.z0, r.z1, (i) => { ok[i] = 1; });
    for (const c of solids) {
      each(c.minX - radius, c.maxX + radius, c.minZ - radius, c.maxZ + radius, (i) => {
        const p = this.at(i);
        const dx = Math.max(c.minX - p.x, 0, p.x - c.maxX), dz = Math.max(c.minZ - p.z, 0, p.z - c.maxZ);
        if (Math.hypot(dx, dz) < radius - 1e-9) ok[i] = 0;
      });
    }
    this.lab = new Int32Array(nx * nz);
    this.cells = [];
    let count = 0;
    for (let i = 0; i < ok.length; i++) {
      if (!ok[i]) continue;
      this.cells.push(i);
      if (this.lab[i]) continue;
      this.lab[i] = ++count;
      const stack = [i];
      while (stack.length) {
        const c = stack.pop();
        for (const o of [1, -1, nx, -nx]) if (ok[c + o] && !this.lab[c + o]) { this.lab[c + o] = count; stack.push(c + o); }
      }
    }
  }

  at(i) { return { x: this.minX + (i % this.nx) * this.step, z: this.minZ + Math.floor(i / this.nx) * this.step }; }

  // island of the grid point nearest (x, z), 0 when a circle does not fit there
  island(x, z) { return this.lab[Math.round((z - this.minZ) / this.step) * this.nx + Math.round((x - this.minX) / this.step)]; }

  // shortest way from one grid point to every other, in eight directions
  distances(from) {
    const { nx, step, lab } = this;
    const off = [1, -1, nx, -nx, nx + 1, nx - 1, -nx + 1, -nx - 1];
    const dist = new Float64Array(lab.length).fill(Infinity);
    const width = 0.01, buckets = [[from]];
    dist[from] = 0;
    for (let k = 0; k < buckets.length; k++) {
      for (const c of buckets[k] || []) {
        if (Math.floor(dist[c] / width) < k) continue;
        for (let d = 0; d < 8; d++) {
          const nb = c + off[d], v = dist[c] + (d < 4 ? step : step * Math.SQRT2);
          if (!lab[nb] || v >= dist[nb] - 1e-12) continue;
          dist[nb] = v;
          const t = Math.floor(v / width);
          (buckets[t] || (buckets[t] = [])).push(nb);
        }
      }
      buckets[k] = null;
    }
    return dist;
  }
}
