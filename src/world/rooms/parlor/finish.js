// world/rooms/parlor/finish.js - plain data, read by world/finishes.js.
// The parlor: deep red damask, wide boards under the rugs (the parquet scan
// reads flat grey in the dark and throws a white glare under a lamp),
// bottle-green drapes and the fireplace on the east wall.

export default {
  wall: 'paperRed',
  floor: 'floorBoards',
  ceiling: 'ceilPlaster',
  trim: { baseboard: {}, chairRail: { y: 0.95 }, pictureRail: { y: 2.92 }, crown: {} },
  rose: [8, -5.35],
  drapes: 0x1a3028,
};
