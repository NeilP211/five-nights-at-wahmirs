// rooms/hall/lights.js - the long hall's light fixtures (plain data; the format
// is described at the top of world/lights.js). Gas sconces down both walls:
// pools of amber with dark between, one failing and one dead.
export default [
  { kind: 'sconce', wall: 'east', along: -2.5, y: 1.85, color: 0xffc48c, strength: 2.8, range: 4.6 },
  { kind: 'sconce', wall: 'west', along: -9.4, y: 1.85, color: 0xffb877, strength: 2.8, range: 4.6, flicker: 'dying' },
  { kind: 'sconce', wall: 'east', along: -14.6, y: 1.85, color: 0xffc48c, strength: 2.4, range: 4.6 },
  { kind: 'sconce', wall: 'west', along: -18.6, y: 1.85, dead: true },
  { kind: 'sconce', wall: 'east', along: -23.4, y: 1.85, candle: true, color: 0xffac64, strength: 1.6, range: 3.8, flicker: 'candle' },
];
