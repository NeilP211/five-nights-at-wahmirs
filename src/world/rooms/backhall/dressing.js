// rooms/backhall/dressing.js - the back hall, the part of the house the family
// stopped using. Landmark: the boarded nursery door with a chair wedged under
// its handle, a doll sat on the chair facing out, and the stubs of the candles
// somebody kept burning in front of it. (The boards are architecture; the
// chair, the doll and the candles are here.)
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'backhall',
  items: [
    { kit: 'rug', at: [0, -27.75], rot: 90, opts: { width: 1.2, length: 9.6, rumple: 0.4, seed: 7 }, rug: { runner: true, palette: 'green', seed: 9, decay: 0.75, repeat: 4 } },

    // ---- the sealed nursery door
    { id: 'chair', model: 'dining_chair_02', at: [0.15, -28.8], y: 0.07, rot: 6, tilt: [-12, 0] },
    { model: 'hero_porcelain_doll', on: 'chair', at: [0, 0.06] },
    { kit: 'vigil', at: [0.15, -28.72], opts: { count: 8, radius: 0.5, arc: 200, seed: 11 } },
    { kit: 'matchbox', at: [-0.55, -28.5], rot: 35 },
    { note: 'nursery', on: 'wall', wall: 'n', at: 1.55, y: 1.45, tilt: [90, 0], rot: 4 },
    { model: 'hero_doll_head', at: [-1.7, -28.2], rot: 70 },
    { kit: 'stain', kind: 'drag', at: [0.3, -27.6], rot: 8, size: [1.0, 2.8], seed: 41, opacity: 0.6 },
    { kit: 'stain', kind: 'handprints', on: 'wall', wall: 'n', at: 2.25, y: 0.75, size: [0.4, 0.5], seed: 5, opacity: 0.75 },
    { kit: 'stain', kind: 'claw', on: 'wall', wall: 's', at: 2.3, y: 1.2, size: [1.0, 1.3], seed: 6, opacity: 0.9 },

    // ---- along the north wall, west of the door
    { id: 'bench', model: 'woodentable_01', wall: 'n', at: -4.3 },
    { pickup: 'ammo', amount: 6, on: 'bench', at: [0.4, 0.05], rot: 30 },
    { model: 'wooden_candlestick', on: 'bench', at: [-0.5, -0.1] },
    { kit: 'books', on: 'bench', at: [-0.05, -0.05], rot: -20, opts: { count: 3, seed: 12 } },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'n', at: -2.3, y: 1.5, size: [1.5, 2.2], seed: 12, opacity: 0.7 },
    { kit: 'debris', at: [-2.2, -28.9], opts: { radius: 0.4, seed: 19 } },

    // ---- north wall, east of the door: the shelves, the stand, and the
    // furniture that was carried out of the nursery and left under a sheet
    { id: 'shelves', model: 'painted_wooden_shelves', wall: 'n', at: 2.9 },
    { kit: 'photo', on: 'shelves', at: [-0.06, 0.12], y: 0.738, rot: 14, figure: 'child', seed: 22, gouged: true },
    { kit: 'gummyJar', on: 'shelves', at: [0.08, 0.12], y: 0.462, rot: 50, opts: { fill: 0.18, seed: 19 } },
    { kit: 'books', on: 'shelves', at: [-0.02, 0.13], y: 0.006, rot: 8, opts: { count: 1, seed: 15 } },
    { kit: 'portrait', on: 'wall', wall: 'n', at: 2.9, y: 2.0, width: 0.6, figure: 'child', gouged: true, seed: 33, style: 'dark', askew: 0.06 },
    { id: 'stand', model: 'side_table_tall_01', wall: 'n', at: 3.7 },
    { note: 'backhall', on: 'stand', at: [0, 0], rot: 20 },
    { kit: 'sheetedStack', wall: 'n', at: 5.1, opts: { width: 1.5, depth: 0.75, seed: 9 }, collide: [1.5, 0.75] },

    // ---- south wall: the pictures taken down and stood against it
    { kit: 'portrait', at: [-2.75, -26.26], face: 'n', y: 0.45, tilt: [-12, 0], width: 0.7, figure: 'woman', gouged: true, seed: 52, style: 'gilt' },
    { kit: 'portrait', at: [-2.05, -26.23], face: 'n', y: 0.375, tilt: [-10, 0], rot: 3, width: 0.58, figure: 'man', gouged: true, seed: 53, style: 'dark' },

    // ---- west end: the chair somebody sat in at the window
    { model: 'rockingchair_01', at: [-5.5, -27.65], face: 'w', rot: 14 },
    { model: 'wooden_lantern_01', at: [-5.95, -28.45], rot: 40 },
    { kit: 'books', at: [-4.95, -28.55], rot: 60, opts: { count: 4, seed: 21 } },

    // ---- east end: the boards went up from inside
    { model: 'wooden_ladder_02', at: [6.2, -26.7], rot: 88 },
    { model: 'wooden_bucket_01', at: [5.6, -26.5], collide: false },

    // ---- decay
    { kit: 'papers', at: [-2.9, -27.2], opts: { count: 6, radius: 0.6, seed: 17 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [3.6, -27.6], drop: 0.004, size: [2.4, 2.0], seed: 8, opacity: 0.8 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.8, seed: 71 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 72 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.8, seed: 73 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-1.0, 3.1, -29.3], to: [1.1, 2.6, -29.3], count: 6, seed: 4 },
  ],
};
