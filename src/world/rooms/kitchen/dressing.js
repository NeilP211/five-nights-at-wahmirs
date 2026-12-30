// rooms/kitchen/dressing.js - the kitchen. Landmark: the cast-iron range on
// the east wall, and the shape under the sheet on the floor in front of it.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'kitchen',
  items: [
    // ---- the range and its corner
    { id: 'range', kit: 'castIronRange', wall: 'e', at: -13.4, collide: true },
    { kit: 'coalScuttle', at: [-3.0, -12.2], rot: 30 },
    { kit: 'wallClock', on: 'wall', wall: 'e', at: -10.9, y: 2.05, hour: 3, minute: 7 },
    { id: 'larder', kit: 'larderShelves', wall: 'n', at: -4.2, collide: true },
    { kit: 'meatHooks', on: 'ceiling', at: [-5.0, -14.9], rot: 20 },

    // ---- the work table in the middle of the west half
    { id: 'worktable', model: 'painted_wooden_table', at: [-11.0, -13.3], scale: 0.8 },
    { kit: 'potRack', on: 'ceiling', at: [-11.0, -13.3] },
    { model: 'wooden_cutting_board', on: 'worktable', at: [-0.25, 0.08], rot: 12 },
    { model: 'brass_pot_01', on: 'worktable', at: [0.52, -0.12] },
    { model: 'pot_enamel_01', on: 'worktable', at: [0.2, 0.2], rot: 40 },
    { model: 'wooden_bowl_01', on: 'worktable', at: [-0.7, -0.14] },
    { model: 'jug_01', on: 'worktable', at: [-0.6, 0.22], rot: 120 },
    { model: 'street_rat', on: 'worktable', at: [0.05, -0.25], rot: 100 },
    { note: 'kitchen', on: 'worktable', at: [0.75, 0.2], rot: -20 },
    { model: 'wooden_stool_01', at: [-9.6, -12.5] },
    { model: 'painted_wooden_stool', at: [-12.4, -12.0], rot: 30, tilt: [0, 90], y: 0.2, collide: false },

    // ---- west and south walls
    { id: 'sink', model: 'hero_kitchen_sink', wall: 'w', at: -11.1 },
    { kit: 'plateRack', on: 'wall', wall: 'w', at: -11.1, y: 1.95 },
    { model: 'painted_wooden_cabinet_02', wall: 's', at: -12.7, scale: 0.85 },
    { id: 'cupboard', model: 'painted_wooden_cabinet', wall: 's', at: -11.0 },
    { model: 'ceramic_pot', on: 'cupboard', at: [0.25, 0] },
    { model: 'brass_pan_01', on: 'cupboard', at: [-0.3, 0.05], rot: 60 },
    { kit: 'servantBells', on: 'wall', wall: 's', at: -5.3, y: 2.4 },
    { id: 'block', kit: 'butcherBlock', at: [-4.9, -10.9], rot: -6, collide: true },
    { model: 'wooden_broom', wall: 's', at: -3.2, y: 0.12, tilt: [10, 0], collide: false },

    // ---- the fire axe, hung on the wall by the back corner
    { pickup: 'axe', on: 'wall', wall: 'w', at: -15.6, y: 1.5, rot: -90, tilt: [58, 0], gap: -0.02, expose: 'axePickup', locked: true, range: 1.9 },
    { kit: 'stain', kind: 'claw', on: 'wall', wall: 'w', at: -14.8, y: 1.25, size: [1.0, 1.3], seed: 9, opacity: 0.9 },

    // ---- north wall: stores
    { model: 'wine_barrel_01', at: [-13.2, -16.25] },
    { model: 'wooden_bucket_01', at: [-12.35, -16.4], collide: false },
    { model: 'wooden_crate_01', wall: 'n', at: -10.5, rot: 6 },
    { model: 'metal_jug', at: [-9.55, -16.4], collide: false },

    // ---- what is under the sheet (gone on the last run, leaving a smear to the door)
    { kit: 'sheetedBody', at: [-6.0, -15.2], rot: 35, seed: 5, when: 'unchanged', expose: 'kitchenBody' },
    { kit: 'stain', kind: 'water', at: [-6.0, -15.2], size: [2.0, 1.8], seed: 13, tint: 0x8a1410, opacity: 0.85 },
    { pickup: 'ammo', amount: 6, at: [-6.75, -14.35], rot: 80 },
    { kit: 'stain', kind: 'drag', at: [-7.2, -15.9], rot: 55, size: [1.2, 3.0], seed: 99, tint: 0xa01810, opacity: 0.95, when: 'changed' },

    // ---- decay
    { kit: 'stain', kind: 'water', at: [-9.3, -13.9], size: [2.8, 2.4], seed: 11, opacity: 0.55 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'n', at: -11.6, y: 1.5, size: [2.0, 2.4], seed: 6, opacity: 0.6 },
    { model: 'street_rat', at: [-3.3, -16.1], rot: 300 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.0, seed: 21 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 22 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.8, seed: 23 } },
  ],
};
