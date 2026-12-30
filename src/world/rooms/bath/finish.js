// world/rooms/bath/finish.js - plain data, read by world/finishes.js.
// The bathroom: white tile to head height, peeling paint above, wet floor
// tile.

export default {
  wall: 'paintPeeling',
  dado: { surface: 'tileWhite', top: 1.7 },
  floor: 'floorTile',
  ceiling: 'ceilPlaster',
  trim: { slot: 'paintWood', baseboard: { height: 0.12, depth: 0.022 }, chairRail: { y: 1.7, height: 0.06 }, pictureRail: false, crown: false },
};
