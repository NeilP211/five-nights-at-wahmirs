// rooms/dining/dressing.js - the dining room. Landmark: the long table still
// laid for a meal nobody finished, a throne chair at its head and a pistol
// left among the plates.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'dining',
  items: [
    // ---- the table and its chairs (long axis east to west)
    { kit: 'rug', at: [-8.2, -5.1], rot: 90, opts: { width: 3.3, length: 5.4, rumple: 0.3, seed: 6 }, rug: { palette: 'green', seed: 21, decay: 0.75 } },
    { id: 'table', model: 'dining_table', at: [-8.2, -5.1], stretch: [1.2, 1, 1.05], collide: [2.4, 1.0] },
    { model: 'woodenchair_01', at: [-10.2, -5.1], face: 'e' },
    { model: 'dining_chair_02', at: [-9.1, -4.02], face: 'n' },
    { model: 'dining_chair_02', at: [-8.2, -3.95], face: 'n', rot: -6 },
    { model: 'dining_chair_02', at: [-7.3, -4.05], face: 'n', rot: 4 },
    { model: 'dining_chair_02', at: [-9.1, -6.18], face: 's' },
    { model: 'dining_chair_02', at: [-8.05, -6.62], face: 's', rot: 28 },     // pushed back, as if someone just left
    { model: 'dining_chair_02', at: [-6.5, -6.55], face: 's', rot: 75, tilt: [-90, 0], y: 0.24, collide: [0.5, 1.0] },   // and one went over

    // ---- on the table
    { model: 'brass_candleholders', pick: 'brass_candleholder_03', on: 'table', at: [0, 0], scale: 0.6 },
    { model: 'tea_set_01', on: 'table', at: [-0.72, -0.05], rot: 8 },
    { model: 'carved_wooden_plate', on: 'table', at: [0.15, -0.42] },
    { model: 'carved_wooden_plate', on: 'table', at: [0.95, 0.4], rot: 40 },
    { model: 'brass_goblets', on: 'table', at: [0.62, -0.1], rot: 30 },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_bordeaux', on: 'table', at: [0.36, 0.14] },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_champagne', on: 'table', at: [-0.3, 0.44], tilt: [90, 0], rot: 70, lift: 0.045 },
    { model: 'street_rat', on: 'table', at: [1.05, -0.2], rot: 250 },
    { pickup: 'pistol', on: 'table', at: [0.12, 0.42], rot: 200 },
    { note: 'dining', on: 'table', at: [-1.2, 0.3], rot: 75 },

    // ---- around the walls
    { id: 'hutch', model: 'vintage_cabinet_01', wall: 'n', at: -11.6 },
    { id: 'sideboard', model: 'woodentable_03', wall: 'e', at: -2.6 },
    { pickup: 'ammo', amount: 6, on: 'sideboard', at: [0.3, 0.05], rot: 15 },
    { model: 'jug_01', on: 'sideboard', at: [-0.35, -0.05], rot: 200 },
    { model: 'fancy_picture_frame_01', on: 'wall', wall: 'e', at: -2.6, y: 1.8, scale: 1.6 },
    { model: 'hero_deer_head', on: 'wall', wall: 'e', at: -7.9, y: 2.15 },
    { id: 'stand', model: 'side_table_tall_01', wall: 'n', at: -4.6 },
    { model: 'ceramic_vase_01', on: 'stand' },
    { model: 'fancy_picture_frame_02', on: 'wall', wall: 'n', at: -4.6, y: 1.9, scale: 1.4 },
    { model: 'brass_vase_01', at: [-13.35, -9.05], collide: false },
    { kit: 'dustSheet', at: [-12.9, -2.1], rot: 8, opts: { width: 1.0, depth: 1.0, height: 1.15, seed: 9 }, collide: [1.0, 1.0] },

    // ---- decay
    { kit: 'stain', kind: 'water', at: [-11.2, -7.6], size: [2.4, 2.2], seed: 7, opacity: 0.6 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'w', at: -2.6, y: 1.7, size: [1.8, 2.2], seed: 2, opacity: 0.55 },
    { kit: 'debris', at: [-12.9, -8.6], opts: { radius: 0.45, seed: 3 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.0, seed: 11 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.9, seed: 12 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.1, seed: 13 } },
  ],
};
