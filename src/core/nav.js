// core/nav.js - a baked clearance grid over the floor plan, and path finding
// for circles of any radius on top of it. Nothing here imports three.js or
// touches the DOM, so `npm test` (node --test) can load it.
//
// The grid is a lattice of nodes `cell` apart, anchored at bounds.minX/minZ
// (put the bounds on the same lattice as the door centers and a row of nodes
// runs down the middle of every doorway). Each node stores its exact distance
// to the nearest static solid: a collider without a door, the ground outside
// every room, or the edge of the bounds. Doors are never baked: each door
// keeps the set of nodes around it and its state is read on every query.
//
// Why paths never clip geometry: a move between two neighbouring nodes is only
// taken when both keep sqrt(radius^2 + (step / 2)^2) of clearance, which is
// enough for the whole step to keep `radius`; every other leg of a returned
// path is checked as a swept circle against the exact boxes.
//
// A gap narrower than 2 * sqrt(radius^2 + (cell / 2)^2) + cell can fall between
// two rows of nodes. There the nodes of the gap are nudged, by up to half a cell
// each way, to where the walker fits, and every move to or from a nudged node is
// checked as a swept circle (see _floor). That finds a straight gap down to one
// exactly as wide as the walker; one that jogs sideways with only a few
// centimeters to spare can still be missed.

import { segBoxDist2, pointBoxDist2 } from './geom.js';

const TOL = 1e-7;          // rounding slop on "at least radius away"
const BIG = 1e6;           // how far the solid ground runs past the bounds
const COMFORT = 0.25;      // extra clearance a shortcut keeps where the grid path had it
const BIAS = 1;            // extra cost per meter for walking at the very edge of a wall
const BIAS_RANGE = 0.5;    // the wall cost fades out this far past the radius
const SKIN = 0.1;          // how far inside a wall's radius a start or a squeezing leg may be
const SNAP = 3;            // how far a start or goal may be from the node it is tied to
const H_SCALE = 1.001;     // a hair over 1 so A* breaks ties toward the goal
const FLOOR_CACHE = 24;    // floors kept, one per radius and door state

function defaultCanPass(door) { return !door.locked && !door.sealed; }

// accepts { minX, maxX, minZ, maxZ } or the room shape { x0, x1, z0, z1 }
function toRect(r) {
  return r.minX !== undefined ? r : { minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1 };
}

function cuts(lo, hi, values) {
  const inside = values.filter((v) => v > lo && v < hi);
  return [...new Set([lo, hi, ...inside])].sort((a, b) => a - b);
}

// The part of the bounds outside every room, as a few boxes. The room edges
// cut the bounds into a coarse table; each empty run of a row becomes a box
// and equal runs in neighbouring rows are merged.
function outdoorBoxes(rooms, b) {
  const xs = cuts(b.minX, b.maxX, rooms.flatMap((r) => [r.minX, r.maxX]));
  const zs = cuts(b.minZ, b.maxZ, rooms.flatMap((r) => [r.minZ, r.maxZ]));
  const indoors = (x, z) => rooms.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
  const out = [];
  let growing = new Map();
  for (let j = 0; j + 1 < zs.length; j++) {
    const zm = (zs[j] + zs[j + 1]) / 2;
    const next = new Map();
    for (let i = 0; i + 1 < xs.length; i++) {
      if (indoors((xs[i] + xs[i + 1]) / 2, zm)) continue;
      let k = i + 1;
      while (k + 1 < xs.length && !indoors((xs[k] + xs[k + 1]) / 2, zm)) k++;
      const key = xs[i] + '|' + xs[k];
      let box = growing.get(key);
      if (box) box.maxZ = zs[j + 1];
      else { box = { minX: xs[i], maxX: xs[k], minZ: zs[j], maxZ: zs[j + 1] }; out.push(box); }
      next.set(key, box);
      i = k - 1;
    }
    growing = next;
  }
  return out;
}

