// Tests for the key map and input modes in src/core/input.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODES, actionFor, allowed, actionIn, clockRuns } from '../src/core/input.js';

const GAME_ACTIONS = ['forward', 'back', 'left', 'right', 'sprint', 'crouch', 'interact', 'flashlight', 'pills',
  'reload', 'reboot', 'phone', 'fire', 'ward', 'pistol', 'melee', 'shotgun'];
const ALL_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyC', 'ControlLeft', 'ControlRight',
  'KeyE', 'KeyF', 'KeyQ', 'KeyR', 'Tab', 'Mouse0', 'Mouse2', 'Digit1', 'Digit2', 'Digit3', 'Escape'];

test('the modes', () => {
  assert.deepEqual(MODES, ['title', 'playing', 'phone', 'reading', 'paused', 'card', 'caught', 'dead', 'won']);
});

test('the key map', () => {
  const map = {
    KeyC: 'crouch', KeyE: 'interact', KeyF: 'flashlight', KeyQ: 'pills', KeyR: 'reload', Tab: 'phone', Mouse2: 'phone',
    Mouse0: 'fire', Digit1: 'pistol', Digit2: 'melee', Digit3: 'shotgun', Escape: 'pause', KeyW: 'forward', ShiftLeft: 'sprint',
  };
  for (const [code, action] of Object.entries(map)) assert.equal(actionFor(code), action, code);
  for (const code of ['KeyZ', 'constructor', '', undefined]) assert.equal(actionFor(code), null);
});

test('Ctrl crouches only when the player opts in, and C always does', () => {
  for (const code of ['ControlLeft', 'ControlRight']) {
    assert.equal(actionFor(code), null);
    assert.equal(actionFor(code, { crouchKey: 'c' }), null);
    assert.equal(actionFor(code, { crouchKey: 'ctrl' }), 'crouch');
  }
  assert.equal(actionFor('KeyC', { crouchKey: 'ctrl' }), 'crouch');
});

test('no game action gets through while paused, reading, on a card, caught, dead or outside a night', () => {
  for (const mode of ['paused', 'reading', 'card', 'caught', 'dead', 'won', 'title']) {
    for (const action of GAME_ACTIONS) assert.equal(allowed(mode, action), false, `${action} in ${mode}`);
    for (const code of ALL_CODES) {
      const action = actionIn(mode, code, { crouchKey: 'ctrl' });
      assert.ok(!GAME_ACTIONS.includes(action), `${code} does ${action} in ${mode}`);
    }
  }
});

test('playing allows everything the keys can do', () => {
  for (const code of ALL_CODES) {
    assert.equal(actionIn('playing', code, { crouchKey: 'ctrl' }), actionFor(code, { crouchKey: 'ctrl' }), code);
  }
});

test('with the phone up the left mouse wards, R reboots, and there is no sprint or weapon', () => {
  assert.equal(actionIn('phone', 'Mouse0'), 'ward');
  assert.equal(actionIn('phone', 'KeyR'), 'reboot');
  assert.equal(actionIn('phone', 'Tab'), 'phone');
  assert.equal(actionIn('phone', 'KeyW'), 'forward');
  assert.equal(actionIn('phone', 'KeyF'), 'flashlight');
  for (const code of ['ShiftLeft', 'Digit1', 'Digit2', 'Digit3']) assert.equal(actionIn('phone', code), null, code);
  assert.equal(allowed('playing', 'ward'), false);
  assert.equal(allowed('playing', 'reboot'), false);
});

test('E, Esc or a click closes a note, and Esc resumes from pause', () => {
  for (const code of ['KeyE', 'Escape', 'Mouse0']) assert.equal(actionIn('reading', code), 'close', code);
  assert.equal(actionIn('paused', 'Escape'), 'resume');
  assert.equal(actionIn('paused', 'Mouse0'), null, 'a stray click does not resume');
  assert.equal(actionIn('playing', 'Escape'), 'pause');
  assert.equal(actionIn('card', 'Escape'), 'pause');
});

test('an unknown mode allows nothing', () => {
  assert.equal(allowed('toString', 'fire'), false);
  assert.equal(actionIn('nope', 'KeyE'), null);
});

test('the night clock runs only while the player can act', () => {
  assert.deepEqual(MODES.filter(clockRuns), ['playing', 'phone']);
});
