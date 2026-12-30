// core/input.js - which key means what, and what each input mode lets through.
// Pure functions: the caller owns the listeners and works out the mode.

// Codes are KeyboardEvent.code, plus Mouse0 (left) and Mouse2 (right).
const KEYS = {
  KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
  KeyC: 'crouch',
  KeyE: 'interact',
  KeyF: 'flashlight',
  KeyQ: 'pills',
  KeyR: 'reload',
  Tab: 'phone', Mouse2: 'phone',
  Mouse0: 'fire',
  Digit1: 'pistol', Digit2: 'melee', Digit3: 'shotgun',
  Escape: 'pause',
};

const MOVE = ['forward', 'back', 'left', 'right', 'crouch'];
const HANDS = ['interact', 'flashlight', 'pills', 'phone', 'pause'];

const ALLOWED = {
  title: [],
  playing: [...MOVE, ...HANDS, 'sprint', 'fire', 'reload', 'pistol', 'melee', 'shotgun'],
  phone: [...MOVE, ...HANDS, 'ward', 'reboot'],   // no sprint and no weapon with the phone up
  reading: ['close'],
  paused: ['resume'],
  card: ['pause'],
  caught: [],
  dead: [],
  won: [],
};

export const MODES = Object.keys(ALLOWED);

// The same key does another job in these modes.
const RENAMED = {
  phone: { fire: 'ward', reload: 'reboot' },
  reading: { interact: 'close', fire: 'close', pause: 'close' },
  paused: { pause: 'resume' },
};

// The action a key is bound to, or null. Ctrl crouches only when the player
// opts in, because Ctrl+W closes the tab. C always works.
export function actionFor(code, settings = {}) {
  if (code === 'ControlLeft' || code === 'ControlRight') return settings.crouchKey === 'ctrl' ? 'crouch' : null;
  return Object.hasOwn(KEYS, code) ? KEYS[code] : null;
}

export function allowed(mode, action) {
  return Object.hasOwn(ALLOWED, mode) && ALLOWED[mode].includes(action);
}

// Both together: what this key does in this mode, or null for nothing.
export function actionIn(mode, code, settings) {
  const action = actionFor(code, settings);
  const name = RENAMED[mode]?.[action] || action;
  return allowed(mode, name) ? name : null;
}

// The night clock runs only while the player can act; every other mode holds it.
export function clockRuns(mode) {
  return mode === 'playing' || mode === 'phone';
}
