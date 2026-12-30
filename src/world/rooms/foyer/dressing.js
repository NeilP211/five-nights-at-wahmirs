// rooms/foyer/dressing.js - the entrance hall. Landmark: the centre table under
// the chandelier with the jar of sweets nobody should have left there, and the
// longcase clock stopped at seven minutes past three.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'foyer',
  items: [
    // ---- the middle of the room: rug, the table, the first note. The straight
    // line from the front door to the arch stays open (creatures charge down it).
    { kit: 'rug', at: [0, 4.2], opts: { width: 3.4, length: 5.2, rumple: 0.45, seed: 4 }, rug: { palette: 'red', seed: 18, decay: 0.75 } },
    { id: 'centre', model: 'round_wooden_table_01', at: [-1.9, 3.5] },
    { kit: 'gummyJar', on: 'centre', at: [-0.2, 0.16], rot: 30, opts: { fill: 0.8, seed: 7 } },
    { model: 'brass_candleholders', pick: 'brass_candleholder_03', on: 'centre', at: [0.04, -0.14], scale: 0.6, rot: 20 },
    { note: 'intro', on: 'centre', at: [0.22, 0.24], rot: -18 },
    { kit: 'candle', on: 'centre', at: [-0.3, -0.12], opts: { height: 0.07, seed: 3 } },
    { kit: 'matchbox', on: 'centre', at: [-0.36, 0.02], rot: 40 },

    // ---- north wall, left of the arch: the clock, a throne chair, a bench under the family
    { id: 'clock', model: 'vintage_grandfather_clock_01', wall: 'n', at: -2.5,
      set: { vintage_grandfather_clock_01_HourHand: { rz: -93 }, vintage_grandfather_clock_01_MinuteHand: { rz: -42 } } },
    { model: 'woodenchair_01', wall: 'n', at: -3.75 },
    { model: 'painted_wooden_bench', wall: 'n', at: -5.35 },
    { kit: 'portrait', on: 'wall', wall: 'n', at: -5.35, y: 2.0, width: 1.0, height: 0.86, figure: 'group5', gouged: true, seed: 12, style: 'gilt', askew: 0.03 },

    // ---- north wall, right of the arch: console, mirror, the battery
    { id: 'console', model: 'classicconsole_01', wall: 'n', at: 4.65 },
    { model: 'ornate_mirror_01', on: 'wall', wall: 'n', at: 4.65, y: 1.86, scale: 1.6 },
    { model: 'antique_ceramic_vase_01', on: 'console', at: [0.5, -0.04] },
    { model: 'brass_candleholders', pick: 'brass_candleholder_01', on: 'console', at: [0.2, -0.1], scale: 0.6 },
    { model: 'marble_bust_01', on: 'console', at: [-0.48, -0.02], rot: 12 },
    { pickup: 'battery', on: 'console', at: [0.05, 0.1], rot: 25 },
    { id: 'stand', model: 'side_table_tall_01', wall: 'n', at: 6.2 },
    { model: 'lion_head', on: 'stand', rot: -10 },
    { kit: 'portrait', on: 'wall', wall: 'n', at: 6.2, y: 2.05, width: 0.6, figure: 'woman', gouged: true, seed: 9, style: 'oval', askew: -0.05 },
    { model: 'brass_vase_01', at: [2.2, 0.95], collide: false },

    // ---- west wall (kept low: a window may sit in the middle of it)
    { kit: 'umbrellaStand', at: [-6.35, 1.2], collide: true },
    { kit: 'coatHooks', on: 'wall', wall: 'w', at: 2.0, y: 1.72 },
    { model: 'wooden_crate_02', at: [-6.3, 6.5], rot: 4 },

    // ---- by the chained front door: luggage that never left
    { model: 'vintage_suitcase', wall: 's', at: -2.9, rot: -6, gap: 0.1 },
    { kit: 'papers', at: [-1.5, 6.7], opts: { count: 7, radius: 0.8, seed: 5 } },
    { kit: 'stain', kind: 'footprints', at: [0.5, 6.9], rot: 170, size: [0.5, 0.7], seed: 3, opacity: 0.6 },

    // ---- east side: a sheeted settee beside the cellar gate, a chair on its back
    { kit: 'dustSheet', wall: 'e', at: 6.6, opts: { width: 1.7, depth: 0.8, height: 0.86, seed: 37 }, collide: [1.7, 0.8] },
    { model: 'dining_chair_02', at: [4.9, 5.7], rot: 140, tilt: [-90, 0], y: 0.24, collide: [0.5, 1.0] },
    { kit: 'stain', kind: 'drag', at: [4.9, 3.5], rot: 80, size: [1.1, 3.2], seed: 8, opacity: 0.55 },

    // ---- decay: the ceiling has come down in the north-west, cobwebs in every corner
    { kit: 'fallenPlaster', at: [-5.3, 3.7], rot: 20, opts: { width: 1.4, height: 3.29, ceiling: true, seed: 45 } },
    { kit: 'debris', at: [-5.2, 3.9], opts: { radius: 0.75, seed: 38 } },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [-4.6, 4.0], drop: 0.004, size: [3.0, 2.4], seed: 6, opacity: 0.8 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.0, seed: 1 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.85, seed: 2 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 1.1, seed: 3 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.9, seed: 4 } },
  ],
};
