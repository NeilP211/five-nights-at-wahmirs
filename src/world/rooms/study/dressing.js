// rooms/study/dressing.js - the locked study. Landmark: the desk facing the
// door with the shotgun laid across it and a skull for a paperweight. (The
// built-in bookcases are architecture: the east wall is left for them.)
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'study',
  items: [
    // ---- the desk
    { kit: 'rug', at: [9.7, -22.0], opts: { width: 3.2, length: 4.4, rumple: 0.3, seed: 5 }, rug: { palette: 'green', seed: 21, decay: 0.75 } },
    { id: 'desk', model: 'classicconsole_01', at: [10.3, -22.0], face: 'w', stretch: [1.1, 0.8, 1.3] },
    { model: 'greenchair_01', at: [11.3, -22.0], face: 'w', rot: 8 },
    { pickup: 'shotgun', on: 'desk', at: [0.05, 0.2], rot: 6, expose: 'shotgunPickup' },
    { pickup: 'shells', amount: 6, on: 'desk', at: [-0.55, -0.12], rot: 20 },
    { pickup: 'cellarKey', on: 'desk', at: [0.42, -0.16], rot: -30 },
    { note: 'study', on: 'desk', at: [0.02, -0.14], rot: 8 },
    { model: 'hero_skull', on: 'desk', at: [0.7, 0.14], rot: -35 },
    { model: 'vintage_microscope', on: 'desk', at: [-0.7, -0.22], rot: 30 },
    { kit: 'papers', at: [9.1, -21.0], letters: true, opts: { count: 7, radius: 0.8, seed: 3 } },

    // ---- west wall: the files, the reading chair
    { id: 'files', model: 'vintage_wooden_drawer_01', wall: 'w', at: -20.3 },
    { model: 'hero_stuffed_bird', on: 'files', at: [-0.28, 0], rot: 20 },
    { model: 'standing_picture_frame_02', on: 'files', at: [0.25, 0.05], rot: -15 },
    { model: 'hero_deer_head', on: 'wall', wall: 'w', at: -20.3, y: 2.2 },
    { model: 'fancy_picture_frame_01', on: 'wall', wall: 'w', at: -23.4, y: 1.8, scale: 1.6 },
    { model: 'armchair_01', at: [3.9, -22.9], face: 'e', rot: -20 },
    { id: 'rtable', model: 'round_wooden_table_02', at: [3.0, -24.3] },
    { model: 'binder_notebook', on: 'rtable', at: [-0.1, 0.05], rot: 25 },
    { model: 'wooden_candlestick', on: 'rtable', at: [0.2, -0.18] },

    // ---- south wall
    { model: 'treasure_chest', wall: 's', at: 5.1 },
    { id: 'stand', model: 'side_table_tall_01', wall: 's', at: 7.7 },
    { model: 'marble_bust_01', on: 'stand', rot: -15 },
    { model: 'wooden_ladder_02', at: [12.4, -19.2], rot: 25 },
    { model: 'sofa_01', wall: 's', at: 10.4 },
    { model: 'ottoman_01', at: [10.1, -19.6], rot: 10 },
    { model: 'vintage_suitcase', at: [6.75, -19.0], face: 'n', rot: 14 },

    // ---- decay
    { kit: 'books', at: [8.8, -20.3], rot: 20, opts: { count: 6, seed: 4 } },
    { kit: 'books', at: [11.9, -24.1], rot: 110, opts: { count: 4, seed: 6 } },
    { kit: 'books', at: [6.2, -24.9], rot: 200, opts: { count: 5, seed: 8 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [6.5, -20.5], drop: 0.004, size: [2.6, 2.2], seed: 8, opacity: 0.8 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 61 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 62 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.9, seed: 63 } },
  ],
};
