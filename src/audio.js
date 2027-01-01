// audio.js - the Web Audio engine. Recorded sounds (src/audio/samples.js,
// files in assets/audio/) play through a small bus mixer; every sound keeps
// its synthesizer as the fallback, so a file that fails to load or decode
// costs realism, never a silent cue.
//
// Public interface (same names and arguments as before, plus the new ones):
//   audio.init() / resume() / suspend() / setMasterVolume(v)
//   audio.update(dt, camera, paused)   - listener, heart, breath, ducking, occlusion; under the pause menu only the bed and the buttons sound
//   audio.startAmbient() / stopAmbient()
//   audio.duckAmbient(target, time, hold) - a request: times out or is released
//   audio.setBreathing(0..1) / setHeartbeat(0..1) / heartSpike()
//   audio.loopAt(name, x,y,z, opts)    - positional loop -> { setPosition, setVolume, stop }
//   audio.playAt(name, x,y,z, opts)    - positional one shot
//   audio.stinger(name)                - 'jump','screamer','reveal','sting','drone'
//   audio.gunshot() / shotgunBlast() / melee() / meleeHit() / reload(kind, seconds) / dryFire()
//   audio.stopReload()                 - the reload was dropped: its sounds stop, the ones still to come too
//   audio.pickup(kind) / note() / door(open, kind) / click()
//   audio.footstep(surface, intensity) - 'wood','tile','carpet','stone','water'; surfaceAt(x,z) names one
//   audio.phoneRaise() / phoneLower() / phonePing() / wardPulse() / phoneReboot() / phoneRebootDone()
//   audio.pealChime(x,y,z, near) / sickleScreech() / cumbertChime() / jeyanStep(x,z,i) / jeyanRoar(x,z)
//   audio.shriek(x,z, vol)             - legacy: routed by vol to one of the three below
// New:
//   audio.spotted(x,z) / lostYou(x,z, who) / catchSting(kind) / ambientPunctuation(x,z)
//   audio.thunder(delaySeconds)        - the flash was just now: near when the delay is short
//   audio.stride(creature)             - once a frame per creature: its footsteps, from where it is
//   audio.doorAt(x,z, kind) / clockStrike(n, x,z) / dawn() / endScreen()
//   audio.muffle(0..1) / setBusVolume(bus, v) / setOcclusionTest(fn) / setRoom(kind)
//   audio.setStorm(base, near, window) - how much of the rain reaches the player
//   audio.setOutput('headphones' | 'speakers') / setStatic(0..1) / sickleGlitch()
//   audio.play(name, volume) / preload() / whenLoaded() / sampleStatus()
//
// loopAt names: 'entityBreath','entityDrag','shamblerGroan','whisper','jeyanGrowl',
//   'clockTick','scuttle'. playAt takes 'screamerShriek','wetStep','scuttle' and
//   any sound name from samples.js ('cumshasStep','shamblerHit','bodyFall', ...).
//
// Signal chain: voice -> bus (level table in samples.js) -> master volume ->
// 30 Hz high-pass -> limiter -> trim that replaces the limiter's own makeup
// gain with a fixed one -> soft clipper with a 0.98 ceiling -> speakers. Positional voices go through
// an occlusion low-pass and an HRTF panner (inverse distance), and send to
// the room reverb before the panner, so far sounds get wetter, not just quieter.
// The storm and the rest of the bed pass ambientGain, which a hunter near the
// player pulls down. audio/house.js connects all this to the world.
//
// While the context is not running (a page nobody clicked, a browser that put
// the sound to sleep) one-shots are dropped: queued up they would never end, and
// would all sound at once when it wakes.

import { SOUNDS, BUS_DB, SampleBank } from './audio/samples.js';
import { random } from './audio/dice.js';

const AMBIENT_BASE = 0.5;       // ambientGain when nothing ducks it
const DUCK_HOLD = 2.5;          // seconds a partial duck lasts unless refreshed
const REF_DIST = 1.5;           // m: full level inside this
const ROLLOFF = 0.85;           // inverse model: about -5 dB at 3 m, -16 dB at 12 m
const MAX_DIST = 60;
const OCCLUDED_HZ = 800;        // low-pass when a wall is in the way
const OCCLUDED_GAIN = 0.5;
const CEILING = 0.98;           // no output sample can pass this
const LIMIT_DB = -5;            // limiter threshold
const LIMIT_RATIO = 20;
const OUTPUT_DB = 3;            // gain after the limiter: held sound tops out near 0.8, where the clipper's knee begins
// Reverbs: RT60 in seconds, how loud the room answers, the low-pass on its tail
// (tile rings bright, cloth and books swallow the top), and late echoes in seconds.
const ROOMS = {
  soft: { rt60: 0.35, level: 0.85, hz: 2600 },
  room: { rt60: 0.85, level: 1.4, hz: 4200 },
  hall: { rt60: 1.3, level: 1.8, hz: 4200 },
  tile: { rt60: 1.1, level: 4, hz: 8000 },
  stone: { rt60: 2.2, level: 2.4, hz: 3400, echoes: [0.11, 0.23, 0.36] },
};
const WAKE_MS = 1000;           // after resume(), sounds may queue this long while the context starts
const HEARD_WITHIN = 7;         // m: the house's own noises travel in its timbers and are never fainter than this
const STEPS = { wood: 'stepWood', tile: 'stepTile', concrete: 'stepTile', carpet: 'stepCarpet', stone: 'stepStone' };
// meters between the footfalls of the creatures that have no step cue of their own
const STRIDES = {
  cumshas: { length: 1.15, sound: 'cumshasStep', volume: 0.8 },
  shambler: { length: 0.62, sound: 'shamblerStep', volume: 1 },
};
// a clap would cover these through a wall, so thunder drops to HUSHED while one is this near
const WARNS = ['cumshas', 'jeyan', 'shambler', 'peal'];
const HUSH_WITHIN = 12, HUSHED = 0.17;
const STRIKE_GAP = 1.7;         // seconds between the strikes of the clock
const PLAYS_ON = ['ambience', 'ui'];   // the buses the pause menu does not silence
const ASLEEP = {};              // what _shot() returns for a sound it dropped

const dB = (v) => Math.pow(10, v / 20);
const rnd = (a) => (random() * 2 - 1) * a;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const k = clamp01((v - a) / (b - a)); return k * k * (3 - 2 * k); };

