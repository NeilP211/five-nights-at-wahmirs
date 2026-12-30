// rooms/parlor/dressing.js - the parlor. Landmark: the grand piano by the
// door and the chesterfield drawn up to the hearth on the east wall (the
// fireplace itself is architecture: keep the middle of the east wall clear).
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'parlor',
  items: [
    // ---- the seats by the fire
    { kit: 'rug', at: [11.0, -5.95], opts: { width: 3.6, length: 4.6, rumple: 0.35, seed: 3 }, rug: { palette: 'red', seed: 18, decay: 0.75 } },
    { id: 'sofa', model: 'sofa_03', at: [9.9, -5.95], face: 'e', scale: 0.85 },
    { id: 'coffee', model: 'gothic_coffee_table', at: [11.55, -5.95], scale: 0.8 },
    { model: 'chess_set', on: 'coffee', at: [0.05, -0.05], rot: 15 },
    { pickup: 'pills', on: 'coffee', at: [0.38, 0.38] },
    { note: 'parlor', on: 'coffee', at: [-0.35, 0.3], rot: 30 },
    { model: 'armchair_01', at: [11.5, -7.8], face: 's', rot: -12 },
    { kit: 'dustSheetOver', at: [11.5, -4.1], rot: 170, points: [[-0.34, 1.05, -0.34], [0.34, 1.05, -0.34], [-0.38, 0.62, 0.3], [0.38, 0.62, 0.3], [0, 0.46, 0.36]], opts: { seed: 14 }, collide: [0.9, 0.9] },
    { model: 'hero_fire_irons', wall: 'e', at: -8.1 },
    { kit: 'coalScuttle', at: [13.35, -7.45], rot: -30 },
    { model: 'hero_fire_screen', at: [13.2, -4.2], face: 'w', rot: 20 },

    // ---- the wardrobe on the bath wall (something waits in it on Night 3)
    { id: 'wardrobe', model: 'hero_wardrobe', wall: 'n', at: 9.4, expose: 'parlorWardrobe', set: { door_left: { ry: -7 } } },

    // ---- the piano
    { id: 'piano', model: 'hero_grand_piano', at: [5.0, -2.75], face: 'n' },
    { model: 'painted_wooden_stool', at: [5.0, -4.3], rot: 20 },
    { model: 'hero_stuffed_bird', on: 'piano', at: [0.3, -0.5], rot: 200 },
    { kit: 'photo', on: 'piano', at: [-0.3, -0.25], rot: 190, figure: 'woman', seed: 17, gouged: true },
    { kit: 'papers', at: [5.9, -4.9], opts: { count: 5, radius: 0.5, seed: 12 } },

    // ---- the rest of the walls
    { id: 'gtable', model: 'round_wooden_table_02', at: [12.9, -2.0] },
    { model: 'hero_gramophone', on: 'gtable', at: [0, 0], rot: -130 },
    { model: 'hero_secretary', wall: 'w', at: -8.4 },
    { model: 'sofa_01', wall: 's', at: 9.2 },
    { model: 'spinning_wheel_01', at: [12.9, -9.0] },
    { id: 'stand', model: 'side_table_tall_01', wall: 'w', at: -2.5 },
    { model: 'antique_ceramic_vase_01', on: 'stand' },
    { model: 'hanging_picture_frame_03', on: 'wall', wall: 'w', at: -2.2, y: 1.85, rot: 0, tilt: [0, 4] },
    { model: 'hanging_picture_frame_03', on: 'wall', wall: 'w', at: -2.85, y: 1.62, tilt: [0, -7] },
    { model: 'fancy_picture_frame_02', on: 'wall', wall: 'n', at: 3.7, y: 1.9, scale: 1.5 },

    // ---- decay
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [7.2, -3.6], drop: 0.004, size: [2.8, 2.4], seed: 9, opacity: 0.8 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 's', at: 12.3, y: 1.6, size: [1.8, 2.2], seed: 5, opacity: 0.55 },
    { kit: 'debris', at: [3.0, -1.9], opts: { radius: 0.45, seed: 22 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 41 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 1.1, seed: 42 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 43 } },
  ],
};
