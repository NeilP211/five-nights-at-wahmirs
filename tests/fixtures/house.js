// tests/fixtures/house.js - the manor floor from src/world.js as plain data:
// rooms, every wall with its gaps, the door colliders with their state, and
// every furniture collider. buildHouse() turns it into the same collider list
// World builds, without three.js: 83 boxes, compared one by one and in order
// with World.colliders in the running game. +X is east, +Z is south.
//
// world.js does not store heights yet. Each h below is read off the prop's
// meshes (the top of its bulk), so the tests can exercise "low furniture does
// not block sight".

export const WT = 0.3;           // wall thickness
export const DOOR_HALF = 0.18;   // half thickness of a door collider

export const ROOMS = {
  foyer:    { x0: -7,  x1: 7,   z0: 0.5,   z1: 8 },
  hall:     { x0: -2,  x1: 2,   z0: -26,   z1: 0.5 },
  dining:   { x0: -14, x1: -2,  z0: -9.7,  z1: -1 },
  kitchen:  { x0: -14, x1: -2,  z0: -17,   z1: -9.7 },
  master:   { x0: -14, x1: -2,  z0: -26,   z1: -17 },
  parlor:   { x0: 2,   x1: 14,  z0: -9.7,  z1: -1 },
  bath:     { x0: 2,   x1: 11,  z0: -16,   z1: -9.7 },
  study:    { x0: 2,   x1: 14,  z0: -26,   z1: -18 },
  backhall: { x0: -7,  x1: 7,   z0: -29.5, z1: -26 },
  nursery:  { x0: -5,  x1: 5,   z0: -37,   z1: -29.5 },
  stair:    { x0: 7,   x1: 13,  z0: 1,     z1: 6 },
};

// A meter of margin around the house, on the 0.25 m lattice the doors sit on.
export const BOUNDS = { minX: -15, maxX: 15, minZ: -38, maxZ: 9 };

// [ax, az, bx, bz, gaps]. A gap is [center along the wall, width, opening id].
export const WALLS = [
  // constant X
  [-14, -26, -14, -1, []],                          // west outer
  [-2, -26, -2, 0.5, [[-5.25, 1.5, 'dining']]],
  [2, -26, 2, 0.5, [[-5.25, 1.5, 'parlor']]],
  [-7, 0.5, -7, 8, []],                             // foyer west
  [7, 0.5, 7, 8, [[3.5, 3.0, 'gate']]],             // foyer east, the stair gate
  [14, -26, 14, -1, []],                            // east outer
  [11, -16, 11, -9.7, []],                          // bath east
  [-5, -37, -5, -29.5, []],                         // nursery west
  [5, -37, 5, -29.5, []],                           // nursery east
  [-7, -29.5, -7, -26, []],                         // backhall west
  [7, -29.5, 7, -26, []],                           // backhall east
  // constant Z
  [-7, 8, 7, 8, []],                                // foyer south
  [-14, -1, -2, -1, []],                            // dining south
  [2, -1, 14, -1, []],                              // parlor south
  [-14, -9.7, -2, -9.7, [[-8, 1.5, 'kitchen']]],
  [2, -9.7, 11, -9.7, [[6, 1.5, 'bath']]],
  [11, -9.7, 14, -9.7, []],                         // parlor north, east of bath
  [2, -16, 11, -16, []],                            // bath north
  [-14, -17, -2, -17, [[-8, 1.5, 'masterK']]],
  [2, -18, 14, -18, []],                            // study south
  [-14, -26, 14, -26, [[-4.5, 1.5, 'masterB'], [0, 1.8, 'archHB'], [4.5, 1.5, 'study']]],
  [-7, -29.5, 7, -29.5, [[0, 2.0, 'nursery']]],
  [-5, -37, 5, -37, []],                            // nursery north
  [-7, 0.5, 7, 0.5, [[0, 1.8, 'archFH']]],          // foyer and hall divide
  [7, 6, 13, 6, []],                                // stair south
  [7, 1, 13, 1, []],                                // stair north
  [13, 1, 13, 6, []],                               // stair east
];

// Openings with no leaf: never a collider.
export const ARCHES = ['archHB', 'archFH'];

