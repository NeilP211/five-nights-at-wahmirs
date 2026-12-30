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
// What the lattice can miss: a gap is always found when it is at least
// 2 * sqrt(radius^2 + (cell / 2)^2) + cell wide (1.48 m for radius 0.6 at the
// default cell, so every 1.5 m doorway), and a gap centered on the lattice
// when it is `cell` narrower than that. A walker can stand in a tighter gap
// than the grid can route through; a start or goal in one is tied to the grid
// by a straight leg along the gap (see _tieTo).

import { segBoxDist2, pointBoxDist2 } from './geom.js';

const TOL = 1e-7;          // rounding slop on "at least radius away"
const BIG = 1e6;           // how far the solid ground runs past the bounds
const COMFORT = 0.25;      // extra clearance a shortcut keeps where the grid path had it
const BIAS = 2;            // extra cost per meter for walking at the very edge of a wall
const BIAS_RANGE = 0.5;    // the wall cost fades out this far past the radius
const SKIN = 0.1;          // how far inside a wall's radius a start or a squeezing leg may be
const SNAP = 3;            // how far a start or goal may be from the node it is tied to
const H_SCALE = 1.001;     // a hair over 1 so A* breaks ties toward the goal
const ISLAND_CACHE = 24;   // island maps kept, one per radius and door state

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
    this._islandCache = new Map();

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

  // Label every node that keeps `fit` of clearance with the island it belongs
  // to (1, 2, ...; 0 for a node that does not fit). Two nodes share an island
  // exactly when a path joins them. Cached per fit and door state.
  _islands(fit) {
    const key = fit + '|' + this._doorKey;
    let lab = this._islandCache.get(key);
    if (lab) return lab;
    const { nx } = this;
    const clr = this._clr, stack = this._path;
    lab = new Int32Array(clr.length);
    let count = 0;
    for (let i = 0; i < clr.length; i++) {
      if (lab[i] || clr[i] < fit) continue;
      lab[i] = ++count;
      let top = 0;
      stack[top++] = i;
      while (top > 0) {
        const c = stack[--top];
        if (!lab[c + 1] && clr[c + 1] >= fit) { lab[c + 1] = count; stack[top++] = c + 1; }
        if (!lab[c - 1] && clr[c - 1] >= fit) { lab[c - 1] = count; stack[top++] = c - 1; }
        if (!lab[c + nx] && clr[c + nx] >= fit) { lab[c + nx] = count; stack[top++] = c + nx; }
        if (!lab[c - nx] && clr[c - nx] >= fit) { lab[c - nx] = count; stack[top++] = c - nx; }
      }
    }
    if (this._islandCache.size >= ISLAND_CACHE) this._islandCache.clear();
    this._islandCache.set(key, lab);
    return lab;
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

  // Nearest node within maxDist that fits: clearance at least `fit`, or, when
  // lab is given, a member of that island. Prefers a node the straight leg
  // from (x, z) reaches while keeping `need`; _snapClear says whether the
  // node returned is one. Returns -1 when there is none.
  _snap(x, z, fit, need, maxDist, lab, island) {
    const { cell, minX, minZ, nx, nz } = this;
    const clr = this._clr;
    const cx = Math.round((x - minX) / cell), cz = Math.round((z - minZ) / cell);
    const rings = Math.min(Math.ceil(maxDist / cell), nx + nz);
    const max2 = maxDist * maxDist;
    let any = -1, anyD = max2, clear = -1, clearD = max2;
    for (let ring = 0; ring <= rings; ring++) {
      // a node on this ring is at least (ring - 0.5) cells away: stop once
      // that cannot beat the clear node already found
      const reach = (ring - 0.5) * cell;
      if (reach > 0 && reach * reach >= clearD) break;
      for (let dz = -ring; dz <= ring; dz++) {
        const iz = cz + dz;
        if (iz < 0 || iz >= nz) continue;
        const rim = dz === -ring || dz === ring;
        for (let dx = -ring; dx <= ring; dx += rim ? 1 : 2 * ring) {
          const ix = cx + dx;
          if (ix < 0 || ix >= nx) continue;
          const i = iz * nx + ix;
          if (lab ? lab[i] !== island : clr[i] < fit) continue;
          const wx = minX + ix * cell - x, wz = minZ + iz * cell - z;
          const d2 = wx * wx + wz * wz;
          if (d2 < anyD) { anyD = d2; any = i; }
          if (d2 < clearD && this._segClear(x, z, x + wx, z + wz, need)) { clearD = d2; clear = i; }
        }
      }
    }
    this._snapClear = clear >= 0;
    return clear >= 0 ? clear : any;
  }

  // Tie a point to a grid node within SNAP. Sets _tie to how good the leg
  // between them is: 2 keeps `need`; 1 squeezes, up to SKIN closer (the point
  // is in a gap barely wider than the walker, where no node fits, and the leg
  // runs out along the gap); 0 cuts deeper still, by as little as it can.
  _tieTo(x, z, fit, need, lab, island) {
    const node = this._snap(x, z, fit, need, SNAP, lab, island);
    this._tie = this._snapClear ? 2 : 0;
    if (node < 0 || this._snapClear) return node;
    for (let cut = SKIN; cut < need; cut += SKIN) {
      const eased = this._snap(x, z, fit, need - cut, SNAP, lab, island);
      if (this._snapClear) { this._tie = cut === SKIN ? 1 : 0; return eased; }
    }
    return node;
  }

  // A* from node s to node goal, both on one island. Returns the last node of
  // the path: the goal, or the node nearest the goal once maxExpansions ran
  // out (_reached says which).
  _astar(s, goal, radius, maxExpansions) {
    const { cell, nx } = this;
    const clr = this._clr, g = this._g, parent = this._parent, seen = this._seen, closed = this._closed;
    const off = this._off, offA = this._offA, offB = this._offB, step = this._step;
    const offX = this._offX, offZ = this._offZ, hCell = cell * H_SCALE;
    let heapN = this._heapN, heapF = this._heapF, size = 0;
    const q = ++this._query;

    const fitO = Math.hypot(radius, cell / 2);              // a straight move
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
      const diagOK = clr[cur] >= fitD;
      for (let d = 0; d < 8; d++) {
        const nb = cur + off[d];
        const c = clr[nb];
        if (d < 4) {
          if (c < fitO) continue;
        } else if (!diagOK || c < fitD || clr[cur + offA[d]] < fitO || clr[cur + offB[d]] < fitO) {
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
  // or null when a has no walkable node within reach.
  // points[0] is a itself. The last point is b when b is free and a straight
  // clear leg ends there; otherwise the node nearest b. partial is true when b
  // cannot be reached: the path then leads to the closest reachable node.
  //   opts.radius         default 0.45
  //   opts.canPassDoor    which closed doors the walker opens; default: any
  //                       that is neither locked nor sealed. Open doors never block.
  //   opts.maxExpansions  give up after this many A* nodes and return a partial path
  findPath(ax, az, bx, bz, opts = {}) {
    const radius = opts.radius === undefined ? 0.45 : opts.radius;
    const maxExpansions = opts.maxExpansions === undefined ? Infinity : opts.maxExpansions;
    this._syncDoors(opts.canPassDoor || defaultCanPass);
    const { cell, minX, minZ, nx } = this;
    const fit = Math.hypot(radius, cell / 2);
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
    const lab = this._islands(fit);
    const startNeed = startOK ? startFloor - TOL : -1;
    const goalNeed = (goalClr < radius ? goalClr : radius) - TOL;
    let s = this._tieTo(ax, az, fit, startNeed);
    if (s < 0) return null;
    let startTie = this._tie;
    let g = this._tieTo(bx, bz, fit, goalNeed);
    let goalTie = this._tie;
    let partial = false;
    if (g < 0 || lab[g] !== lab[s]) {
      // The two nodes are on different islands. Furniture leaves small islands
      // that the nearest node can land on, so try the goal on the start's
      // island, then the start on the goal's, each by a leg that is at least
      // a squeeze. Failing both, the goal is out of reach: head for the node
      // nearest to it.
      const g2 = this._tieTo(bx, bz, fit, goalNeed, lab, lab[s]);
      if (g2 >= 0 && this._tie > 0) {
        g = g2; goalTie = this._tie;
      } else {
        const s2 = g >= 0 && startOK ? this._tieTo(ax, az, fit, startNeed, lab, lab[g]) : -1;
        if (s2 >= 0 && this._tie > 0) {
          s = s2; startTie = this._tie;
        } else {
          partial = true;
          g = this._snap(bx, bz, fit, -1, Infinity, lab, lab[s]);
        }
      }
    }
    // the start joins the string pulling only with a clean leg; the path only
    // runs on to the goal itself when the goal is free and its leg is clean
    const startLeg = startOK && startTie === 2;
    let goalLeg = goalFree && goalTie === 2 && !partial;

    const end = this._astar(s, g, radius, maxExpansions);
    if (!this._reached) { partial = true; goalLeg = false; }

    // nodes of the raw path: the start, the grid nodes, then the goal
    const path = this._path, parent = this._parent, clr = this._clr;
    let count = 0;
    for (let i = end; i !== -1; i = parent[i]) path[count++] = i;
    const X = this._px, Z = this._pz, C = this._pc;
    X[0] = ax; Z[0] = az; C[0] = startClr;
    let m = 1;
    for (let i = count - 1; i >= 0; i--) {
      const node = path[i], iz = (node / nx) | 0;
      X[m] = minX + (node - iz * nx) * cell; Z[m] = minZ + iz * cell; C[m] = clr[node]; m++;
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
    return this._nodePoint(this._snap(x, z, Math.hypot(radius, this.cell / 2), -1, maxDist));
  }

  // A random spot in rect where a circle fits, on the largest stretch of floor
  // the rect holds: never inside furniture, and never in a pocket behind it
  // that a creature could not walk out of. null when the rect has no room.
  randomFree(rect, radius = 0.45, rng = Math.random, canPassDoor = defaultCanPass) {
    this._syncDoors(canPassDoor);
    const r = toRect(rect);
    const { cell, minX, minZ, nx, nz } = this;
    const fit = Math.hypot(radius, cell / 2);
    const lab = this._islands(fit);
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
      if (this._snap(x, z, fit, radius - TOL, cell * 2, lab, island) >= 0 && this._snapClear) return { x, z };
    }
    // a crowded rect: settle for one of the island's nodes
    let pick = Math.floor(rng() * most);
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        if (lab[iz * nx + ix] === island && pick-- === 0) return this._nodePoint(iz * nx + ix);
      }
    }
    return null;
  }

  _nodePoint(i) {
    if (i < 0) return null;
    const iz = (i / this.nx) | 0;
    return { x: this.minX + (i - iz * this.nx) * this.cell, z: this.minZ + iz * this.cell };
  }
}
