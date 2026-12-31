// rooms/foyer/lights.js - the foyer's light fixtures (plain data; the format is
// described at the top of world/lights.js). A dying chandelier over the middle
// and one working sconce by the arch: the first thing the player sees.
export default [
  { id: 'foyerLight', kind: 'chandelier', at: [0, 4.25], arms: 6, drop: 0.95,
    color: 0xffbe82, strength: 22, range: 6.5, flicker: 'dying', shadow: true, angle: 1.08, priority: 3 },
  { kind: 'sconce', wall: 'north', along: 3.05, y: 1.85, color: 0xffc48c, strength: 2.6, range: 4.2 },
  { kind: 'sconce', wall: 'north', along: -3.1, y: 1.85, dead: true },
];
