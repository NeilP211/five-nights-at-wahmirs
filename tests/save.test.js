// Tests for the versioned save in src/core/save.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SaveStore, SAVE_KEY, SETTING_RANGES, defaultSave, cleanSettings, browserStorage } from '../src/core/save.js';
import { freshSnapshot } from '../src/core/nights2.js';

function fakeStorage(text) {
  const map = new Map(text === undefined ? [] : [[SAVE_KEY, text]]);
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } };
}
const loaded = (value) => {
  const store = new SaveStore(fakeStorage(typeof value === 'string' ? value : JSON.stringify(value)));
  store.load();
  return store;
};
const broken = () => { throw new Error('blocked'); };

test('with nothing saved, load gives the defaults and nothing to continue', () => {
  const store = new SaveStore(fakeStorage());
  assert.deepEqual(store.load(), defaultSave());
  assert.deepEqual(store.data.settings, { brightness: 1, sensitivity: 1, volume: 0.85, fov: 74, invertY: false, crouchKey: 'c' });
  assert.equal(store.continueNight(), null);
});

test('everything survives a reload', () => {
  const storage = fakeStorage();
  const a = new SaveStore(storage);
  const snap = { ...freshSnapshot(3), pills: 4, pickupsTaken: ['studyKey', 'pistol'] };
  a.startNight(snap);
  a.recordDeath(); a.recordDeath(); a.recordReplay();
  a.recordErrand(2, 2.25);
  a.updateSettings({ volume: 0.3, invertY: true, crouchKey: 'ctrl' });

  assert.deepEqual([...storage.map.keys()], ['wahmirs.save.v1']);
  const b = new SaveStore(storage);
  b.load();
  assert.deepEqual(b.data, a.data);
  assert.deepEqual(b.data, {
    v: 1, furthestNight: 3, nightStart: snap, escaped: false,
    settings: { brightness: 1, sensitivity: 1, volume: 0.3, fov: 74, invertY: true, crouchKey: 'ctrl' },
    stats: { deaths: 2, replays: 1, bestErrandTimes: { 2: 2.25 } },
  });
});

test('dying on night 3 and reloading offers night 3', () => {
  const storage = fakeStorage();
  const a = new SaveStore(storage);
  a.startNight(freshSnapshot(3));
  a.recordDeath();
  const b = new SaveStore(storage);
  b.load();
  const snap = b.continueNight();
  assert.deepEqual(snap, freshSnapshot(3));
  snap.items.cellarKey = true;
  assert.equal(b.continueNight().items.cellarKey, false, 'the caller gets a copy');
});

test('a new game keeps the settings and the furthest night but continues from its own night', () => {
  const store = new SaveStore(fakeStorage());
  store.updateSettings({ fov: 90 });
  store.startNight(freshSnapshot(4));
  store.startNight(freshSnapshot(1));
  assert.equal(store.data.furthestNight, 4);
  assert.equal(store.data.settings.fov, 90);
  assert.equal(store.continueNight(), null);
  store.startNight(freshSnapshot(2));
  assert.equal(store.continueNight().n, 2);
});

test('a lost snapshot still continues the furthest night, with what it needs', () => {
  const store = loaded({ v: 1, furthestNight: 4, nightStart: { n: 'x' } });
  assert.deepEqual(store.continueNight(), freshSnapshot(4));
});

test('a won run is remembered and offers nothing to continue, until the next night starts', () => {
  const disk = fakeStorage(), a = new SaveStore(disk);
  a.startNight(freshSnapshot(5));
  a.recordEscape();
  const b = new SaveStore(disk);
  b.load();
  assert.equal(b.data.escaped, true);
  assert.equal(b.continueNight(), null);
  b.startNight(freshSnapshot(2));
  assert.equal(b.data.escaped, false);
  assert.equal(b.continueNight().n, 2);
});

test('a save from before the win was stored still loads and continues', () => {
  const old = loaded({ v: 1, furthestNight: 4, nightStart: freshSnapshot(4), stats: { deaths: 2 } });
  assert.equal(old.data.escaped, false);
  assert.equal(old.continueNight().n, 4);
});

test('corrupt data loads as the defaults', () => {
  for (const text of ['', '{', 'null', '7', '"hi"', '[]', '[1,2]', 'undefined', '{}']) {
    assert.deepEqual(loaded(text).data, defaultSave(), text);
  }
});

