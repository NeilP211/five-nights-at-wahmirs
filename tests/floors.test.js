// what a foot lands on: the floor finish of the room, or the rug over it
import test from 'node:test';
import assert from 'node:assert/strict';
import { rugsOf, floorSound, SURFACE_OF } from '../src/audio/floors.js';
import { FINISH } from '../src/world/finishes.js';
import foyer from '../src/world/rooms/foyer/dressing.js';
import backhall from '../src/world/rooms/backhall/dressing.js';
import hall from '../src/world/rooms/hall/dressing.js';
import master from '../src/world/rooms/master/dressing.js';

const rugs = rugsOf([foyer, backhall, hall, master]);

test('every room floor has a step sound', () => {
  for (const room in FINISH) assert.ok(SURFACE_OF[FINISH[room].floor], `${room}: ${FINISH[room].floor}`);
});

test('the bare floor sounds like its finish', () => {
  assert.equal(floorSound('foyer', -6, 7, rugs), 'tile');
  assert.equal(floorSound('hall', 1.6, -7, rugs), 'wood');
  assert.equal(floorSound('kitchen', -8, -13, rugs), 'tile');
  assert.equal(floorSound('stair', 9, 3.5, rugs), 'stone');
  assert.equal(floorSound(null, 100, 100, rugs), 'wood');
});

test('a rug is a rug, whichever way it is turned', () => {
  assert.equal(floorSound('foyer', 0, 4.2, rugs), 'carpet');
  assert.equal(floorSound('hall', 0, -7, rugs), 'carpet');
  // the back hall runner is turned 90 degrees: long from west to east
  assert.equal(floorSound('backhall', 4.5, -27.75, rugs), 'carpet');
  assert.equal(floorSound('backhall', 0, -28.9, rugs), 'wood');
});

test('an odd turn of a rug is followed, not boxed', () => {
  const r = rugsOf([{ room: 'x', items: [{ kit: 'rug', at: [0, 0], rot: 45, opts: { width: 1, length: 4 } }] }]);
  // turned 45 degrees anticlockwise seen from above, its length runs from (+x, +z) to (-x, -z)
  assert.equal(floorSound('hall', 1.2, 1.2, r), 'carpet');
  assert.equal(floorSound('hall', 1.2, -1.2, r), 'wood');
});
