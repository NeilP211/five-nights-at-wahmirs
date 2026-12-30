// rooms/nursery/lights.js - the nursery's light fixtures (plain data; the format
// is described at the top of world/lights.js). A sick little night light, a
// green bulb on a long cord: barely there until the house changes, then it
// wakes.
export default [
  { id: 'nurseryLight', kind: 'bulb', at: [0, -33.25], drop: 1.25, color: 0xb9e39a, glowColor: 0xc6f0a0,
    strength: 5, wake: 10, range: 6.5, flicker: 'candle' },
];