export class NavGrid {
  // colliders: [{ minX, maxX, minZ, maxZ, door? }]
  // opts.bounds { minX, maxX, minZ, maxZ }   the area the grid covers
  // opts.cell                                node spacing, default 0.25
  // opts.rooms                               rects that count as indoors; when
  //                                          given, everything else is solid
  // opts.maxClearance                        the field is capped here, default 2;
  //                                          keep it above radius + 0.5
  constructor(colliders, opts = {}) {
    const b = opts.bounds;
    if (!b) throw new Error('NavGrid needs opts.bounds');
    const cell = this.cell = opts.cell || 0.25;
    this.bounds = b;
    this.minX = b.minX; this.minZ = b.minZ;
    const nx = this.nx = Math.floor((b.maxX - b.minX) / cell + 1e-6) + 1;
    const nz = this.nz = Math.floor((b.maxZ - b.minZ) / cell + 1e-6) + 1;
    const n = nx * nz;
    this.maxClearance = opts.maxClearance || 2;

    const solids = [];
    const doorCols = [];
    for (const c of colliders) (c.door ? doorCols : solids).push(c);
    if (opts.rooms) {
      const rooms = (Array.isArray(opts.rooms) ? opts.rooms : Object.values(opts.rooms)).map(toRect);
      solids.push(...outdoorBoxes(rooms, b));
    }
    solids.push(
      { minX: b.minX - BIG, maxX: b.minX, minZ: b.minZ - BIG, maxZ: b.maxZ + BIG },
      { minX: b.maxX, maxX: b.maxX + BIG, minZ: b.minZ - BIG, maxZ: b.maxZ + BIG },
      { minX: b.minX - BIG, maxX: b.maxX + BIG, minZ: b.minZ - BIG, maxZ: b.minZ },
      { minX: b.minX - BIG, maxX: b.maxX + BIG, minZ: b.maxZ, maxZ: b.maxZ + BIG },
    );

    // exact boxes for swept tests: the static ones first, then whichever doors
    // block the current query
    this._nStatic = solids.length;
    this._nActive = solids.length;
    const boxes = this._boxes = new Float64Array((solids.length + doorCols.length) * 4);
    for (let i = 0; i < solids.length; i++) {
      const c = solids[i];
      boxes[i * 4] = c.minX; boxes[i * 4 + 1] = c.maxX; boxes[i * 4 + 2] = c.minZ; boxes[i * 4 + 3] = c.maxZ;
    }

    // the clearance field: squared while baking, then rooted; the outer ring
    // of nodes is solid so a search never has to test the grid edge
    const field = this.field = new Float32Array(n);
    const max2 = this.maxClearance * this.maxClearance;
    field.fill(max2);
    for (const c of solids) {
      this._eachNear(c, (i, d2) => { if (d2 < field[i]) field[i] = d2; });
    }
    for (let i = 0; i < n; i++) field[i] = Math.sqrt(field[i]);
    for (let ix = 0; ix < nx; ix++) { field[ix] = 0; field[(nz - 1) * nx + ix] = 0; }
    for (let iz = 0; iz < nz; iz++) { field[iz * nx] = 0; field[iz * nx + nx - 1] = 0; }

    // one node set per door, with each node's distance to the door
    this._doors = doorCols.map((c) => {
      const cells = [], dist = [];
      this._eachNear(c, (i, d2) => { if (d2 < max2) { cells.push(i); dist.push(Math.sqrt(d2)); } });
      return { collider: c, door: c.door, cells: Int32Array.from(cells), dist: Float32Array.from(dist) };
    });
    this._blocked = new Uint8Array(doorCols.length);
    this._doorKey = this._blocked.join('');

    // field with the blocking doors folded in; kept in step by _syncDoors
    this._clr = Float32Array.from(field);
    this._floors = new Map();
    this._at = { x: 0, z: 0 };   // what _lattice returns

    // scratch, reused by every query
    this._g = new Float64Array(n);
    this._parent = new Int32Array(n);
    this._seen = new Uint32Array(n);
    this._closed = new Uint32Array(n);
    this._query = 0;
    this._heapN = new Int32Array(n);
    this._heapF = new Float64Array(n);
    this._path = new Int32Array(n);
    this._px = new Float64Array(n + 2);
    this._pz = new Float64Array(n + 2);
    this._pc = new Float64Array(n + 2);
    this._keep = new Int32Array(n + 2);
    this._low = new Float64Array(n + 2);
    this._reached = false;
    this._snapClear = false;
    this._tie = 0;

    // the eight moves: node offset, x and z step, the two straight moves that
    // flank a diagonal, and the length
    const D = cell * Math.SQRT2;
    this._off = Int32Array.of(1, -1, nx, -nx, nx + 1, nx - 1, -nx + 1, -nx - 1);
    this._ring = [1, nx + 1, nx, nx - 1, -1, -nx - 1, -nx, -nx + 1];   // the same eight, in turn
    this._offX = Int32Array.of(1, -1, 0, 0, 1, -1, 1, -1);
    this._offZ = Int32Array.of(0, 0, 1, -1, 1, 1, -1, -1);
    this._offA = Int32Array.of(0, 0, 0, 0, 1, -1, 1, -1);
    this._offB = Int32Array.of(0, 0, 0, 0, nx, nx, -nx, -nx);
    this._step = Float64Array.of(cell, cell, cell, cell, D, D, D, D);
  }

