// rooms/hall/lights.js - the long hall's light fixtures (plain data; the format
// is described at the top of world/lights.js). Gas sconces down both walls and
// one oil lamp somebody left burning on the console halfway along: pools of
// amber about six meters apart with dark between, one sconce failing and two
// dead. No fitting shares its stretch of wall with a picture (the scenario
// rooms-a-lamps-on-bare-wall holds that).
export default [
  { kind: 'sconce', wall: 'east', along: -1.5, y: 1.85, color: 0xffc48c, strength: 2.8, range: 4.6 },
  { kind: 'sconce', wall: 'west', along: -7.3, y: 1.85, color: 0xffb877, strength: 2.8, range: 4.6, flicker: 'dying' },
  { kind: 'sconce', wall: 'east', along: -10.6, y: 1.85, dead: true },
  { kind: 'oilLamp', at: [-1.47, -13.25], y: 0.95, color: 0xffb46e, strength: 2.2, range: 4.2, flicker: 'candle' },
  { kind: 'sconce', wall: 'west', along: -17.3, y: 1.85, dead: true },
  { kind: 'sconce', wall: 'east', along: -18.9, y: 1.85, color: 0xffc48c, strength: 2.0, range: 4.2 },
  { kind: 'sconce', wall: 'east', along: -23.4, y: 1.85, candle: true, color: 0xffac64, strength: 1.6, range: 3.8, flicker: 'candle' },
];
