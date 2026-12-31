// rooms/study/lights.js - the study's light fixtures (plain data; the format is
// described at the top of world/lights.js). The reward room: its chandelier is
// dark until the door is unlocked and the player steps in. The shaded lamp on
// the desk never went out, so the room reads from the door the moment it opens,
// and a candle sconce holds the corner where the settee is.
export default [
  { id: 'studyLight', kind: 'chandelier', at: [8.4, -22], arms: 3, radius: 0.34, drop: 1.05, on: false,
    color: 0xffc084, glowColor: 0x996632, strength: 22, range: 8.5, flicker: 'candle', shadow: true, angle: 1.1, priority: 3 },
  { kind: 'tableLamp', at: [9.08, -22.64], rest: 'table', color: 0xffb46e, glowColor: 0xa86a36, strength: 7, range: 5.5 },
  { kind: 'sconce', wall: 'south', along: 7.25, y: 1.85, candle: true, color: 0xffac64, strength: 3.6, range: 5.5, flicker: 'candle' },
];
