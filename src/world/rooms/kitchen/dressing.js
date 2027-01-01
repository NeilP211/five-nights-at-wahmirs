// rooms/kitchen/dressing.js - the kitchen. Landmark: the black range in its
// brick chimney breast, copper pans still on the hooks, and the shape under
// the sheet on the floor in front of it, below the meat hooks. The long table
// in the west half is where the last meal was got ready: a lamp is still lit.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'kitchen',
  items: [
    // ---- east wall: the range in its chimney breast, and the cook's corner south of it
    { id: 'hearth', kit: 'kitchenHearth', wall: 'e', at: -13.4, collide: true },
    { id: 'range', kit: 'castIronRange', wall: 'e', at: -13.4 },
    { model: 'brass_pot_01', on: 'hearth', y: 2.1, at: [-0.85, 0.42] },
    { model: 'ceramic_pot', on: 'hearth', y: 2.1, at: [0.8, 0.42], rot: 15 },
    { model: 'wooden_candlestick', on: 'hearth', y: 2.1, at: [0.45, 0.42] },
    { kit: 'coalScuttle', at: [-3.45, -15.25], rot: 30 },
    { kit: 'wallClock', on: 'wall', wall: 'e', at: -10.9, y: 2.05, hour: 3, minute: 7 },
    { id: 'block', kit: 'butcherBlock', at: [-3.6, -11.15], rot: -6, collide: true },
    { model: 'wooden_broom', wall: 's', at: -2.75, tilt: [10, 0], collide: false },
    { kit: 'servantBells', on: 'wall', wall: 's', at: -5.0, y: 2.4 },
    { model: 'wooden_crate_01', wall: 's', at: -5.6, rot: 4 },
    { model: 'wooden_crate_01', wall: 's', at: -5.5, y: 0.35, rot: -9, gap: 0.05, collide: false },
    { model: 'street_rat', at: [-4.7, -10.35], rot: 120 },

    // ---- north wall, east of the door: the larder and the flour
    { id: 'larder', kit: 'larderShelves', wall: 'n', at: -4.0, collide: true },
    { kit: 'kitchenSacks', wall: 'n', at: -5.75 },
    { kit: 'blockBox', wall: 'n', at: -5.75, opts: { width: 1.05, depth: 0.64, height: 0.8 }, collide: true },   // the sacks themselves, not the flour spilt before them
    { kit: 'meatHooks', on: 'ceiling', at: [-5.3, -14.3], rot: 20 },

    // ---- what is under the sheet (gone on the last run, leaving a smear to the door)
    { kit: 'sheetedBody', at: [-5.3, -14.3], rot: 20, seed: 5, when: 'unchanged', expose: 'kitchenBody' },
    { kit: 'stain', y: 0.006, kind: 'water', at: [-5.75, -13.95], size: [2.7, 2.3], seed: 13, tint: 0x8a1410, opacity: 0.9 },
    { kit: 'blood', y: 0.006, at: [-6.0, -13.8], rot: 25, size: [2.5, 1.9], seed: 3 },
    { kit: 'blood', y: 0.006, at: [-6.75, -14.75], rot: 130, size: [1.1, 1.0], seed: 307, spray: true },
    { kit: 'blood', y: 0.006, at: [-7.2, -15.5], rot: 50, size: [0.8, 0.7], seed: 314, spray: true, when: 'changed' },
    { pickup: 'ammo', amount: 6, at: [-6.78, -14.3], rot: 80 },
    { kit: 'stain', y: 0.006, kind: 'drag', at: [-6.7, -15.3], rot: 48, size: [1.2, 2.7], seed: 99, tint: 0xa01810, opacity: 0.95, when: 'changed' },

    // ---- the long table in the west half, under the pot rack
    { id: 'worktable', model: 'painted_wooden_table', at: [-10.6, -13.3], scale: 0.9 },
    { kit: 'potRack', on: 'ceiling', at: [-10.6, -13.3] },
    { model: 'wooden_cutting_board', on: 'worktable', at: [-0.3, 0.1], rot: 12 },
    { model: 'brass_pot_01', on: 'worktable', at: [0.35, -0.2] },
    { model: 'pot_enamel_01', on: 'worktable', at: [0.05, 0.25], rot: 40 },
    { model: 'wooden_bowl_01', on: 'worktable', at: [-0.8, -0.16] },
    { model: 'jug_01', on: 'worktable', at: [-0.7, 0.24], rot: 120 },
    { model: 'cheesebox_01', on: 'worktable', at: [-0.28, -0.25], rot: -15 },
    { model: 'wine_bottles_01', pick: 'wine_bottles_01_bordeaux', on: 'worktable', at: [0.55, 0.22] },
    { model: 'street_rat', on: 'worktable', at: [-0.05, -0.28], rot: 100 },
    { note: 'kitchen', on: 'worktable', at: [0.6, -0.05], rot: -20 },
    { kit: 'matchbox', on: 'worktable', at: [0.78, 0.2], rot: 40 },
    { model: 'wooden_stool_01', at: [-10.1, -14.25] },
    { model: 'wooden_stool_01', at: [-9.05, -13.0], rot: 30 },
    { model: 'painted_wooden_stool', at: [-11.5, -12.25], rot: 30, tilt: [0, 90], y: 0.2, collide: false },

    // ---- west wall: the sink under the window, the dresser, the fire axe
    { id: 'sink', model: 'hero_kitchen_sink', wall: 'w', at: -11.6 },
    { model: 'wooden_bucket_01', at: [-13.45, -10.75], collide: false },
    { id: 'dresser', model: 'painted_wooden_cabinet', wall: 'w', at: -13.35 },
    { kit: 'plateRack', on: 'wall', wall: 'w', at: -13.35, y: 1.95 },
    { model: 'ceramic_pot', on: 'dresser', at: [0.25, 0] },
    { model: 'brass_pan_01', on: 'dresser', at: [-0.3, 0.05], rot: 60 },
    { pickup: 'axe', on: 'wall', wall: 'w', at: -15.6, y: 1.5, rot: -90, tilt: [58, 0], gap: -0.02, expose: 'axePickup', locked: true, range: 1.9 },
    { kit: 'stain', kind: 'claw', on: 'wall', wall: 'w', at: -14.75, y: 1.25, size: [1.0, 1.3], seed: 9, opacity: 0.9 },

    // ---- south wall, west of the door: the tall cupboard, a shelf of crocks over the low one
    { model: 'painted_wooden_cabinet_02', wall: 's', at: -13.12, scale: 0.85 },
    { id: 'cupboard', model: 'painted_wooden_cabinet', wall: 's', at: -11.0 },
    { model: 'wooden_bowl_01', on: 'cupboard', at: [0.3, 0.02] },
    { model: 'brass_pot_01', on: 'cupboard', at: [0.0, 0.05], scale: 0.9 },
    { kit: 'candle', on: 'cupboard', at: [-0.3, -0.05], opts: { height: 0.06, seed: 4 } },
    { id: 'shelf', kit: 'kitchenShelf', on: 'wall', wall: 's', at: -11.0, y: 1.82, opts: { width: 2.0 } },
    { model: 'brass_pot_01', on: 'shelf', at: [-0.75, 0.17], scale: 0.8 },
    { model: 'ceramic_pot', on: 'shelf', at: [-0.3, 0.17] },
    { kit: 'gummyJar', on: 'shelf', at: [0.12, 0.17], rot: 70, opts: { fill: 0.7, seed: 31 } },   // the rest of the jar, where he hid it
    { model: 'pot_enamel_01', on: 'shelf', at: [0.5, 0.17], rot: 200 },
    { model: 'jug_01', on: 'shelf', at: [0.84, 0.17], rot: -30 },
    { model: 'metal_jug', at: [-9.75, -10.2], collide: false },

    // ---- north wall, west of the door: stores
    { model: 'wine_barrel_01', wall: 'n', at: -13.25, scale: 0.86 },
    { model: 'wine_barrel_01', wall: 'n', at: -12.4, scale: 0.86 },
    { id: 'cratetop', model: 'wooden_crate_01', wall: 'n', at: -10.9, rot: 6 },
    { model: 'ceramic_pot', on: 'cratetop', at: [0.1, 0], rot: 40 },
    { model: 'wooden_bucket_02', at: [-9.8, -16.35], collide: false },
    { kit: 'kitchenStrings', on: 'wall', wall: 'n', at: -11.9, y: 2.25, opts: { width: 2.4, seed: 6 } },

    // ---- decay
    { kit: 'stain', y: 0.006, kind: 'water', at: [-9.3, -13.9], size: [2.8, 2.4], seed: 11, opacity: 0.55 },
    { kit: 'stain', kind: 'mould', on: 'wall', wall: 'n', at: -11.6, y: 1.5, size: [2.0, 2.4], seed: 6, opacity: 0.6 },
    { kit: 'stain', kind: 'water', on: 'ceiling', at: [-7.0, -11.6], drop: 0.004, size: [2.4, 2.0], seed: 15, opacity: 0.7 },
    { model: 'street_rat', at: [-3.0, -16.3], rot: 300 },
    { model: 'street_rat', at: [-5.15, -15.6], rot: 200 },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.0, seed: 21 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 0.9, seed: 22 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.8, seed: 23 } },
  ],
};
