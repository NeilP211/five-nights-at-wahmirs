// rooms/kitchen/lights.js - the kitchen's light fixtures (plain data; the format
// is described at the top of world/lights.js). One bare bulb on a cord that
// cannot make up its mind, an oil lamp somebody lit on the long table and a
// candle on the shelf over the range.
export default [
  { kind: 'bulb', at: [-8, -13.35], drop: 0.95, color: 0xffd3a0, strength: 26, range: 8.5,
    flicker: 'dying', shadow: true, angle: 1.15, priority: 3 },
  { kind: 'oilLamp', at: [-9.8, -13.45], y: 0.863, color: 0xffb060, strength: 6, range: 5, flicker: 'candle' },
  { kind: 'candle', count: 1, at: [-3.09, -13.15], y: 2.1, color: 0xffac64, strength: 2.4, range: 4, flicker: 'candle' },
];