// loopAt and playAt names the creatures already use -> sound names in samples.js
const LOOP_NAMES = { entityBreath: 'cumshasBreath', entityDrag: 'cumshasDrag' };
// the synth clicks of a reload, in Hz
const RELOAD_CLICKS = { pistolMag: 1400, pistolSlide: 1600, shotgunShell: 1200, shotgunRack: 1600 };
const DOOR_KINDS = {
  open: 'doorOpen', close: 'doorClose', creak: 'doorCreak', slam: 'doorSlam', locked: 'doorLocked',
  gate: 'gateOpen', unlock: 'keyTurn', crash: 'jeyanCrash',
};
// The synthesizer fallbacks, trimmed (dB) to sit where the recordings sit, so
// a file that fails to load changes the timbre of a cue, not its place in the mix.
const SYNTH_DB = {
  entityBreath: 16, entityDrag: 15, shamblerGroan: 16.5, jeyanGrowl: 12, whisper: 6, clockTick: 6,
  cumshasStep: 20, wetStep: 22, cumshasLost: 12, screamerShriek: -6, jeyanCrash: 14,
  shamblerStep: 6, shamblerLost: 10, creak: 8, knock: 8, scratch: 8, doorOpen: 10, doorClose: 10, doorCreak: 8, doorSlam: 12, doorLocked: 8, gateOpen: 10, keyTurn: 6,
};
const CATCH_VOICE = { cumshas: 'cumshasCatch', jeyan: 'jeyanRoar', peal: 'pealCatch', shambler: 'shamblerAlert', screamer: 'screamerShriek' };

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.master = null;
    this.limiter = null;
    this.reverb = null;
    this.reverbGain = null;
    this.ambientGain = null;
    this.bioGain = null;
    this.bus = {};
    this.bank = new SampleBank();
    this.stats = { sample: {}, synth: {} };   // how each sound was last produced, by count
    this._ambientNodes = [];
    this._ambientOn = false;
    this._beds = {};
    this._noise = null;
    this._pinkNoise = null;
    this._lpos = { x: 0, y: 1.7, z: 0 };
    this.house = null;            // audio/house.js, once the world is there
    this.roomKind = 'room';
    this.weather = { level: 0, near: 0, hz: 300 };   // the rain as it reaches the player
    this._paneAt = null;          // the window the near rain comes from
    this._strikes = null;         // the hour being struck: { left, next, pos }
    this._houseNoise = null;      // the last kind of house noise
    this._strides = new WeakMap();
    this._warnedAt = -Infinity;   // when a creature with a warning was last near
    this._wokeAt = -Infinity;
    this._offline = false;
    this.ended = false;           // an end screen is up: nothing new starts by itself
    this._heart = { rate: 0, last: 0, intensity: 0 };
    this._breath = { gain: null, intensity: 0, phase: 0, filter: null, shudder: 0, loop: null };
    this._loops = new Set();
    this._last = {};              // cooldown stamps
    this._duckUntil = null;
    this._occlusionTest = null;
    this._occT = 0;
    this._panModel = 'HRTF';
    this._close = 0;              // muffle amount
    this.held = false;            // the pause menu is up
    this._reloadParts = [];       // the reload being heard: { sound, at, src }
    this._static = null;
    this.masterVolume = 0.85;
  }

  // Fetch and decode the sample files early (no user gesture needed).
  preload() { this.bank.preload(); }
  whenLoaded() { return this.bank.whenLoaded(); }
  sampleStatus() { return this.bank.status(); }

  // ctx is only passed by the offline measuring harness.
  init(ctx) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this._offline = !!ctx;
    this.ctx = ctx || new AC();
    this._wokeAt = performance.now();
    ctx = this.ctx;

    // Master chain. The compressor adds makeup gain on its own (0.6 of what a
    // full-scale input loses), so the trim takes exactly that back out and
    // puts OUTPUT_DB in its place: the level is ours, not a side effect. The
    // soft clipper after it is the guarantee: its curve tops out at CEILING,
    // so a transient the limiter is too slow for is rounded off, never over.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = LIMIT_DB;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = LIMIT_RATIO;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.2;
    const makeupDb = -LIMIT_DB * (1 - 1 / LIMIT_RATIO) * 0.6;
    const trim = ctx.createGain();
    trim.gain.value = dB(OUTPUT_DB - makeupDb) * 0.5;   // the 0.5 maps +-2 onto the shaper's +-1
    const clip = ctx.createWaveShaper();
    clip.curve = this._clipCurve();
    const subCut = ctx.createBiquadFilter();
    subCut.type = 'highpass'; subCut.frequency.value = 30; subCut.Q.value = 0.707;
    this.master = ctx.createGain();
    this.master.gain.value = this.masterVolume;
    this.master.connect(subCut); subCut.connect(this.limiter); this.limiter.connect(trim); trim.connect(clip);
    clip.connect(ctx.destination);
    this._out = clip;

    // Room reverb: synthetic rooms behind one input, crossfaded by setRoom.
    this.reverb = ctx.createGain();
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.7;
    this._rooms = {};
    for (const kind in ROOMS) {
      const r = ROOMS[kind];
      const conv = ctx.createConvolver();
      conv.buffer = this._impulse(r.rt60, r.echoes);
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass'; damp.frequency.value = r.hz; damp.Q.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = kind === this.roomKind ? r.level : 0;
      this.reverb.connect(conv); conv.connect(damp); damp.connect(g); g.connect(this.reverbGain);
      this._rooms[kind] = g;
    }
    this.reverbGain.connect(this.master);

    // Buses: a dry input and a reverb send each, both scaled by the bus level
    // and its volume. The world buses pass a low-pass that muffle() closes.
    for (const name in BUS_DB) {
      const dry = ctx.createGain(), wet = ctx.createGain();
      const b = { dry, wet, level: dB(BUS_DB[name]), volume: 1, lp: null, playsOn: PLAYS_ON.includes(name) };
      dry.gain.value = wet.gain.value = b.level;
      if (name === 'ambience' || name === 'clock' || name === 'creatures' || name === 'foley') {
        b.lp = [ctx.createBiquadFilter(), ctx.createBiquadFilter()];
        for (const f of b.lp) { f.type = 'lowpass'; f.frequency.value = 20000; f.Q.value = 0.5; }
        dry.connect(b.lp[0]); b.lp[0].connect(this.master);
        wet.connect(b.lp[1]); b.lp[1].connect(this.reverb);
      } else {
        dry.connect(this.master); wet.connect(this.reverb);
      }
      this.bus[name] = b;
    }

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.0;
    this.ambientGain.connect(this.bus.ambience.dry);

    this._thunder = ctx.createGain();
    this._thunder.connect(this.ambientGain);

    // a reload has a gain of its own, so it can be stopped without a click
    this._reloadOut = ctx.createGain();
    const reloadSend = ctx.createGain();
    reloadSend.gain.value = SOUNDS.pistolMag.wet;
    this._reloadOut.connect(this.bus.weapons.dry);
    this._reloadOut.connect(reloadSend); reloadSend.connect(this.bus.weapons.wet);

    this.bioGain = ctx.createGain();
    this.bioGain.gain.value = 0.9;
    this.bioGain.connect(this.bus.body.dry);

    // Sickle lives in the phone: its sounds pass a small-speaker band first.
    this._phoneIn = ctx.createGain();
    const pHp = ctx.createBiquadFilter(); pHp.type = 'highpass'; pHp.frequency.value = 320;
    const pLp = ctx.createBiquadFilter(); pLp.type = 'lowpass'; pLp.frequency.value = 4500;
    this._phoneIn.connect(pHp); pHp.connect(pLp); pLp.connect(this.bus.creatures.dry);

    this._noise = this._noiseBuffer(2.0);
    this._pinkNoise = this._pinkBuffer(3.0);
    this._initBreath();
    this.ready = true;

    this.bank.onLoaded = () => this._samplesArrived();
    this.bank.attach(ctx);
  }

  resume() {
    if (!this.ctx || this.ctx.state === 'running') return;
    this._wokeAt = performance.now();
    const p = this.ctx.resume();
    if (p && p.catch) p.catch((e) => console.warn('[wahmirs] the browser kept the sound off', e));
  }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  now() { return this.ctx ? this.ctx.currentTime : 0; }
  get ear() { return this._lpos; }
  _asleep() { return !this._offline && this.ctx.state !== 'running' && performance.now() - this._wokeAt > WAKE_MS; }

  setMasterVolume(v) {
    this.masterVolume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.now(), 0.05);
  }

  // Volume of one bus, 0 to 1 (or above): ambience, clock, creatures, foley, body,
  // weapons, ui, stingers. The bus level from the table still applies.
  setBusVolume(name, v) {
    const b = this.bus[name];
    if (!b) return;
    b.volume = Math.max(0, v);
    this._setBus(b, 0.05);
  }
  _setBus(b, tau) {
    // the world buses also drop 5 dB at full muffle
    const g = this.held && !b.playsOn ? 0 : b.level * b.volume * (b.lp ? 1 - 0.44 * this._close : 1);
    const t = this.now();
    b.dry.gain.setTargetAtTime(g, t, tau);
    b.wet.gain.setTargetAtTime(g, t, tau);
  }
  getBusVolume(name) { return this.bus[name] ? this.bus[name].volume : 0; }

  // The pause menu: creatures, steps, the body, the weapons and every loop (the
  // clock's tick is one) go silent, and come back as they were. The bed plays on,
  // turned down by flow.js. What was left of a reload, and of the hour the clock
  // was striking, waits for the game. The guns run first on the frame it goes on:
  // a reload they started there has no `wait` and is left alone.
  _hold(on) {
    this.held = on;
    for (const name in this.bus) if (!this.bus[name].playsOn) this._setBus(this.bus[name], 0.05);
    for (const h of this._loops) this._place(h.voice, false);
    const t = this.now();
    if (this._strikes) this._strikes.next += on ? -t : t;   // under the menu: seconds still to go
    if (on) {
      const left = this._reloadParts.filter((p) => p.at > t);
      this.stopReload();
      this._reloadParts = left.map((p) => ({ sound: p.sound, wait: p.at - t }));
    } else if (this._reloadParts.some((p) => p.wait != null)) this._playReload(this._reloadParts.map((p) => [p.sound, p.wait]));
  }

  // Which reverb the player stands in: 'soft', 'room', 'hall', 'tile', 'stone'.
  setRoom(kind) {
    if (!this.ready || !this._rooms[kind] || kind === this.roomKind) return;
    this.roomKind = kind;
    const t = this.now();
    for (const k in this._rooms) this._rooms[k].gain.setTargetAtTime(k === kind ? ROOMS[k].level : 0, t, 0.25);
  }

  // 'headphones' pans with HRTF, 'speakers' with plain equal-power stereo.
  setOutput(mode) {
    this._panModel = mode === 'speakers' ? 'equalpower' : 'HRTF';
    for (const h of this._loops) h.voice.panner.panningModel = this._panModel;
  }

  // fn(x, z) -> how much stands between the listener and (x, z): false or 0 for
  // nothing, true or 1 for a wall, anything between for a way round.
  setOcclusionTest(fn) { this._occlusionTest = typeof fn === 'function' ? fn : null; }
  _occlusion(x, z) { return this._occlusionTest ? clamp01(+this._occlusionTest(x, z) || 0) : 0; }

  // Hiding: 0 is the open world, 1 closes the world down to a dull thud
  // through the cupboard door and brings the player's own breath close.
  muffle(amount) {
    if (!this.ready) return;
    this._close = clamp01(amount);
    const f = 20000 * Math.pow(500 / 20000, this._close);
    const t = this.now();
    for (const name in this.bus) {
      const b = this.bus[name];
      if (!b.lp) continue;
      for (const lp of b.lp) lp.frequency.setTargetAtTime(f, t, 0.12);
      this._setBus(b, 0.12);
    }
  }

  _count(sound, path) { this.stats[path][sound] = (this.stats[path][sound] || 0) + 1; }

  // true when `key` fired less than `secs` ago; otherwise stamps it
  _recent(key, secs) {
    const t = this.now();
    if (this._last[key] != null && t - this._last[key] < secs) return true;
    this._last[key] = t;
    return false;
  }

  // ------------------------------------------------------------------ buffers
  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = random() * 2 - 1;
    return buf;
  }

  // Pink-ish noise (Paul Kellet filter): warmer, more organic than white.
  _pinkBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      d[i] = out * 0.11;
    }
    return buf;
  }

  // A room: noise under a true exponential decay (60 dB down at rt60), the
  // top end dying faster than the body, plus a few early wall reflections.
  _impulse(rt60, echoes = []) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * rt60 * 1.25);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const k = Math.log(1000) / (rt60 * ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const frac = i / len;
        const s = (random() * 2 - 1) * Math.exp(-k * i);
        const coef = 0.85 - frac * 0.6;
        lp += coef * (s - lp);
        d[i] = lp * 0.5;
      }
      for (const r of [0.007, 0.013, 0.021, 0.034]) {
        const idx = Math.floor(r * rt60 / 0.85 * ctx.sampleRate) + ch * 23;
        if (idx < len) d[idx] += (ch ? -1 : 1) * 0.3 * Math.exp(-k * idx);
      }
      // a stairwell throws the sound back from the bottom, a little duller each time
      for (const at of echoes) {
        const idx = Math.floor(at * ctx.sampleRate) + ch * 211, n = Math.floor(ctx.sampleRate * 0.006);
        for (let i = 0; i < n && idx + i < len; i++) d[idx + i] += (random() * 2 - 1) * 0.9 * Math.exp(-k * idx) * (1 - i / n);
      }
      // scale every room to the same energy so setRoom changes size, not level
      let e = 0;
      for (let i = 0; i < len; i++) e += d[i] * d[i];
      const g = 1 / Math.sqrt(e);
      for (let i = 0; i < len; i++) d[i] *= g;
    }
    return buf;
  }

  // Unity up to 0.8, then a smooth knee that can never pass CEILING. The
  // curve spans inputs of -2..2 (the trim before it halves the signal).
  _clipCurve() {
    const n = 8193, c = new Float32Array(n);
    const knee = 0.8, room = CEILING - knee;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 4 - 2;
      const a = Math.abs(x);
      const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
      c[i] = Math.sign(x) * y;
    }
    return c;
  }

  _noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noise;
    s.loop = true;
    return s;
  }

  _pinkSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this._pinkNoise;
    s.loop = true;
    s.playbackRate.value = 0.9 + random() * 0.2;
    return s;
  }

  // ------------------------------------------------------------------ listener
  // Position and orientation straight from the camera's world matrix, so the
  // up vector tilts with the view (a fixed up went degenerate looking straight
  // up or down and the panning jumped).
  update(dt, camera, paused = false) {
    if (!this.ready) return;
    if (paused !== this.held) this._hold(paused);
    if (camera.updateWorldMatrix) camera.updateWorldMatrix(true, false);
    const e = camera.matrixWorld.elements;
    this.setListener(e[12], e[13], e[14], -e[8], -e[9], -e[10], e[4], e[5], e[6]);
    const t = this.now();
    this._updateHeart(t);
    this._updateBreath(dt);
    this._updateStrikes(t);
    if (this._duckUntil != null && t >= this._duckUntil) this.releaseDuck();
    this._occT -= dt;
    if (this._occT <= 0) {
      this._occT = 0.1;
      for (const h of this._loops) this._place(h.voice, false);
      this._hushThunder(t);
    }
    if (this.house) this.house.update(dt);
  }

  setListener(x, y, z, fx, fy, fz, ux = 0, uy = 1, uz = 0) {
    const L = this.ctx.listener, t = this.now();
    this._lpos.x = x; this._lpos.y = y; this._lpos.z = z;
    if (L.positionX) {
      const set = (p, v) => p.setTargetAtTime(v, t, 0.02);
      set(L.positionX, x); set(L.positionY, y); set(L.positionZ, z);
      set(L.forwardX, fx); set(L.forwardY, fy); set(L.forwardZ, fz);
      set(L.upX, ux); set(L.upY, uy); set(L.upZ, uz);
    } else if (L.setPosition) {
      L.setPosition(x, y, z);
      L.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  _panner() {
    const p = this.ctx.createPanner();
    p.panningModel = this._panModel;
    p.distanceModel = 'inverse';
    p.refDistance = REF_DIST;
    p.maxDistance = MAX_DIST;
    p.rolloffFactor = ROLLOFF;
    p.coneInnerAngle = 360;
    return p;
  }

  // ------------------------------------------------------------------ voices
  // A positional voice: input -> occlusion low-pass -> panner -> bus, with the
  // reverb send taken before the panner.
  _voice(x, y, z, busName, volume, wet, walls = 1) {
    const ctx = this.ctx, B = this.bus[busName] || this.bus.creatures;
    const input = ctx.createGain();
    const occ = ctx.createBiquadFilter();
    occ.type = 'lowpass'; occ.Q.value = 0.5;
    const panner = this._panner();
    panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z;
    const send = ctx.createGain();
    input.connect(occ); occ.connect(panner); panner.connect(B.dry);
    occ.connect(send); send.connect(B.wet);
    const v = { input, occ, panner, send, x, y, z, volume, wet, walls };
    this._place(v, true);
    return v;
  }

  // Set a voice's occlusion and its reverb send for where it is now. The send
  // falls with the square root of the dry level: half as fast in dB.
  _place(v, immediate) {
    const dx = v.x - this._lpos.x, dy = v.y - this._lpos.y, dz = v.z - this._lpos.z;
    const d = Math.min(MAX_DIST, Math.max(REF_DIST, Math.sqrt(dx * dx + dy * dy + dz * dz)));
    const att = REF_DIST / (REF_DIST + ROLLOFF * (d - REF_DIST));
    const behind = this._occlusion(v.x, v.z) * v.walls;
    const hz = 20000 * Math.pow(OCCLUDED_HZ / 20000, behind);
    const gain = this.held && v.loop ? 0 : v.volume * (1 - (1 - OCCLUDED_GAIN) * behind);
    const send = v.wet * Math.sqrt(att) * (1 - 0.3 * behind);
    if (immediate) {
      v.occ.frequency.value = hz; v.input.gain.value = gain; v.send.gain.value = send;
    } else {
      const t = this.now();
      v.occ.frequency.setTargetAtTime(hz, t, 0.08);
      v.input.gain.setTargetAtTime(gain, t, 0.08);
      v.send.gain.setTargetAtTime(send, t, 0.08);
    }
  }

  _dropVoice(v) {
    v.input.disconnect(); v.occ.disconnect(); v.panner.disconnect(); v.send.disconnect();
  }

  // Play one recorded sound. Returns null when its files are not loaded, and
  // the caller then plays the synthesizer instead; while the context sleeps it
  // plays nothing and says it did.
  //   o.pos [x,y,z] positional, o.volume linear, o.rate, o.at start time,
  //   o.bus other bus, o.wet reverb send, o.through other destination node
  _shot(sound, o = {}) {
    if (!this.ready) return null;
    if (this._asleep()) return ASLEEP;
    const def = SOUNDS[sound];
    const pick = def && this.bank.pick(sound);
    if (!pick) { this._count(sound, 'synth'); return null; }
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = pick.buffer;
    src.playbackRate.value = (o.rate || 1) * (def.rate || 1) * (1 + rnd(def.pitch));
    const gain = dB(def.gain + rnd(def.jitter)) * (o.volume != null ? o.volume : 1);
    const wet = o.wet != null ? o.wet : def.wet;
    const busName = o.bus || def.bus;
    if (o.pos) {
      const v = this._voice(o.pos[0], o.pos[1], o.pos[2], busName, gain, wet, def.walls);
      src.connect(v.input);
      src.onended = () => this._dropVoice(v);
    } else {
      const B = this.bus[busName];
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(o.through || B.dry);
      let sg = null;
      if (wet > 0) { sg = ctx.createGain(); sg.gain.value = wet; g.connect(sg); sg.connect(B.wet); }
      src.onended = () => { g.disconnect(); if (sg) sg.disconnect(); };
    }
    src.start(o.at != null ? o.at : this.now());
    this._count(sound, 'sample');
    return src;
  }

  // A looping recorded sound into `dest`, starting somewhere inside the loop
  // so two of the same creature never breathe in step.
  _loopSource(sound, dest, gain = 1) {
    const def = SOUNDS[sound];
    const pick = def && def.loop && this.bank.pick(sound);
    if (!pick) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = pick.buffer;
    src.loop = true;
    src.loopStart = pick.loopStart;
    src.loopEnd = pick.loopEnd;
    const g = ctx.createGain();
    g.gain.value = dB(def.gain) * gain;
    src.connect(g); g.connect(dest);
    src.start(this.now(), pick.loopStart + random() * (pick.loopEnd - pick.loopStart));
    return { src, gain: g, base: dB(def.gain) };
  }

  // Samples finished decoding after the game began: start the recorded beds
  // and swap any creature loop that began on the synth.
  _samplesArrived() {
    if (!this.ready) return;
    this._startBeds();
    for (const h of this._loops) if (h.path === 'synth' && this.bank.has(h.sound)) this._startLoop(h);
  }

  // ------------------------------------------------------------------ ambient
  startAmbient() {
    if (!this.ready) return;
    this.ended = false;
    this._strikes = null;         // a night started over: the old hour is done
    if (this._ambientOn) { this.releaseDuck(); return; }   // doubles as "back from an end screen"
    this._ambientOn = true;
    const ctx = this.ctx, t = this.now();
    const nodes = this._ambientNodes;

    // 1) Sub drone, 12 dB under where it used to sit: felt on big speakers,
    //    no longer the loudest thing in the mix on hardware that cannot play it.
    const droneSum = ctx.createGain(); droneSum.gain.value = 0.25;
    droneSum.connect(this.ambientGain);
    const droneLfo = ctx.createOscillator(); droneLfo.type = 'sine'; droneLfo.frequency.value = 0.045;
    const droneLfoG = ctx.createGain(); droneLfoG.gain.value = 0.03;
    droneLfo.connect(droneLfoG); droneLfoG.connect(droneSum.gain);
    droneLfo.start();
    nodes.push(droneLfo, droneLfoG, droneSum);
    let di = 0;
    for (const f of [27.5, 38, 41.3]) {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      o.detune.value = rnd(4);
      const g = ctx.createGain(); g.gain.value = di === 0 ? 0.7 : 0.42;
      o.connect(g); g.connect(droneSum);
      o.start();
      nodes.push(o, g);
      di++;
    }

    // 2) Synth room tone: low-passed wind that swells and ebbs. It stands in
    //    until the recorded room tone is playing, then fades out.
    const n = this._noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.4;
    const ng = ctx.createGain(); ng.gain.value = 0.9;
    const tone = ctx.createGain(); tone.gain.value = 1;
    n.connect(lp); lp.connect(ng); ng.connect(tone); tone.connect(this.ambientGain);
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.06;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.3;
    lfo.connect(lfoG); lfoG.connect(ng.gain);
    const wlfo = ctx.createOscillator(); wlfo.type = 'sine'; wlfo.frequency.value = 0.021;
    const wlfoG = ctx.createGain(); wlfoG.gain.value = 160;
    wlfo.connect(wlfoG); wlfoG.connect(lp.frequency);
    n.start(); lfo.start(); wlfo.start();
    nodes.push(n, lp, ng, tone, lfo, lfoG, wlfo, wlfoG);
    this._synthTone = tone;

    // 3) Slowly evolving dissonant mid layer into the reverb.
    const midSum = ctx.createGain(); midSum.gain.value = 0.02;
    const midBp = ctx.createBiquadFilter(); midBp.type = 'bandpass'; midBp.frequency.value = 420; midBp.Q.value = 7;
    const midOut = ctx.createGain(); midOut.gain.value = 0;
    midSum.connect(midBp); midBp.connect(midOut); midOut.connect(this.bus.ambience.wet);
    midOut.gain.setValueAtTime(0, t); midOut.gain.linearRampToValueAtTime(1, t + 4);
    const sweep = ctx.createOscillator(); sweep.type = 'sine'; sweep.frequency.value = 0.037;
    const sweepG = ctx.createGain(); sweepG.gain.value = 320;
    sweep.connect(sweepG); sweepG.connect(midBp.frequency);
    sweep.start();
    nodes.push(midSum, midBp, midOut, sweep, sweepG);
    this._ambientMid = midOut;
    for (const f of [92.5, 130.4]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.detune.value = rnd(6);
      o.connect(midSum); o.start();
      nodes.push(o);
    }

    this._startBeds();

    // smooth swell up, no clicks
    this._duckUntil = null;
    this.ambientGain.gain.cancelScheduledValues(t);
    this.ambientGain.gain.setValueAtTime(0.0001, t);
    this.ambientGain.gain.linearRampToValueAtTime(AMBIENT_BASE, t + 4);
  }

  // The recorded beds: room tone, and wind that comes and goes on a slow LFO.
  _startBeds() {
    if (!this._ambientOn) return;
    const ctx = this.ctx, t = this.now();
    if (!this._beds.roomTone) {
      const bed = this._loopSource('roomTone', this.ambientGain);
      if (bed) {
        this._beds.roomTone = bed;
        this._count('roomTone', 'sample');
        if (this._synthTone) this._synthTone.gain.setTargetAtTime(0, t, 0.7);
      }
    }
    if (!this._beds.wind) {
      const bed = this._loopSource('wind', this.ambientGain, 0.6);
      if (bed) {
        const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.027;
        const lfoG = ctx.createGain(); lfoG.gain.value = bed.base * 0.4;
        lfo.connect(lfoG); lfoG.connect(bed.gain.gain);
        lfo.start();
        bed.extra = [lfo, lfoG];
        this._beds.wind = bed;
        this._count('wind', 'sample');
      }
    }
    if (!this._beds.rain) {
      // the storm on the roof and the walls: everywhere, dull, louder by a window
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = this.weather.hz; lp.Q.value = 0.4;
      lp.connect(this.ambientGain);
      const bed = this._rainSource('rain', lp);
      bed.extra = [lp]; bed.lp = lp;
      this._beds.rain = bed;
      // and on the panes of the nearest window, from where that window is
      const p = this._panner();
      p.connect(this.ambientGain);
      const pane = this._rainSource('rainPane', p);
      pane.extra = [p]; pane.panner = p;
      this._beds.pane = pane;
    }
  }

  // a rain loop, silent until setStorm says how much of it is heard
  _rainSource(sound, dest) {
    const bed = this._loopSource(sound, dest, 0);
    this._count(sound, bed ? 'sample' : 'synth');
    if (bed) return bed;
    const src = this._pinkSource(), gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain); gain.connect(dest); src.start();
    return { src, gain, base: 0.3 };
  }

  // The storm as it reaches the player: `base` comes through roof and walls, `near`
  // (0 to 1) is how close and open the nearest window is, `win` is that window.
  // Called a few times a second by audio/house.js.
  setStorm(base, near, win) {
    const w = this.weather;
    w.level = base + (1 - base) * near;
    w.near = near;
    w.hz = 280 * Math.pow(16, near);
    if (!this.ready || !this._beds.rain) return;
    const t = this.now(), { rain, pane } = this._beds;
    rain.gain.gain.setTargetAtTime(rain.base * w.level, t, 0.4);
    rain.lp.frequency.setTargetAtTime(w.hz, t, 0.4);
    // moving to another window: this one fades first, so nothing jumps across the room
    const moved = win && this._paneAt !== win;
    if (moved && (!this._paneAt || pane.gain.gain.value < pane.base * 0.05)) {
      this._paneAt = win;
      pane.panner.positionX.value = win.x; pane.panner.positionY.value = win.sill + win.height / 2; pane.panner.positionZ.value = win.z;
    }
    pane.gain.gain.setTargetAtTime(win && this._paneAt === win ? pane.base * Math.sqrt(near) : 0, t, moved ? 0.12 : 0.3);
  }

  _hushThunder(t) { this._thunder.gain.setTargetAtTime(t - this._warnedAt < 0.5 ? HUSHED : 1, t, 0.3); }

  // Thunder, `delay` seconds after a flash. A short delay is a near strike: a
  // clap, and it gets more of itself through the walls. A long one is a roll.
  // It is always the other side of a wall or a window, so it is always muffled.
  thunder(delay = 1.5) {
    if (!this.ready || !this._ambientOn || this._asleep()) return;
    const ctx = this.ctx, at = this.now() + Math.max(0, delay);
    const far = smooth(0.4, 2.7, delay), near = this.weather.near;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.value = (320 + 900 * near) * (1 - 0.4 * far);
    lp.connect(this._thunder);
    const volume = (0.7 + 0.5 * near) * (1 - 0.45 * far);
    const src = this._shot(delay < 1.3 ? 'thunderClap' : 'thunderRoll', { through: lp, at, volume, rate: 1 - 0.08 * far });
    if (src) { src.addEventListener('ended', () => lp.disconnect()); return; }
    // synth: a burst of low noise that rolls away in three waves
    const n = this._pinkSource(), g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    for (const [k, peak] of [[0.05, 1.6], [0.9, 0.5], [1.4, 0.9], [2.4, 0.3], [3, 0.5], [5.5, 0.0001]]) g.gain.exponentialRampToValueAtTime(peak * volume, at + k);
    n.connect(g); g.connect(lp);
    n.onended = () => { g.disconnect(); lp.disconnect(); };
    n.start(at); n.stop(at + 5.6);
  }

  stopAmbient() {
    if (!this.ready || !this._ambientOn) return;
    this._ambientOn = false;
    const t = this.now();
    const g = this.ambientGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, 0.4);
    if (this._ambientMid) this._ambientMid.gain.setTargetAtTime(0, t, 0.4);
    const nodes = this._ambientNodes.splice(0);
    for (const k in this._beds) { const b = this._beds[k]; nodes.push(b.src, b.gain, ...(b.extra || [])); }
    this._beds = {};
    this._paneAt = null;
    this._synthTone = null;
    setTimeout(() => {
      for (const n of nodes) { if (n.stop) n.stop(); n.disconnect(); }
    }, 1700);
  }

  // Ask for the bed to drop to `target` (0.5 is the open level). A duck is a
  // request, not a state: a partial one lapses `hold` seconds after the last
  // call (default 2.5 s, so a creature that ducks every frame while it is
  // near lets the bed back in when it leaves), and a duck to silence holds
  // until something releases it. A target at or above 0.5 releases.
  duckAmbient(target, time = 0.4, hold) {
    if (!this.ready) return;
    if (target >= AMBIENT_BASE - 0.001) { this.releaseDuck(time); return; }
    const t = this.now();
    this._glideAmbient(Math.max(0, target), time);
    this._duckUntil = hold != null ? t + hold : (target > 0 ? t + DUCK_HOLD : Infinity);
  }

  releaseDuck(time = 0.9) {
    if (!this.ready) return;
    this._duckUntil = null;
    this._glideAmbient(this._ambientOn ? AMBIENT_BASE : 0, time);
  }

  _glideAmbient(target, time) {
    const g = this.ambientGain.gain, t = this.now();
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
    g.setTargetAtTime(target, t, time);
    // the mid layer feeds the reverb directly, so it follows the same duck
    if (this._ambientMid) {
      const m = this._ambientMid.gain;
      if (m.cancelAndHoldAtTime) m.cancelAndHoldAtTime(t); else m.cancelScheduledValues(t);
      m.setTargetAtTime(target / AMBIENT_BASE, t, time);
    }
  }

  // ------------------------------------------------------------------ bio
  setHeartbeat(intensity) { this._heart.intensity = clamp01(intensity); }

  _updateHeart(t) {
    const h = this._heart;
    if (h.intensity <= 0.02) return;
    // rate from ~50bpm calm to ~150bpm terrified
    const bpm = 50 + h.intensity * 100;
    const interval = 60 / bpm;
    if (t - h.last >= interval) {
      h.last = t;
      const level = 0.4 + h.intensity * 0.6;
      // the recording holds a whole lub-dub; a faster heart plays it a touch quicker
      if (this._shot('heartbeat', { at: t, volume: level, rate: 0.92 + h.intensity * 0.3 })) return;
      this._thump(t, 0.34 * level, 58);
      this._thump(t + interval * 0.3, 0.34 * level * 0.62, 50);
    }
  }

  // Synth lub or dub: a pitch-dropping body tone, its octaves so a laptop can
  // show it, and a short noisy chest knock.
  _thump(at, amp, freq) {
    const ctx = this.ctx, out = this.bioGain;
    for (const [mult, level] of [[1, 1], [2, 0.5], [4, 0.28]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(freq * mult, at);
      o.frequency.exponentialRampToValueAtTime(24 * mult, at + 0.18);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(amp * level, at + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      o.connect(g); g.connect(out);
      o.start(at); o.stop(at + 0.26);
    }
    const n = this._noiseSource();
    const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 320; nf.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, at);
    ng.gain.exponentialRampToValueAtTime(amp * 0.6, at + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    n.connect(nf); nf.connect(ng); ng.connect(out);
    n.start(at); n.stop(at + 0.08);
  }

  heartSpike() {
    if (!this.ready) return;
    if (this._shot('hurt')) return;
    const t = this.now();
    this._thump(t, 0.6, 70); this._thump(t + 0.18, 0.4, 55);
  }

  _initBreath() {
    const ctx = this.ctx;
    const n = this._pinkSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 1.3;
    const g = ctx.createGain(); g.gain.value = 0.0;
    n.connect(bp); bp.connect(g); g.connect(this.bioGain);
    n.start();
    this._breath.gain = g;
    this._breath.filter = bp;
    this._breath.shudder = 0;
  }

  setBreathing(intensity) { this._breath.intensity = clamp01(intensity); }

  // The synth breath covers calm breathing. As fear climbs the recorded
  // panicked breathing fades in over it and speeds up; without the recording
  // the synth carries the whole range as before.
  _updateBreath(dt) {
    const b = this._breath;
    const t = this.now();
    if (!b.loop && this.bank.has('breathPanic')) {
      b.loop = this._loopSource('breathPanic', this.bioGain, 0);
      this._count('breathPanic', 'sample');
    }
    const panic = b.loop ? smooth(0.35, 0.75, b.intensity) : 0;
    const close = 1 + this._close * 0.8;
    if (b.loop) {
      b.loop.gain.gain.setTargetAtTime(b.loop.base * panic * (0.3 + 0.7 * b.intensity) * close, t, 0.25);
      b.loop.src.playbackRate.setTargetAtTime(0.88 + 0.26 * b.intensity, t, 0.4);
    }

    const rate = 0.22 + b.intensity * 0.95;     // breaths per second-ish
    b.phase += dt * rate * Math.PI * 2;
    if (b.phase > Math.PI * 2) b.phase -= Math.PI * 2;

    // asymmetric envelope: faster sharper inhale, slower exhale
    const s = Math.sin(b.phase);
    let env = Math.max(0, s);
    const inhaling = Math.cos(b.phase) > 0;
    env = inhaling ? Math.pow(env, 0.7) : Math.pow(env, 1.4);

    // ragged catch at high fear: a quick tremor modulating the level
    let catchMod = 1;
    if (b.intensity > 0.55) {
      b.shudder += dt * (10 + b.intensity * 18);
      const depth = (b.intensity - 0.55) / 0.45;
      catchMod = 1 + Math.sin(b.shudder) * 0.45 * depth;
    }

    const amp = (0.016 + b.intensity * 0.15) * env * catchMod * (1 - 0.85 * panic) * close;
    b.gain.gain.setTargetAtTime(Math.max(0.00005, amp), t, 0.035);
    // inhale opens the throat brighter; exhale darkens it
    const tone = 380 + (inhaling ? env * 900 : env * 400) + b.intensity * 320;
    b.filter.frequency.setTargetAtTime(tone, t, 0.045);
    b.filter.Q.setTargetAtTime(1.0 + b.intensity * 2.5, t, 0.1);
  }

  // ------------------------------------------------------------------ positional
  loopAt(name, x, y, z, opts = {}) {
    if (!this.ready) return null;
    const ctx = this.ctx;
    const sound = LOOP_NAMES[name] || name;
    const def = SOUNDS[sound];
    const v = this._voice(x, y, z, def ? def.bus : 'creatures', opts.volume != null ? opts.volume : 0.8, def ? def.wet : 0.35);
    v.loop = true;
    if (this.held) this._place(v, true);
    const h = {
      name, sound, voice: v, node: v.panner, path: null, part: null,
      setPosition: (nx, ny, nz) => {
        if (!this._loops.has(h)) return;     // stopped: its owner may still hold the handle
        v.x = nx; v.y = ny; v.z = nz;
        const tt = ctx.currentTime;
        v.panner.positionX.setTargetAtTime(nx, tt, 0.03);
        v.panner.positionY.setTargetAtTime(ny, tt, 0.03);
        v.panner.positionZ.setTargetAtTime(nz, tt, 0.03);
      },
      setVolume: (vol) => { if (this._loops.has(h)) { v.volume = Math.max(0, vol); this._place(v, false); } },
      playing: () => this._loops.has(h),
      stop: () => {
        if (!this._loops.delete(h)) return;
        v.input.gain.cancelScheduledValues(ctx.currentTime);
        v.input.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
        const part = h.part;
        setTimeout(() => { this._endPart(part); this._dropVoice(v); }, 500);
      },
    };
    this._startLoop(h);
    this._loops.add(h);
    return h;
  }

  // Start (or swap in) what a loop handle plays: the recording when it is
  // loaded, the synth otherwise. Each part has its own gain so a swap fades.
  _startLoop(h) {
    const ctx = this.ctx, t = this.now();
    const old = h.part;
    const pg = ctx.createGain();
    pg.connect(h.voice.input);
    let nodes;
    const rec = this._loopSource(h.sound, pg);
    if (rec) { nodes = [rec.src, rec.gain]; h.path = 'sample'; } else {
      nodes = this._synthLoop(h.name, pg); h.path = 'synth';
      pg.gain.value = dB(SYNTH_DB[h.name] || 0);
    }
    this._count(h.sound, h.path);
    h.part = { pg, nodes };
    if (old) {
      const full = pg.gain.value;
      pg.gain.setValueAtTime(0, t); pg.gain.linearRampToValueAtTime(full, t + 0.4);
      old.pg.gain.setTargetAtTime(0, t, 0.12);
      setTimeout(() => this._endPart(old), 700);
    }
  }

  _endPart(part) {
    if (!part) return;
    for (const n of part.nodes) { if (n.stop) n.stop(); n.disconnect(); }
    part.pg.disconnect();
  }

  // The synthesized loops (fallbacks). Each builds into `out`, returns its nodes.
  _synthLoop(name, out) {
    const ctx = this.ctx;
    const nodes = [];
    if (name === 'shamblerGroan' || name === 'jeyanGrowl') {
      // wet, guttural: detuned saws through stacked formant bandpasses with a
      // slow pitch wobble. Jeyan's is a fifth lower and rougher.
      const low = name === 'jeyanGrowl' ? 0.67 : 1;
      const voice = ctx.createGain(); voice.gain.value = 0.5;
      const wob = ctx.createOscillator(); wob.type = 'sine'; wob.frequency.value = 0.35 + random() * 0.3;
      const wobG = ctx.createGain(); wobG.gain.value = 7;
      wob.connect(wobG);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 62 * low;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 64.5 * low;
      wobG.connect(o1.detune); wobG.connect(o2.detune);
      o1.detune.value = -8; o2.detune.value = 11;
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 320 * low; f1.Q.value = 6;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 740; f2.Q.value = 9;
      const flfo = ctx.createOscillator(); flfo.type = 'sine'; flfo.frequency.value = 0.5 + random() * 0.4;
      const flfoG = ctx.createGain(); flfoG.gain.value = 110;
      flfo.connect(flfoG); flfoG.connect(f1.frequency);
      o1.connect(f1); o2.connect(f1); o1.connect(f2); o2.connect(f2);
      f1.connect(voice); f2.connect(voice); voice.connect(out);
      o1.start(); o2.start(); wob.start(); flfo.start();
      nodes.push(o1, o2, f1, f2, flfo, flfoG, wob, wobG, voice);
    } else if (name === 'entityBreath') {
      // huge, slow, wet breath: pink noise through a moving band, with a
      // second band an octave and a half up so it reads on small speakers.
      const n = this._pinkSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 260; bp.Q.value = 0.7;
      const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 900; bp2.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.18;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.9;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      const flfoG = ctx.createGain(); flfoG.gain.value = 120;
      lfo.connect(flfoG); flfoG.connect(bp.frequency);
      n.connect(bp); n.connect(bp2); bp.connect(g); bp2.connect(g); g.connect(out);
      n.start(); lfo.start();
      nodes.push(n, bp, bp2, g, lfo, lfoG, flfoG);
    } else if (name === 'entityDrag') {
      // heavy scrape: filtered noise that grinds on an uneven rhythm
      const n = this._pinkSource();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 1;
      const grind = ctx.createBiquadFilter(); grind.type = 'bandpass'; grind.frequency.value = 420; grind.Q.value = 3;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.9;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.55;
      const lfo2 = ctx.createOscillator(); lfo2.type = 'sine'; lfo2.frequency.value = 0.37;
      const lfo2G = ctx.createGain(); lfo2G.gain.value = 0.25;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      lfo2.connect(lfo2G); lfo2G.connect(g.gain);
      const gflfoG = ctx.createGain(); gflfoG.gain.value = 160;
      lfo2.connect(gflfoG); gflfoG.connect(grind.frequency);
      n.connect(lp); lp.connect(grind); grind.connect(g); g.connect(out);
      n.start(); lfo.start(); lfo2.start();
      nodes.push(n, lp, grind, g, lfo, lfoG, lfo2, lfo2G, gflfoG);
    } else if (name === 'whisper') {
      // sibilant bed: tightly band-passed noise that flutters and drifts
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2000; bp.Q.value = 9;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 4.5 + random();
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.45;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      const flfo = ctx.createOscillator(); flfo.type = 'sine'; flfo.frequency.value = 0.6;
      const flfoG = ctx.createGain(); flfoG.gain.value = 700;
      flfo.connect(flfoG); flfoG.connect(bp.frequency);
      n.connect(hp); hp.connect(bp); bp.connect(g); g.connect(out);
      n.start(); lfo.start(); flfo.start();
      nodes.push(n, hp, bp, g, lfo, lfoG, flfo, flfoG);
    } else if (name === 'scuttle') {
      // fast skittering: tiny band-passed noise ticks behind a square gate
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 4;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 13 + random() * 6;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.3;
      const lfoBias = ctx.createConstantSource(); lfoBias.offset.value = 0.3;
      lfo.connect(lfoG); lfoG.connect(g.gain); lfoBias.connect(g.gain);
      n.connect(bp); bp.connect(g); g.connect(out);
      n.start(); lfo.start(); lfoBias.start();
      nodes.push(n, bp, g, lfo, lfoG, lfoBias);
    } else if (name === 'clockTick') {
      // a dry tick every second
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 3;
      const g = ctx.createGain(); g.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 1;
      const shape = ctx.createWaveShaper();
      const c = new Float32Array(257);
      for (let i = 0; i < 257; i++) c[i] = i < 250 ? 0 : 0.5;    // open only at the top of the ramp
      shape.curve = c;
      lfo.connect(shape); shape.connect(g.gain);
      n.connect(bp); bp.connect(g); g.connect(out);
      n.start(); lfo.start();
      nodes.push(n, bp, g, lfo, shape);
    } else {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 220;
      const g = ctx.createGain(); g.gain.value = 0.2;
      o.connect(g); g.connect(out); o.start(); nodes.push(o, g);
    }
    return nodes;
  }

  playAt(name, x, y, z, opts = {}) {
    if (!this.ready || this._asleep()) return;
    const volume = opts.volume != null ? opts.volume : 0.9;
    if (SOUNDS[name] && this._shot(name, { pos: [x, y, z], volume, bus: opts.bus })) return;
    const v = this._voice(x, y, z, opts.bus || (SOUNDS[name] ? SOUNDS[name].bus : 'creatures'), volume * dB(SYNTH_DB[name] || 0), 0.3);
    const dur = this._synthShot(name, v.input);
    setTimeout(() => this._dropVoice(v), (dur + 0.3) * 1000);
  }

  // Any recorded sound by its samples.js name, at the player (no position):
  // audio.play('bodyFall'). Returns false when it has no recording loaded.
  play(name, volume = 1) { return !!this._shot(name, { volume }); }

  // The synthesized one-shots (fallbacks). Returns the sound's length in seconds.
  _synthShot(name, out) {
    const ctx = this.ctx, t = this.now();
    if (name === 'screamerShriek') {
      // piercing rising shriek that breaks into noise
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const o2 = ctx.createOscillator(); o2.type = 'square';
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 800;
      const g = ctx.createGain();
      o.frequency.setValueAtTime(380, t);
      o.frequency.exponentialRampToValueAtTime(2600, t + 0.22);
      o.frequency.exponentialRampToValueAtTime(640, t + 0.95);
      o2.frequency.setValueAtTime(190, t);
      o2.frequency.exponentialRampToValueAtTime(1300, t + 0.22);
      o2.frequency.exponentialRampToValueAtTime(300, t + 0.95);
      o2.detune.value = 22;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1.0, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.55, t + 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      const n = this._noiseSource();
      const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1600;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.25, t + 0.3);
      ng.gain.exponentialRampToValueAtTime(0.7, t + 0.6);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      n.connect(nf); nf.connect(ng); ng.connect(out);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(out);
      o.start(t); o.stop(t + 1.2); o2.start(t); o2.stop(t + 1.2); n.start(t); n.stop(t + 1.15);
      return 1.5;
    }
    if (name === 'wetStep' || name === 'cumshasStep') {
      // a squelch: filtered noise burst with a quick downward pitch on the filter
      const n = this._pinkSource();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(1800, t);
      f.frequency.exponentialRampToValueAtTime(320, t + 0.12);
      f.Q.value = 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.55, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      n.connect(f); f.connect(g); g.connect(out);
      n.start(t); n.stop(t + 0.18);
      return 0.6;
    }
    if (name === 'scuttle') {
      for (let k = 0; k < 6; k++) {
        const at = t + k * (0.045 + random() * 0.02);
        const n = this._noiseSource(); const f = ctx.createBiquadFilter(); f.type = 'bandpass';
        f.frequency.value = 2200 + random() * 900; f.Q.value = 5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.3, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
        n.connect(f); f.connect(g); g.connect(out);
        n.start(at); n.stop(at + 0.06);
      }
      return 0.7;
    }
    if (name === 'creak' || name === 'knock' || name === 'scratch' || name === 'doorCreak') {
      // the house settling: a short squeal of narrow-band noise
      const n = this._pinkSource();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 14;
      f.frequency.setValueAtTime(500 + random() * 500, t);
      f.frequency.linearRampToValueAtTime(700 + random() * 700, t + 0.5);
      const g = ctx.createGain(); this._env(g, t, 1.6, 0.6, 0.08);
      n.connect(f); f.connect(g); g.connect(out);
      n.start(t); n.stop(t + 0.65);
      return 0.8;
    }
    if (name === 'cumshasLost') {
      // a long falling exhale
      const n = this._pinkSource();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.5;
      f.frequency.setValueAtTime(1400, t);
      f.frequency.exponentialRampToValueAtTime(350, t + 1.5);
      const g = ctx.createGain(); this._env(g, t, 1.2, 1.7, 0.15);
      n.connect(f); f.connect(g); g.connect(out);
      n.start(t); n.stop(t + 1.8);
      return 1.9;
    }
    if (name === 'doorOpen' || name === 'doorClose' || name === 'doorSlam' || name === 'doorLocked'
      || name === 'gateOpen' || name === 'keyTurn' || name === 'jeyanCrash') {
      return this._synthDoor(out, name !== 'doorClose' && name !== 'doorSlam', t);
    }
    // anything else: a short dull knock
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.setValueAtTime(200, t);
    g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.32);
    return 0.6;
  }

  // when a synth source ends, let go of the nodes it fed: the sounds that are
  // always synthesized are used all night
  _free(src, ...nodes) { src.onended = () => { for (const n of nodes) n.disconnect(); }; }

  // ------------------------------------------------------------------ stingers / sfx (non positional)
  _env(node, at, peak, dur, attack = 0.005) {
    node.gain.setValueAtTime(0.0001, at);
    node.gain.exponentialRampToValueAtTime(peak, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  }

  // 'jump' and 'screamer' are the catch hit, 'reveal' and 'sting' the reveal,
  // anything else ('drone') the low dread swell.
  stinger(name) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.stingers;
    if (name === 'jump' || name === 'screamer') {
      if (this._recent('jump', 0.8)) return;        // one hit per catch, whoever asks
      if (this._shot('stingJump')) return;
      // sharp noise crack, a swept body, then detuned saws dropping hard
      const crack = this._noiseSource();
      const cf = ctx.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 1200;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.exponentialRampToValueAtTime(1.0, t + 0.001);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      crack.connect(cf); cf.connect(cg); cg.connect(B.dry); cg.connect(B.wet);
      crack.start(t); crack.stop(t + 0.14);
      const n = this._noiseSource();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass';
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.25); f.Q.value = 1.2;
      const g = ctx.createGain(); this._env(g, t, 0.85, 1.3, 0.003);
      n.connect(f); f.connect(g); g.connect(B.dry); g.connect(B.wet);
      n.start(t); n.stop(t + 1.4);
      for (const det of [0, 9]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det;
        o.frequency.setValueAtTime(400, t); o.frequency.exponentialRampToValueAtTime(90, t + 1.2);
        const og = ctx.createGain(); this._env(og, t, 0.42, 1.3, 0.005); o.connect(og); og.connect(B.dry);
        o.start(t); o.stop(t + 1.4);
      }
    } else if (name === 'reveal' || name === 'sting') {
      if (this._shot('stingReveal')) return;
      // dissonant cluster swell through the reverb
      const cluster = [110, 116.5, 155.6, 220, 233, 311];
      for (let i = 0; i < cluster.length; i++) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = cluster[i];
        o.detune.value = rnd(8);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.1, t + 0.6 + i * 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(500, t);
        lp.frequency.linearRampToValueAtTime(1400, t + 1.6);
        o.connect(lp); lp.connect(g);
        const dry = ctx.createGain(); dry.gain.value = 0.35;
        g.connect(B.wet); g.connect(dry); dry.connect(B.dry);
        o.start(t); o.stop(t + 2.5);
      }
    } else {
      if (this._shot('stingDread')) return;
      // low gut-drop, with an octave on top so it is not only sub
      for (const [f0, f1, type, peak] of [[75, 26, 'sine', 0.8], [150, 52, 'triangle', 0.35], [50, 20, 'triangle', 0.4]]) {
        const o = ctx.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 1.6);
        const g = ctx.createGain(); this._env(g, t, peak, 1.9, 0.02);
        o.connect(g); g.connect(B.dry); g.connect(B.wet);
        o.start(t); o.stop(t + 2.1);
      }
    }
  }

  gunshot() {
    if (!this.ready) return;
    if (this._shot('pistolShot')) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.weapons;
    // sharp crack with a wet tail, and a weighty low thump
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 1.0, 0.22, 0.001);
    n.connect(f); f.connect(g); g.connect(B.dry);
    const tail = ctx.createGain(); tail.gain.value = 0.5; g.connect(tail); tail.connect(B.wet);
    n.start(t); n.stop(t + 0.25);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    const og = ctx.createGain(); this._env(og, t, 0.75, 0.22, 0.001); o.connect(og); og.connect(B.dry); og.connect(B.wet);
    o.start(t); o.stop(t + 0.24);
  }

  shotgunBlast() {
    if (!this.ready) return;
    if (this._shot('shotgunBlast')) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.weapons;
    // bigger, lower, longer than the pistol
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(320, t + 0.3);
    const g = ctx.createGain(); this._env(g, t, 1.0, 0.55, 0.001);
    n.connect(f); f.connect(g); g.connect(B.dry);
    const tail = ctx.createGain(); tail.gain.value = 0.7; g.connect(tail); tail.connect(B.wet);
    n.start(t); n.stop(t + 0.6);
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(100, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.32);
    const og = ctx.createGain(); this._env(og, t, 0.85, 0.45, 0.001); o.connect(og); og.connect(B.dry); og.connect(B.wet);
    o.start(t); o.stop(t + 0.46);
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(60, t); sub.frequency.exponentialRampToValueAtTime(24, t + 0.3);
    const subG = ctx.createGain(); this._env(subG, t, 0.5, 0.4, 0.002); sub.connect(subG); subG.connect(B.dry);
    sub.start(t); sub.stop(t + 0.42);
  }

  melee() {
    if (!this.ready) return;
    if (this._shot('axeSwing')) return;
    const ctx = this.ctx, t = this.now();
    // a fast whoosh: band-passed noise sweeping up then down
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(1800, t + 0.09);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.22);
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    n.connect(f); f.connect(g); g.connect(this.bus.weapons.dry);
    n.start(t); n.stop(t + 0.26);
  }

  meleeHit() {
    if (!this.ready) return;
    if (this._shot('axeHit')) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.weapons;
    // wet thud: noise impact plus a short pitch-dropping body tone
    const n = this._pinkSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 2;
    const g = ctx.createGain(); this._env(g, t, 0.7, 0.2, 0.001);
    n.connect(f); f.connect(g); g.connect(B.dry);
    const tail = ctx.createGain(); tail.gain.value = 0.3; g.connect(tail); tail.connect(B.wet);
    n.start(t); n.stop(t + 0.22);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    const og = ctx.createGain(); this._env(og, t, 0.45, 0.16, 0.002); o.connect(og); og.connect(B.dry);
    o.start(t); o.stop(t + 0.18);
  }

  // Reload foley spread over the reload animation: the magazine seats past
  // the halfway jolt and the slide racks near the end. kind is 'pistol' or
  // 'shotgun'; seconds is how long the animation takes.
  reload(kind = 'pistol', seconds) {
    if (!this.ready) return;
    const t = this.now();
    const shotgun = kind === 'shotgun';
    const dur = seconds || (shotgun ? 1.5 : 1.15);
    const parts = shotgun
      ? [['shotgunShell', 0.12], ['shotgunShell', 0.46], ['shotgunRack', 0.78]]
      : [['pistolMag', 0.1], ['pistolMag', 0.52], ['pistolSlide', 0.8]];
    this._playReload(parts.map(([sound, at]) => [sound, at * dur]));
  }

  // parts: [sound, seconds from now]
  _playReload(parts) {
    this.stopReload();
    const t = this.now(), out = this._reloadOut;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(1, t);
    this._reloadParts = parts.map(([sound, wait]) => {
      const at = t + wait;
      return { sound, at, src: this._shot(sound, { at, through: out, wet: 0 }) || this._click(at, RELOAD_CLICKS[sound], 0.04, out) };
    });
  }

  // The reload was dropped (the phone came up, another weapon): what sounds
  // fades in a moment and what was still to come never plays.
  stopReload() {
    if (!this.ready) return;
    const t = this.now();
    for (const { src } of this._reloadParts) if (src && src.stop) src.stop(t + 0.06);
    if (this._reloadParts.length) this._reloadOut.gain.setTargetAtTime(0, t, 0.012);
    this._reloadParts = [];
  }

  dryFire() { if (this.ready && !this._shot('dryFire')) this._click(this.now(), 2200, 0.25); }
  click() { if (this.ready && !this._shot('uiClick')) this._click(this.now(), 1800, 0.2); }

  // crisp mechanical click: a very short band-passed noise transient
  _click(at, freq, amp, out = this.bus.ui.dry) {
    const ctx = this.ctx;
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 6;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(amp, at + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    n.connect(f); f.connect(hp); hp.connect(g); g.connect(out);
    n.start(at); n.stop(at + 0.05);
    return n;
  }

  // kind: 'key', 'paper', or anything else for a generic item
  pickup(kind) {
    if (!this.ready) return;
    if (this._shot(kind === 'key' ? 'pickupKeys' : kind === 'paper' ? 'paper' : 'pickupItem')) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.foley;
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 520 + i * 180;
      const g = ctx.createGain(); this._env(g, t + i * 0.08, 0.18, 0.4, 0.01);
      o.connect(g); g.connect(B.dry); g.connect(B.wet);
      o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.45);
    }
  }

  note() {
    if (!this.ready) return;
    if (this._shot('paper')) return;
    const ctx = this.ctx, t = this.now();
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2000;
    const g = ctx.createGain(); this._env(g, t, 0.25, 0.3, 0.02);
    n.connect(f); f.connect(g); g.connect(this.bus.foley.dry);
    n.start(t); n.stop(t + 0.32);
  }

  // A door at the player's hands. kind picks another sound from the door
  // family: 'creak', 'slam', 'locked', 'gate', 'unlock'.
  door(open = true, kind) {
    if (!this.ready) return;
    const sound = DOOR_KINDS[kind] || (open ? 'doorOpen' : 'doorClose');
    if (this._shot(sound)) {
      if (sound === 'doorOpen' && random() < 0.4) this._shot('doorCreak', { volume: 0.5, at: this.now() + 0.05 });
      return;
    }
    const B = this.bus.foley;
    const mixIn = this.ctx.createGain();
    mixIn.connect(B.dry);
    const send = this.ctx.createGain(); send.gain.value = 0.5;
    mixIn.connect(send); send.connect(B.wet);
    this._synthDoor(mixIn, open, this.now());
    setTimeout(() => { mixIn.disconnect(); send.disconnect(); }, 1600);
  }

  // A door somewhere in the house, heard from where it is. kind: 'open',
  // 'close', 'creak', 'slam', 'locked', 'gate', 'unlock', 'crash' (Jeyan).
  doorAt(x, z, kind = 'open') {
    if (!this.ready) return;
    // a door moving elsewhere is news about a creature: it sits with their cues
    this.playAt(DOOR_KINDS[kind] || 'doorOpen', x, 1.1, z, { volume: 1.4, bus: 'creatures' });
  }

  // synth door: a creak (or none when shutting) and the latch thunk
  _synthDoor(out, open, t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(open ? 140 : 120, t);
    o.frequency.linearRampToValueAtTime(open ? 90 : 200, t + 0.8);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(open ? 0.25 : 0.1, t + 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.85);
    o.connect(f); f.connect(g); g.connect(out);
    o.start(t); o.stop(t + 0.9);
    const at = open ? t + 0.02 : t + 0.85;
    for (const [fr, peak] of [[90, 0.5], [270, 0.3]]) {
      const o2 = ctx.createOscillator(); o2.type = 'sine';
      o2.frequency.setValueAtTime(fr, at); o2.frequency.exponentialRampToValueAtTime(fr * 0.45, at + 0.15);
      const g2 = ctx.createGain(); this._env(g2, at, peak, 0.2, 0.002); o2.connect(g2); g2.connect(out);
      o2.start(at); o2.stop(at + 0.25);
    }
    return 1.3;
  }

  // the floor at (x, z), as footstep() wants it
  surfaceAt(x, z) { return this.house ? this.house.surfaceAt(x, z) : 'wood'; }

  // Steps by surface ('wood', 'tile', 'carpet', 'stone', 'water') and by how hard
  // the foot lands: a crouch (under 0.55) has its own soft set on wood and is
  // turned well down on the rest.
  footstep(surface = 'wood', intensity = 1) {
    if (!this.ready || this._asleep()) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.foley;
    const jitter = 0.85 + random() * 0.3;

    if (surface === 'water') {
      // splash: pink-noise squelch with a quick filter drop
      const n = this._pinkSource();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime((650 + random() * 120), t);
      f.frequency.exponentialRampToValueAtTime(260, t + 0.1);
      f.Q.value = 3;
      const g = ctx.createGain(); this._env(g, t, 0.16 * intensity * jitter, 0.13, 0.003);
      n.connect(f); f.connect(g); g.connect(B.dry);
      const wetTail = ctx.createGain(); wetTail.gain.value = 0.25; g.connect(wetTail); wetTail.connect(B.wet);
      this._free(n, f, g, wetTail); n.start(t); n.stop(t + 0.15);
      return;
    }

    const soft = intensity < 0.55, own = soft && surface === 'wood';
    // the soft set is recorded quiet already: do not also scale it down
    if (this._shot(own ? 'stepSoft' : STEPS[surface] || 'stepWood', { volume: own ? 1 : soft ? 0.35 : 0.55 + intensity * 0.45 })) return;
    const hard = surface !== 'wood' && surface !== 'carpet';

    // synth: a filtered noise tap plus a body knock
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    const base = hard ? 1900 : 1100;
    f.frequency.value = base * jitter;
    f.Q.value = hard ? 0.8 : 1.2;
    const g = ctx.createGain(); this._env(g, t, 0.5 * intensity * jitter, hard ? 0.07 : 0.1, 0.002);
    n.connect(f); f.connect(g); g.connect(B.dry);
    n.start(t); n.stop(t + 0.12);
    const o = ctx.createOscillator(); o.type = 'sine';
    const knock = (hard ? 240 : 170) * jitter;
    o.frequency.setValueAtTime(knock, t);
    o.frequency.exponentialRampToValueAtTime(knock * 0.55, t + 0.06);
    const og = ctx.createGain(); this._env(og, t, 0.4 * intensity, 0.08, 0.002);
    o.connect(og); og.connect(B.dry);
    o.start(t); o.stop(t + 0.1);
  }

  // ------------------------------------------------------------------ phone SFX
  phoneRaise() {
    if (!this.ready) return;
    if (this._shot('phoneRaise')) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 0.3, 0.16, 0.005);
    o.connect(g); g.connect(this.bus.ui.dry); o.start(t); o.stop(t + 0.18);
    this._click(t, 1600, 0.3);
  }

  phoneLower() {
    if (!this.ready) return;
    if (this._shot('phoneLower')) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(820, t); o.frequency.exponentialRampToValueAtTime(360, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 0.25, 0.14, 0.005);
    o.connect(g); g.connect(this.bus.ui.dry); o.start(t); o.stop(t + 0.16);
  }

  phonePing() {
    if (!this.ready) return;
    if (this._shot('phonePing')) return;
    const ctx = this.ctx, t = this.now();
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1100 + i * 350;
      const g = ctx.createGain(); this._env(g, t + i * 0.1, 0.15, 0.12, 0.004);
      o.connect(g); g.connect(this.bus.ui.dry); o.start(t + i * 0.1); o.stop(t + i * 0.1 + 0.14);
    }
  }

  // a sonar-like ward pulse that pushes Peal back (the phone makes it: synth)
  wardPulse() {
    if (!this.ready || this._asleep()) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.ui;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(220, t + 0.5);
    const g = ctx.createGain(); this._env(g, t, 0.45, 0.6, 0.004);
    o.connect(g); g.connect(B.dry); g.connect(B.wet);
    this._free(o, g); o.start(t); o.stop(t + 0.62);
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.7;
    const ng = ctx.createGain(); this._env(ng, t, 0.22, 0.4, 0.003);
    n.connect(nf); nf.connect(ng); ng.connect(B.dry); this._free(n, nf, ng); n.start(t); n.stop(t + 0.42);
  }

  phoneReboot() {
    if (!this.ready || this._asleep()) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(1200, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.4);
    const g = ctx.createGain(); this._env(g, t, 0.45, 0.45, 0.004);
    o.connect(g); g.connect(this.bus.ui.dry); this._free(o, g); o.start(t); o.stop(t + 0.48);
  }

  phoneRebootDone() {
    if (!this.ready || this._asleep()) return;
    const ctx = this.ctx, t = this.now();
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 700 + i * 500;
      const g = ctx.createGain(); this._env(g, t + i * 0.09, 0.7, 0.14, 0.004);
      o.connect(g); g.connect(this.bus.ui.dry); this._free(o, g); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.16);
    }
  }

  // Cumbert's signature: one soft warm chime per message. Calls inside the
  // same second are one message (the tutorial used to fire two at once).
  cumbertChime() {
    if (!this.ready || this._recent('cumbert', 1.0)) return;
    if (this._shot('cumbertChime')) return;
    const ctx = this.ctx, t = this.now(), B = this.bus.ui;
    for (const [i, f] of [[0, 392], [1, 523.25], [2, 659.25]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      const at = t + i * 0.13;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.2, at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
      o.connect(g); g.connect(B.dry); g.connect(B.wet);
      o.start(at); o.stop(at + 1.2);
    }
  }

  // ------------------------------------------------------------------ the cast
  // Peal's bell (positional); pitch and level rise as it closes in
  pealChime(x, y, z, near = 0.3) {
    if (!this.ready) return;
    const volume = 0.55 + near * 0.45;
    if (this._shot('pealBell', { pos: [x, y, z], volume, rate: 0.98 + near * 0.04 })) return;
    const v = this._voice(x, y, z, 'creatures', volume, 0.5, SOUNDS.pealBell.walls);
    this._synthBell(v.input, this.now(), 988 * (0.98 + near * 0.04), 1.4, 0.5);
    setTimeout(() => this._dropVoice(v), 1700);
  }

  // synth bell: inharmonic partials with the upper ones dying first, and a
  // short noise strike. Slightly off, so it sounds cracked rather than pretty.
  _synthBell(out, at, f0, dur, amp) {
    const ctx = this.ctx;
    for (const [mult, level, life] of [[0.5, 0.25, 1], [1, 1, 1], [1.19, 0.5, 0.8], [1.51, 0.35, 0.6], [2.0, 0.3, 0.5], [2.74, 0.2, 0.35], [3.76, 0.12, 0.25]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f0 * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(amp * level, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur * life);
      o.connect(g); g.connect(out); o.start(at); o.stop(at + dur * life + 0.05);
    }
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = f0 * 3; f.Q.value = 1;
    const g = ctx.createGain(); this._env(g, at, amp * 0.6, 0.03, 0.001);
    n.connect(f); f.connect(g); g.connect(out); n.start(at); n.stop(at + 0.04);
  }

  // Sickle's signature squeal, out of the phone. Calls a moment apart are
  // one screech (it used to be asked for on two frames in a row).
  sickleScreech() {
    if (!this.ready || this._recent('sickle', 0.6)) return;
    if (this._shot('sickleScreech', { through: this._phoneIn })) {
      this._shot('sickleGlitch', { through: this._phoneIn, at: this.now() + 0.9 });
      return;
    }
    const ctx = this.ctx, t = this.now(), out = this._phoneIn;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(2200, t + 1.1);
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.setValueAtTime(8, t); lfo.frequency.exponentialRampToValueAtTime(40, t + 1.1);
    const lfg = ctx.createGain(); lfg.gain.value = 400; lfo.connect(lfg); lfg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 4;
    const g = ctx.createGain(); this._env(g, t, 0.9, 1.3, 0.05);
    o.connect(f); f.connect(g); g.connect(out);
    o.start(t); o.stop(t + 1.4); lfo.start(t); lfo.stop(t + 1.4);
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 2000;
    const ng = ctx.createGain(); this._env(ng, t, 0.4, 1.2, 0.05);
    n.connect(nf); nf.connect(ng); ng.connect(out); n.start(t); n.stop(t + 1.3);
  }

  // a short burst of phone corruption
  sickleGlitch() {
    if (!this.ready) return;
    if (this._shot('sickleGlitch', { through: this._phoneIn })) return;
    const ctx = this.ctx, t = this.now();
    for (let k = 0; k < 5; k++) {
      const at = t + k * 0.07 + random() * 0.03;
      const n = this._noiseSource();
      const g = ctx.createGain(); this._env(g, at, 0.5, 0.04, 0.001);
      n.connect(g); g.connect(this._phoneIn); n.start(at); n.stop(at + 0.05);
    }
  }

  // The static bed while Sickle corrupts the phone: 0 is off, 1 is full.
  setStatic(amount) {
    if (!this.ready) return;
    amount = clamp01(amount);
    if (!this._static) {
      if (amount <= 0) return;
      let part = this._loopSource('sickleStatic', this._phoneIn, 0);
      if (part) this._count('sickleStatic', 'sample');
      else {
        const n = this._noiseSource();
        const g = this.ctx.createGain(); g.gain.value = 0;
        n.connect(g); g.connect(this._phoneIn); n.start();
        part = { src: n, gain: g, base: 0.12 };
        this._count('sickleStatic', 'synth');
      }
      this._static = part;
    }
    this._static.gain.gain.setTargetAtTime(this._static.base * amount, this.now(), 0.08);
  }

  // Jeyan's stomp (positional, heavy)
  jeyanStep(x, z, intensity = 1) {
    if (!this.ready) return;
    const volume = Math.min(1.5, 0.5 + intensity * 0.5);
    if (this._shot('jeyanStep', { pos: [x, 0.2, z], volume })) return;
    const ctx = this.ctx, t = this.now();
    const v = this._voice(x, 0.2, z, 'creatures', volume * dB(10), 0.35);
    for (const [f0, peak] of [[70, 0.7], [140, 0.4], [280, 0.2]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0 * (0.9 + random() * 0.1), t); o.frequency.exponentialRampToValueAtTime(f0 * 0.4, t + 0.18);
      const g = ctx.createGain(); this._env(g, t, peak, 0.3, 0.004);
      o.connect(g); g.connect(v.input); o.start(t); o.stop(t + 0.34);
    }
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 900;
    const ng = ctx.createGain(); this._env(ng, t, 0.5, 0.16, 0.003);
    n.connect(nf); nf.connect(ng); ng.connect(v.input); n.start(t); n.stop(t + 0.18);
    setTimeout(() => this._dropVoice(v), 700);
  }

  // Jeyan's roar before a charge, or cut to a grunt before a swing (positional)
  jeyanRoar(x, z, { volume = 1, rate = 1 } = {}) {
    if (!this.ready) return;
    if (this._shot('jeyanRoar', { pos: [x, 1.6, z], volume, rate })) return;
    const ctx = this.ctx, t = this.now();
    const v = this._voice(x, 1.6, z, 'creatures', volume * dB(5), 0.4);
    const after = (secs) => t + secs / rate;      // faster and higher together, as the recording is
    // every saw goes through the filter and then ONE envelope with a release
    // (they used to bypass it at full scale and stop dead with a click)
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400 * rate, t); lp.frequency.exponentialRampToValueAtTime(500 * rate, after(0.9));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.04);
    g.gain.setValueAtTime(0.22, after(0.75));
    g.gain.exponentialRampToValueAtTime(0.0001, after(1.2));
    lp.connect(g); g.connect(v.input);
    for (const f of [60, 63, 90, 181]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * rate * 1.4, t); o.frequency.exponentialRampToValueAtTime(f * rate, after(0.5));
      o.connect(lp); o.start(t); o.stop(after(1.25));
    }
    setTimeout(() => this._dropVoice(v), 1600 / rate);
  }

  // Legacy entry point. One shriek used to mean three things; the callers'
  // volumes tell them apart, so each now gets its own sound: under 0.68 it
  // was the night's ambient punctuation, from 0.8 up Cumshas locking on, and
  // between the two a shambler noticing the player.
  shriek(x, z, vol = 1) {
    if (!this.ready) return;
    if (vol < 0.68) this.ambientPunctuation(x, z);
    else if (vol >= 0.8) this.spotted(x, z);
    else if (!this._shot('shamblerAlert', { pos: [x, 1.5, z] })) this._synthShriek(x, z, 2.2, 0.6);
  }

  // The lock-on sting: Cumshas has really seen the player. Positional scream
  // plus a short stab. At most one every 2.5 seconds.
  spotted(x, z) {
    if (!this.ready || this._recent('spotted', 2.5)) return;
    this._shot('stingSpotted');
    if (!this._shot('cumshasSpotted', { pos: [x, 1.5, z] })) this._synthShriek(x, z, 1, 1);
  }

  // The hunter gives up: a long exhale from where it stands. A shambler moans.
  lostYou(x, z, who = 'cumshas') {
    if (!this.ready) return;
    this.playAt(who === 'shambler' ? 'shamblerLost' : 'cumshasLost', x, 1.5, z, { volume: 1 });
  }

  // Once a frame for each creature: a footfall every stride it has really walked,
  // from where its feet are. Jeyan stomps on his own (jeyanStep).
  stride(creature) {
    if (!this.ready) return;
    const how = STRIDES[creature.type], { x, y, z } = creature.pos;
    if (WARNS.includes(creature.type) && Math.hypot(x - this._lpos.x, z - this._lpos.z) < HUSH_WITHIN) this._warnedAt = this.now();
    if (!how) return;
    let s = this._strides.get(creature);
    if (!s) this._strides.set(creature, s = { x, z, d: 0 });
    const d = Math.hypot(x - s.x, z - s.z);
    s.x = x; s.z = z;
    if (d > 1) return;            // put somewhere else, not walked
    s.d += d;
    if (s.d < how.length) return;
    s.d %= how.length;
    this.playAt(how.sound, x, y + 0.1, z, { volume: how.volume });
  }

  // A catch: the controlled jumpscare hit plus the catcher's own voice.
  // kind: 'cumshas', 'jeyan', 'peal', 'shambler'.
  catchSting(kind = 'cumshas') {
    if (!this.ready) return;
    this.stinger('jump');
    if (this._recent('catchVoice', 0.8)) return;
    const sound = CATCH_VOICE[kind] || CATCH_VOICE.cumshas;
    // right at the player: no panner, straight onto the stinger bus
    this._shot(sound, { bus: 'stingers', at: this.now() + 0.06 });
  }

  // [x, y, z], pulled in along its own direction to where it is still heard
  _within(x, y, z) {
    const L = this._lpos, dx = x - L.x, dz = z - L.z, k = Math.min(1, HEARD_WITHIN / (Math.hypot(dx, dz) || 1));
    return [L.x + dx * k, y, L.z + dz * k];
  }

  // The house, not a creature: a creak, a knock or a scratch from the side of
  // (x, z). Creaks may follow each other (never the same one), knocks and
  // scratches do not.
  ambientPunctuation(x, z) {
    if (!this.ready) return;
    const r = random();
    let kind = r < 0.5 ? 'creak' : r < 0.78 ? 'knock' : 'scratch';
    if (kind === this._houseNoise) kind = 'creak';
    this._houseNoise = kind;
    const at = this._within(x, 1.2, z);
    this.playAt(kind, at[0], at[1], at[2], { volume: 1 });
  }

  // The grandfather clock striking n times. With x and z it rings from the
  // clock; without, from everywhere. update() asks for each strike as it falls
  // due, so the pause menu holds the rest and the count stays right.
  clockStrike(n = 1, x, z) {
    if (!this.ready || this._asleep()) return;
    // on the frame the menu closes the night runs before _hold(false): `next` is still seconds to go
    this._strikes = { left: n, next: this.held ? 0 : this.now(), pos: x != null && z != null ? this._within(x, 1.6, z) : null };
    this._updateStrikes(this.now());
  }

  _updateStrikes(t) {
    const s = this._strikes;
    if (!s || this.held || t < s.next) return;
    s.next += STRIKE_GAP;
    if (--s.left <= 0) this._strikes = null;
    if (this._shot('clockStrike', { pos: s.pos })) return;
    const out = s.pos ? this._voice(s.pos[0], s.pos[1], s.pos[2], 'clock', 1, 0.5, SOUNDS.clockStrike.walls) : null;
    this._synthBell(out ? out.input : this.bus.clock.dry, t, 233, 2.6, 0.5);
    if (out) setTimeout(() => this._dropVoice(out), 3000);
  }

  // Six in the morning: birds outside, over whatever is left of the night.
  dawn() {
    if (!this.ready) return;
    if (this._shot('dawnChorus')) return;
    // synth: a warm rising triad
    const ctx = this.ctx, t = this.now(), B = this.bus.ambience;
    for (const [i, f] of [[0, 261.6], [1, 329.6], [2, 392], [3, 523.25]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      const at = t + i * 0.5;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.5, at + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 5);
      o.connect(g); g.connect(B.dry); g.connect(B.wet);
      o.start(at); o.stop(at + 5.2);
    }
  }

  // Death and win screens: every creature loop stops, the breath and the
  // heart settle, the static and the bed fade. startAmbient() brings the bed
  // back for the next night.
  endScreen() {
    if (!this.ready) return;
    this.ended = true;
    this._strikes = null;
    for (const h of [...this._loops]) h.stop();
    this._heart.intensity = 0;
    this._breath.intensity = 0;
    const t = this.now();
    this._breath.gain.gain.setTargetAtTime(0.00005, t, 0.2);
    if (this._breath.loop) this._breath.loop.gain.gain.setTargetAtTime(0, t, 0.2);
    this.setStatic(0);
    this.muffle(0);
    this.duckAmbient(0, 0.6);
  }

  // the old synthesized shriek, kept as the fallback for the lock-on
  _synthShriek(x, z, vol, len) {
    const ctx = this.ctx, t = this.now();
    const v = this._voice(x, 1.5, z, 'creatures', vol, 0.55);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(360, t);
    o.frequency.exponentialRampToValueAtTime(2500, t + 0.32 * len);
    o.frequency.exponentialRampToValueAtTime(1300, t + 0.66 * len);
    o.frequency.exponentialRampToValueAtTime(2100, t + 0.92 * len);
    o.frequency.exponentialRampToValueAtTime(480, t + 1.4 * len);
    const lfo = ctx.createOscillator(); lfo.type = 'sine';
    lfo.frequency.setValueAtTime(16, t); lfo.frequency.linearRampToValueAtTime(58, t + 1.2 * len);
    const lfg = ctx.createGain(); lfg.gain.value = 240; lfo.connect(lfg); lfg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.95, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.8 * len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45 * len);
    o.connect(f); f.connect(g); g.connect(v.input);
    o.start(t); o.stop(t + 1.5 * len); lfo.start(t); lfo.stop(t + 1.5 * len);
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1900;
    const ng = ctx.createGain(); this._env(ng, t, 0.35, 1.3 * len, 0.04);
    n.connect(nf); nf.connect(ng); ng.connect(v.input); n.start(t); n.stop(t + 1.4 * len);
    setTimeout(() => this._dropVoice(v), 1700);
  }
}

export const audio = new AudioEngine();
audio.preload();
export default audio;
