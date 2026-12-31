// rooms/stair/dressing.js - the landing behind the cellar gate, and the cellar
// landing at the foot of the stairs.
//
// The landing is a narrow brick vestibule (x 7 to 8.8, z 1 to 6) with the gate
// on its west side and the arch of the stairs on its east. The gate's two leaves
// swing in over the whole middle of it, so everything stands in the two ends:
// the wine at the north end, the preserves and the lantern at the south.
// Landmark: the shelf of sweet jars beside the way down.
//
// The cellar landing is 2.52 m below (y -2.52), east of the last tread (x 12.15
// to 17.15, z 1.4 to 5.6; stairwell.js builds it). Nobody walks there: the game
// is won on the last treads. It is dressed to be seen from the stairs.
// Format: see the top of world/dressing.js. Plain data, no imports.

const CELLAR = -2.52;

export default {
  room: 'stair',
  items: [
    // ---- north end of the landing: the wine that came up and never got further
    { kit: 'wineRack', at: [7.9, 1.36], opts: { width: 1.14, height: 1.45, seed: 12 } },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_bordeaux', at: [7.42, 1.9], tilt: [0, 90], y: 0.04, rot: 30 },
    { model: 'wooden_bucket_01', at: [8.44, 1.75], rot: 30, collide: false },

    // ---- south end: the preserves shelf, a crate, the lantern that lit the way down
    { kit: 'cellarShelf', at: [7.86, 5.64], face: 'n', opts: { width: 1.31, height: 1.52, seed: 27 } },
    { id: 'crate', model: 'wooden_crate_01', at: [8.18, 5.24], face: 'n', rot: 3, collide: false },
    { model: 'wooden_lantern_01', on: 'crate', at: [-0.15, 0], rot: 20 },
    { model: 'wooden_broom', at: [7.45, 5.2], face: 'e', tilt: [0, -7], rot: 10, y: 0.12, collide: false },
    { kit: 'stain', kind: 'water', at: [7.9, 5.0], size: [1.3, 1.2], seed: 3, tint: 0x5a2a1a, opacity: 0.7 },
    { kit: 'stain', kind: 'drag', at: [7.85, 3.5], rot: 90, size: [0.9, 1.7], seed: 14, opacity: 0.5 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 91 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 92 } },

    // ---- the cellar landing, north side
    { kit: 'wineRack', at: [13.34, 1.69], y: CELLAR, opts: { seed: 31 } },
    { kit: 'barrelStack', at: [15.79, 1.98], y: CELLAR, rot: -5 },
    { kit: 'hangingChains', at: [14.65, 2.37], y: CELLAR + 2.02, face: 'e', rot: 7 },
    // ---- south side
    { kit: 'brokenCrates', at: [13.29, 5.15], y: CELLAR, face: 'n' },
    { kit: 'coalHeap', at: [14.41, 4.89], y: CELLAR + 0.002, face: 'e', rot: 15 },
    { kit: 'cellarShelf', at: [15.84, 5.31], y: CELLAR, face: 'n', opts: { seed: 44 } },
  ],
};
