// core/save.js - the one save, in localStorage under SAVE_KEY. No three.js, no
// DOM: the storage object is passed in, so tests can use a fake. Nothing here
// throws, whatever is on disk or however storage fails.
//
//   { v, furthestNight, nightStart: snapshot or null, escaped: the last run was won,
//     settings: { brightness, sensitivity, volume, fov, invertY, crouchKey },
//     stats: { deaths, replays, bestErrandTimes: { night: in-game hour } } }

import { cleanSnapshot, freshSnapshot, FINAL_NIGHT } from './nights2.js';
import { LAST_HOUR } from './clock.js';

export const SAVE_KEY = 'wahmirs.save.v1';
export const SAVE_VERSION = 1;

// Sliders as [min, max, default].
export const SETTING_RANGES = {
  brightness: [0.6, 1.6, 1],
  sensitivity: [0.4, 3, 1],
  volume: [0, 1, 0.85],
  fov: [60, 100, 74],
};
export const CROUCH_KEYS = ['c', 'ctrl'];   // ctrl adds Ctrl; C always works

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

// Only known settings, each legal. A value that makes no sense keeps `base`'s.
export function cleanSettings(raw, base = null) {
  const from = isObject(raw) ? raw : {};
  const out = {};
  for (const [key, [min, max, def]] of Object.entries(SETTING_RANGES)) {
    const v = typeof from[key] === 'string' && from[key].trim() ? Number(from[key]) : from[key];   // sliders give strings
    out[key] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : base ? base[key] : def;
  }
  out.invertY = typeof from.invertY === 'boolean' ? from.invertY : base ? base.invertY : false;
  out.crouchKey = CROUCH_KEYS.includes(from.crouchKey) ? from.crouchKey : base ? base.crouchKey : 'c';
  return out;
}

export function defaultSave() {
  return {
    v: SAVE_VERSION,
    furthestNight: 1,
    nightStart: null,
    escaped: false,
    settings: cleanSettings(null),
    stats: { deaths: 0, replays: 0, bestErrandTimes: {} },
  };
}

// Whatever JSON.parse gave us, as a legal save of the current version. Version 1
// is the first, so there is nothing to convert yet: a save of any other version
// keeps its settings (each one is checked) and starts its progress over.
export function migrate(raw) {
  const out = defaultSave();
  if (!isObject(raw)) return out;
  out.settings = cleanSettings(raw.settings);
  if (raw.v !== SAVE_VERSION) return out;

  out.nightStart = cleanSnapshot(raw.nightStart);
  const furthest = Math.min(FINAL_NIGHT, Math.max(1, count(raw.furthestNight)));
  out.furthestNight = Math.max(furthest, out.nightStart ? out.nightStart.n : 1);
  out.escaped = raw.escaped === true;   // saves from before this field have not
  const stats = isObject(raw.stats) ? raw.stats : {};
  out.stats.deaths = count(stats.deaths);
  out.stats.replays = count(stats.replays);
  for (let n = 1; n <= FINAL_NIGHT; n++) {
    const t = stats.bestErrandTimes?.[n];
    if (Number.isFinite(t) && t >= 0 && t <= LAST_HOUR) out.stats.bestErrandTimes[n] = t;
  }
  return out;
}

// window.localStorage, or null where even reading it throws (blocked cookies).
export function browserStorage() {
  try { return globalThis.localStorage || null; } catch (e) { return null; }
}

export class SaveStore {
  constructor(storage) {
    this.storage = storage;
    this.data = defaultSave();
  }

  load() {
    let raw = null;
    try { raw = JSON.parse(this.storage.getItem(SAVE_KEY)); } catch (e) { /* missing, corrupt or blocked */ }
    this.data = migrate(raw);
    return this.data;
  }

  // false when it could not be written; the game plays on without a save
  save() {
    try { this.storage.setItem(SAVE_KEY, JSON.stringify(this.data)); return true; } catch (e) { return false; }
  }

  // forget everything, settings included (New Game is just startNight(night 1))
  clear() {
    this.data = defaultSave();
    try { this.storage.removeItem(SAVE_KEY); } catch (e) { /* blocked */ }
  }

  // call at 12 AM with makeSnapshot(state), on every new night
  startNight(snapshot) {
    this.data.nightStart = cleanSnapshot(snapshot);
    this.data.escaped = false;
    this.data.furthestNight = Math.max(this.data.furthestNight, snapshot.n);
    return this.save();
  }

  // The snapshot Continue starts from (its night is .n), or null when there is
  // nothing past Night 1 to continue, or the run was won. A lost snapshot still
  // keeps the night.
  continueNight() {
    if (this.data.escaped) return null;
    const { nightStart, furthestNight } = this.data;
    const snap = nightStart || freshSnapshot(furthestNight);
    return snap.n > 1 ? structuredClone(snap) : null;
  }

  recordDeath() { this.data.stats.deaths++; return this.save(); }

  recordEscape() { this.data.escaped = true; return this.save(); }

  recordReplay() { this.data.stats.replays++; return this.save(); }

  // hour: the clock's 0 to 6 when the errand was finished. true for a new best.
  recordErrand(n, hour) {
    const best = this.data.stats.bestErrandTimes;
    if (best[n] <= hour) return false;
    best[n] = hour;
    this.save();
    return true;
  }

  updateSettings(patch) {
    this.data.settings = cleanSettings(patch, this.data.settings);
    this.save();
    return this.data.settings;
  }
}
