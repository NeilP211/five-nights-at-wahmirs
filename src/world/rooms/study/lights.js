// rooms/study/lights.js - the study's light fixtures (plain data; the format is
// described at the top of world/lights.js). The reward room: its lamp is dark
// until the door is unlocked and the player steps in.
export default [
  { id: 'studyLight', kind: 'chandelier', at: [8, -22], arms: 3, radius: 0.34, drop: 1.05, on: false,
    color: 0xffc084, strength: 22, range: 7.5, flicker: 'candle', shadow: true, angle: 1.1, priority: 3 },
];
