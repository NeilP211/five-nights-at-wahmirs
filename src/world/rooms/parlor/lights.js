// rooms/parlor/lights.js - the parlor's light fixtures (plain data; the format
// is described at the top of world/lights.js). Firelight: the glow sits on the
// firebox floor of the fireplace on the east wall and throws the long shadows.
// If the shell publishes world.fireplace = { x, z, yaw } the fire moves to it.
export default [
  { kind: 'fire', at: [13.55, -5.35], y: 0.18, yaw: -Math.PI / 2, hearth: true,
    color: 0xff7b33, strength: 30, range: 9, flicker: 'fire', shadow: true, angle: 1.2, near: 0.45, priority: 3 },
  { kind: 'sconce', wall: 'north', along: 12.5, y: 1.8, color: 0xffc48c, strength: 3.4, range: 5 },
];
