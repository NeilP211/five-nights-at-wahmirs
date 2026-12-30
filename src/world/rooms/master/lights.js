// rooms/master/lights.js - the master bedroom's light fixtures (plain data; the
// format is described at the top of world/lights.js). A cold room: moonlight
// does the work, with a candle sconce by the kitchen door and a failing gas
// sconce on the hall wall.
export default [
  { kind: 'sconce', wall: 'east', along: -22.8, y: 1.85, color: 0xffb877, strength: 4.2, range: 6.5, flicker: 'dying' },
  { kind: 'sconce', wall: 'south', along: -5.2, y: 1.8, candle: true, color: 0xffac64, strength: 4.2, range: 6.5, flicker: 'candle' },
];
