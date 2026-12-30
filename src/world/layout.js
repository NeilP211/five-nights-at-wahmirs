// world/layout.js - the floor plan as plain data and pure functions: rooms,
// walls, doors, nav links and the player start. Nothing here imports three.js
// or touches the DOM, so `npm test` (node --test) can load it.
//
// Coordinate convention: +X east, +Z south, so NORTH is -Z. Player starts in
// the foyer (south) facing north into the long hall.

export const H = 3.3;             // wall height
export const WT = 0.3;            // wall thickness
export const DOOR_H = 2.45;       // doorway opening height

export const ROOMS = {
  foyer:    { x0: -7,  x1: 7,   z0: 0.5,  z1: 8,    floor: 'wood' },
  hall:     { x0: -2,  x1: 2,   z0: -26,  z1: 0.5,  floor: 'wood' },
  dining:   { x0: -14, x1: -2,  z0: -9.7, z1: -1,   floor: 'wood' },
  kitchen:  { x0: -14, x1: -2,  z0: -17,  z1: -9.7, floor: 'tile' },
  master:   { x0: -14, x1: -2,  z0: -26,  z1: -17,  floor: 'wood' },
  parlor:   { x0: 2,   x1: 14,  z0: -9.7, z1: -1,   floor: 'wood' },
  bath:     { x0: 2,   x1: 11,  z0: -16,  z1: -9.7, floor: 'tile' },
  study:    { x0: 2,   x1: 14,  z0: -26,  z1: -18,  floor: 'wood' },
  backhall: { x0: -7,  x1: 7,   z0: -29.5,z1: -26,  floor: 'wood' },
  nursery:  { x0: -5,  x1: 5,   z0: -37,  z1: -29.5,floor: 'wood' },
  stair:    { x0: 7,   x1: 13,  z0: 1,    z1: 6,    floor: 'concrete' },
};

// nav links: [roomA, roomB, [x,z] doorway point, blockedForEnemies?]
export const LINKS = [
  ['foyer', 'hall', [0, 0.5]],
  ['foyer', 'stair', [7, 3.5], true],
  ['hall', 'dining', [-2, -5.25]],
  ['hall', 'parlor', [2, -5.25]],
  ['dining', 'kitchen', [-8, -9.7]],
  ['parlor', 'bath', [6, -9.7]],
  ['kitchen', 'master', [-8, -17]],
  ['hall', 'backhall', [0, -26]],
  ['master', 'backhall', [-4.5, -26]],
  ['study', 'backhall', [4.5, -26], true],
  ['backhall', 'nursery', [0, -29.5], true],
];

// wall lines: a [x,z] to b [x,z], axis-aligned, with gaps.
// gaps: [{ c, w, door }]  (c = world coord of gap center along the line)
export const WALLS = [
  // vertical walls (constant X)
  { a: [-14, -26], b: [-14, -1] },                                                  // west outer
  { a: [-2, -26], b: [-2, 0.5], gaps: [{ c: -5.25, w: 1.5, door: 'dining' }] },
  { a: [2, -26], b: [2, 0.5], gaps: [{ c: -5.25, w: 1.5, door: 'parlor' }] },
  { a: [-7, 0.5], b: [-7, 8] },                                                     // foyer west
  { a: [7, 0.5], b: [7, 8], gaps: [{ c: 3.5, w: 3.0, door: 'gate' }] },             // foyer east -> stair gate
  { a: [14, -26], b: [14, -1], yard: [[-18, -9.7]] },                              // east outer (solid, but unbuilt along the yard beside the bath)
  { a: [11, -16], b: [11, -9.7] },                                                  // bath east
  { a: [-5, -37], b: [-5, -29.5] },                                                 // nursery west
  { a: [5, -37], b: [5, -29.5] },                                                   // nursery east
  { a: [-7, -29.5], b: [-7, -26] },                                                 // backhall west
  { a: [7, -29.5], b: [7, -26] },                                                   // backhall east

  // horizontal walls (constant Z)
  { a: [-7, 8], b: [7, 8] },                                                        // foyer south (front door, sealed)
  { a: [-14, -1], b: [-2, -1] },                                                    // dining south
  { a: [2, -1], b: [14, -1] },                                                      // parlor south
  { a: [-14, -9.7], b: [-2, -9.7], gaps: [{ c: -8, w: 1.5, door: 'kitchen' }] },
  { a: [2, -9.7], b: [11, -9.7], gaps: [{ c: 6, w: 1.5, door: 'bath' }] },
  { a: [11, -9.7], b: [14, -9.7] },                                                 // parlor north, east of bath
  { a: [2, -16], b: [11, -16] },                                                    // bath north
  { a: [-14, -17], b: [-2, -17], gaps: [{ c: -8, w: 1.5, door: 'masterK' }] },
  { a: [2, -18], b: [14, -18] },                                                    // study south
  { a: [-14, -26], b: [14, -26], gaps: [
    { c: -4.5, w: 1.5, door: 'masterB' },
    { c: 0, w: 1.8, door: 'archHB' },
    { c: 4.5, w: 1.5, door: 'study' },
  ] },                                                                              // back hall south span
  { a: [-7, -29.5], b: [7, -29.5], gaps: [{ c: 0, w: 2.0, door: 'nursery' }] },
  { a: [-5, -37], b: [5, -37] },                                                    // nursery north
  { a: [-7, 0.5], b: [7, 0.5], gaps: [{ c: 0, w: 1.8, door: 'archFH' }] },          // foyer/hall divide
  // stair landing shell
  { a: [7, 6], b: [13, 6] },                                                        // stair south
  { a: [7, 1], b: [13, 1] },                                                        // stair north
  { a: [13, 1], b: [13, 6] },                                                       // stair east
];

