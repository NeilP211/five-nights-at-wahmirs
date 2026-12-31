// rooms/nursery/dressing.js - the sealed nursery. Landmark: the crib in the
// middle of the room under its mobile, a rocking chair drawn up to it and a
// ring of candles burned to nothing on the floor round it: somebody sat up
// with what was in there, for a long time. The toys are where they were left.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'nursery',
  items: [
    // ---- the crib and the vigil round it (the candles stand on the rug: y is its thickness)
    { kit: 'rug', at: [0, -33.9], opts: { width: 2.8, length: 3.4, rumple: 0.7, seed: 12 }, rug: { palette: 'blue', seed: 14, decay: 0.75 } },
    { id: 'crib', model: 'hero_crib', at: [0, -34.3] },
    { model: 'hero_nail_doll', on: 'crib', at: [0.2, 0], y: 0.325, rot: 20 },
    { kit: 'mobile', on: 'ceiling', at: [0.1, -34.3], opts: { drop: 1.1, seed: 2 } },
    { model: 'rockingchair_01', at: [1.6, -33.35], face: 'w', rot: -24 },
    { kit: 'candleHuddle', at: [-1.02, -34.3], y: 0.014, opts: { count: 4, seed: 2 } },
    { model: 'wooden_candlestick', at: [-1.0, -33.8] },
    { kit: 'candleHuddle', at: [-0.72, -33.4], y: 0.014, opts: { count: 5, seed: 5 } },
    { kit: 'candleHuddle', at: [-0.2, -33.2], y: 0.014, opts: { count: 3, seed: 9 } },
    { model: 'wooden_candlestick', at: [0.1, -33.16] },
    { kit: 'candleHuddle', at: [0.42, -33.28], y: 0.014, opts: { count: 5, seed: 14 } },
    { kit: 'candleHuddle', at: [0.95, -33.95], y: 0.014, opts: { count: 3, seed: 21 } },
    { kit: 'candleHuddle', at: [0.98, -34.55], y: 0.014, opts: { count: 4, seed: 27 } },
    { model: 'wooden_candlestick', at: [0.8, -35.0] },
    { kit: 'candleHuddle', at: [-0.1, -35.2], y: 0.014, opts: { count: 4, seed: 33 } },
    { kit: 'candleHuddle', at: [-0.85, -34.98], y: 0.014, opts: { count: 4, seed: 40 } },

    // ---- the toys, where they were left
    { model: 'hero_rocking_horse', at: [2.6, -31.5], rot: -40 },
    { kit: 'toyBlocks', at: [-1.2, -32.2], opts: { count: 13, radius: 0.5, seed: 5 } },
    { model: 'hero_doll_head', at: [0.9, -31.9], rot: 70 },
    { id: 'kidtable', model: 'woodentable_01', at: [-2.7, -33.4], rot: 12, scale: 0.55 },
    { model: 'tea_set_01', on: 'kidtable', at: [0.0, 0.0], rot: 8, scale: 0.45 },
    { id: 'seat1', model: 'wooden_stool_01', at: [-2.75, -32.85], rot: 20, scale: 0.6 },
    { model: 'hero_porcelain_doll', on: 'seat1', at: [0, 0], rot: 175 },
    { model: 'wooden_stool_01', at: [-2.6, -33.98], rot: -30, scale: 0.6 },
    { id: 'toys', model: 'treasure_chest', wall: 'w', at: -31.3 },
    { kit: 'books', on: 'toys', at: [0.1, 0.0], rot: 25, opts: { count: 3, seed: 12 } },

    // ---- round the walls
    { id: 'cupboard', model: 'painted_wooden_cabinet', wall: 'w', at: -35.3 },
    { model: 'hero_music_box', on: 'cupboard', at: [0.15, 0], rot: -20 },
    { model: 'lantern_01', on: 'cupboard', at: [-0.3, 0.02] },
    { model: 'painted_wooden_shelves', wall: 'n', at: -3.2 },
    { kit: 'books', at: [-2.45, -36.4], rot: 15, opts: { count: 5, seed: 12 } },
    { kit: 'portrait', on: 'wall', wall: 'n', at: 0, y: 1.8, width: 0.62, figure: 'child', seed: 22, style: 'oval', askew: 0.07 },
    { kit: 'dustSheet', wall: 'e', at: -35.1, opts: { width: 1.7, depth: 0.8, height: 0.5, seed: 4 }, collide: [1.7, 0.8] },
    { kit: 'dustSheet', wall: 'e', at: -32.6, opts: { width: 1.1, depth: 0.6, height: 0.9, seed: 9 }, collide: [1.1, 0.6] },

    // ---- decay
    { kit: 'stain', kind: 'claw', at: [0, -31.2], rot: 20, size: [1.6, 2.0], seed: 41, opacity: 0.85 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [2.2, -35.2], drop: 0.004, size: [2.4, 2.0], seed: 6, opacity: 0.8 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'n', at: 2.9, y: 1.6, size: [1.8, 2.2], seed: 12, opacity: 0.55 },
    { kit: 'fallenPlaster', wall: 'w', at: -33.3, opts: { width: 1.1, height: 1.6, seed: 17 } },
    { kit: 'debris', at: [-1.6, -36.2], opts: { radius: 0.5, seed: 9 } },
    { kit: 'cobwebStrands', at: [0, 0], from: [0.1, 2.1, -34.3], to: [0.62, 1.12, -34.6], count: 4, seed: 3 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.1, seed: 81 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 1.0, seed: 82 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.9, seed: 83 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.9, seed: 84 } },
  ],
};
