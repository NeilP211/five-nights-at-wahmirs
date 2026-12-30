// rooms/stair/dressing.js - the landing behind the cellar gate. Everything is
// stacked along the north wall, clear of the gate and of the flight down.
// Landmark: the barrels, and the staves of the one that was broken open.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'stair',
  items: [
    { model: 'wine_barrel_01', wall: 'n', at: 12.25 },
    { model: 'wine_barrel_01', wall: 'n', at: 11.35, rot: 90 },
    { id: 'crate', model: 'wooden_crate_01', wall: 'n', at: 10.3, rot: -4 },
    { model: 'wooden_bucket_01', on: 'crate', at: [0.1, 0], rot: 30 },
    { model: 'metal_jug', at: [9.45, 1.45], collide: false },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece01', at: [8.9, 1.5], rot: 20 },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece03', at: [9.2, 1.95], rot: 75 },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece07', at: [8.6, 1.9], rot: 140 },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece10', at: [9.9, 1.9], rot: 200 },
    { kit: 'stain', kind: 'water', at: [9.2, 1.8], size: [1.8, 1.4], seed: 3, tint: 0x5a2a1a, opacity: 0.7 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'n', at: 11.6, y: 1.6, size: [2.2, 2.4], seed: 7, opacity: 0.6 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 91 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 1.0, seed: 92 } },
  ],
};
