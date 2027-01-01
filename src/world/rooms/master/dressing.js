// rooms/master/dressing.js - the master bedroom. Landmark: the curtained
// tester bed on the north wall, straight ahead of the kitchen door, and beside
// it the moonlit window with the dressmaker's form standing in it like someone
// looking out. The parents were packing when it happened: the cases are still
// open on the floor.
// Format: see the top of world/dressing.js. Plain data, no imports.
// (with: '<id>' marks a piece that belongs to another, byWindow one that is
// meant to stand at a window; the room checks read both. saveId is the name
// saved games already know a pickup by, from where it used to lie.)

export default {
  room: 'master',
  items: [
    // ---- the bed, its posts and hangings, the tables either side
    { kit: 'rug', at: [-7.26, -22.55], opts: { width: 3.0, length: 3.1, rumple: 0.4, seed: 8 }, rug: { palette: 'blue', seed: 14, decay: 0.75 } },
    { id: 'bed', model: 'gothicbed_01', wall: 'n', at: -7.3, scale: 1.15, gap: 0.14 },
    { kit: 'bedPosts', with: 'bed', at: [-7.26, -24.5], opts: { width: 1.86, length: 2.28, height: 2.28 } },
    { kit: 'bedCanopy', with: 'bed', at: [-7.26, -24.5], opts: { width: 1.86, length: 2.28, height: 2.28, seed: 6 } },
    { hide: 'bed', at: [-7.26, -24.5], enter: [-7.26, -22.45], yaw: 0 },
    { id: 'ns1', model: 'classicnightstand_01', wall: 'n', at: -8.72 },
    { note: 'master', on: 'ns1', at: [0.13, 0.07], rot: 15, lift: 0.004 },
    { id: 'ns2', model: 'classicnightstand_01', wall: 'n', at: -5.83 },
    { kit: 'photo', on: 'ns2', at: [-0.12, -0.08], rot: 20, figure: 'group5', seed: 12, gouged: true },
    { kit: 'candle', on: 'ns2', at: [0.14, 0.02], opts: { height: 0.05, seed: 5 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-8.19, 2.3, -23.36], to: [-6.33, 2.22, -23.36], count: 5, seed: 5 },

    // ---- the north window: the form that stands in it, the chair and the cradle in its light
    { model: 'hero_dress_form', at: [-10.35, -24.8], rot: 12, byWindow: true },
    { model: 'rockingchair_01', at: [-9.95, -22.55], face: 'n', rot: 28 },
    { id: 'cradle', model: 'hero_cradle', at: [-11.25, -23.0], rot: 24 },
    { kit: 'portrait', on: 'wall', wall: 'n', at: -12.45, y: 1.85, width: 0.56, figure: 'woman', gouged: true, seed: 15, style: 'oval', askew: -0.04 },

    // ---- west wall: the linen press, the drawn window, the blanket chest
    { id: 'press', model: 'gothiccabinet_01', wall: 'w', at: -24.25, scale: 0.85 },
    { id: 'chest', model: 'treasure_chest', wall: 'w', at: -19.55 },
    { kit: 'books', on: 'chest', at: [0.12, 0.0], rot: 15, opts: { count: 3, seed: 9 } },

    // ---- south wall: the dresser with the study key, the glass over it, the corset form in the corner
    { id: 'dresser', model: 'gothiccommode_01', wall: 's', at: -11.6 },
    { pickup: 'studyKey', on: 'dresser', at: [0.28, 0.06], rot: 35 },
    { model: 'hero_music_box', on: 'dresser', at: [-0.3, -0.02], rot: 12 },
    { kit: 'mirror', on: 'wall', wall: 's', at: -11.6, y: 1.4, opts: { width: 0.62, height: 0.86, cracked: true, seed: 3 } },
    { model: 'hero_corset_form', at: [-13.0, -18.0], rot: 40 },
    { model: 'painted_wooden_stool', at: [-10.3, -18.1], rot: 20 },
    { kit: 'papers', at: [-11.3, -18.6], letters: true, opts: { count: 5, radius: 0.5, seed: 7 } },
    { kit: 'portrait', on: 'wall', wall: 's', at: -9.75, y: 1.8, width: 0.6, figure: 'man', gouged: true, seed: 27, style: 'dark', askew: 0.05 },

    // ---- south wall, east of the kitchen door: the washstand under the candle
    { id: 'wash', model: 'woodentable_03', wall: 's', at: -5.6 },
    { model: 'jug_01', on: 'wash', at: [-0.32, 0.02], rot: 40 },
    { model: 'ceramic_pot', on: 'wash', at: [0.18, 0.0] },
    { model: 'wooden_candlestick', on: 'wash', at: [0.52, -0.1] },

    // ---- the corner by the armoire: a chair to read in
    { kit: 'rug', at: [-3.75, -18.95], rot: 8, opts: { width: 2.3, length: 2.6, rumple: 0.5, seed: 21 }, rug: { palette: 'red', seed: 5, decay: 0.8 } },
    { id: 'chair', model: 'armchair_01', at: [-2.95, -18.4], face: 'w', rot: -32 },
    { kit: 'throwOver', with: 'chair', at: [-2.95, -18.4], face: 'w', rot: -32, cloth: 'velvet', tint: 0x60667a, points: [[-0.3, 1.07, -0.3], [0.3, 1.07, -0.3], [-0.3, 0.5, 0.1], [0.3, 0.5, 0.1], [-0.3, 0.55, 0.26], [0, 0.56, 0.28], [0.3, 0.55, 0.26]], size: [0.8, 0.86], center: [0, -0.08], low: 0.42, opts: { seed: 2 } },
    { model: 'ottoman_01', at: [-3.7, -19.45], rot: 24 },
    { id: 'tea', model: 'round_wooden_table_02', at: [-4.25, -18.1] },
    { model: 'binder_notebook', on: 'tea', at: [-0.12, 0.08], rot: 35 },
    { model: 'brass_goblets', pick: 'brass_goblet_01', on: 'tea', at: [0.14, -0.1] },
    { pickup: 'pills', on: 'tea', at: [-0.05, -0.2], saveId: 'pills@-9.3,-25.6' },
    { id: 'stand', model: 'side_table_tall_01', wall: 'e', at: -19.45 },
    { model: 'ceramic_vase_01', on: 'stand' },
    { model: 'fancy_picture_frame_01', on: 'wall', wall: 'e', at: -19.45, y: 1.9, scale: 1.5, tilt: [0, 3] },

    // ---- the armoire you can hide in, on the east wall
    { id: 'armoire', model: 'hero_armoire', wall: 'e', at: -21.6, expose: 'masterWardrobe' },
    { hide: 'wardrobe', at: [-2.5, -21.6], enter: [-3.6, -21.6], yaw: 1.5708 },

    // ---- the middle of the floor: they were packing
    { model: 'vintage_suitcase', at: [-9.3, -20.35], rot: 32 },
    { model: 'greenchair_01', at: [-8.25, -21.35], face: 'w', rot: 34 },
    { id: 'trunk', model: 'treasure_chest', at: [-10.8, -21.15], rot: -18 },
    { kit: 'throwOver', with: 'trunk', at: [-10.8, -21.15], rot: -18, cloth: 'velvet', points: [[-0.44, 0.63, -0.22], [0.1, 0.63, -0.22], [-0.44, 0.63, 0.22], [0.1, 0.63, 0.22]], size: [0.95, 1.0], center: [-0.25, 0.14], low: 0.02, opts: { seed: 9 } },
    { kit: 'papers', at: [-9.2, -21.5], letters: true, opts: { count: 6, radius: 0.7, seed: 11 } },
    { kit: 'books', at: [-8.6, -19.9], rot: 50, opts: { count: 4, seed: 9 } },

    // ---- decay
    { kit: 'stain', kind: 'drag', at: [-5.2, -23.0], rot: -28, size: [1.2, 3.4], seed: 33, tint: 0x8a1410, opacity: 0.8 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [-6.2, -22.8], drop: 0.004, size: [2.6, 2.2], seed: 4, opacity: 0.8 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'w', at: -18.0, y: 1.7, size: [1.5, 2.2], seed: 8, opacity: 0.5 },
    { kit: 'fallenPlaster', wall: 'e', at: -24.6, opts: { width: 1.2, height: 1.7, seed: 31 } },
    { kit: 'debris', at: [-2.9, -24.5], opts: { radius: 0.5, seed: 15 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-8.0, 3.2, -21.5], to: [-8.35, 2.2, -21.2], count: 3, seed: 8 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.1, seed: 31 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 32 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.9, seed: 33 } },
  ],
};