// which doorway ids get what: open archways have no panel, locked ones need a
// key item, sealed ones never open, and the gate is the barred way down
export const DOORS = {
  open: ['archHB', 'archFH'],
  locked: { study: 'studyKey', gate: 'cellarKey' },
  sealed: ['nursery'],
  gate: 'gate',
};

// Which room each door swings into, and which end of its opening carries the
// hinges: 'lo' is the smaller coordinate along the wall, 'hi' the larger. As
// set here every leaf is the same hand (hinges on your left as you pull it
// open). The nursery doors are nailed shut and the gate is a pair of leaves.
export const DOOR_HANG = {
  dining:  { into: 'dining',  hinge: 'lo' },
  parlor:  { into: 'parlor',  hinge: 'hi' },
  kitchen: { into: 'kitchen', hinge: 'hi' },
  bath:    { into: 'bath',    hinge: 'hi' },
  masterK: { into: 'master',  hinge: 'hi' },
  masterB: { into: 'master',  hinge: 'lo' },
  study:   { into: 'study',   hinge: 'lo' },
  nursery: { into: 'nursery', hinge: 'lo' },
  gate:    { into: 'stair',   hinge: 'lo' },
};

// Sash windows, each on one side of a room (N is the z0 wall, S z1, W x0, E x1)
// with its center c along that wall. They are real openings in the picture but
// stay solid wall for collision and sight. drapes: 'open', 'drawn' or 'torn'.
const WIN = { w: 1.1, h: 1.7, sill: 0.85 };
export const WINDOWS = [
  { id: 'foyerSW',   room: 'foyer',    side: 'S', c: -4.6,   drapes: 'torn' },
  { id: 'foyerSE',   room: 'foyer',    side: 'S', c: 4.6,    boarded: true },
  { id: 'diningW1',  room: 'dining',   side: 'W', c: -3.3,   drapes: 'open' },
  { id: 'diningW2',  room: 'dining',   side: 'W', c: -7.4,   drapes: 'open' },
  { id: 'kitchenW',  room: 'kitchen',  side: 'W', c: -11.6,  h: 1.3, sill: 1.15 },
  { id: 'masterW',   room: 'master',   side: 'W', c: -21.5,  drapes: 'drawn' },
  { id: 'masterN',   room: 'master',   side: 'N', c: -10.5,  drapes: 'torn' },
  { id: 'parlorE1',  room: 'parlor',   side: 'E', c: -3.5,   drapes: 'open' },
  { id: 'parlorE2',  room: 'parlor',   side: 'E', c: -8.5,   drapes: 'open' },
  { id: 'studyE',    room: 'study',    side: 'E', c: -22,    drapes: 'drawn' },
  { id: 'bathE',     room: 'bath',     side: 'E', c: -12.85, w: 0.8, h: 1.1, sill: 1.35 },
  { id: 'backhallW', room: 'backhall', side: 'W', c: -27.75, drapes: 'torn' },
  { id: 'backhallE', room: 'backhall', side: 'E', c: -27.75, boarded: true },
].map((w) => ({ ...WIN, ...w }));

