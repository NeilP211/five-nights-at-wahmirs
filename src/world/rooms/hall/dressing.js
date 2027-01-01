// rooms/hall/dressing.js - the long hall. Landmark: the empty wheelchair at the
// far end, facing whoever comes in, under two rows of family portraits with
// their eyes gouged out; halfway along, the console with a lamp still burning.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'hall',
  items: [
    // ---- the runner, in two lengths
    { kit: 'rug', at: [0, -7.1], opts: { width: 1.25, length: 12.2, rumple: 0.3, seed: 2 }, rug: { runner: true, palette: 'red', seed: 5, decay: 0.7, repeat: 5 } },
    { kit: 'rug', at: [0.04, -19.6], rot: 1.2, opts: { width: 1.25, length: 11.6, rumple: 0.6, seed: 9 }, rug: { runner: true, palette: 'red', seed: 5, decay: 0.7, repeat: 5 } },

    // ---- the family, west wall then east wall. No picture hangs where a
    // sconce does (rooms/hall/lights.js).
    { kit: 'portrait', on: 'wall', wall: 'w', at: -1.7, y: 1.85, width: 0.72, figure: 'woman', gouged: true, seed: 21, style: 'gilt', askew: 0.03 },
    { kit: 'portrait', on: 'wall', wall: 'w', at: -8.75, y: 2.12, width: 0.78, figure: 'man', gouged: true, seed: 11, style: 'dark', askew: -0.04 },
    { kit: 'portrait', on: 'wall', wall: 'w', at: -13.95, y: 2.02, width: 0.6, figure: 'child', gouged: true, seed: 10, style: 'oval', askew: 0.09 },
    { kit: 'portrait', on: 'wall', wall: 'w', at: -21.5, y: 1.85, width: 1.05, height: 0.86, figure: 'group5', gouged: true, seed: 31, style: 'gilt', askew: -0.02 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -3.1, y: 1.9, width: 0.8, figure: 'man', gouged: true, seed: 18, style: 'gilt', askew: -0.03 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -8.9, y: 1.82, width: 0.62, figure: 'child', gouged: true, seed: 23, style: 'dark', askew: 0.12 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -12.5, y: 1.9, width: 0.72, figure: 'woman', gouged: true, seed: 9, style: 'oval', askew: -0.05 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -14.9, y: 1.86, width: 0.7, figure: 'man', gouged: true, seed: 41, style: 'dark', askew: 0.04 },
    // one has come off its nail and leans where it fell
    { kit: 'portrait', at: [1.75, -22.3], face: 'w', y: 0.425, tilt: [-11, 0], width: 0.66, figure: 'child', gouged: true, seed: 27, style: 'gilt' },

    // ---- furniture, in three groups down the walls. Nothing deep stands in
    // the middle of the hall or opposite another piece, and both walls are bare
    // from z -12.3 to -10.1: creatures charge down the hall and the player must
    // be able to step a full two meters aside.
    // by the foyer
    { model: 'dining_chair_02', wall: 'w', at: -3.3, rot: -8, gap: 0.01 },
    // outside the dining room
    { id: 'commode', model: 'gothiccommode_01', wall: 'w', at: -8.75 },
    { model: 'mantel_clock_01', on: 'commode', at: [0.05, -0.05] },
    { kit: 'photo', on: 'commode', at: [-0.38, 0.02], rot: 18, figure: 'woman', seed: 5, gouged: true },
    { kit: 'photo', on: 'commode', at: [0.4, 0.06], rot: -24, figure: 'child', seed: 6 },
    { model: 'wooden_candlestick', on: 'commode', at: [-0.2, 0.12] },
    { id: 'stand', model: 'side_table_tall_01', wall: 'e', at: -7.6 },
    { model: 'ceramic_vase_01', on: 'stand' },
    { kit: 'wallClock', on: 'wall', wall: 'w', at: -10.9, y: 2.0, hour: 3, minute: 7 },
    // halfway: the console with the lamp still burning on it
    { id: 'console', model: 'classicconsole_01', wall: 'w', at: -13.7 },
    { kit: 'photo', on: 'console', at: [-0.1, -0.02], rot: -14, figure: 'group5', seed: 8, gouged: true },
    { kit: 'books', on: 'console', at: [0.5, -0.04], rot: 12, opts: { count: 1, seed: 7 } },
    { model: 'carved_wooden_plate', on: 'console', at: [0.05, 0.12] },
    { kit: 'matchbox', on: 'console', at: [0.28, 0.14], rot: 70 },
    // a side table under a sheet, with whatever stood on it still standing on it
    { kit: 'dustSheetOver', wall: 'e', at: -16.4, opts: { seed: 12, drape: 0.3 }, collide: [1.35, 0.5],
      points: [[-0.6, 0.8, -0.18], [-0.6, 0.8, 0.18], [0.6, 0.8, -0.18], [0.6, 0.8, 0.18], [-0.28, 1.3, -0.02], [0.3, 1.02, 0.02]] },

    // the armoire you can hide in, under the last lamp that works
    { id: 'armoire', model: 'hero_armoire', wall: 'w', at: -18.55 },
    { hide: 'wardrobe', at: [-1.55, -18.55], enter: [-0.4, -18.55], yaw: -1.5708 },

    // ---- the far end: the wheelchair and the sweets
    { model: 'dining_chair_02', wall: 'w', at: -23.6, rot: 14, gap: 0.03 },
    { kit: 'books', at: [-1.45, -24.6], rot: 30, opts: { count: 6, seed: 3 } },
    { model: 'brass_vase_01', at: [1.55, -25.4], collide: false },
    { id: 'wheelchair', model: 'hero_wheelchair', at: [1.05, -21.9], rot: 22 },
    { kit: 'gummyJar', at: [0.2, -20.6], rot: 200, opts: { spilled: true, seed: 74 } },
    { model: 'street_rat', at: [1.5, -12.6], rot: 150 },

    // ---- decay
    { kit: 'stain', kind: 'water', on: 'wall', wall: 'w', at: -19.3, y: 2.2, size: [1.6, 2.1], seed: 21, opacity: 0.75 },
    { kit: 'debris', at: [-1.35, -19.85], opts: { radius: 0.5, seed: 14 } },
    { kit: 'papers', at: [0.9, -3.4], opts: { count: 6, radius: 0.7, seed: 2 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [0.5, -8.2], drop: 0.004, size: [2.6, 2.2], seed: 2, opacity: 0.8 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'e', at: -20.6, y: 1.1, size: [1.5, 1.9], seed: 4, opacity: 0.6 },
    { kit: 'stain', kind: 'drag', at: [0.25, -16.4], rot: 4, size: [1.1, 3.6], seed: 12, opacity: 0.55 },
    { kit: 'stain', kind: 'handprints', on: 'wall', wall: 'w', at: -24.6, y: 1.25, size: [0.55, 0.7], seed: 7, opacity: 0.7 },
    { kit: 'stain', kind: 'drag', on: 'wall', wall: 'w', at: -15.6, y: 1.4, rot: 0, size: [1.2, 1.8], seed: 77, tint: 0xa01810, opacity: 0.95, when: 'changed' },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 5 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 1.0, seed: 6 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.8, seed: 7 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-1.83, 3.16, -14.0], to: [1.83, 2.95, -14.7], count: 6, seed: 3 },
    { kit: 'cobwebStrands', at: [0, 0], from: [-1.83, 3.2, -5.9], to: [-0.4, 3.28, -4.4], count: 4, seed: 8 },
  ],
};
