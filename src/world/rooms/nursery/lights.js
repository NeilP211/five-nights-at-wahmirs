// rooms/nursery/lights.js - the nursery's light fixtures (plain data; the format
// is described at the top of world/lights.js). A sick little night light on
// the floor: barely there until the house changes, then it wakes.
export default [
  { id: 'nurseryLight', kind: 'oilLamp', at: [-2.6, -34.6], y: 0, color: 0xb9e39a, glowColor: 0xc6f0a0,
    strength: 2.2, wake: 2.2, range: 5.5, flicker: 'candle' },
];
