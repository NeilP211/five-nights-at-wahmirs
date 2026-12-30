// rooms/master/lights.js - the master bedroom's light fixtures (plain data; the
// format is described at the top of world/lights.js). A cold room: moonlight
// does the work, with one candle sconce by the kitchen door.
export default [
  { kind: 'sconce', wall: 'south', along: -5.2, y: 1.8, candle: true, color: 0xff9e52, strength: 2.6, range: 4.6, flicker: 'candle' },
];