// the chained double front door, set into the foyer's south wall (which stays solid)
export const FRONT_DOOR = { id: 'front', room: 'foyer', side: 'S', c: 0, w: 2.4, h: 2.6 };

// built-in architecture that stands on the floor: where it is and what it blocks
export const FIREPLACE = { room: 'parlor', side: 'E', c: -6, w: 1.8, h: 1.3, depth: 0.45 };
export const BOOKCASES = [
  { room: 'study', side: 'E', c: -24.45, w: 1.35, n: 2, h: 2.6, depth: 0.36, seed: 31 },
  { room: 'study', side: 'E', c: -19.55, w: 1.35, n: 2, h: 2.6, depth: 0.36, seed: 57 },
];

// The way down. Behind the gate is a short landing (the vestibule); a mouth in
// its east wall opens on one straight flight between two walls, running east
// and down to the cellar landing. The rest of the stair room is solid.
export const STAIR = {
  vestibule: { x0: 7, x1: 8.8, z0: 1, z1: 6 },
  mouth: { c: 3.5, w: 1.4, h: 2.3 },
  topX: 8.65,              // the top nosing, flush with the vestibule's east face
  steps: 14, rise: 0.18, run: 0.25,
  landing: 1.45,           // length of the cellar landing past the last step
};

export const PLAYER_START = { pos: { x: 0, y: 1.7, z: 6 }, yaw: 0 };   // yaw 0 looks north, down the hall

// Height of the floor under (x, z): 0 everywhere but on the flight down, where
// it drops one riser per tread to the cellar landing.
export function floorY(x, z) {
  const { mouth, topX, steps, rise, run } = STAIR, r = ROOMS.stair;
  const d = x - topX;
  if (d <= 0 || x > r.x1 || Math.abs(z - mouth.c) > mouth.w / 2) return 0;
  return -rise * Math.min(steps, Math.floor(d / run) + 1);
}

// where a walk down the stairs ends the game: the last treads and the cellar landing
export function descentZone() {
  const { mouth, topX, steps, run } = STAIR;
  return { minX: topX + (steps - 1.5) * run, maxX: ROOMS.stair.x1 - WT / 2, minZ: mouth.c - mouth.w / 2, maxZ: mouth.c + mouth.w / 2 };
}

// one wall line resolved: its axis, the fixed coord, its sorted gaps and the
// solid runs [s0, s1] between them
function wallRuns(wall) {
  const [ax, az] = wall.a, [bx, bz] = wall.b;
  const isH = az === bz;
  const lo = isH ? Math.min(ax, bx) : Math.min(az, bz);
  const hi = isH ? Math.max(ax, bx) : Math.max(az, bz);
  const fixed = isH ? az : ax;
  const sorted = (wall.gaps || []).slice().sort((g1, g2) => g1.c - g2.c);

  let cursor = lo;
  const segs = [];
  for (const g of sorted) {
    const gs = g.c - g.w / 2, ge = g.c + g.w / 2;
    if (gs > cursor) segs.push([cursor, gs]);
    cursor = Math.max(cursor, ge);
  }
  if (cursor < hi) segs.push([cursor, hi]);
  return { isH, fixed, sorted, segs };
}

// every wall box of the floor. isH: along X. fixed: the constant coord. c:
// center along line. len: length. y0..y1 vertical span. solid: has a collider.
// Each gap gets a header (lintel) above the opening so there is no void above
// doors; the runs between gaps are full-height and solid.
export function wallBoxes(walls = WALLS) {
  const boxes = [];
  for (const wall of walls) {
    const { isH, fixed, sorted, segs } = wallRuns(wall);
    for (const g of sorted) boxes.push({ isH, fixed, c: g.c, len: g.w, y0: DOOR_H, y1: H, solid: false });
    for (const [s0, s1] of segs) {
      const c = (s0 + s1) / 2, len = s1 - s0;
      boxes.push({ isH, fixed, c, len, y0: 0, y1: H, solid: true });
    }
  }
  return boxes;
}

// the footprint of one wall box: { cx, cz, w, d } (w along X, d along Z)
export function boxFootprint(box) {
  const w = box.isH ? box.len : WT;
  const d = box.isH ? WT : box.len;
  const cx = box.isH ? box.c : box.fixed;
  const cz = box.isH ? box.fixed : box.c;
  return { cx, cz, w, d };
}

