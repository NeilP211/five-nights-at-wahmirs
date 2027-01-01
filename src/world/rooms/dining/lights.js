// rooms/dining/lights.js - the dining room's light fixtures (plain data; the
// format is described at the top of world/lights.js). Candles and oil: the
// chandelier over the table, a three-branch candelabra on the cloth, an oil
// lamp left burning on the sideboard and candles before the pier glass.
export default [
  { kind: 'chandelier', at: [-8, -5.35], arms: 8, radius: 0.5, drop: 0.6,
    color: 0xffb877, strength: 27, range: 7.5, flicker: 'candle', shadow: true, angle: 1.08, priority: 3 },
  { kind: 'candle', count: 3, at: [-7.4, -5.35], y: 0.814, color: 0xffac64, strength: 1.4, range: 3, flicker: 'candle' },
  { kind: 'oilLamp', at: [-2.42, -3.15], y: 0.83, color: 0xffb060, strength: 9, range: 6, flicker: 'candle' },
  { kind: 'candle', count: 3, at: [-13.52, -5.35], y: 0.949, color: 0xffac64, strength: 5.5, range: 5.5, flicker: 'candle' },
];
