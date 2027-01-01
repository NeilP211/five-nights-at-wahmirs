// rooms/bath/dressing.js - the bathroom, where Sickle ran the house's wires.
// Landmark: the clawfoot tub pulled out under the tube light, full to the
// overflow with black water, the fuse board's cables trailing across the
// floor and over the rim into it, what is left of the curtain hung round the
// far side. The wall telephone's earpiece is off its hook.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'bath',
  items: [
    // ---- the tub, out in the room, and what was run into it
    { id: 'tub', kit: 'clawfootTub', at: [6.4, -13.75], opts: { water: 0.72, rust: true }, collide: [2.16, 1.16] },
    { kit: 'bathCurtain', at: [6.4, -13.75], opts: { a: 1.13, b: 0.63, from: 0.36, to: 0.92, seed: 7 } },
    { kit: 'blockBox', at: [6.35, -14.38], opts: { width: 2.3, depth: 0.14, height: 1.95 }, collide: true },      // nobody sees through the curtain:
    { kit: 'blockBox', at: [5.27, -13.78], opts: { width: 0.14, depth: 1.06, height: 1.95 }, collide: true },    // its long side and its closed end
    { kit: 'bathCable', at: [0, 0], from: [6.55, 3.29, -13.42], to: [6.48, 0.44, -13.7], opts: { sag: 0.05, strands: 2, seed: 3 } },
    { kit: 'bathCable', at: [0, 0], from: [7.85, 1.19, -15.81], via: [[7.86, 0.04, -15.74], [7.6, 0.02, -15.1], [7.3, 0.02, -14.55], [7.02, 0.64, -14.14]], to: [6.85, 0.44, -13.92], opts: { sag: [0, 0, 0, 0.02, 0.02] } },
    { kit: 'bathCable', at: [0, 0], from: [8.21, 1.19, -15.81], via: [[8.22, 0.04, -15.74], [8.45, 0.02, -15.2]], to: [8.443, 0.262, -14.739], opts: { sag: [0, 0, 0.03] } },
    { id: 'cells', kit: 'bathCells', at: [8.1, -14.6], rot: 22, opts: { count: 5 } },
    { kit: 'bathCable', at: [0, 0], from: [7.766, 0.262, -14.465], via: [[7.5, 0.05, -14.2], [7.2, 0.64, -13.98]], to: [7.0, 0.44, -13.82], opts: { sag: [0.04, 0.03, 0.02] } },
    { id: 'stool', model: 'painted_wooden_stool', at: [8.0, -13.35] },
    { note: 'bath', on: 'stool', at: [0, 0], rot: 30 },

    // ---- north wall: the fuse board, hands on the tile beside it, the telephone
    { kit: 'bathFuseBox', on: 'wall', wall: 'n', at: 7.9, y: 1.55, opts: { rise: 1.29 } },
    { kit: 'stain', kind: 'handprints', on: 'wall', wall: 'n', at: 7.1, y: 1.25, size: [0.6, 0.75], seed: 3, tint: 0xa01810, opacity: 0.9 },
    { kit: 'bathPhone', on: 'wall', wall: 'n', at: 9.5, y: 1.55 },
    { kit: 'bathCable', at: [0, 0], from: [9.38, 1.84, -15.82], to: [8.24, 1.92, -15.82], opts: { sag: 0.16 } },
    { kit: 'bathCable', at: [0, 0], from: [7.73, 3.27, -15.78], to: [6.9, 3.22, -13.32], opts: { sag: 0.3, strands: 2, seed: 9 } },

    // ---- west wall: the basin with its cabinet, the high-tank toilet behind its screen
    { id: 'sink', model: 'hero_pedestal_sink', wall: 'w', at: -11.3 },
    { kit: 'medicineCabinet', on: 'wall', wall: 'w', at: -11.3, y: 1.68 },
    { kit: 'hangingSheet', on: 'wall', wall: 'w', at: -11.31, y: 1.3, gap: 0.4, rot: 16, opts: { width: 0.64, height: 0.78, seed: 3 } },   // somebody covered the glass
    { model: 'hero_toilet', wall: 'w', at: -14.75 },
    { kit: 'bathScreen', at: [3.33, -13.85], rot: 4, collide: true },
    { model: 'wooden_bucket_02', at: [2.7, -12.75], collide: false },
    { kit: 'bathPipe', at: [0, 0], from: [2.2, 0.9, -11.62], via: [[2.2, 2.42, -11.62], [2.2, 2.42, -15.8], [4.7, 2.42, -15.8]], to: [4.7, 0, -15.8], opts: { r: 0.02 } },

    // ---- east wall: the radiator under the window
    { kit: 'bathRadiator', wall: 'e', at: -12.85, collide: true, opts: { sections: 14 } },
    { model: 'wooden_bucket_01', at: [10.45, -15.4], collide: false },

    // ---- south wall
    { kit: 'towelRail', on: 'wall', wall: 's', at: 3.6, y: 1.2 },
    { id: 'cabinet', model: 'painted_wooden_cabinet', wall: 's', at: 9.0 },
    { pickup: 'battery', on: 'cabinet', at: [0.25, 0.05], rot: -15 },
    { kit: 'candle', on: 'cabinet', at: [-0.3, -0.05], opts: { height: 0.05, seed: 8 } },
    { model: 'jug_01', on: 'cabinet', at: [-0.1, 0.1], rot: 140 },

    // ---- the armoire you can hide in, in the corner by the radiator
    { id: 'armoire', model: 'hero_armoire', wall: 'e', at: -10.8 },
    { hide: 'wardrobe', at: [10.55, -10.8], enter: [9.4, -11.1], yaw: 1.5708 },

    // ---- what the floor remembers: dragged in from the door, walked out wet
    { kit: 'stain', y: 0.006, kind: 'drag', at: [6.15, -11.6], rot: -4, size: [1.2, 3.2], seed: 21, tint: 0x8a1410, opacity: 0.85 },
    { kit: 'stain', y: 0.006, kind: 'water', at: [6.5, -13.7], size: [4.2, 3.2], seed: 16, tint: 0x30362c, opacity: 0.8 },
    { kit: 'floorPool', at: [6.55, -13.3], rot: 8, opts: { rx: 1.55, rz: 1.0, color: 0x111210, seed: 5, slot: 'spill' } },
    { kit: 'floorPool', at: [7.6, -12.2], rot: 40, opts: { rx: 0.5, rz: 0.3, color: 0x111210, seed: 9, slot: 'spill' } },
    { kit: 'stain', y: 0.006, kind: 'footprints', at: [7.75, -12.55], rot: 200, size: [0.5, 0.7], seed: 4, tint: 0x1c2620, opacity: 0.8 },
    { kit: 'stain', y: 0.006, kind: 'footprints', at: [7.5, -11.65], rot: 188, size: [0.5, 0.7], seed: 4, tint: 0x1c2620, opacity: 0.8 },
    { kit: 'stain', y: 0.006, kind: 'footprints', at: [7.15, -10.75], rot: 160, size: [0.5, 0.7], seed: 4, tint: 0x1c2620, opacity: 0.8 },

    // ---- decay
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'e', at: -14.6, y: 1.9, size: [2.2, 2.6], seed: 8, opacity: 0.6 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 's', at: 3.4, y: 2.2, size: [2.0, 2.0], seed: 12, opacity: 0.5 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [4.6, -13.2], drop: 0.004, size: [2.4, 2.0], seed: 5, opacity: 0.8 },
    { model: 'street_rat', at: [2.8, -15.4], rot: 40 },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 51 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.8, seed: 52 } },
  ],
};
