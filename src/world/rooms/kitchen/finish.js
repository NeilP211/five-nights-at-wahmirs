// world/rooms/kitchen/finish.js - plain data, read by world/finishes.js.
// The kitchen: glazed tile to shoulder height, cracked painted plaster above, a
// checkerboard floor and beams across the ceiling.

export default {
  wall: 'plasterCream',
  dado: { surface: 'tileWhite', top: 1.45 },
  floor: 'floorChecker',
  ceiling: 'ceilPlaster',
  trim: { slot: 'paintWood', baseboard: { height: 0.14, depth: 0.022 }, chairRail: { y: 1.45, height: 0.06 }, pictureRail: false, crown: false },
  beams: { spacing: 1.75, along: 'z' },
};
