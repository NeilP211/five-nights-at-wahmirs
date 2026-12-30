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
  { a: [14, -26], b: [14, -1] },                                                    // east outer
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

export const PLAYER_START = { pos: { x: 0, y: 1.7, z: 6 }, yaw: Math.PI };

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
