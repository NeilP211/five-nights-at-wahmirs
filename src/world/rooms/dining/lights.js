// rooms/dining/lights.js - the dining room's light fixtures (plain data; the
// format is described at the top of world/lights.js). Candles: the chandelier
// over the table and a three-branch candelabra on it when there is a table.
export default [
  { kind: 'chandelier', at: [-8, -5.35], arms: 8, radius: 0.5, drop: 1.0,
    color: 0xffa85a, strength: 24, range: 8, flicker: 'candle', shadow: true, angle: 1.08, priority: 3 },
  { kind: 'candle', count: 3, at: [-7.4, -5.35], rest: 'table', color: 0xff9c4a, strength: 1.4, range: 3, flicker: 'candle' },
];