// colliders {minX,maxX,minZ,maxZ} of the solid wall boxes, in wall order
export function wallColliders(walls = WALLS) {
  const out = [];
  for (const box of wallBoxes(walls)) {
    if (!box.solid) continue;
    const { cx, cz, w, d } = boxFootprint(box);
    const hw = w / 2, hd = d / 2;
    out.push({ minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd });
  }
  return out;
}

// doorway specs by id, in wall order: { id, isH, fixed, c, w }
export function doorSpecs(walls = WALLS) {
  const specs = {};
  for (const wall of walls) {
    const { isH, fixed, sorted } = wallRuns(wall);
    for (const g of sorted) if (g.door) specs[g.door] = { id: g.door, isH, fixed, c: g.c, w: g.w };
  }
  return specs;
}

// ---------------------------------------------------------------------------
// what the shell is built from: room faces, openings, the wall core, built-ins
// ---------------------------------------------------------------------------
const EPS = 1e-9;
const SIDE_NORMAL = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] };   // into the room

// One side of a room rect as a line seen from inside: a is the inner corner on
// the viewer's left, b the one on the right, normal points into the room, fixed
// is the wall's center line. at(m) is the point m meters from a on the wall's
// center line; dist(c) turns a coordinate along the wall into meters from a.
function sideLine(rect, side) {
  const h = WT / 2, [nx, nz] = SIDE_NORMAL[side], isH = side === 'N' || side === 'S';
  const { x0, x1, z0, z1 } = rect;
  const a = side === 'N' ? [x0 + h, z0 + h] : side === 'S' ? [x1 - h, z1 - h] : side === 'W' ? [x0 + h, z1 - h] : [x1 - h, z0 + h];
  const b = side === 'N' ? [x1 - h, z0 + h] : side === 'S' ? [x0 + h, z1 - h] : side === 'W' ? [x0 + h, z0 + h] : [x1 - h, z1 - h];
  const fixed = side === 'N' ? z0 : side === 'S' ? z1 : side === 'W' ? x0 : x1;
  const tx = nz, tz = -nx;   // along the wall, left to right
  return {
    side, isH, fixed, normal: [nx, nz], a, b,
    length: Math.abs(isH ? b[0] - a[0] : b[1] - a[1]),
    dist: (c) => (isH ? (c - a[0]) * tx : (c - a[1]) * tz),
    at: (m) => (isH ? [a[0] + tx * m, fixed] : [fixed, a[1] + tz * m]),
  };
}

// The four inner faces of a room, each with the openings cut in it, as
// { from, to, bottom, top, kind, id } in meters from a. kind is door, arch,
// gate, window, frontDoor or mouth (the top of the stairs).
export function roomFaces(name) {
  const stair = name === 'stair';
  const rect = stair ? STAIR.vestibule : ROOMS[name];
  return ['N', 'S', 'W', 'E'].map((side) => {
    const line = sideLine(rect, side), openings = [];
    const cut = (c, w, bottom, top, kind, id) => {
      const m = line.dist(c);
      if (m - w / 2 > -EPS && m + w / 2 < line.length + EPS) openings.push({ from: m - w / 2, to: m + w / 2, bottom, top, kind, id });
    };
    for (const wall of WALLS) {
      const { isH, fixed, sorted } = wallRuns(wall);
      if (isH !== line.isH || Math.abs(fixed - line.fixed) > EPS) continue;
      for (const g of sorted) cut(g.c, g.w, 0, DOOR_H, DOORS.open.includes(g.door) ? 'arch' : g.door === DOORS.gate ? 'gate' : 'door', g.door);
    }
    for (const w of WINDOWS) if (w.room === name && w.side === side) cut(w.c, w.w, w.sill, w.sill + w.h, 'window', w.id);
    if (FRONT_DOOR.room === name && FRONT_DOOR.side === side) cut(FRONT_DOOR.c, FRONT_DOOR.w, 0, FRONT_DOOR.h, 'frontDoor', FRONT_DOOR.id);
    if (stair && side === 'E') cut(STAIR.mouth.c, STAIR.mouth.w, 0, STAIR.mouth.h, 'mouth', 'mouth');
    openings.sort((p, q) => p.from - q.from);
    return { room: name, ...line, openings };
  });
}

// a window or the front door resolved against its wall: where it is on the
// wall's center line, which way is into the room (normal) and which way is out
function onWall(o) {
  const line = sideLine(ROOMS[o.room], o.side);
  const [nx, nz] = line.normal;
  return {
    ...o, isH: line.isH, fixed: line.fixed,
    x: line.isH ? o.c : line.fixed, z: line.isH ? line.fixed : o.c,
    normal: [nx, nz], facing: [-nx, -nz],
  };
}

