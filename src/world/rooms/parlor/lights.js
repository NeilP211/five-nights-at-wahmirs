// rooms/parlor/lights.js - the parlor's light fixtures (plain data; the format
// is described at the top of world/lights.js). Firelight: the glow sits on the
// firebox floor of the fireplace on the east wall and throws the long shadows
// (the shell publishes world.fireplace and the fire moves to it). A shaded lamp
// burns on the tea table near the door, and a gas sconce on each long wall
// holds the far corners.
export default [
  { kind: 'fire', at: [13.55, -5.35], y: 0.18, yaw: -Math.PI / 2, hearth: true,
    color: 0xff7b33, strength: 22, range: 6.2, flicker: 'fire', shadow: true, angle: 1.2, near: 0.45, priority: 3 },
  { kind: 'tableLamp', at: [6.7, -6.98], rest: 'table', color: 0xffb070, glowColor: 0xa86a36, strength: 6, range: 4.2, flicker: 'candle' },
  { kind: 'sconce', wall: 'north', along: 12.5, y: 1.8, color: 0xffc48c, strength: 2.6, range: 3.4 },
  { kind: 'sconce', wall: 'south', along: 11.15, y: 1.8, color: 0xffb877, strength: 2.8, range: 3.4, flicker: 'dying' },
];
