// rooms/study/dressing.js - the locked study. Landmark: the desk under the lamp
// with the shotgun laid across it and a skull for a paperweight, and dead ahead
// of the door the father's portrait over the settee he slept on at the end,
// bottles round it. (The built-in bookcases are architecture: the east wall is
// left for them.)
// Format: see the top of world/dressing.js. Plain data, no imports. (saveId is
// the name saved games already know a pickup by, from where it used to lie. The
// gaps hold the pictures clear of the rail over the panelling.)

export default {
  room: 'study',
  items: [
    // ---- the desk
    { kit: 'rug', at: [8.6, -22.0], opts: { width: 4.2, length: 3.4, rumple: 0.3, seed: 5 }, rug: { palette: 'green', seed: 21, decay: 0.75 } },
    { id: 'desk', model: 'classicconsole_01', at: [8.9, -22.0], face: 'w', stretch: [1.1, 0.8, 1.3] },
    { model: 'greenchair_01', at: [9.9, -22.0], face: 'w', rot: 8 },
    { pickup: 'shotgun', on: 'desk', at: [-0.03, 0.21], rot: 6, expose: 'shotgunPickup', saveId: 'shotgun@10.1,-21.9' },
    { pickup: 'shells', amount: 6, on: 'desk', at: [-0.3, -0.16], rot: 20, saveId: 'shells@10.4,-22.6' },
    { pickup: 'cellarKey', on: 'desk', at: [0.42, -0.16], rot: -30 },
    { note: 'study', on: 'desk', at: [0.02, -0.14], rot: 8, lift: 0.004 },
    { model: 'hero_skull', on: 'desk', at: [0.62, -0.05], rot: -35 },
    { model: 'dining_chair_02', at: [7.5, -22.65], face: 'e', rot: 18 },
    { kit: 'papers', at: [7.8, -21.0], letters: true, opts: { count: 7, radius: 0.8, seed: 3 } },
    { kit: 'globe', at: [10.65, -20.55], rot: 30, opts: { seed: 3 }, collide: [0.44, 0.44] },
    { model: 'wooden_bucket_01', at: [10.35, -23.2] },

    // ---- dead ahead of the door: his portrait, the settee he slept on, the bottles
    { kit: 'portrait', on: 'wall', wall: 's', at: 4.5, y: 2.0, gap: 0.028, width: 0.95, height: 1.2, figure: 'man', gouged: true, seed: 5, style: 'gilt', askew: -0.03 },
    { id: 'cot', model: 'sofa_01', wall: 's', at: 4.5 },
    { kit: 'throwOver', with: 'cot', at: [4.5, -18.53], face: 'n', cloth: 'velvet', tint: 0x6f6a5c, points: [[-0.6, 0.8, -0.24], [0.05, 0.8, -0.24], [-0.6, 0.45, 0.0], [0.05, 0.45, 0.0], [-0.6, 0.45, 0.22], [0.05, 0.45, 0.22]], size: [0.85, 0.74], center: [-0.3, 0.02], slant: 0.28, low: 0.2, opts: { seed: 4 } },
    { id: 'rtable', model: 'round_wooden_table_02', at: [5.95, -18.8] },
    { kit: 'decanter', on: 'rtable', at: [-0.06, 0.02], rot: 30 },
    { model: 'wooden_candlestick', on: 'rtable', at: [0.22, -0.18] },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_bordeaux', at: [5.1, -19.45], y: 0.04, tilt: [90, 0], rot: 40 },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_burgundy', at: [5.7, -19.7] },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_alsace', at: [3.6, -19.3], y: 0.04, tilt: [90, 0], rot: -70 },

    // ---- west wall: the files, his trunk, the bust
    { id: 'files', model: 'vintage_wooden_drawer_01', wall: 'w', at: -20.6 },
    { model: 'hero_stuffed_bird', on: 'files', at: [-0.28, 0], rot: 20 },
    { model: 'standing_picture_frame_02', on: 'files', at: [0.25, 0.05], rot: -15 },
    { model: 'fancy_picture_frame_01', on: 'wall', wall: 'w', at: -20.6, y: 1.9, gap: 0.028, scale: 1.6 },
    { id: 'trunk', model: 'treasure_chest', wall: 'w', at: -23.0 },
    { kit: 'books', on: 'trunk', at: [-0.1, 0.0], rot: 12, opts: { count: 4, seed: 6 } },
    { id: 'stand', model: 'side_table_tall_01', wall: 'w', at: -24.5 },
    { model: 'marble_bust_01', on: 'stand', rot: -15 },

    // ---- north wall: the tall press, the bench with his instruments
    { id: 'press', model: 'gothiccabinet_01', wall: 'n', at: 7.0, scale: 0.85 },
    { id: 'bench', model: 'woodentable_03', wall: 'n', at: 10.4 },
    { model: 'vintage_microscope', on: 'bench', at: [-0.38, 0.02], rot: 30 },
    { model: 'binder_notebook', on: 'bench', at: [-0.05, 0.1], rot: 15 },
    { kit: 'bookRow', on: 'bench', at: [0.36, -0.12], opts: { count: 7, seed: 4 } },
    { model: 'hero_deer_head', on: 'wall', wall: 'n', at: 10.4, y: 2.25, gap: 0.028 },
    { model: 'wooden_stool_01', at: [10.1, -24.5], rot: 15 },

    // ---- the armoire you can hide in, between the press and the bench
    { id: 'armoire', model: 'hero_armoire', wall: 'n', at: 8.75 },
    { hide: 'wardrobe', at: [8.75, -25.55], enter: [8.75, -24.4], yaw: 0 },

    // ---- south wall: the stove and the chair drawn up to it, the steps for the top shelves
    { id: 'stove', model: 'hero_potbelly_stove', wall: 's', at: 9.7 },
    { kit: 'coalScuttle', at: [10.55, -18.7], rot: 20 },
    { kit: 'fireIrons', at: [8.9, -18.55], rot: 10 },
    { id: 'wing', model: 'armchair_01', at: [9.0, -19.85], face: 's', rot: -24 },
    { kit: 'throwOver', with: 'wing', at: [9.0, -19.85], face: 's', rot: -24, cloth: 'velvet', tint: 0x6f6a5c, points: [[-0.3, 1.07, -0.3], [0.3, 1.07, -0.3], [-0.3, 0.5, 0.1], [0.3, 0.5, 0.1], [-0.3, 0.55, 0.26], [0, 0.56, 0.28], [0.3, 0.55, 0.26]], size: [0.8, 0.86], center: [0, -0.08], low: 0.42, opts: { seed: 7 } },
    { kit: 'books', at: [9.75, -20.05], rot: 35, opts: { count: 5, seed: 21 } },
    { model: 'wooden_ladder_02', at: [12.55, -19.5], rot: 25 },
    { model: 'vintage_suitcase', at: [11.75, -18.42], face: 'n', rot: 4 },

    // ---- decay: books pulled from the shelves, loose pages
    { kit: 'books', at: [12.75, -23.6], rot: 20, opts: { count: 6, seed: 4 } },
    { kit: 'books', at: [12.6, -24.8], rot: 110, opts: { count: 4, seed: 6 } },
    { kit: 'books', at: [12.3, -20.6], rot: 200, opts: { count: 5, seed: 8 } },
    { kit: 'books', at: [6.2, -23.9], rot: 60, opts: { count: 3, seed: 10 } },
    { kit: 'papers', at: [11.9, -22.2], opts: { count: 6, radius: 0.7, seed: 15 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [6.5, -20.5], drop: 0.004, size: [2.6, 2.2], seed: 8, opacity: 0.8 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 61 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 62 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.9, seed: 63 } },
  ],
};