// every window: { id, room, side, c, w, h, sill, drapes, boarded, isH, fixed,
// x, z (on the wall's center line), normal (into the room), facing (outward) }
export function windowSpecs() { return WINDOWS.map(onWall); }
export function frontDoorSpec() { return onWall(FRONT_DOOR); }

// The wall core: wallBoxes() with the window and front door openings cut out
// and the unbuilt yard spans left off. Only for the picture and for shadows;
// collision still comes from wallColliders(), where windows are solid wall.
export function wallPieces(walls = WALLS) {
  const cuts = [...windowSpecs().map((w) => ({ ...w, y0: w.sill, y1: w.sill + w.h })), { ...frontDoorSpec(), y0: 0, y1: FRONT_DOOR.h }];
  const out = [];
  for (const wall of walls) {
    const { isH, fixed, sorted, segs } = wallRuns(wall);
    const piece = (p, q, y0, y1) => { if (q > p + EPS && y1 > y0 + EPS) out.push({ isH, fixed, c: (p + q) / 2, len: q - p, y0, y1 }); };
    for (const g of sorted) piece(g.c - g.w / 2, g.c + g.w / 2, DOOR_H, H);
    for (const seg of segs) {
      let runs = [seg];
      for (const [y0, y1] of wall.yard || []) runs = runs.flatMap(([p, q]) => [[p, Math.min(q, y0)], [Math.max(p, y1), q]]).filter(([p, q]) => q > p + EPS);
      for (const [p, q] of runs) {
        const mine = cuts.filter((o) => o.isH === isH && Math.abs(o.fixed - fixed) < EPS && o.c - o.w / 2 >= p - EPS && o.c + o.w / 2 <= q + EPS).sort((m, n) => m.c - n.c);
        let cursor = p;
        for (const o of mine) {
          piece(cursor, o.c - o.w / 2, 0, H);
          piece(o.c - o.w / 2, o.c + o.w / 2, 0, o.y0);
          piece(o.c - o.w / 2, o.c + o.w / 2, o.y1, H);
          cursor = o.c + o.w / 2;
        }
        piece(cursor, q, 0, H);
      }
    }
  }
  return out;
}

// How a door hangs: its doorway spec plus the room it swings into, the hinge
// end, and side (+1 when that room lies toward +X or +Z of the wall, else -1).
export function doorHang(id) {
  const spec = doorSpecs()[id], hang = DOOR_HANG[id];
  if (!spec || !hang) return null;
  const r = ROOMS[hang.into];
  const mid = spec.isH ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
  return { ...spec, into: hang.into, hinge: hang.hinge, side: mid > spec.fixed ? 1 : -1 };
}

// The fireplace and the bookcases against their walls: { kind, room, side, x, z
// (middle of the back, on the wall face), normal, w (along the wall), depth, h,
// n, seed, collider }.
export function builtIns() {
  const place = (kind, o, w) => {
    const line = sideLine(ROOMS[o.room], o.side), [nx, nz] = line.normal;
    const [cx, cz] = line.at(line.dist(o.c));
    const x = cx + nx * WT / 2, z = cz + nz * WT / 2;
    const fx = x + nx * o.depth, fz = z + nz * o.depth, hw = w / 2;
    const collider = line.isH
      ? { minX: x - hw, maxX: x + hw, minZ: Math.min(z, fz), maxZ: Math.max(z, fz) }
      : { minX: Math.min(x, fx), maxX: Math.max(x, fx), minZ: z - hw, maxZ: z + hw };
    return { kind, ...o, x, z, normal: [nx, nz], w, from: line.dist(o.c) - hw, to: line.dist(o.c) + hw, collider };
  };
  return [place('fireplace', FIREPLACE, FIREPLACE.w), ...BOOKCASES.map((b) => place('bookcase', { ...b, each: b.w }, b.w * b.n))];
}

// the solid parts of the stair room either side of the flight
export function stairColliders() {
  const { mouth, topX } = STAIR, r = ROOMS.stair;
  return [
    { minX: topX, maxX: r.x1, minZ: r.z0, maxZ: mouth.c - mouth.w / 2 },
    { minX: topX, maxX: r.x1, minZ: mouth.c + mouth.w / 2, maxZ: r.z1 },
  ];
}
