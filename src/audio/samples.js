// samples.js - the recorded sounds: what each sound is called, which files
// carry it, where it sits in the mix, and the loader that fetches and decodes
// them. audio.js plays a sound from here when its files loaded and falls back
// to its synthesizer when they did not.
//
// Files live in assets/audio/ (built by tools/audio/build_samples.py). The
// folder's index.json lists what is there with each loop's start and end, so
// a missing folder costs one request and the whole game stays on the synth.

import { random } from './dice.js';

// resolved from this module, so it works from any page of the site
export const AUDIO_DIR = new URL('../../assets/audio/', import.meta.url).href;

// The one level table: every sound reaches the master through one of these
// buses. Values are in dB. Creature cues are the reference; phone and UI sit
// 10 to 15 dB under them and only the stingers sit above.
export const BUS_DB = {
  ambience: -10,     // room tone, wind, the sub drone, creaks and knocks
  clock: -10,       // the grandfather clock striking: in with the ambience, but silent under the pause menu
  creatures: 0,     // every threat cue
  foley: -9,        // the player's steps, doors, pickups
  body: -6,         // heartbeat, breathing, being hit
  weapons: 0,       // shots, reloads, the axe
  ui: -16,          // the phone and Cumbert's chime
  stingers: 0,      // catches, the spotted stab, dread and reveal
};

// name: { files, bus, gain (dB trim), pitch (plus or minus fraction),
//         jitter (plus or minus dB), wet (reverb send, 0 to 1), loop, rate (playback),
//         walls (how much of a wall's muffling it takes, 0 to 1) }
const s = (bus, gain, files, extra) => Object.assign({ bus, gain, files, pitch: 0.04, jitter: 1.5, wet: 0.25, walls: 1 }, extra);
const numbered = (stem, n) => Array.from({ length: n }, (_, i) => `${stem}_${i + 1}`);

