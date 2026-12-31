// world/rooms/study/finish.js - plain data, read by world/finishes.js.
// The study: two tiers of dark panelling under green paper, a coffered
// ceiling, wide boards under the rug, and built-in bookcases either side of
// the window.

export default {
  wall: 'paperGreen',
  floor: 'floorBoards',
  ceiling: 'ceilCoffer',
  trim: { baseboard: {}, wainscot: { top: 1.02 }, chairRail: { y: 1.02 }, upper: { top: 2.2 }, pictureRail: false, crown: {} },
  drapes: 0x33231a,
};
