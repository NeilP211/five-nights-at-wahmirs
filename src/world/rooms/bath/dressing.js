// rooms/bath/dressing.js - the bathroom. Landmark: the clawfoot tub against
// the back wall, full to the overflow with black water, behind a folding screen.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'bath',
  items: [
    // ---- the tub
    { id: 'tub', kit: 'clawfootTub', wall: 'n', at: 8.7, opts: { water: 0.6, rust: true }, collide: true },
    { kit: 'bathScreen', at: [7.1, -14.75], rot: 90, collide: true },
    { id: 'stool', model: 'painted_wooden_stool', at: [10.25, -14.3] },
    { note: 'bath', on: 'stool', at: [0, 0], rot: 30 },
    { kit: 'stain', kind: 'handprints', on: 'wall', wall: 'n', at: 9.9, y: 1.15, size: [0.6, 0.75], seed: 3, tint: 0xa01810, opacity: 0.9 },
    { kit: 'stain', kind: 'drag', at: [7.3, -12.2], rot: -22, size: [1.2, 3.8], seed: 21, tint: 0x8a1410, opacity: 0.85 },

    // ---- west wall: the basin with its cabinet, the high-tank toilet
    { id: 'sink', model: 'hero_pedestal_sink', wall: 'w', at: -11.3 },
    { kit: 'medicineCabinet', on: 'wall', wall: 'w', at: -11.3, y: 1.68 },
    { model: 'hero_toilet', wall: 'w', at: -14.3 },
    { model: 'wooden_bucket_02', at: [3.0, -12.8], collide: false },

    // ---- south wall
    { kit: 'towelRail', on: 'wall', wall: 's', at: 3.6, y: 1.2 },
    { id: 'cabinet', model: 'painted_wooden_cabinet', wall: 's', at: 9.0 },
    { pickup: 'battery', on: 'cabinet', at: [0.25, 0.05], rot: -15 },
    { kit: 'candle', on: 'cabinet', at: [-0.3, -0.05], opts: { height: 0.05, seed: 8 } },
    { model: 'jug_01', on: 'cabinet', at: [-0.1, 0.1], rot: 140 },
    { model: 'wooden_bucket_01', at: [10.3, -10.5], collide: false },

    // ---- decay
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'e', at: -12.6, y: 1.7, size: [2.2, 2.6], seed: 8, opacity: 0.6 },
    { kit: 'stain', kind: 'water', at: [8.4, -13.6], size: [2.6, 2.2], seed: 16, opacity: 0.55 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [4.6, -13.2], drop: 0.004, size: [2.4, 2.0], seed: 5, opacity: 0.8 },
    { kit: 'stain', kind: 'footprints', at: [6.3, -10.9], rot: 10, size: [0.5, 0.7], seed: 4, tint: 0x8a1410, opacity: 0.8 },
    { model: 'street_rat', at: [2.8, -15.4], rot: 40 },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 51 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.8, seed: 52 } },
  ],
};
