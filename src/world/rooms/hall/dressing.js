// rooms/hall/dressing.js - the long hall. Landmark: the empty wheelchair at the
// far end, facing whoever comes in, under two rows of family portraits with
// their eyes gouged out.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'hall',
  items: [
    // ---- the runner, in two lengths
    { kit: 'rug', at: [0, -7.1], opts: { width: 1.25, length: 12.2, rumple: 0.3, seed: 2 }, rug: { runner: true, palette: 'red', seed: 5, decay: 0.7, repeat: 5 } },
    { kit: 'rug', at: [0.04, -19.6], rot: 1.2, opts: { width: 1.25, length: 11.6, rumple: 0.6, seed: 9 }, rug: { runner: true, palette: 'red', seed: 5, decay: 0.7, repeat: 5 } },

    // ---- the family, west wall then east wall
    { kit: 'portrait', on: 'wall', wall: 'w', at: -1.7, y: 1.85, width: 0.72, figure: 'woman', gouged: true, seed: 21, style: 'gilt', askew: 0.03 },
    { kit: 'portrait', on: 'wall', wall: 'w', at: -8.6, y: 2.12, width: 0.78, figure: 'man', gouged: true, seed: 11, style: 'dark', askew: -0.04 },
    { kit: 'portrait', on: 'wall', wall: 'w', at: -13.2, y: 1.8, width: 0.6, figure: 'child', gouged: true, seed: 10, style: 'oval', askew: 0.09 },
    { kit: 'portrait', on: 'wall', wall: 'w', at: -21.3, y: 1.85, width: 1.05, height: 0.86, figure: 'group5', gouged: true, seed: 31, style: 'gilt', askew: -0.02 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -2.6, y: 1.9, width: 0.8, figure: 'man', gouged: true, seed: 18, style: 'gilt', askew: -0.03 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -9.4, y: 1.82, width: 0.62, figure: 'child', gouged: true, seed: 23, style: 'dark', askew: 0.12 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -14.2, y: 1.9, width: 0.72, figure: 'woman', gouged: true, seed: 9, style: 'oval', askew: -0.05 },
    { kit: 'portrait', on: 'wall', wall: 'e', at: -18.6, y: 1.86, width: 0.7, figure: 'man', gouged: true, seed: 41, style: 'dark', askew: 0.04 },
    // one has come off its nail and leans where it fell
    { kit: 'portrait', at: [1.74, -22.6], face: 'w', y: 0.47, tilt: [-11, 0], width: 0.66, figure: 'child', gouged: true, seed: 27, style: 'gilt' },

    // ---- west wall furniture. Nothing deep stands in the middle of the hall
    // or opposite another piece: creatures charge down it and the player must
    // be able to step a full two meters aside.
    { id: 'commode', model: 'gothiccommode_01', wall: 'w', at: -8.6 },
    { model: 'mantel_clock_01', on: 'commode', at: [0.05, -0.05] },
    { kit: 'photo', on: 'commode', at: [-0.38, 0.02], rot: 18, figure: 'woman', seed: 5, gouged: true },
    { kit: 'photo', on: 'commode', at: [0.4, 0.06], rot: -24, figure: 'child', seed: 6 },
    { model: 'wooden_candlestick', on: 'commode', at: [-0.2, 0.12] },
    { kit: 'mirror', wall: 'w', at: -16.2, opts: { width: 0.8, height: 1.9, cracked: true, seed: 4 }, tilt: [-4, 0] },
    { model: 'dining_chair_02', wall: 'w', at: -23.6, rot: 14 },
    { kit: 'books', at: [-1.45, -24.6], rot: 30, opts: { count: 6, seed: 3 } },

    // ---- east wall furniture
    { id: 'stand', model: 'side_table_tall_01', wall: 'e', at: -7.6 },
    { model: 'ceramic_vase_01', on: 'stand' },
    { kit: 'dustSheet', wall: 'e', at: -16.0, opts: { width: 1.35, depth: 0.5, height: 0.92, seed: 12 }, collide: [1.35, 0.5] },
    { model: 'brass_vase_01', at: [1.55, -25.4], collide: false },

    // ---- the far end: the wheelchair and the sweets
    { id: 'wheelchair', model: 'hero_wheelchair', at: [1.05, -21.9], rot: 22 },
    { kit: 'gummyJar', at: [0.2, -20.6], rot: 200, opts: { spilled: true, seed: 74 } },
    { model: 'street_rat', at: [1.5, -12.6], rot: 150 },

    // ---- decay
    { kit: 'fallenPlaster', wall: 'w', at: -18.9, opts: { width: 1.25, height: 1.75, seed: 21 } },
    { kit: 'debris', at: [-1.35, -18.8], opts: { radius: 0.5, seed: 14 } },
    { kit: 'papers', at: [0.9, -3.4], opts: { count: 6, radius: 0.7, seed: 2 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [0.5, -8.2], drop: 0.004, size: [2.6, 2.2], seed: 2, opacity: 0.8 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'e', at: -20.6, y: 1.1, size: [1.5, 1.9], seed: 4, opacity: 0.6 },
    { kit: 'stain', kind: 'drag', at: [0.25, -16.4], rot: 4, size: [1.1, 3.6], seed: 12, opacity: 0.55 },
    { kit: 'stain', kind: 'handprints', on: 'wall', wall: 'w', at: -24.6, y: 1.25, size: [0.55, 0.7], seed: 7, opacity: 0.7 },
    { kit: 'stain', kind: 'drag', on: 'wall', wall: 'w', at: -14.4, y: 1.4, rot: 0, size: [1.2, 1.8], seed: 77, tint: 0xa01810, opacity: 0.95, when: 'changed' },
    { kit: 'cobweb', corner: 'nw', opts: { size: 0.9, seed: 5 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 1.0, seed: 6 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.8, seed: 7 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [-1.83, 3.16, -14.0], to: [1.83, 2.95, -14.7], count: 6, seed: 3 },
    { kit: 'cobwebStrands', at: [0, 0], from: [-1.83, 3.2, -5.9], to: [-0.4, 3.28, -4.4], count: 4, seed: 8 },
  ],
};