test('one bad field does not cost the rest', () => {
  const d = loaded({
    v: 1, furthestNight: 'lots', nightStart: freshSnapshot(2), settings: { fov: 'wide', volume: 0.5 },
    stats: { deaths: -3, replays: 2.9, bestErrandTimes: { 1: 1.5, 2: 'fast', 3: 99, 9: 1 } },
  }).data;
  assert.equal(d.furthestNight, 2);
  assert.deepEqual(d.nightStart, freshSnapshot(2));
  assert.equal(d.settings.fov, 74);
  assert.equal(d.settings.volume, 0.5);
  assert.deepEqual(d.stats, { deaths: 0, replays: 2, bestErrandTimes: { 1: 1.5 } });
  assert.deepEqual(loaded({ v: 1, stats: { bestErrandTimes: null } }).data.stats, defaultSave().stats);
  assert.equal(loaded({ v: 1, furthestNight: 40 }).data.furthestNight, 5);
});

test('a save of another version keeps its settings and restarts its progress', () => {
  for (const v of [undefined, 0, 2, 99, '1']) {
    const d = loaded({ v, furthestNight: 4, nightStart: freshSnapshot(4), settings: { sensitivity: 2, volume: 7 }, stats: { deaths: 8 } }).data;
    const want = defaultSave();
    want.settings.sensitivity = 2;
    want.settings.volume = 1;
    assert.deepEqual(d, want, `version ${v}`);
  }
});

test('every setting is clamped to its range', () => {
  for (const [key, [min, max, def]] of Object.entries(SETTING_RANGES)) {
    assert.ok(min <= def && def <= max, key);
    assert.equal(cleanSettings({ [key]: -1000 })[key], min);
    assert.equal(cleanSettings({ [key]: 1000 })[key], max);
    assert.equal(cleanSettings({ [key]: String(max) })[key], max, 'sliders give strings');
    for (const bad of [NaN, Infinity, null, '', ' ', 'x', {}, true]) assert.equal(cleanSettings({ [key]: bad })[key], def, `${key} = ${bad}`);
  }
  assert.equal(cleanSettings({ invertY: 'yes' }).invertY, false);
  assert.equal(cleanSettings({ crouchKey: 'KeyW' }).crouchKey, 'c');
  assert.equal('extra' in cleanSettings({ extra: 1 }), false);
});

test('updateSettings changes only what it is given and ignores nonsense', () => {
  const store = new SaveStore(fakeStorage());
  store.updateSettings({ volume: 0.2, crouchKey: 'ctrl', invertY: true });
  assert.deepEqual(store.updateSettings({ fov: '88', volume: 'loud', crouchKey: 5 }),
    { brightness: 1, sensitivity: 1, volume: 0.2, fov: 88, invertY: true, crouchKey: 'ctrl' });
});

test('the best errand time is the earliest', () => {
  const store = new SaveStore(fakeStorage());
  assert.equal(store.recordErrand(1, 3), true);
  assert.equal(store.recordErrand(1, 4), false);
  assert.equal(store.recordErrand(1, 3), false);
  assert.equal(store.recordErrand(1, 1.5), true);
  assert.deepEqual(store.data.stats.bestErrandTimes, { 1: 1.5 });
});

test('clear removes the save', () => {
  const storage = fakeStorage();
  const store = new SaveStore(storage);
  store.startNight(freshSnapshot(3));
  store.clear();
  assert.equal(storage.map.size, 0);
  assert.deepEqual(store.data, defaultSave());
});

test('storage that throws or is missing never breaks the game', () => {
  for (const storage of [{ getItem: broken, setItem: broken, removeItem: broken }, null, undefined]) {
    const store = new SaveStore(storage);
    assert.deepEqual(store.load(), defaultSave());
    assert.equal(store.startNight(freshSnapshot(2)), false);
    store.recordDeath();
    assert.equal(store.updateSettings({ volume: 0.4 }).volume, 0.4);
    assert.equal(store.continueNight().n, 2, 'it still works until the tab closes');
    store.clear();
  }
});

test('browserStorage gives null when the browser blocks it', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: broken });
  try { assert.equal(browserStorage(), null); } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete globalThis.localStorage;
  }
});
