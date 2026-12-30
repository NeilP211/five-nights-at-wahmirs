// rooms/nursery/dressing.js - the sealed nursery. Nobody gets in; it is only
// ever glimpsed. Landmark: the crib in the middle of the room.
// Format: see the top of world/dressing.js. Plain data, no imports.

export default {
  room: 'nursery',
  items: [
    { kit: 'rug', at: [0, -33.6], opts: { width: 2.6, length: 3.4, rumple: 0.7, seed: 12 }, rug: { palette: 'blue', seed: 14, decay: 0.75 } },
    { id: 'crib', model: 'hero_crib', at: [0, -34.4] },
    { model: 'hero_nail_doll', on: 'crib', at: [0.2, 0], y: 0.45, rot: 20 },
    { model: 'hero_cradle', at: [-2.7, -33.0], rot: 30 },
    { model: 'hero_rocking_horse', at: [2.5, -32.2], rot: -40 },
    { model: 'rockingchair_01', at: [3.7, -35.7], face: 'w', rot: 25 },
    { id: 'cupboard', model: 'painted_wooden_cabinet', wall: 'w', at: -35.2 },
    { model: 'hero_music_box', on: 'cupboard', at: [0.1, 0], rot: -20 },
    { kit: 'dustSheet', wall: 'e', at: -32.4, opts: { width: 1.2, depth: 0.6, height: 0.9, seed: 4 }, collide: [1.2, 0.6] },
    { kit: 'books', at: [-3.6, -30.6], rot: 15, opts: { count: 5, seed: 12 } },
    { kit: 'stain', kind: 'claw', at: [0, -31.4], rot: 20, size: [1.6, 2.0], seed: 41, opacity: 0.85 },
    { kit: 'debris', at: [-1.6, -36.0], opts: { radius: 0.5, seed: 9 } },
    { kit: 'cobweb', corner: 'nw', opts: { size: 1.1, seed: 81 } },
    { kit: 'cobweb', corner: 'ne', opts: { size: 1.0, seed: 82 } },
    { kit: 'cobweb', corner: 'se', opts: { size: 0.9, seed: 83 } },
    { kit: 'cobweb', corner: 'sw', opts: { size: 0.9, seed: 84 } },
  ],
};