export const SOUNDS = {
  // player foley
  stepWood: s('foley', 0, numbered('step_wood', 5), { pitch: 0.06, jitter: 2, wet: 0.12 }),
  stepTile: s('foley', 4, numbered('step_tile', 5), { pitch: 0.06, jitter: 2, wet: 0.2 }),
  stepCarpet: s('foley', 1, numbered('step_carpet', 3), { pitch: 0.06, jitter: 2, wet: 0.05 }),
  stepStone: s('foley', 3, numbered('step_stone', 4), { pitch: 0.06, jitter: 2, wet: 0.35 }),
  stepSoft: s('foley', 2, numbered('step_soft', 4), { pitch: 0.06, jitter: 2, wet: 0.08 }),
  doorOpen: s('foley', 2, numbered('door_open', 3)),
  doorClose: s('foley', 2, numbered('door_close', 3)),
  doorCreak: s('foley', 0, numbered('door_creak', 3), { wet: 0.35 }),
  doorSlam: s('foley', 6, ['door_slam'], { wet: 0.4 }),
  doorLocked: s('foley', 2, numbered('door_locked', 2)),
  gateOpen: s('foley', 5, ['gate_open'], { pitch: 0.02, wet: 0.4 }),
  keyTurn: s('foley', 2, ['key_turn'], { pitch: 0.02 }),
  pickupItem: s('foley', 0, ['pickup_item']),
  pickupKeys: s('foley', 5, ['pickup_keys']),
  paper: s('foley', 1, numbered('paper', 2), { wet: 0.1 }),
  // body
  heartbeat: s('body', 3, ['heartbeat'], { pitch: 0.02, jitter: 0.5, wet: 0 }),
  hurt: s('body', 9, numbered('hurt', 2), { wet: 0.1 }),
  bodyFall: s('body', 3, ['body_fall'], { wet: 0.2 }),
  breathPanic: s('body', -8, ['breath_panic_loop'], { loop: true, wet: 0 }),
  // weapons
  pistolShot: s('weapons', 2, numbered('pistol_shot', 2), { pitch: 0.03, jitter: 0.8, wet: 0.8 }),
  shotgunBlast: s('weapons', 4, ['shotgun_blast'], { pitch: 0.03, jitter: 0.8, wet: 0.9 }),
  pistolMag: s('weapons', -16, ['pistol_mag'], { wet: 0.08 }),
  pistolSlide: s('weapons', -16, ['pistol_slide'], { wet: 0.08 }),
  shotgunShell: s('weapons', -16, ['shotgun_shell'], { wet: 0.08 }),
  shotgunRack: s('weapons', -18, ['shotgun_rack'], { wet: 0.08 }),
  axeSwing: s('weapons', -12, numbered('axe_swing', 2), { pitch: 0.08 }),
  axeHit: s('weapons', -7, numbered('axe_hit', 2), { pitch: 0.06, wet: 0.3 }),
  // phone and UI
  dryFire: s('ui', 15, ['dry_fire'], { wet: 0.05 }),
  uiClick: s('ui', 9, numbered('ui_click', 2), { wet: 0.05 }),
  phoneRaise: s('ui', 2, ['phone_raise'], { wet: 0 }),
  phoneLower: s('ui', 2, ['phone_lower'], { wet: 0 }),
  phonePing: s('ui', 10, ['phone_ping'], { wet: 0 }),
  cumbertChime: s('ui', 1, ['cumbert_chime'], { pitch: 0, jitter: 0, wet: 0.3 }),
  // Cumshas
  cumshasBreath: s('creatures', 7, ['cumshas_breath_loop'], { loop: true, wet: 0.35 }),
  cumshasDrag: s('creatures', 3, ['cumshas_drag_loop'], { loop: true, wet: 0.3 }),
  cumshasStep: s('creatures', 4, numbered('cumshas_step', 4), { pitch: 0.05, wet: 0.3 }),
  cumshasSpotted: s('creatures', 3, ['cumshas_spotted'], { pitch: 0.02, jitter: 0.5, wet: 0.5 }),
  cumshasLost: s('creatures', 0, ['cumshas_lost'], { wet: 0.4 }),
  cumshasCatch: s('stingers', -4, ['cumshas_catch'], { pitch: 0.02, jitter: 0.5, wet: 0.3 }),
  // Jeyan
  jeyanStep: s('creatures', 5, numbered('jeyan_step', 4), { pitch: 0.05, wet: 0.35 }),
  jeyanGrowl: s('creatures', 6, ['jeyan_growl_loop'], { loop: true, wet: 0.35 }),
  jeyanRoar: s('creatures', 5, ['jeyan_roar'], { pitch: 0.03, jitter: 0.5, wet: 0.5 }),
  jeyanCrash: s('creatures', 5, ['jeyan_crash'], { wet: 0.5 }),
  // shamblers and the screamer
  shamblerGroan: s('creatures', 5.5, numbered('shambler_groan_loop', 3), { loop: true, wet: 0.35 }),
  shamblerAlert: s('creatures', 2, ['shambler_alert'], { wet: 0.4 }),
  // a slow heavy tread, and the end of a moan as it loses interest: other cuts of recordings above
  shamblerStep: s('creatures', -6, numbered('step_wood', 5), { rate: 0.76, pitch: 0.07, jitter: 3, wet: 0.3 }),
  shamblerLost: s('creatures', -1, ['shambler_groan_loop_2'], { rate: 0.8, wet: 0.45 }),
  shamblerHit: s('creatures', 0, ['shambler_hit']),
  shamblerDeath: s('creatures', 2, ['shambler_death'], { wet: 0.4 }),
  wetStep: s('creatures', 6, numbered('wet_step', 3), { pitch: 0.06 }),
  screamerShriek: s('creatures', 3, ['screamer_shriek'], { wet: 0.5 }),
  whisper: s('creatures', -4, ['whisper_loop'], { loop: true, wet: 0.4 }),
  // Peal
  pealBell: s('creatures', 5, numbered('peal_bell', 3), { pitch: 0.01, jitter: 1, wet: 0.45, walls: 0.3 }),   // a signal more than a body: it carries through walls
  pealCatch: s('stingers', -4, ['peal_catch'], { pitch: 0, jitter: 0.5, wet: 0.4 }),
  // Sickle (heard through the phone)
  sickleStatic: s('creatures', -8, ['sickle_static_loop'], { loop: true, wet: 0 }),
  sickleGlitch: s('creatures', -4, numbered('sickle_glitch', 3), { pitch: 0.08, wet: 0 }),
  sickleScreech: s('creatures', -6, ['sickle_screech'], { pitch: 0.03, wet: 0.15 }),
  // the house
  roomTone: s('ambience', 6, ['room_tone_loop'], { loop: true, wet: 0 }),
  wind: s('ambience', 0, ['wind_loop'], { loop: true, wet: 0 }),
  rain: s('ambience', 4, ['rain_loop'], { loop: true, wet: 0 }),
  rainPane: s('ambience', 5, ['rain_pane_loop'], { loop: true, wet: 0 }),
  thunderClap: s('ambience', 8, numbered('thunder_clap', 2), { pitch: 0.05, jitter: 1, wet: 0.25 }),
  thunderRoll: s('ambience', 9, numbered('thunder_roll', 3), { pitch: 0.05, jitter: 1, wet: 0.25 }),
  creak: s('ambience', 7, numbered('creak', 6), { pitch: 0.08, jitter: 2, wet: 0.5, walls: 0.35 }),
  knock: s('ambience', 14, numbered('knock', 2), { pitch: 0.05, jitter: 2, wet: 0.6, walls: 0.35 }),
  scratch: s('ambience', 7, numbered('scratch', 2), { pitch: 0.05, jitter: 2, wet: 0.5, walls: 0.35 }),
  clockTick: s('ambience', 0, ['clock_tick_loop'], { loop: true, wet: 0.2 }),
  clockStrike: s('clock', 13, ['clock_strike'], { pitch: 0, jitter: 0.5, wet: 0.5, walls: 0.4 }),
  dawnChorus: s('ambience', 3, ['dawn_chorus'], { pitch: 0, jitter: 0, wet: 0 }),
  // stingers
  stingJump: s('stingers', -4, ['sting_jump'], { pitch: 0.02, jitter: 0.5, wet: 0.25 }),
  stingDread: s('stingers', -3, ['sting_dread'], { pitch: 0, jitter: 0, wet: 0.3 }),
  stingReveal: s('stingers', -3, ['sting_reveal'], { pitch: 0, jitter: 0, wet: 0.4 }),
  stingSpotted: s('stingers', -4, ['sting_spotted'], { pitch: 0.02, jitter: 0.5, wet: 0.4 }),
};