// Door state at the start of a run. Every door starts closed.
export const DOOR_STATE = {
  dining:  { locked: false, sealed: false },
  parlor:  { locked: false, sealed: false },
  kitchen: { locked: false, sealed: false },
  bath:    { locked: false, sealed: false },
  masterK: { locked: false, sealed: false },
  masterB: { locked: false, sealed: false },
  study:   { locked: true,  sealed: false },   // needs the study key
  gate:    { locked: true,  sealed: false },   // needs the cellar key
  nursery: { locked: true,  sealed: true },    // boarded shut for good
};

// Which opening joins which two rooms.
export const LINKS = [
  ['foyer', 'hall', 'archFH'],
  ['foyer', 'stair', 'gate'],
  ['hall', 'dining', 'dining'],
  ['hall', 'parlor', 'parlor'],
  ['dining', 'kitchen', 'kitchen'],
  ['parlor', 'bath', 'bath'],
  ['kitchen', 'master', 'masterK'],
  ['hall', 'backhall', 'archHB'],
  ['master', 'backhall', 'masterB'],
  ['study', 'backhall', 'study'],
  ['backhall', 'nursery', 'nursery'],
];

// Furniture, with the same arguments world.js passes:
//   table    x, z, w, d          chair  x, z            note  x, z, y
//   wardrobe x, z, rot           bed    x, z, rot       shelf x, z, rot
//   box      w, h, d, x, y, z
const HALF_PI = Math.PI / 2;
export const PROPS = [
  // foyer
  ['table', -5, 6.6, 1.6, 0.6],
  ['note', 4.6, 6.6, 0.95],
  // dining
  ['table', -8, -5, 3.4, 1.2],
  ['chair', -9.1, -3.6], ['chair', -9.1, -6.4],
  ['chair', -8, -3.6], ['chair', -8, -6.4],
  ['chair', -6.9, -3.6], ['chair', -6.9, -6.4],
  ['note', -12.5, -8.5, 0.95],
  // kitchen
  ['box', 3.0, 0.95, 0.7, -12.4, 0.48, -13],     // counter west
  ['box', 0.7, 0.95, 3.0, -3.0, 0.48, -13.5],    // counter east
  ['note', -12.4, -11, 0.97],
  // parlor
  ['box', 2.2, 0.8, 0.9, 10, 0.4, -3],           // sofa
  ['box', 0.9, 0.8, 0.9, 4.5, 0.4, -7.5],        // armchair
  ['wardrobe', 12.6, -8.4, -HALF_PI],
  ['note', 4.4, -2.2, 0.95],
  // bath
  ['box', 1.8, 0.6, 0.8, 9.5, 0.3, -14.5],       // tub
  ['box', 0.6, 0.5, 0.4, 3.0, 0.95, -10.5],      // sink cabinet
  ['note', 6, -15.4, 0.5],
  // master bedroom
  ['bed', -11, -22.5, 0],
  ['wardrobe', -3.4, -24, HALF_PI],
  ['box', 1.2, 0.9, 0.5, -13.3, 0.45, -19],      // dresser
  ['note', -11, -25.3, 0.95],
  // study
  ['table', 11, -22, 1.8, 0.9],
  ['shelf', 13.4, -24, -HALF_PI],
  ['shelf', 13.4, -20, -HALF_PI],
  ['note', 11, -23.4, 1.0],
  // back hall
  ['note', 5.4, -27.6, 0.95],
  // nursery
  ['box', 1.2, 0.8, 0.7, 0, 0.4, -34],           // crib
  ['box', 0.5, 0.5, 0.5, -3, 0.25, -31],         // toy chest
  // back hall again, in the order world.js adds them
  ['note', 2.4, -28.4, 0.95],                    // the nursery note, hall side
  ['chair', 0, -28.8],                           // shoved against the sealed door
  // hall
  ['box', 0.6, 0.9, 0.4, -1.6, 0.45, -2],        // side table
  ['box', 0.6, 0.9, 0.4, 1.6, 0.45, -18],        // side table
  ['box', 0.7, 2.4, 0.4, -1.65, 1.2, -10],       // grandfather clock
];

// footprint half sizes of a w x d prop turned by rot around the vertical
function turned(w, d, rot) {
  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  return [c * w / 2 + s * d / 2, s * w / 2 + c * d / 2];
}

