// rooms/stair/dressing.js - the landing behind the cellar gate: a narrow brick
// vestibule (x 7 to 8.8, z 1 to 6) with the gate on its west side and the mouth
// of the flight down on its east. Everything is tucked into the two ends, clear
// of the walk from the gate to the stairs.
// Landmark: the barrel, and the staves of the one that was broken open.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'stair',
  items: [
    { model: 'wine_barrel_01', at: [8.2, 1.6] },
    { id: 'crate', model: 'wooden_crate_01', at: [8.15, 5.45], rot: -4 },
    { model: 'wooden_bucket_01', on: 'crate', at: [0.1, 0], rot: 30 },
    { model: 'metal_jug', at: [7.45, 1.45], collide: false },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece01', at: [7.5, 5.5], rot: 20, collide: false },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece03', at: [7.45, 5.05], rot: 75, collide: false },
    { model: 'wooden_barrels_01', pick: 'wooden_barrels_01_piece07', at: [7.5, 1.95], rot: 140, collide: false },
    { kit: 'stain', kind: 'water', at: [7.9, 5.3], size: [1.3, 1.2], seed: 3, tint: 0x5a2a1a, opacity: 0.7 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 91 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 92 } },
  ],
};