const fileUrl = (file) => AUDIO_DIR + file + '.mp3';

// Fetched bytes are shared by every engine on the page (the offline measuring
// harness builds many engines), decoded buffers belong to one bank.
let indexPromise = null;
const bytesCache = new Map();

function fetchIndex() {
  if (!indexPromise) {
    indexPromise = fetch(AUDIO_DIR + 'index.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.files ? j.files : null))
      .catch(() => null);
  }
  return indexPromise;
}

function fetchBytes(file) {
  if (!bytesCache.has(file)) {
    bytesCache.set(file, fetch(fileUrl(file))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null));
  }
  return bytesCache.get(file);
}

// decodeAudioData as a promise, for browsers that only take callbacks too
function decode(ctx, bytes) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(bytes, resolve, reject);
    if (p && p.catch) p.catch(reject);
  });
}

export class SampleBank {
  constructor() {
    this.buffers = new Map();     // file -> { buffer, loopStart, loopEnd }
    this.failed = new Set();      // files that did not load or decode
    this.missingIndex = false;
    this.done = false;
    this._rr = new Map();         // sound -> last variation played
    this._loaded = null;
    this.onLoaded = null;         // called once, when every file is settled
  }

  // Fetch and decode on the title screen, before there is an AudioContext: an
  // OfflineAudioContext may decode without a user gesture, and the buffers it
  // makes play in any context. The night's first sounds are then recordings.
  preload() {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (Offline) this.attach(new Offline(1, 1, 48000));
  }

  // Decode everything, once (a second call returns the first one's promise).
  // Resolves when every file has either decoded or failed; never rejects.
  attach(ctx) {
    if (this._loaded) return this._loaded;
    if (typeof fetch !== 'function') { this.done = true; this._loaded = Promise.resolve(this); return this._loaded; }
    this._loaded = fetchIndex().then((idx) => {
      if (!idx) { this.missingIndex = true; return []; }
      const jobs = [];
      const seen = new Set();
      for (const name in SOUNDS) {
        for (const f of SOUNDS[name].files) {
          if (seen.has(f)) continue;
          seen.add(f);
          const meta = idx[f + '.mp3'];
          if (!meta) { this.failed.add(f); continue; }
          jobs.push(fetchBytes(f)
            .then((bytes) => (bytes ? decode(ctx, bytes.slice(0)) : null))
            .then((buffer) => {
              if (!buffer) { this.failed.add(f); return; }
              this.buffers.set(f, { buffer, loopStart: meta.loopStart || 0, loopEnd: meta.loopEnd || buffer.duration });
            })
            .catch(() => { this.failed.add(f); }));
        }
      }
      return Promise.all(jobs);
    }).then(() => {
      this.done = true;
      if (this.onLoaded) this.onLoaded(this);
      return this;
    });
    return this._loaded;
  }

  whenLoaded() { return this._loaded || Promise.resolve(this); }

  has(sound) {
    const def = SOUNDS[sound];
    return !!def && def.files.some((f) => this.buffers.has(f));
  }

  // Next variation of a sound: random, never the one just played.
  pick(sound) {
    const def = SOUNDS[sound];
    if (!def) return null;
    const ready = def.files.filter((f) => this.buffers.has(f));
    if (!ready.length) return null;
    const last = this._rr.get(sound);
    let f = ready[Math.floor(random() * ready.length)];
    if (ready.length > 1 && f === last) f = ready[(ready.indexOf(f) + 1) % ready.length];
    this._rr.set(sound, f);
    return this.buffers.get(f);
  }

  status() {
    const sounds = {};
    for (const name in SOUNDS) {
      const n = SOUNDS[name].files.filter((f) => this.buffers.has(f)).length;
      sounds[name] = n === 0 ? 'synth' : n < SOUNDS[name].files.length ? 'partial' : 'sample';
    }
    return { done: this.done, missingIndex: this.missingIndex, loaded: this.buffers.size, failed: [...this.failed], sounds };
  }
}