const PROP_BOX = {
  table: (x, z, w, d) => [x, z, w / 2, d / 2, 1.0],
  chair: (x, z) => [x, z, 0.3, 0.3, 1.1],
  note: (x, z, y) => [x, z, 0.24, 0.24, y],
  wardrobe: (x, z, rot) => [x, z, ...turned(1.4, 0.7, rot), 2.4],
  bed: (x, z, rot) => [x, z, ...turned(2.0, 2.4, rot), 0.75],
  shelf: (x, z, rot) => [x, z, ...turned(1.6, 0.4, rot), 2.4],
  box: (w, h, d, x, y, z) => [x, z, w / 2, d / 2, y + h / 2],
};

// The opening a door id sits in: { id, isH, fixed, c, w } as world.js keeps it.
export function doorSpecs() {
  const specs = {};
  for (const [ax, az, , bz, gaps] of WALLS) {
    const isH = az === bz;
    for (const [c, w, id] of gaps) specs[id] = { id, isH, fixed: isH ? az : ax, c, w };
  }
  return specs;
}

// Build the collider list: walls, then doors, then furniture (world.js order).
// overrides: { doorId: { closed?, locked?, sealed? } } to start from another state.
// Returns { colliders, doors, rooms, bounds }; doors maps id to the door object
// that its collider carries, so a test can flip the state after the fact.
export function buildHouse(overrides = {}) {
  const colliders = [];
  const doors = {};

  for (const [ax, az, bx, bz, gaps] of WALLS) {
    const isH = az === bz;
    const lo = isH ? Math.min(ax, bx) : Math.min(az, bz);
    const hi = isH ? Math.max(ax, bx) : Math.max(az, bz);
    const fixed = isH ? az : ax;
    let cursor = lo;
    const segs = [];
    for (const [c, w] of gaps.slice().sort((g1, g2) => g1[0] - g2[0])) {
      if (c - w / 2 > cursor) segs.push([cursor, c - w / 2]);
      cursor = Math.max(cursor, c + w / 2);
    }
    if (cursor < hi) segs.push([cursor, hi]);
    for (const [s0, s1] of segs) {
      const c = (s0 + s1) / 2, half = (s1 - s0) / 2;
      const cx = isH ? c : fixed, cz = isH ? fixed : c;
      const hw = isH ? half : WT / 2, hd = isH ? WT / 2 : half;
      colliders.push({ minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd, door: null });
    }
  }

  const specs = doorSpecs();
  for (const id in specs) {
    if (ARCHES.includes(id)) continue;
    const { isH, fixed, c, w } = specs[id];
    const door = { id, isH, fixed, c, w, closed: true, isGate: id === 'gate', ...DOOR_STATE[id], ...overrides[id] };
    const half = w / 2;
    const col = isH
      ? { minX: c - half, maxX: c + half, minZ: fixed - DOOR_HALF, maxZ: fixed + DOOR_HALF }
      : { minX: fixed - DOOR_HALF, maxX: fixed + DOOR_HALF, minZ: c - half, maxZ: c + half };
    col.door = door;
    door.collider = col;
    colliders.push(col);
    doors[id] = door;
  }

  for (const [kind, ...args] of PROPS) {
    const [x, z, hw, hd, h] = PROP_BOX[kind](...args);
    colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, door: null, h, kind });
  }

  return { colliders, doors, rooms: ROOMS, bounds: BOUNDS };
}

// One standing spot per room with open floor around it, for tests that need a
// start or a goal in "the dining room".
export const SPOTS = {
  foyer:    { x: 0,    z: 5 },
  hall:     { x: 0,    z: -13 },
  dining:   { x: -12,  z: -5 },
  kitchen:  { x: -8,   z: -13.5 },
  master:   { x: -7,   z: -21 },
  parlor:   { x: 8,    z: -6 },
  bath:     { x: 6,    z: -13 },
  study:    { x: 7,    z: -22 },
  backhall: { x: -4,   z: -27.75 },
  nursery:  { x: 2.5,  z: -33 },
  stair:    { x: 10,   z: 3.5 },
};

// Small seeded generator so every random test replays the same numbers.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