  // call fn(nodeIndex, squaredDistance) for every node within maxClearance of a box
  _eachNear(c, fn) {
    const { cell, minX, minZ, nx, nz } = this;
    const m = this.maxClearance;
    const ix0 = Math.max(0, Math.ceil((c.minX - m - minX) / cell));
    const ix1 = Math.min(nx - 1, Math.floor((c.maxX + m - minX) / cell));
    const iz0 = Math.max(0, Math.ceil((c.minZ - m - minZ) / cell));
    const iz1 = Math.min(nz - 1, Math.floor((c.maxZ + m - minZ) / cell));
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = minZ + iz * cell;
      for (let ix = ix0; ix <= ix1; ix++) {
        fn(iz * nx + ix, pointBoxDist2(minX + ix * cell, z, c.minX, c.maxX, c.minZ, c.maxZ));
      }
    }
  }

  // Read every door's state and fold the ones that block into _clr and _boxes.
  // A door blocks when it is closed and canPass(door) is false.
  _syncDoors(canPass) {
    const doors = this._doors, blocked = this._blocked;
    let changed = false;
    for (let k = 0; k < doors.length; k++) {
      const d = doors[k].door;
      const b = d.closed && !canPass(d) ? 1 : 0;
      if (b !== blocked[k]) { blocked[k] = b; changed = true; }
    }
    if (!changed) return;
    this._doorKey = blocked.join('');
    const clr = this._clr, field = this.field, boxes = this._boxes;
    for (let k = 0; k < doors.length; k++) {
      const cells = doors[k].cells;
      for (let i = 0; i < cells.length; i++) clr[cells[i]] = field[cells[i]];
    }
    let n = this._nStatic;
    for (let k = 0; k < doors.length; k++) {
      if (!blocked[k]) continue;
      const { cells, dist, collider: c } = doors[k];
      for (let i = 0; i < cells.length; i++) if (dist[i] < clr[cells[i]]) clr[cells[i]] = dist[i];
      boxes[n * 4] = c.minX; boxes[n * 4 + 1] = c.maxX; boxes[n * 4 + 2] = c.minZ; boxes[n * 4 + 3] = c.maxZ;
      n++;
    }
    this._nActive = n;
  }

  // The floor a circle of `radius` can walk right now:
  //   fit     the clearance a node needs to be used where it is
  //   clr     clearance per node, 0 for a node that stands somewhere else
  //   nudged  node -> { x, z, c }: where a node of a tight gap really stands
  //   lab     the island each node belongs to (1, 2, ...; 0: no room there). Two
  //           nodes share an island exactly when a path joins them.
  // Cached per radius and door state.
  _floor(radius) {
    const key = radius + '|' + this._doorKey;
    let floor = this._floors.get(key);
    if (floor) return floor;
    const n = this._clr.length;
    floor = {
      radius, fit: Math.hypot(radius, this.cell / 2),
      clr: this._clr.slice(), nudged: new Map(), lab: new Int32Array(n),
    };
    this._nudgeGaps(floor, (i) => this._inGap(floor, i));
    this._label(floor);
    // a gap one node deep can look like plain wall from either end: try the
    // nodes that stand between two islands as well
    if (this._nudgeGaps(floor, (i) => this._betweenIslands(floor, i))) this._label(floor);
    if (this._floors.size >= FLOOR_CACHE) this._floors.clear();
    this._floors.set(key, floor);
    return floor;
  }

  _label(floor) {
    const { fit, clr, nudged, lab } = floor;
    const stack = this._path, off = this._off;
    lab.fill(0);
    let count = 0;
    for (let i = 0; i < clr.length; i++) {
      if (lab[i] || (clr[i] < fit && !nudged.has(i))) continue;
      lab[i] = ++count;
      let top = 0;
      stack[top++] = i;
      while (top > 0) {
        const c = stack[--top];
        const plain = clr[c] >= fit;
        for (let d = 0; d < 8; d++) {
          const nb = c + off[d];
          if (lab[nb]) continue;
          if (plain && clr[nb] >= fit) {
            if (d > 3) continue;   // open floor: the straight moves join it all
          } else if ((clr[nb] < fit && !nudged.has(nb)) || !this._moveClear(floor, c, nb)) continue;
          lab[nb] = count; stack[top++] = nb;
        }
      }
    }
  }

  // Along a plain wall a node without room borders one run of nodes that have
  // it. In a gap it borders none, or a run on either side.
  _inGap({ fit, clr }, i) {
    const ring = this._ring;
    let runs = 0, open = 0;
    for (let k = 0; k < 8; k++) {
      if (clr[i + ring[k]] < fit) continue;
      open++;
      if (clr[i + ring[(k + 7) % 8]] < fit) runs++;
    }
    return open === 0 || runs > 1;
  }

  _betweenIslands({ lab }, i) {
    const { nx } = this;
    let one = 0;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const l = lab[i + dz * nx + dx];
        if (l && one && l !== one) return true;
        if (l) one = l;
      }
    }
    return false;
  }

  // Move the nodes that have no room where they are, and that pick(node) says
  // stand in a gap, to where the circle fits; then see to it that their
  // neighbours tie them to the open floor. Returns whether any node moved.
  _nudgeGaps(floor, pick) {
    const { radius, fit, clr, nudged } = floor;
    const least = fit - this.cell * Math.SQRT1_2;   // below this no nudge can help
    const tight = (i) => clr[i] < fit && clr[i] >= least && clr[i] > 0 && !nudged.has(i);
    const before = nudged.size, middle = [], other = [];
    for (let i = 0; i < clr.length; i++) {
      if (!tight(i) || !pick(i)) continue;
      const p = this._midGap(i, radius);
      if (p) middle.push([i, p]); else other.push(i);
    }
    for (const [i, p] of middle) nudged.set(i, p);
    for (const [i] of middle) this._nudgeAround(floor, i, tight);
    for (const i of other) {
      const p = nudged.get(i) || this._roomiest(i, radius);
      if (p) { nudged.set(i, p); this._nudgeAround(floor, i, tight); }
    }
    return nudged.size > before;
  }

  // Find room for the neighbours of a nudged node too, so the gap has a mouth.
  _nudgeAround(floor, i, tight) {
    const { radius, nudged } = floor;
    const p = nudged.get(i), at = this._lattice(i), dx = p.x - at.x, dz = p.z - at.z;
    this._straighten(floor, i, dx, dz);
    for (let d = 0; d < 8; d++) {
      const nb = i + this._off[d];
      if (!tight(nb)) continue;
      // in line with the gap if it fits there, so the way out stays straight
      const q = this._lattice(nb), x = q.x + dx, z = q.z + dz;
      const c = this._clearance(x, z);
      const to = c >= radius - TOL ? { x, z, c } : this._roomiest(nb, radius);
      if (!to) continue;
      nudged.set(nb, to);
      this._straighten(floor, nb, to.x - q.x, to.z - q.z);
    }
  }

  // Where the way from a nudged node to an open one beside it clips a corner,
  // move the open one in line with it.
  _straighten(floor, i, dx, dz) {
    const { radius, fit, clr, nudged } = floor;
    const p = nudged.get(i);
    for (let d = 0; d < 4; d++) {
      const nb = i + this._off[d];
      if (clr[nb] < fit || this._moveClear(floor, i, nb)) continue;
      const q = this._lattice(nb), x = q.x + dx, z = q.z + dz;
      if (!this._segClear(p.x, p.z, x, z, radius - TOL)) continue;
      nudged.set(nb, { x, z, c: this._clearance(x, z) });
      clr[nb] = 0;
    }
  }

  // The middle of the gap a node stands in, along x or along z, when that is
  // within half a cell and a circle of `radius` fits there; else null.
  _midGap(i, radius) {
    const { x, z } = this._lattice(i);
    const B = this._boxes, n4 = this._nActive * 4, half = this.cell / 2 + TOL;
    let west = -BIG, east = BIG, north = -BIG, south = BIG;
    for (let b = 0; b < n4; b += 4) {
      if (B[b + 2] <= z && B[b + 3] >= z) {
        if (B[b + 1] <= x) west = Math.max(west, B[b + 1]); else east = Math.min(east, B[b]);
      }
      if (B[b] <= x && B[b + 1] >= x) {
        if (B[b + 3] <= z) north = Math.max(north, B[b + 3]); else south = Math.min(south, B[b + 2]);
      }
    }
    const mx = (west + east) / 2, mz = (north + south) / 2;
    const cx = Math.abs(mx - x) <= half ? this._clearance(mx, z) : 0;
    const cz = Math.abs(mz - z) <= half ? this._clearance(x, mz) : 0;
    if (Math.max(cx, cz) < radius - TOL) return null;
    return cx > cz ? { x: mx, z, c: cx } : { x, z: mz, c: cz };
  }

  // The roomiest of a 5 x 5 patch of points around a node, half a cell each
  // way, or null when a circle of `radius` fits at none of them.
  _roomiest(i, radius) {
    const at = this._lattice(i), step = this.cell / 4;
    // only the boxes near the node can be the nearest one to a point of the patch
    const B = this._boxes, n4 = this._nActive * 4, reach = radius + 2 * this.cell, near = [];
    for (let b = 0; b < n4; b += 4) {
      if (pointBoxDist2(at.x, at.z, B[b], B[b + 1], B[b + 2], B[b + 3]) < reach * reach) near.push(b);
    }
    let best = null, bestC2 = (radius - TOL) * (radius - TOL);
    for (let a = -2; a <= 2; a++) {
      for (let b = -2; b <= 2; b++) {
        const x = at.x + a * step, z = at.z + b * step;
        let c2 = Infinity;
        for (const k of near) c2 = Math.min(c2, pointBoxDist2(x, z, B[k], B[k + 1], B[k + 2], B[k + 3]));
        if (c2 > bestC2) { bestC2 = c2; best = { x, z, c: Math.sqrt(c2) }; }
      }
    }
    return best;
  }

  _lattice(i) {
    const at = this._at, iz = (i / this.nx) | 0;
    at.x = this.minX + (i - iz * this.nx) * this.cell; at.z = this.minZ + iz * this.cell;
    return at;
  }

  // where a node stands: on the lattice unless it was nudged
  _place(floor, i) {
    return floor.clr[i] < floor.fit ? floor.nudged.get(i) : this._lattice(i);
  }

  // can the circle move between two neighbouring nodes, one of them nudged?
  _moveClear(floor, i, j) {
    const p = this._place(floor, i), px = p.x, pz = p.z;
    const q = this._place(floor, j);
    return this._segClear(px, pz, q.x, q.z, floor.radius - TOL);
  }

  // exact distance from a point to the nearest solid (0 inside one)
  _clearance(x, z) {
    const B = this._boxes, n4 = this._nActive * 4;
    let best = Infinity;
    for (let i = 0; i < n4; i += 4) {
      const d = pointBoxDist2(x, z, B[i], B[i + 1], B[i + 2], B[i + 3]);
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  // does every point of the segment keep at least `need` from every solid?
  _segClear(ax, az, bx, bz, need) {
    if (need <= 0) return true;
    const B = this._boxes, n4 = this._nActive * 4, need2 = need * need;
    const loX = (ax < bx ? ax : bx) - need, hiX = (ax > bx ? ax : bx) + need;
    const loZ = (az < bz ? az : bz) - need, hiZ = (az > bz ? az : bz) + need;
    for (let i = 0; i < n4; i += 4) {
      if (B[i] > hiX || B[i + 1] < loX || B[i + 2] > hiZ || B[i + 3] < loZ) continue;
      if (segBoxDist2(ax, az, bx, bz, B[i], B[i + 1], B[i + 2], B[i + 3]) < need2) return false;
    }
    return true;
  }

  // Nearest node of the floor within maxDist, on `island` when one is given.
  // Prefers a node the straight leg from (x, z) reaches while keeping `need`;
  // _snapClear says whether the node returned is one. Returns -1 when there
  // is none.
  _snap(x, z, floor, need, maxDist, island) {
    const { cell, minX, minZ, nx, nz } = this;
    const { lab, fit, nudged, clr } = floor;
    const cx = Math.round((x - minX) / cell), cz = Math.round((z - minZ) / cell);
    const rings = Math.ceil(maxDist / cell) + 1;
    const max2 = maxDist * maxDist;
    let any = -1, anyD = max2, clear = -1, clearD = max2;
    for (let ring = 0; ring <= rings; ring++) {
      // a node on this ring is at least (ring - 1) cells away, nudged or not:
      // stop once that cannot beat the clear node already found
      const reach = (ring - 1) * cell;
      if (reach > 0 && reach * reach >= clearD) break;
      for (let dz = -ring; dz <= ring; dz++) {
        const iz = cz + dz;
        if (iz < 0 || iz >= nz) continue;
        const rim = dz === -ring || dz === ring;
        for (let dx = -ring; dx <= ring; dx += rim ? 1 : 2 * ring) {
          const ix = cx + dx;
          if (ix < 0 || ix >= nx) continue;
          const i = iz * nx + ix;
          if (island ? lab[i] !== island : !lab[i]) continue;
          const p = clr[i] < fit ? nudged.get(i) : null;
          const wx = (p ? p.x : minX + ix * cell) - x, wz = (p ? p.z : minZ + iz * cell) - z;
          const d2 = wx * wx + wz * wz;
          if (d2 < anyD) { anyD = d2; any = i; }
          if (d2 < clearD && this._segClear(x, z, x + wx, z + wz, need)) { clearD = d2; clear = i; }
        }
      }
    }
    this._snapClear = clear >= 0;
    return clear >= 0 ? clear : any;
  }

  // Nearest node to (x, z) within maxDist, whatever is in between; on `island`
  // when one is given.
  _nearest(x, z, floor, maxDist, island) {
    const { cell, minX, minZ, nx, nz } = this;
    const { lab, fit, nudged, clr } = floor;
    let best = -1, bestD = maxDist * maxDist;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        if (island ? lab[i] !== island : !lab[i]) continue;
        const p = clr[i] < fit ? nudged.get(i) : null;
        const wx = (p ? p.x : minX + ix * cell) - x, wz = (p ? p.z : minZ + iz * cell) - z;
        const d = wx * wx + wz * wz;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  // Tie a point to a grid node within SNAP. Sets _tie to how good the leg
  // between them is: 2 keeps `need`; 1 squeezes, up to SKIN closer; 0 cuts
  // deeper still, by as little as it can.
  _tieTo(x, z, floor, need, island) {
    const node = this._snap(x, z, floor, need, SNAP, island);
    this._tie = this._snapClear ? 2 : 0;
    if (node < 0 || this._snapClear) return node;
    for (let cut = SKIN; cut < need; cut += SKIN) {
      const eased = this._snap(x, z, floor, need - cut, SNAP, island);
      if (this._snapClear) { this._tie = cut === SKIN ? 1 : 0; return eased; }
    }
    return node;
  }

  // A* from node s to node goal, both on one island. Returns the last node of
  // the path: the goal, or the node nearest the goal once maxExpansions ran
  // out (_reached says which).
  _astar(s, goal, floor, maxExpansions) {
    const { cell, nx } = this;
    const { radius, lab, clr } = floor;
    const g = this._g, parent = this._parent, seen = this._seen, closed = this._closed;
    const off = this._off, offA = this._offA, offB = this._offB, step = this._step;
    const offX = this._offX, offZ = this._offZ, hCell = cell * H_SCALE;
    let heapN = this._heapN, heapF = this._heapF, size = 0;
    const q = ++this._query;

    const fitO = floor.fit;                                 // a straight move
    const fitD = Math.hypot(radius, cell * Math.SQRT1_2);   // a diagonal move
    const soft = radius + BIAS_RANGE;
    const k = BIAS / ((soft - fitO) * (soft - fitO));
    const tz = (goal / nx) | 0, tx = goal - tz * nx;

    g[s] = 0; parent[s] = -1; seen[s] = q;
    heapN[0] = s; heapF[0] = 0; size = 1;
    let best = s, bestD = Infinity, expansions = 0;
    this._reached = false;

    while (size > 0) {
      const cur = heapN[0];
      size--;
      if (size > 0) {
        const f = heapF[size], node = heapN[size];
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= size) break;
          if (c + 1 < size && heapF[c + 1] < heapF[c]) c++;
          if (heapF[c] >= f) break;
          heapN[i] = heapN[c]; heapF[i] = heapF[c]; i = c;
        }
        heapN[i] = node; heapF[i] = f;
      }
      if (closed[cur] === q) continue;
      closed[cur] = q;
      if (cur === goal) { this._reached = true; return cur; }

      const iz = (cur / nx) | 0, ix = cur - iz * nx;
      const ex = ix - tx, ez = iz - tz;
      if (ex * ex + ez * ez < bestD) { bestD = ex * ex + ez * ez; best = cur; }
      if (++expansions > maxExpansions) break;

      const gc = g[cur];
      const plain = clr[cur] >= fitO, diagOK = clr[cur] >= fitD;
      for (let d = 0; d < 8; d++) {
        const nb = cur + off[d];
        const c = clr[nb];
        if (!plain || c < fitO) {
          // in or out of a tight gap
          if (!lab[nb] || closed[nb] === q || !this._moveClear(floor, cur, nb)) continue;
        } else if (d > 3 && (!diagOK || c < fitD || clr[cur + offA[d]] < fitO || clr[cur + offB[d]] < fitO)) {
          continue;   // a diagonal needs both flanking nodes too: no corner cutting
        }
        if (closed[nb] === q) continue;
        // a step costs its length, more the closer the node hugs a wall
        const ng = gc + step[d] * (c < soft ? 1 + k * (soft - c) * (soft - c) : 1);
        if (seen[nb] === q && ng >= g[nb]) continue;
        seen[nb] = q; g[nb] = ng; parent[nb] = cur;
        // octile distance to the goal
        let hx = ix + offX[d] - tx, hz = iz + offZ[d] - tz;
        if (hx < 0) hx = -hx;
        if (hz < 0) hz = -hz;
        const f = ng + hCell * (hx > hz ? hx + 0.41421356 * hz : hz + 0.41421356 * hx);
        if (size === heapN.length) {
          const bigN = new Int32Array(size * 2); bigN.set(heapN); heapN = this._heapN = bigN;
          const bigF = new Float64Array(size * 2); bigF.set(heapF); heapF = this._heapF = bigF;
        }
        let i = size++;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heapF[p] <= f) break;
          heapN[i] = heapN[p]; heapF[i] = heapF[p]; i = p;
        }
        heapN[i] = nb; heapF[i] = f;
      }
    }
    return best;
  }

  // A path for a circle of opts.radius from a to b:
  //   { points: [{ x, z }, ...], length, partial }
  // or null when a has no walkable node within reach, or when a coordinate is
  // not a finite number.
  // points[0] is a itself. The last point is b when a circle fits at b; when it
  // does not, a node beside b that it can reach. partial is true when b cannot be
  // reached: the path then leads to the closest reachable node. It is also true
  // for a walker shut in a pocket too tight to leave.
  //   opts.radius         default 0.45
  //   opts.canPassDoor    which closed doors the walker opens; default: any
  //                       that is neither locked nor sealed. Open doors never block.
  //   opts.maxExpansions  give up after this many A* nodes and return a partial path
  findPath(ax, az, bx, bz, opts = {}) {
    const radius = opts.radius === undefined ? 0.45 : opts.radius;
    const maxExpansions = opts.maxExpansions === undefined ? Infinity : opts.maxExpansions;
    if (!Number.isFinite(ax + az + bx + bz)) return null;
    this._syncDoors(opts.canPassDoor || defaultCanPass);
    const { cell } = this;
    const comfort = radius + COMFORT;
    const slack = cell * 0.1;

    const startClr = this._clearance(ax, az);
    const goalClr = this._clearance(bx, bz);
    const startOK = startClr >= radius - SKIN;
    const startFloor = startClr < radius ? startClr : radius;
    const goalFree = goalClr >= radius - TOL;

    // The clearance a leg must keep. lowest: the least clearance among the
    // path nodes the leg would replace. A leg is never asked for more than
    // the comfort margin and never allowed less than the radius, except that
    // a leg leaving a start already inside a wall's radius may stay that close.
    const needFor = (lowest, fromStart) => {
      let need = (lowest < comfort ? lowest : comfort) - slack;
      if (need < radius) need = radius;
      if (fromStart && startClr < radius) need = startClr;
      return need - TOL;
    };

    if (startOK && goalFree
      && this._segClear(ax, az, bx, bz, needFor(startClr < goalClr ? startClr : goalClr, true))) {
      return { points: [{ x: ax, z: az }, { x: bx, z: bz }], length: Math.hypot(bx - ax, bz - az), partial: false };
    }

    // Tie the start and the goal to grid nodes. A start deep inside a solid
    // just takes the nearest node.
    const floor = this._floor(radius), lab = floor.lab;
    const startNeed = startFloor - TOL;
    const goalNeed = (goalClr < radius ? goalClr : radius) - TOL;
    let s = this._tieTo(ax, az, floor, startNeed);
    if (s < 0) return null;
    let startTie = this._tie;
    let g = this._tieTo(bx, bz, floor, goalNeed);
    let goalTie = this._tie;
    let partial = false;
    if (g < 0 || lab[g] !== lab[s]) {
      // The two nodes are on different islands. Furniture leaves small islands
      // that the nearest node can land on, so try the goal on the start's
      // island, then the start on the goal's, each by a leg that is at least
      // a squeeze. Failing both, the goal is out of reach: head for the node
      // nearest to it.
      const g2 = this._tieTo(bx, bz, floor, goalNeed, lab[s]);
      if (g2 >= 0 && this._tie > 0) {
        g = g2; goalTie = this._tie;
      } else {
        const s2 = g >= 0 ? this._tieTo(ax, az, floor, startNeed, lab[g]) : -1;
        if (s2 >= 0 && this._tie > 0) {
          s = s2; startTie = this._tie;
        } else {
          partial = true;
          g = this._nearest(bx, bz, floor, Infinity, lab[s]);
        }
      }
    }
    // the start joins the string pulling only with a clean leg; the path only
    // runs on to the goal itself when the goal is free and its leg is clean
    const startLeg = startOK && startTie === 2;
    let goalLeg = goalFree && goalTie === 2 && !partial;

    const end = this._astar(s, g, floor, maxExpansions);
    if (!this._reached) goalLeg = false;
    // a leg that has to cut closer than the walker is wide is no way through
    if (!this._reached || startTie < 2 || (goalFree && !goalLeg)) partial = true;

    // nodes of the raw path: the start, the grid nodes, then the goal
    const path = this._path, parent = this._parent;
    let count = 0;
    for (let i = end; i !== -1; i = parent[i]) path[count++] = i;
    const X = this._px, Z = this._pz, C = this._pc;
    X[0] = ax; Z[0] = az; C[0] = startClr;
    let m = 1;
    for (let i = count - 1; i >= 0; i--) {
      const node = path[i], at = this._place(floor, node);
      X[m] = at.x; Z[m] = at.z; C[m] = at.c === undefined ? floor.clr[node] : at.c; m++;
    }
    if (goalLeg) { X[m] = bx; Z[m] = bz; C[m] = goalClr; m++; }

    // String pulling, forward: from each anchor run along the raw path while
    // the straight leg stays clear, and keep the last node it reached. A leg
    // out of a start that had no clear way to the grid is kept as it is.
    const keep = this._keep, low = this._low;
    const first = startLeg ? 0 : 1;
    let kept = 0;
    keep[kept++] = 0;
    if (!startLeg) { low[0] = 0; keep[kept++] = 1; }
    for (let a = first; a < m - 1;) {
      let last = a + 1;
      let lowest = C[a] < C[last] ? C[a] : C[last];
      let lowestKept = lowest;
      for (let j = a + 2; j < m; j++) {
        if (C[j] < lowest) lowest = C[j];
        if (!this._segClear(X[a], Z[a], X[j], Z[j], needFor(lowest, a === 0))) break;
        last = j; lowestKept = lowest;
      }
      low[kept - 1] = lowestKept;   // least clearance on the raw path under this leg
      keep[kept++] = last;
      a = last;
    }

    // Backward: from the far end, reach back to the earliest kept point with a
    // clear leg. This drops the short stubs the forward pass leaves at turns.
    const order = [];
    for (let e = kept - 1; e > first;) {
      order.push(keep[e]);
      let from = e - 1;
      for (let t = first; t < e - 1; t++) {
        let lowest = low[t];
        for (let u = t + 1; u < e; u++) if (low[u] < lowest) lowest = low[u];
        const i = keep[t], j = keep[e];
        if (this._segClear(X[i], Z[i], X[j], Z[j], needFor(lowest, i === 0))) { from = t; break; }
      }
      e = from;
    }
    order.push(keep[first]);
    if (first === 1) order.push(0);

    // order runs goal to start. A start that stands exactly on its first node
    // would repeat a point: drop the repeat, but never go below two points.
    const points = [{ x: ax, z: az }];
    let length = 0;
    for (let i = order.length - 2; i >= 0; i--) {
      const node = order[i], prev = points[points.length - 1];
      const d = Math.hypot(X[node] - prev.x, Z[node] - prev.z);
      if (d === 0 && (i > 0 || points.length > 1)) continue;
      points.push({ x: X[node], z: Z[node] });
      length += d;
    }
    return { points, length, partial };
  }

  // Can a circle of `radius` sweep from a to b? Exact against the baked boxes
  // and the doors that block right now.
  segmentClear(ax, az, bx, bz, radius = 0.45, canPassDoor = defaultCanPass) {
    this._syncDoors(canPassDoor);
    return this._segClear(ax, az, bx, bz, radius - TOL);
  }

  // exact distance from a point to the nearest solid, 0 inside one or outdoors
  clearance(x, z, canPassDoor = defaultCanPass) {
    this._syncDoors(canPassDoor);
    return this._clearance(x, z);
  }

  isFree(x, z, radius = 0.45, canPassDoor = defaultCanPass) {
    this._syncDoors(canPassDoor);
    return this._clearance(x, z) >= radius - TOL;
  }

  // (x, z) itself when a circle fits there, else the nearest node within
  // maxDist where it does, else null.
  nearestFree(x, z, radius = 0.45, maxDist = SNAP, canPassDoor = defaultCanPass) {
    this._syncDoors(canPassDoor);
    if (this._clearance(x, z) >= radius - TOL) return { x, z };
    const floor = this._floor(radius);
    return this._nodePoint(floor, this._nearest(x, z, floor, maxDist));
  }

  // A random spot in rect where a circle fits, on the largest stretch of floor
  // the rect holds: never inside furniture, and never in a pocket behind it
  // that a creature could not walk out of. null when the rect has no room.
  randomFree(rect, radius = 0.45, rng = Math.random, canPassDoor = defaultCanPass) {
    this._syncDoors(canPassDoor);
    const r = toRect(rect);
    const { cell, minX, minZ, nx, nz } = this;
    const floor = this._floor(radius), lab = floor.lab;
    // the nodes of the rect, island by island; keep the biggest island
    const ix0 = Math.max(0, Math.ceil((r.minX - minX) / cell)), ix1 = Math.min(nx - 1, Math.floor((r.maxX - minX) / cell));
    const iz0 = Math.max(0, Math.ceil((r.minZ - minZ) / cell)), iz1 = Math.min(nz - 1, Math.floor((r.maxZ - minZ) / cell));
    const sizes = new Map();
    let island = 0, most = 0;
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const l = lab[iz * nx + ix];
        if (!l) continue;
        const size = (sizes.get(l) || 0) + 1;
        sizes.set(l, size);
        if (size > most) { most = size; island = l; }
      }
    }
    if (!island) return null;
    for (let tries = 0; tries < 32; tries++) {
      const x = r.minX + rng() * (r.maxX - r.minX), z = r.minZ + rng() * (r.maxZ - r.minZ);
      if (this._clearance(x, z) < radius) continue;
      if (this._snap(x, z, floor, radius - TOL, cell * 2, island) >= 0 && this._snapClear) return { x, z };
    }
    // a crowded rect: settle for one of the island's nodes
    let pick = Math.floor(rng() * most);
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        if (lab[iz * nx + ix] === island && pick-- === 0) return this._nodePoint(floor, iz * nx + ix);
      }
    }
    return null;
  }

  _nodePoint(floor, i) {
    if (i < 0) return null;
    const at = this._place(floor, i);
    return { x: at.x, z: at.z };
  }
}
