// rooms/stair/dressing.js - the landing behind the cellar gate.
//
// The landing is a narrow brick vestibule (x 7 to 8.8, z 1 to 6) with the gate
// on its west side and the arch of the stairs on its east. The gate's two leaves
// swing in over the whole middle of it, so everything stands in the two ends:
// the wine at the north end, the preserves and the lantern at the south.
// Landmark: the shelf of sweet jars beside the way down.
//
// The cellar landing at the foot of the stairs lies outside the floor plan, so
// stairwell.js builds it and what is stored in it.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'stair',
  items: [
    // ---- north end of the landing: the wine that came up and never got further
    { kit: 'wineRack', at: [7.9, 1.36], opts: { width: 1.14, height: 1.45, seed: 12 }, collide: true },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_bordeaux', at: [7.5, 1.74], tilt: [0, 90], y: 0.04, rot: 8 },
    { model: 'wooden_bucket_01', at: [8.44, 1.75], rot: 30, collide: false },

    // ---- south end: the preserves shelf, a crate, the lantern that lit the way down
    { kit: 'cellarShelf', at: [7.86, 5.625], face: 'n', opts: { width: 1.31, height: 1.52, seed: 27 }, collide: true },
    { id: 'crate', model: 'wooden_crate_01', at: [8.18, 5.24], face: 'n', rot: 3 },
    { model: 'wooden_lantern_01', on: 'crate', at: [-0.15, 0], rot: 20 },
    { model: 'wooden_broom', at: [7.5, 5.22], face: 'n', tilt: [-9, 0], rot: -6, collide: false },
    { kit: 'stain', kind: 'water', at: [7.9, 5.0], size: [1.3, 1.2], seed: 3, tint: 0x5a2a1a, opacity: 0.7 },
    { kit: 'stain', kind: 'drag', at: [7.85, 3.5], rot: 90, size: [0.9, 1.7], seed: 14, opacity: 0.5 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 91 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 92 } },
  ],
};
