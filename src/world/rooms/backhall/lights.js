// rooms/backhall/lights.js - the back hall's light fixtures (plain data; the
// format is described at the top of world/lights.js). A weak bulb in the
// middle, the two end windows, and one candle still burning among the stubs at
// the nursery door, so the doll can be seen when the bulb dips.
export default [
  { kind: 'candle', at: [-0.48, -28.74], y: 0, color: 0xffa65c, strength: 1.3, range: 3.4, flicker: 'candle' },
  { kind: 'bulb', at: [0, -27.75], drop: 0.7, color: 0xffd9a0, strength: 4.5, range: 4.6, flicker: 'dying' },
];
