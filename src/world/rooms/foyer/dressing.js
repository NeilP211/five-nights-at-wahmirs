// rooms/foyer/dressing.js - the entrance hall. Landmark: the longcase clock
// beside the arch, stopped at seven minutes past three, and the centre table
// with the jar of sweets nobody should have left there.
// Format: see the top of world/dressing.js. Plain data, no imports.
//
// Kept clear for the creatures and the checks that drive them: the line from
// the front door to the arch (x 0) with room for a creature to stand beside a
// player on it (so the centre table stays at x -1.9 or further west), the strip
// at x 3 from the north wall to the south, and the floor in front of the gate.

export default {
  room: 'foyer',
  items: [
    // ---- the middle of the room: the rug, the table, the first note
    { kit: 'rug', at: [0, 4.2], opts: { width: 3.4, length: 5.2, rumple: 0.45, seed: 4 }, rug: { palette: 'red', seed: 18, decay: 0.75 } },
    { id: 'centre', model: 'round_wooden_table_01', at: [-1.9, 3.45] },
    { kit: 'gummyJar', on: 'centre', at: [-0.2, 0.16], rot: 30, opts: { fill: 0.8, seed: 7 } },
    { model: 'brass_candleholders', pick: 'brass_candleholder_03', on: 'centre', at: [0.04, -0.14], scale: 0.6, rot: 20 },
    { note: 'intro', on: 'centre', at: [0.22, 0.24], rot: -18 },
    { kit: 'candle', on: 'centre', at: [-0.3, -0.12], opts: { height: 0.07, seed: 3 } },
    { kit: 'matchbox', on: 'centre', at: [-0.36, 0.02], rot: 40 },

    // someone sat here with the sweets
    { model: 'greenchair_01', at: [-3.0, 3.85], face: 'e', rot: 14 },

    // ---- north wall, either side of the arch: the hall chair and the clock
    { model: 'woodenchair_01', wall: 'n', at: -1.85 },
    { id: 'clock', model: 'vintage_grandfather_clock_01', wall: 'n', at: 1.8,
      set: { vintage_grandfather_clock_01_HourHand: { rz: -93 }, vintage_grandfather_clock_01_MinuteHand: { rz: -42 } } },

    // ---- north wall, west end: the family over their console
    { id: 'family', model: 'classicconsole_01', wall: 'n', at: -4.75 },
    { kit: 'portrait', on: 'wall', wall: 'n', at: -4.75, y: 2.02, width: 1.4, height: 1.08, figure: 'group5', gouged: true, seed: 12, style: 'gilt', askew: 0.035 },
    { model: 'marble_bust_01', on: 'family', at: [-0.5, -0.04], rot: 14 },
    { model: 'vintage_oil_lamp', on: 'family', at: [0.5, -0.06] },
    { kit: 'photo', on: 'family', at: [0.02, -0.02], rot: 10, figure: 'child', seed: 14, gouged: true },
    { kit: 'photo', on: 'family', at: [-0.2, 0.08], rot: -16, figure: 'woman', seed: 15 },
    { kit: 'candle', on: 'family', at: [0.26, 0.1], opts: { height: 0.04, seed: 8 } },
    { id: 'stand', model: 'side_table_tall_01', wall: 'n', at: -6.3 },
    { model: 'lion_head', on: 'stand', rot: 18 },

    // ---- north wall, east end: console, mirror, the battery
    { id: 'console', model: 'classicconsole_01', wall: 'n', at: 4.75 },
    { kit: 'portrait', on: 'wall', wall: 'n', at: 4.75, y: 2.02, width: 1.0, height: 1.32, figure: 'man', gouged: true, seed: 9, style: 'dark', askew: -0.04 },
    { model: 'antique_ceramic_vase_01', on: 'console', at: [0.5, -0.04] },
    { model: 'brass_candleholders', pick: 'brass_candleholder_01', on: 'console', at: [-0.5, -0.08], scale: 0.6 },
    { model: 'mantel_clock_01', on: 'console', at: [0.17, -0.1], rot: -6 },
    { pickup: 'battery', on: 'console', at: [-0.05, 0.1], rot: 25 },   // saved games know it by where it lies: x 4.7, z 1.1

    // ---- west wall: the press, the bench under a painting, and the ceiling come down beside it
    { model: 'gothiccabinet_01', wall: 'w', at: 2.25, scale: 0.85 },
    { id: 'bench', model: 'painted_wooden_bench', wall: 'w', at: 4.9 },
    { model: 'fancy_picture_frame_02', on: 'wall', wall: 'w', at: 4.9, y: 1.95, scale: 1.5, tilt: [0, 3] },
    { kit: 'fallenPlaster', at: [-5.3, 3.3], rot: 20, opts: { width: 1.4, height: 3.29, ceiling: true, seed: 45 } },
    { kit: 'debris', at: [-5.2, 3.5], opts: { radius: 0.75, seed: 38 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [-4.6, 3.6], drop: 0.004, size: [3.0, 2.4], seed: 6, opacity: 0.8 },

    // ---- the armoire you can hide in, in the corner past the bench
    { id: 'armoire', model: 'hero_armoire', wall: 'w', at: 6.7 },
    { hide: 'wardrobe', at: [-6.55, 6.7], enter: [-5.4, 6.7], yaw: -1.5708 },

    // ---- by the chained front door: the luggage that never left, years of post
    { model: 'vintage_suitcase', wall: 's', at: -2.6, rot: -6, gap: 0.1 },
    { id: 'trunk', model: 'treasure_chest', at: [-2.25, 6.8], face: 'n', rot: -12 },
    { model: 'hero_music_box', on: 'trunk', at: [0.12, 0], rot: 25 },
    { kit: 'papers', at: [0.35, 7.25], letters: true, opts: { count: 11, radius: 0.75, seed: 5 } },
    { kit: 'papers', at: [-1.2, 6.5], opts: { count: 5, radius: 0.6, seed: 9 } },
    { kit: 'stain', kind: 'footprints', at: [0.5, 6.6], rot: 170, size: [0.5, 0.7], seed: 3, opacity: 0.6 },
    { kit: 'umbrellaStand', at: [1.85, 7.5], collide: true },
    { model: 'brass_vase_01', at: [-1.7, 7.55], collide: false },
    { kit: 'coatHooks', on: 'wall', wall: 's', at: 2.8, y: 1.72 },

    // ---- east side: a sheeted settee beside the cellar gate, a chair on its
    // back, and the marks of something dragged to the gate
    { kit: 'sheetedSettee', wall: 'e', at: 6.45, opts: { width: 1.7, seed: 37 }, collide: [1.7, 0.8] },
    { kit: 'portrait', on: 'wall', wall: 'e', at: 6.45, y: 2.05, width: 0.62, figure: 'woman', gouged: true, seed: 19, style: 'oval', askew: -0.05 },
    { model: 'dining_chair_02', at: [4.62, 2.6], rot: 140, tilt: [-90, 0], y: 0.335, collide: false },
    // what blocks the way is the rubble under it: a collider takes its height
    // from the piece as it stands, and upright the chair would hide a creature
    { kit: 'rubble', at: [4.3, 2.98], rot: 140, opts: { radius: 0.6, seed: 23 }, collide: [0.5, 1.05] },
    { kit: 'stain', kind: 'drag', at: [5.3, 3.3], rot: 76, size: [1.1, 3.0], seed: 8, opacity: 0.6 },
    { kit: 'sheetedSettee', at: [4.95, 6.05], face: 'n', rot: -38, opts: { width: 0.92, seed: 12 }, collide: [0.9, 0.8] },
    { model: 'brass_vase_01', at: [6.2, 1.1], collide: false },

    // ---- cobwebs in every corner
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.0, seed: 1 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.85, seed: 2 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 1.1, seed: 3 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.9, seed: 4 } },
  ],
};
