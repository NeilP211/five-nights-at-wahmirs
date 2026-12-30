// rooms/master/dressing.js - the master bedroom. Landmark: the gothic bed
// against the north wall, and the dressmaker's form that stands like a person
// just inside the kitchen door.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'master',
  items: [
    // ---- the bed, its tables and the rug at its foot
    { kit: 'rug', at: [-10.9, -22.5], opts: { width: 2.6, length: 3.4, rumple: 0.5, seed: 8 }, rug: { palette: 'blue', seed: 14, decay: 0.75 } },
    { id: 'bed', model: 'gothicbed_01', wall: 'n', at: -10.9, scale: 1.15 },
    { hide: 'bed', at: [-10.9, -24.5], enter: [-10.9, -22.6], yaw: 0 },
    { id: 'ns1', model: 'classicnightstand_01', wall: 'n', at: -12.35 },
    { id: 'ns2', model: 'classicnightstand_01', wall: 'n', at: -9.45 },
    { note: 'master', on: 'ns1', at: [0.02, 0.03], rot: 15 },
    { kit: 'candle', on: 'ns1', at: [-0.17, -0.1], opts: { height: 0.06, seed: 5 } },
    { pickup: 'pills', on: 'ns2', at: [0.1, 0.05] },
    { kit: 'photo', on: 'ns2', at: [-0.12, -0.08], rot: 20, figure: 'group5', seed: 12, gouged: true },
    { kit: 'cobwebStrands', at: [0, 0], from: [-11.72, 1.72, -23.5], to: [-10.08, 1.66, -23.52], count: 4, seed: 5 },

    // ---- the armoire you can hide in, on the east wall
    { id: 'armoire', model: 'hero_armoire', wall: 'e', at: -21.6, expose: 'masterWardrobe' },
    { hide: 'wardrobe', at: [-2.5, -21.6], enter: [-3.6, -21.6], yaw: 1.5708 },

    // ---- south wall: the dresser with the study key
    { id: 'dresser', model: 'gothiccommode_01', wall: 's', at: -11.6 },
    { pickup: 'studyKey', on: 'dresser', at: [0.28, 0.06], rot: 35 },
    { model: 'hero_music_box', on: 'dresser', at: [-0.3, -0.02], rot: 12 },
    { model: 'ornate_mirror_01', on: 'wall', wall: 's', at: -11.6, y: 2.0, scale: 1.5 },
    { kit: 'papers', at: [-11.0, -18.4], letters: true, opts: { count: 5, radius: 0.55, seed: 7 } },

    // ---- the rest of the room
    { model: 'hero_dress_form', at: [-5.5, -18.2], rot: -20 },
    { model: 'armchair_01', at: [-3.2, -18.5], face: 'w', rot: -40 },
    { model: 'ottoman_01', at: [-4.35, -19.6], rot: 25 },
    { model: 'rockingchair_01', at: [-12.9, -20.2], face: 'e', rot: 12 },
    { kit: 'books', at: [-12.7, -19.2], rot: 50, opts: { count: 4, seed: 9 } },
    { id: 'chest', model: 'treasure_chest', wall: 'w', at: -22.9 },
    { model: 'hero_corset_form', on: 'chest', at: [0, 0], rot: 15 },

    // ---- decay
    { kit: 'stain', kind: 'drag', at: [-8.5, -21.0], rot: 55, size: [1.2, 3.6], seed: 33, tint: 0x8a1410, opacity: 0.8 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [-6.2, -22.8], drop: 0.004, size: [2.6, 2.2], seed: 4, opacity: 0.8 },
    { kit: 'fallenPlaster', wall: 'e', at: -24.6, opts: { width: 1.2, height: 1.7, seed: 31 } },
    { kit: 'debris', at: [-2.9, -24.5], opts: { radius: 0.5, seed: 15 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.1, seed: 31 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 32 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.9, seed: 33 } },
  ],
};
