// rooms/dining/dressing.js - the dining room. Landmark: the long table under
// the chandelier, still laid for the five of them, a silver platter heaped
// with bright sweets in the middle of it; the carved fireplace behind, the
// tall chair at its head with the pier glass and the two windows beyond.
// One plate still has its sweet on it. A pistol lies among the others.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'dining',
  items: [
    // ---- the table and its five chairs (long axis east to west, on the line of the hall door)
    { kit: 'rug', at: [-8.0, -5.35], rot: 90, opts: { width: 3.3, length: 5.4, rumple: 0.3, seed: 6 }, rug: { palette: 'green', seed: 21, decay: 0.75 } },
    { id: 'table', model: 'dining_table', at: [-8.0, -5.28], stretch: [1.4, 1, 1.05], collide: [2.9, 1.3] },
    { model: 'woodenchair_01', at: [-10.2, -5.28], face: 'e' },                                   // the eldest, at the head
    { model: 'dining_chair_02', at: [-8.85, -6.45], face: 's' },
    { model: 'dining_chair_02', at: [-7.1, -6.55], face: 's', rot: -7 },
    { model: 'dining_chair_02', at: [-8.85, -4.13], face: 'n', rot: 5 },
    { model: 'dining_chair_02', at: [-7.2, -3.72], face: 'n', rot: 24 },                         // pushed back: the one who would not eat

    // ---- five places, one sweet each; four were eaten
    { kit: 'diningSetting', on: 'table', at: [-1.2, 0], rot: -90, opts: { eaten: true, seed: 2 } },
    { kit: 'diningSetting', on: 'table', at: [-0.85, -0.4], rot: 180, opts: { eaten: true, spilt: true, seed: 3 } },
    { kit: 'diningSetting', on: 'table', at: [0.9, -0.4], rot: 180, opts: { eaten: true, seed: 4 } },
    { kit: 'diningSetting', on: 'table', at: [-0.85, 0.4], opts: { eaten: true, seed: 5 } },
    { kit: 'diningSetting', on: 'table', at: [0.8, 0.4], opts: { gummy: 3, seed: 6 } },
    { note: 'dining', on: 'table', at: [1.16, 0.46], rot: 70 },

    // ---- down the middle of the cloth
    { kit: 'diningPlatter', on: 'table', at: [-0.15, -0.02], rot: 12, opts: { seed: 3 } },
    { model: 'brass_candleholders', pick: 'brass_candleholder_03', on: 'table', at: [-0.62, 0.0], scale: 0.6 },
    { kit: 'gummyJar', on: 'table', at: [0.3, 0.2], rot: 140, opts: { fill: 0.45, open: true, seed: 9 } },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_bordeaux', on: 'table', at: [0.5, -0.27] },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_champagne', on: 'table', at: [-0.38, 0.2], tilt: [90, 0], rot: 70, lift: 0.045 },
    { model: 'tea_set_01', on: 'table', at: [1.3, -0.02], rot: 82, scale: 0.85 },
    { model: 'street_rat', on: 'table', at: [-1.1, 0.33], rot: 250 },
    { pickup: 'pistol', on: 'table', at: [-0.1, 0.54], rot: 200, shadow: true },   // saves know a pickup by where it lies, to 10 cm: move one and it comes back. It throws its shadow on the page under it.
    { kit: 'newspaper', on: 'table', at: [-0.09, 0.47], rot: 8, opts: { seed: 4 } },   // under it: dark steel on a plain pale page, not lost among the cloth's checks

    // ---- south wall: the fireplace, cold, and who hangs either side of it
    { id: 'fireplace', model: 'hero_fireplace', wall: 's', at: -8.0 },
    { kit: 'fireIrons', at: [-9.55, -1.55], rot: 20 },
    { kit: 'coalScuttle', at: [-6.45, -1.6], rot: -30 },
    { kit: 'portrait', on: 'wall', wall: 's', at: -10.75, y: 1.98, width: 0.9, figure: 'man', gouged: true, seed: 14, style: 'gilt', askew: -0.03 },
    { kit: 'portrait', on: 'wall', wall: 's', at: -5.25, y: 1.98, width: 0.9, figure: 'woman', gouged: true, seed: 22, style: 'gilt', askew: 0.05 },
    { kit: 'dustSheetOver', at: [-12.1, -2.23], rot: 205, points: [[-0.36, 1.08, -0.34], [0.36, 1.08, -0.34], [-0.4, 0.64, 0.3], [0.4, 0.64, 0.3], [0, 0.46, 0.38]], opts: { seed: 9, drape: 0.12 }, collide: [0.95, 0.95] },

    // ---- west wall: the pier table and its glass between the windows
    { id: 'pier', model: 'classicconsole_01', wall: 'w', at: -5.35 },
    { kit: 'diningPierGlass', on: 'wall', wall: 'w', at: -5.35, y: 1.06, opts: { width: 0.95, height: 1.55, cracked: true, seed: 6 } },
    { kit: 'photo', on: 'pier', at: [0.5, 0.02], rot: -20, figure: 'group5', seed: 8, gouged: true },
    { model: 'brass_vase_01', on: 'pier', at: [-0.52, 0.0], scale: 0.6 },

    // ---- east wall, south of the hall door: the sideboard under the family, a chair either side
    { id: 'sideboard', model: 'woodentable_03', wall: 'e', at: -2.75 },
    { pickup: 'ammo', amount: 6, on: 'sideboard', at: [0.46, 0.05], rot: 15 },
    { model: 'jug_01', on: 'sideboard', at: [0.28, -0.14], rot: 200 },
    { model: 'brass_goblets', on: 'sideboard', at: [-0.2, 0.12], rot: 30 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -2.75, y: 1.95, width: 1.3, height: 1.02, figure: 'group5', gouged: true, seed: 19, style: 'gilt', askew: 0.02 },
    { model: 'dining_chair_02', wall: 'e', at: -3.85 },
    { model: 'dining_chair_02', wall: 'e', at: -1.65 },

    // ---- east wall, north of the door: the stag over a chest of linen
    { model: 'hero_deer_head', on: 'wall', wall: 'e', at: -7.9, y: 2.15 },
    { id: 'chest', model: 'vintage_wooden_drawer_01', wall: 'e', at: -7.9, gap: -0.01 },
    { model: 'carved_wooden_plate', on: 'chest', at: [-0.28, 0.02] },
    { kit: 'gummyJar', on: 'chest', at: [0.22, 0.02], rot: 30, opts: { fill: 0.15, seed: 12 } },

    // ---- north wall: the china cabinet, a spare chair, the vase on its stand
    { id: 'hutch', model: 'vintage_cabinet_01', wall: 'n', at: -11.6, gap: -0.017 },
    { model: 'dining_chair_02', wall: 'n', at: -9.75, rot: -8 },
    { id: 'stand', model: 'side_table_tall_01', wall: 'n', at: -4.6 },
    { model: 'ceramic_vase_01', on: 'stand' },
    { model: 'fancy_picture_frame_02', on: 'wall', wall: 'n', at: -4.6, y: 1.9, scale: 1.4 },
    { model: 'brass_vase_01', at: [-13.35, -9.05], collide: false },

    // ---- north wall, east of the kitchen door: the armoire you can hide in
    { id: 'armoire', model: 'hero_armoire', wall: 'n', at: -6.1 },
    { hide: 'wardrobe', at: [-6.1, -9.25], enter: [-6.1, -8.1], yaw: 0 },

    // ---- decay
    { kit: 'stain', y: 0.006, kind: 'water', at: [-11.2, -7.6], size: [2.4, 2.2], seed: 7, opacity: 0.6 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'n', at: -6.3, y: 1.9, size: [1.6, 2.2], seed: 2, opacity: 0.5 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [-11.4, -3.9], drop: 0.004, size: [2.6, 2.2], seed: 4, opacity: 0.7 },
    { kit: 'fallenPlaster', at: [-11.4, -3.9], rot: 40, opts: { width: 1.2, height: 3.29, ceiling: true, seed: 17 } },
    { kit: 'debris', at: [-12.9, -8.6], opts: { radius: 0.45, seed: 3 } },
    { kit: 'papers', at: [-5.1, -3.3], opts: { count: 5, radius: 0.6, seed: 8 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.0, seed: 11 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.9, seed: 12 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.1, seed: 13 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-10.0, 2.25, -5.35], to: [-8.45, 2.12, -5.35], count: 4, seed: 5 },
  ],
};
