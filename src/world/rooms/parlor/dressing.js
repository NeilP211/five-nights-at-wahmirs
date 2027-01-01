// rooms/parlor/dressing.js - the parlor. Landmark: the fire on the east wall,
// straight ahead of the hall door, with the family's portrait over the mantel
// and the chesterfield drawn up to it. Nearer the door, tea is still laid on the
// round table under a lamp, and the grand piano stands in the corner. (The
// fireplace is architecture: world.fireplace. Things on its mantel are lifted
// to y 1.3 and the portrait hangs on the chimney breast with gap.)
// Format: see the top of world/dressing.js. Plain data, no imports. (saveId is
// the name saved games already know a pickup by, from where it used to lie.)

export default {
  room: 'parlor',
  items: [
    // ---- the hearth: the chesterfield, the low table, a chair either side
    { kit: 'rug', at: [11.05, -6.0], opts: { width: 3.4, length: 4.6, rumple: 0.35, seed: 3 }, rug: { palette: 'red', seed: 18, decay: 0.75 } },
    { id: 'sofa', model: 'sofa_03', at: [10.15, -6.0], face: 'e', scale: 0.85 },
    { id: 'coffee', model: 'gothic_coffee_table', at: [11.8, -6.0], scale: 0.8 },
    { model: 'chess_set', on: 'coffee', at: [0.05, -0.05], rot: 15 },
    { pickup: 'pills', on: 'coffee', at: [0.38, 0.38], saveId: 'pills@11.9,-5.6' },
    { note: 'parlor', on: 'coffee', at: [-0.35, 0.3], rot: 30, lift: 0.004 },
    { model: 'armchair_01', at: [11.95, -7.95], face: 's', rot: 22 },
    { kit: 'dustSheetOver', at: [11.95, -4.05], rot: 170, points: [[-0.34, 1.05, -0.34], [0.34, 1.05, -0.34], [-0.38, 0.62, 0.3], [0.38, 0.62, 0.3], [0, 0.46, 0.36]], opts: { seed: 14 }, collide: [0.9, 0.9] },
    { model: 'hero_fire_irons', wall: 'e', at: -7.23 },
    { model: 'hero_fire_screen', at: [12.9, -7.25], face: 'w', rot: -15 },
    { kit: 'coalScuttle', at: [13.28, -4.8], rot: -30 },

    // ---- the mantel and the portrait over it
    { model: 'mantel_clock_01', at: [13.465, -6.0], y: 1.3, face: 'w' },
    { model: 'wooden_candlestick', at: [13.46, -6.66], y: 1.3 },
    { model: 'wooden_candlestick', at: [13.46, -5.34], y: 1.3 },
    { kit: 'photo', at: [13.47, -5.68], y: 1.3, face: 'w', rot: -14, figure: 'child', seed: 7, opts: { width: 0.13, height: 0.17 } },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -6, y: 2.22, gap: 0.325, width: 1.0, height: 1.2, figure: 'group5', gouged: true, seed: 4, style: 'gilt', askew: 0.02 },

    // ---- tea, still laid, under the lamp
    { kit: 'rug', at: [6.7, -6.75], rot: 6, opts: { width: 2.6, length: 2.9, rumple: 0.4, seed: 9 }, rug: { palette: 'green', seed: 7, decay: 0.8 } },
    { id: 'tea', model: 'round_wooden_table_01', at: [6.7, -6.75] },
    { model: 'tea_set_01', on: 'tea', at: [0.0, 0.16], rot: 10, scale: 0.8 },
    { model: 'greenchair_01', at: [5.75, -6.7], face: 'e', rot: 10 },
    { model: 'greenchair_01', at: [7.2, -7.8], face: 's', rot: -25 },

    // ---- the wardrobe on the bath wall (something waits in it on Night 3), the clock beside it
    { id: 'wardrobe', model: 'hero_wardrobe', wall: 'n', at: 9.4, expose: 'parlorWardrobe', set: { door_left: { ry: -7 } } },
    { model: 'vintage_grandfather_clock_01', wall: 'n', at: 7.65 },
    { model: 'spinning_wheel_01', at: [12.1, -9.0] },
    { model: 'brass_vase_01', wall: 'n', at: 4.75 },
    { model: 'fancy_picture_frame_02', on: 'wall', wall: 'n', at: 4.0, y: 1.95, scale: 1.5 },

    // ---- the piano
    { id: 'piano', model: 'hero_grand_piano', at: [5.0, -2.75], face: 'n' },
    { model: 'ottoman_01', at: [5.0, -4.35], rot: 4, scale: 0.75 },
    { model: 'hero_stuffed_bird', on: 'piano', at: [0.3, -0.5], rot: 200 },
    { kit: 'photo', on: 'piano', at: [-0.3, -0.25], rot: 190, figure: 'woman', seed: 17, gouged: true },
    { model: 'brass_candleholders', pick: 'brass_candleholder_02', on: 'piano', at: [0.42, 0.25] },
    { kit: 'papers', at: [5.9, -4.6], letters: true, opts: { count: 6, radius: 0.55, seed: 12 } },

    // ---- west wall: the pier table under its glass, the stand by the door
    { id: 'pier', model: 'classicconsole_01', wall: 'w', at: -8.2 },
    { model: 'brass_candleholders', pick: 'brass_candleholder_03', on: 'pier', at: [-0.48, 0.0] },
    { model: 'lion_head', on: 'pier', at: [0.4, -0.02], rot: 12 },
    { kit: 'mirror', on: 'wall', wall: 'w', at: -8.2, y: 1.22, opts: { width: 0.72, height: 1.05, cracked: true, seed: 5 } },
    { model: 'greenchair_01', at: [2.85, -6.95], face: 'e', rot: -8 },
    { id: 'stand', model: 'side_table_tall_01', wall: 'w', at: -2.5 },
    { model: 'antique_ceramic_vase_01', on: 'stand' },
    { model: 'hanging_picture_frame_03', on: 'wall', wall: 'w', at: -2.2, y: 1.85, rot: 0, tilt: [0, 4] },
    { model: 'hanging_picture_frame_03', on: 'wall', wall: 'w', at: -2.85, y: 1.62, tilt: [0, -7] },

    // ---- south wall: the writing cabinet, the settee under its picture, the gramophone
    { model: 'hero_secretary', wall: 's', at: 7.3 },
    { id: 'settee', model: 'sofa_01', wall: 's', at: 9.5 },
    { kit: 'throwOver', with: 'settee', at: [9.5, -1.53], face: 'n', cloth: 'velvet', points: [[-0.6, 0.8, -0.24], [0.05, 0.8, -0.24], [-0.6, 0.45, 0.0], [0.05, 0.45, 0.0], [-0.6, 0.43, 0.22], [0.05, 0.43, 0.22]], size: [0.85, 0.74], center: [-0.3, 0.02], slant: 0.28, low: 0.2, opts: { seed: 11 } },
    { kit: 'books', on: 'settee', at: [0.42, 0.02], rot: 20, opts: { count: 3, seed: 3 } },
    { model: 'fancy_picture_frame_01', on: 'wall', wall: 's', at: 9.5, y: 1.85, scale: 1.6, tilt: [0, -3] },
    { id: 'gtable', model: 'round_wooden_table_02', at: [12.9, -2.0] },
    { model: 'hero_gramophone', on: 'gtable', at: [0, 0], rot: -130 },

    // ---- the armoire you can hide in, in the corner behind the piano. (Not the painted
    // wardrobe on the bath wall: something waits in that.)
    { id: 'armoire', model: 'hero_armoire', wall: 's', at: 3.4 },
    { hide: 'wardrobe', at: [3.4, -1.45], enter: [3.4, -2.6], yaw: 3.1416 },

    // ---- decay
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [7.2, -3.6], drop: 0.004, size: [2.8, 2.4], seed: 9, opacity: 0.8 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 's', at: 12.3, y: 1.6, size: [1.8, 2.2], seed: 5, opacity: 0.55 },
    { kit: 'debris', at: [11.55, -1.75], opts: { radius: 0.45, seed: 22 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 41 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 1.1, seed: 42 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 1.0, seed: 43 } },
  ],
};
