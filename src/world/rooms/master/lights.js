// rooms/master/lights.js - the master bedroom's light fixtures (plain data; the
// format is described at the top of world/lights.js). A cold room: moonlight
// through the north window does the work. An oil lamp still burns low on the
// table by the bed, a candle sconce over the washstand by the kitchen door and
// a failing gas sconce by the armoire; the chandelier over the middle of the
// room is dead.
export default [
  { kind: 'oilLamp', at: [-8.86, -25.66], y: 0.7, color: 0xffb070, strength: 5.5, range: 5.5, flicker: 'candle' },
  { kind: 'sconce', wall: 'east', along: -22.8, y: 1.85, color: 0xffb877, strength: 4.2, range: 6.5, flicker: 'dying' },
  { kind: 'sconce', wall: 'south', along: -5.6, y: 1.85, candle: true, color: 0xffac64, strength: 4.2, range: 6.5, flicker: 'candle' },
  { kind: 'chandelier', at: [-8, -21.5], arms: 5, radius: 0.4, drop: 0.85, dead: true },
];
