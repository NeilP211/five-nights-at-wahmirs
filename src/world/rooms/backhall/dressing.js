// rooms/backhall/dressing.js - the back hall. Landmark: the boarded nursery
// door with a chair wedged under its handle and a doll sat on the chair,
// facing out. (The boards are architecture; the chair and the doll are here.)
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'backhall',
  items: [
    { kit: 'rug', at: [0, -27.75], rot: 90, opts: { width: 1.2, length: 9.6, rumple: 0.4, seed: 7 }, rug: { runner: true, palette: 'green', seed: 9, decay: 0.75, repeat: 4 } },

    // ---- the sealed nursery door
    { id: 'chair', model: 'dining_chair_02', at: [0.15, -28.93], face: 'n', rot: 6, tilt: [12, 0] },
    { model: 'hero_porcelain_doll', on: 'chair', at: [0, 0.06], face: 'n' },
    { note: 'nursery', on: 'wall', wall: 'n', at: 1.55, y: 1.45, tilt: [90, 0], rot: 4 },
    { model: 'hero_doll_head', at: [-1.7, -28.2], rot: 70 },
    { kit: 'stain', kind: 'drag', at: [0.3, -27.6], rot: 8, size: [1.0, 2.8], seed: 41, opacity: 0.6 },
    { kit: 'stain', kind: 'handprints', on: 'wall', wall: 'n', at: 2.3, y: 0.75, size: [0.4, 0.5], seed: 5, opacity: 0.75 },
    { kit: 'stain', kind: 'claw', on: 'wall', wall: 's', at: 2.3, y: 1.2, size: [1.0, 1.3], seed: 6, opacity: 0.9 },

    // ---- along the north wall
    { id: 'bench', model: 'woodentable_01', wall: 'n', at: -4.3 },
    { pickup: 'ammo', amount: 6, on: 'bench', at: [0.4, 0.05], rot: 30 },
    { model: 'wooden_candlestick', on: 'bench', at: [-0.5, -0.1] },
    { kit: 'fallenPlaster', wall: 'n', at: -2.25, opts: { width: 1.0, height: 1.7, seed: 12 } },
    { kit: 'debris', at: [-2.2, -28.8], opts: { radius: 0.4, seed: 19 } },
    { id: 'shelves', model: 'painted_wooden_shelves', wall: 'n', at: 3.3 },
    { kit: 'portrait', on: 'wall', wall: 'n', at: 3.3, y: 2.0, width: 0.6, figure: 'child', gouged: true, seed: 33, style: 'dark', askew: 0.06 },
    { id: 'stand', model: 'side_table_tall_01', wall: 'n', at: 5.3 },
    { note: 'backhall', on: 'stand', at: [0, 0], rot: 20 },

    // ---- the two ends (kept low: a window may sit in each)
    { model: 'wine_barrel_01', at: [-6.3, -28.85] },
    { model: 'wooden_crate_01', at: [-6.3, -26.75], face: 'e', rot: 5 },
    { model: 'wooden_ladder_02', at: [6.15, -28.7], rot: 100 },
    { model: 'wooden_bucket_01', at: [6.3, -26.7], collide: false },

    // ---- decay
    { kit: 'papers', at: [-2.9, -27.2], opts: { count: 6, radius: 0.6, seed: 17 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.8, seed: 71 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 72 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.8, seed: 73 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-1.0, 3.1, -29.3], to: [1.1, 2.6, -29.3], count: 6, seed: 4 },
  ],
};
