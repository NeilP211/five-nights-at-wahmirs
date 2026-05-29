// audio.js - procedural Web Audio engine. Everything is synthesized in-code:
// drones, heartbeats, breathing, stingers, gunfire, and spatialized enemy
// voices. No samples, no asset dependencies.
//
// Public interface (consumed by main.js, player.js, enemies/*, weapons.js):
//   const audio = new AudioEngine();
//   audio.init()                       - create AudioContext (after user gesture)
//   audio.resume() / audio.suspend()
//   audio.setMasterVolume(v)
//   audio.update(dt, camera)           - move the listener with the camera
//   audio.startAmbient() / stopAmbient()
//   audio.duckAmbient(target, time)    - silence as a weapon
//   audio.setBreathing(0..1)           - continuous player breath
//   audio.setHeartbeat(0..1)           - continuous heartbeat, rate scales with fear
//   audio.loopAt(name, x,y,z, opts)    - positional looping voice -> handle
//   audio.playAt(name, x,y,z, opts)    - positional one shot
//   audio.stinger(name)                - non-positional scare hit
//   audio.gunshot() / shotgunBlast() / melee() / reload() / dryFire()
//   audio.pickup() / note() / door(open) / click() / heartSpike()
//   audio.footstep(surface, intensity)
//
// loopAt/playAt names: 'shamblerGroan','screamerShriek','entityBreath',
//   'entityDrag','wetStep','whisper','scuttle'
// stinger names: 'reveal','jump','screamer','drone','sting'
//
// Signal chain: every voice/sfx routes into either this.master (dry) or
// this.reverb (wet). this.master and this.reverbGain both feed a master
// DynamicsCompressor acting as a brick-wall limiter so layered horror cues
// never clip even when a stinger fires over the ambient bed and heartbeat.

import * as THREE from 'three';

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
    this._ambientNodes = [];
    this._noise = null;
    this._pinkNoise = null;
    this._tmpV = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._heart = { gain: null, rate: 0, last: 0, intensity: 0 };
    this._breath = { gain: null, intensity: 0, phase: 0, filter: null, shudder: 0 };
    this.masterVolume = 0.85;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const ctx = this.ctx;

    // master limiter / brick wall before destination so layered sounds never
    // clip. A fast, hard-kneed compressor pinned just under 0 dBFS keeps the
    // mix loud yet safe when stingers stack on the ambient bed.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -2.0;
    this.limiter.knee.value = 0.0;
    this.limiter.ratio.value = 20.0;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.limiter.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = this.masterVolume;
    this.master.connect(this.limiter);

    // dank room reverb via synthesized impulse: long, dark, slightly metallic
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(3.6, 3.6);
    // tame the reverb's high end so the room feels damp and underground
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.5;
    const reverbDamp = ctx.createBiquadFilter();
    reverbDamp.type = 'lowpass';
    reverbDamp.frequency.value = 3200;
    reverbDamp.Q.value = 0.5;
    this.reverb.connect(reverbDamp);
    reverbDamp.connect(this.reverbGain);
    this.reverbGain.connect(this.master);   // route wet bus through master so volume control affects reverb

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.0;
    this.ambientGain.connect(this.master);

    this.bioGain = ctx.createGain();
    this.bioGain.gain.value = 0.9;
    this.bioGain.connect(this.master);

    this._noise = this._noiseBuffer(2.0);
    this._pinkNoise = this._pinkBuffer(3.0);
    this._initHeart();
    this._initBreath();
    this.ready = true;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  now() { return this.ctx ? this.ctx.currentTime : 0; }

  setMasterVolume(v) {
    this.masterVolume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.now(), 0.05);
  }

  // ------------------------------------------------------------------ buffers
  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Pink-ish noise (Paul Kellet filter): warmer, more organic than white.
  // Used for breath, wet bodies, and low scrapes so they feel fleshy.
  _pinkBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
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

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      // running low-pass state to darken the tail as it decays, plus a few
      // delayed early reflections to suggest a hard-walled dank room.
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const frac = i / len;
        const env = Math.pow(1 - frac, decay);
        let s = (Math.random() * 2 - 1) * env;
        // progressively heavier damping toward the tail
        const coef = 0.18 + frac * 0.55;
        lp += coef * (s - lp);
        d[i] = lp * 1.6;
      }
      // sparse early reflections for a sense of stone walls
      const refl = [0.011, 0.023, 0.037, 0.059];
      for (const r of refl) {
        const idx = Math.floor(r * ctx.sampleRate);
        if (idx < len) d[idx] += (ch ? -1 : 1) * 0.35 * Math.pow(1 - idx / len, decay);
      }
    }
    return buf;
  }

  _noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noise;
    s.loop = true;
    return s;
  }

  // pink-noise source for organic, fleshy textures
  _pinkSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this._pinkNoise;
    s.loop = true;
    s.playbackRate.value = 0.9 + Math.random() * 0.2;
    return s;
  }

  // ------------------------------------------------------------------ listener
  update(dt, camera) {
    if (!this.ready) return;
    const L = this.ctx.listener;
    camera.getWorldPosition(this._tmpV);
    camera.getWorldDirection(this._fwd);
    this._up.set(0, 1, 0);
    const t = this.now();
    if (L.positionX) {
      L.positionX.setTargetAtTime(this._tmpV.x, t, 0.02);
      L.positionY.setTargetAtTime(this._tmpV.y, t, 0.02);
      L.positionZ.setTargetAtTime(this._tmpV.z, t, 0.02);
      L.forwardX.setTargetAtTime(this._fwd.x, t, 0.02);
      L.forwardY.setTargetAtTime(this._fwd.y, t, 0.02);
      L.forwardZ.setTargetAtTime(this._fwd.z, t, 0.02);
      L.upX.setTargetAtTime(this._up.x, t, 0.02);
      L.upY.setTargetAtTime(this._up.y, t, 0.02);
      L.upZ.setTargetAtTime(this._up.z, t, 0.02);
    } else if (L.setPosition) {
      L.setPosition(this._tmpV.x, this._tmpV.y, this._tmpV.z);
      L.setOrientation(this._fwd.x, this._fwd.y, this._fwd.z, 0, 1, 0);
    }
    this._updateHeart(t);
    this._updateBreath(dt);
  }

  _panner() {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'exponential';
    p.refDistance = 1.4;
    p.maxDistance = 40;
    p.rolloffFactor = 1.6;
    p.coneInnerAngle = 360;
    return p;
  }

  // ------------------------------------------------------------------ ambient
  startAmbient() {
    if (!this.ready || this._ambientNodes.length) return;
    const ctx = this.ctx, t = this.now();
    const nodes = this._ambientNodes;

    // 1) Near-subsonic gut drone: two detuned low sines plus a third just above
    //    so it never sits perfectly still. A very slow LFO breathes its level.
    const droneSum = ctx.createGain(); droneSum.gain.value = 1.0;
    droneSum.connect(this.ambientGain);
    const droneLfo = ctx.createOscillator(); droneLfo.type = 'sine'; droneLfo.frequency.value = 0.045;
    const droneLfoG = ctx.createGain(); droneLfoG.gain.value = 0.12;
    droneLfo.connect(droneLfoG); droneLfoG.connect(droneSum.gain);
    droneLfo.start();
    nodes.push(droneLfo, droneLfoG, droneSum);
    let di = 0;
    for (const f of [27.5, 38, 41.3]) {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      o.detune.value = (Math.random() * 2 - 1) * 4;
      const g = ctx.createGain(); g.gain.value = di === 0 ? 0.7 : 0.42;
      o.connect(g); g.connect(droneSum);
      o.start();
      nodes.push(o, g);
      di++;
    }

    // 2) Distant room tone: low-passed wind that swells and ebbs.
    const n = this._noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200; lp.Q.value = 0.4;
    const ng = ctx.createGain(); ng.gain.value = 0.1;
    n.connect(lp); lp.connect(ng); ng.connect(this.ambientGain);
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.06;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.06;
    lfo.connect(lfoG); lfoG.connect(ng.gain);
    // a second, much slower drift on the filter so the room "moves" around you
    const wlfo = ctx.createOscillator(); wlfo.type = 'sine'; wlfo.frequency.value = 0.021;
    const wlfoG = ctx.createGain(); wlfoG.gain.value = 80;
    wlfo.connect(wlfoG); wlfoG.connect(lp.frequency);
    n.start(); lfo.start(); wlfo.start();
    nodes.push(n, lp, ng, lfo, lfoG, wlfo, wlfoG);

    // 3) Slowly evolving dissonant mid layer through a moving bandpass into the
    //    reverb. Two saws a tritone-ish apart, the filter sweeping forever so it
    //    never resolves and never repeats audibly.
    const midSum = ctx.createGain(); midSum.gain.value = 0.02;
    const midBp = ctx.createBiquadFilter(); midBp.type = 'bandpass'; midBp.frequency.value = 420; midBp.Q.value = 7;
    midSum.connect(midBp); midBp.connect(this.reverb);
    const sweep = ctx.createOscillator(); sweep.type = 'sine'; sweep.frequency.value = 0.037;
    const sweepG = ctx.createGain(); sweepG.gain.value = 320;
    sweep.connect(sweepG); sweepG.connect(midBp.frequency);
    sweep.start();
    nodes.push(midSum, midBp, sweep, sweepG);
    for (const f of [92.5, 130.4]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.detune.value = (Math.random() * 2 - 1) * 6;
      o.connect(midSum); o.start();
      nodes.push(o);
    }

    // smooth swell up, no clicks
    this.ambientGain.gain.cancelScheduledValues(t);
    this.ambientGain.gain.setValueAtTime(0.0001, t);
    this.ambientGain.gain.linearRampToValueAtTime(0.5, t + 4);
  }

  stopAmbient() {
    if (!this.ready) return;
    const t = this.now();
    this.ambientGain.gain.cancelScheduledValues(t);
    this.ambientGain.gain.linearRampToValueAtTime(0, t + 1.5);
    setTimeout(() => {
      for (const n of this._ambientNodes) { try { n.stop && n.stop(); n.disconnect && n.disconnect(); } catch (e) {} }
      this._ambientNodes.length = 0;
    }, 1700);
  }

  duckAmbient(target, time = 0.4) {
    if (!this.ready) return;
    const t = this.now();
    this.ambientGain.gain.cancelScheduledValues(t);
    // setTargetAtTime glides without clicks; clamp away from a hard zero so the
    // exponential approach stays smooth even when target is full silence.
    this.ambientGain.gain.setTargetAtTime(Math.max(0, target), t, time);
  }

  // ------------------------------------------------------------------ bio
  _initHeart() {
    const ctx = this.ctx;
    this._heart.gain = ctx.createGain();
    this._heart.gain.gain.value = 0.0;
    // gentle low-pass so the heart feels felt-through-the-chest, not clicky
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.Q.value = 0.7;
    this._heart.gain.connect(lp);
    lp.connect(this.bioGain);
    this._heart.bus = this._heart.gain;
    this._heart.gain.gain.value = 1.0;
  }

  setHeartbeat(intensity) { this._heart.intensity = Math.max(0, Math.min(1, intensity)); }

  _updateHeart(t) {
    const h = this._heart;
    if (h.intensity <= 0.02) return;
    // rate from ~50bpm calm to ~150bpm terrified
    const bpm = 50 + h.intensity * 100;
    const interval = 60 / bpm;
    if (t - h.last >= interval) {
      h.last = t;
      const amp = 0.34 * (0.4 + h.intensity * 0.6);
      // lub (lower, fuller) then dub (a touch higher, shorter)
      this._thump(t, amp, 58);
      this._thump(t + interval * 0.3, amp * 0.62, 50);
    }
  }

  // Visceral lub-dub: a pitch-dropping body tone plus a short noisy chest thump
  // sharing one envelope. Exponential ramps only, never to literal zero.
  _thump(at, amp, freq) {
    const ctx = this.ctx;
    const bus = this._heart.bus || this.bioGain;
    // body resonance: sine sweeping down into the sub
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(freq, at);
    o.frequency.exponentialRampToValueAtTime(24, at + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(amp, at + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    o.connect(g); g.connect(bus);
    o.start(at); o.stop(at + 0.26);

    // chest thump: a tiny burst of low noise for the muscular "knock"
    const n = this._noiseSource();
    const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 120; nf.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, at);
    ng.gain.exponentialRampToValueAtTime(amp * 0.5, at + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    n.connect(nf); nf.connect(ng); ng.connect(bus);
    n.start(at); n.stop(at + 0.08);
  }

  _initBreath() {
    const ctx = this.ctx;
    const n = this._pinkSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 1.3;
    // slight high shelf cut keeps it from hissing
    const g = ctx.createGain(); g.gain.value = 0.0;
    n.connect(bp); bp.connect(g); g.connect(this.bioGain);
    n.start();
    this._breath.gain = g;
    this._breath.filter = bp;
    this._breath.shudder = 0;
  }

  setBreathing(intensity) { this._breath.intensity = Math.max(0, Math.min(1, intensity)); }

  // Organic inhale/exhale through a moving bandpass. As intensity rises the
  // breath speeds up, deepens, and at the top it catches and shudders.
  _updateBreath(dt) {
    const b = this._breath;
    const t = this.now();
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

    const amp = (0.016 + b.intensity * 0.15) * env * catchMod;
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
    const panner = this._panner();
    panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z;
    const out = ctx.createGain(); out.gain.value = opts.volume != null ? opts.volume : 0.8;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    panner.connect(out); out.connect(this.master);
    panner.connect(wet); wet.connect(this.reverb);

    const nodes = [];
    if (name === 'shamblerGroan') {
      // wet, guttural: detuned saws through stacked formant bandpasses with a
      // slow pitch wobble so it sounds like a wet throat working.
      wet.gain.value = 0.5;
      const voice = ctx.createGain(); voice.gain.value = 0.5;
      const wob = ctx.createOscillator(); wob.type = 'sine'; wob.frequency.value = 0.35 + Math.random() * 0.3;
      const wobG = ctx.createGain(); wobG.gain.value = 7;
      wob.connect(wobG);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 62;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 64.5;
      wobG.connect(o1.detune); wobG.connect(o2.detune);
      o1.detune.value = -8; o2.detune.value = 11;
      // two formants give it a vowel-like "uurgh"
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 320; f1.Q.value = 6;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 740; f2.Q.value = 9;
      const flfo = ctx.createOscillator(); flfo.type = 'sine'; flfo.frequency.value = 0.5 + Math.random() * 0.4;
      const flfoG = ctx.createGain(); flfoG.gain.value = 110;
      flfo.connect(flfoG); flfoG.connect(f1.frequency);
      o1.connect(f1); o2.connect(f1); o1.connect(f2); o2.connect(f2);
      f1.connect(voice); f2.connect(voice); voice.connect(panner);
      o1.start(); o2.start(); wob.start(); flfo.start();
      nodes.push(o1, o2, f1, f2, flfo, flfoG, wob, wobG, voice);
    } else if (name === 'entityBreath') {
      // huge, slow, wet and oppressive: deep pink-noise breath plus a sub
      // undertone that swells with each exhale.
      wet.gain.value = 0.6;
      const n = this._pinkSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 180; bp.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.18;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.7;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      // moving filter so the breath shifts vowel as it swells
      const flfoG = ctx.createGain(); flfoG.gain.value = 120;
      lfo.connect(flfoG); flfoG.connect(bp.frequency);
      n.connect(bp); bp.connect(g); g.connect(panner);
      // sub undertone for sheer body
      const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 33;
      const subG = ctx.createGain(); subG.gain.value = 0.0001;
      const subLfoG = ctx.createGain(); subLfoG.gain.value = 0.22;
      lfo.connect(subLfoG); subLfoG.connect(subG.gain);
      sub.connect(subG); subG.connect(panner);
      n.start(); lfo.start(); sub.start();
      nodes.push(n, bp, g, lfo, lfoG, flfoG, sub, subG, subLfoG);
    } else if (name === 'entityDrag') {
      // heavy wet scrape: low filtered noise that grinds, with an irregular
      // rhythmic gate so it sounds like a mass being hauled across stone.
      wet.gain.value = 0.5;
      const n = this._pinkSource();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 3;
      const grind = ctx.createBiquadFilter(); grind.type = 'bandpass'; grind.frequency.value = 140; grind.Q.value = 8;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      // two LFOs at incommensurate rates make the scrape feel uneven, alive
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.9;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.55;
      const lfo2 = ctx.createOscillator(); lfo2.type = 'sine'; lfo2.frequency.value = 0.37;
      const lfo2G = ctx.createGain(); lfo2G.gain.value = 0.25;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      lfo2.connect(lfo2G); lfo2G.connect(g.gain);
      // grind filter wobbles to add the gritty "scrape" character
      const gflfoG = ctx.createGain(); gflfoG.gain.value = 90;
      lfo2.connect(gflfoG); gflfoG.connect(grind.frequency);
      n.connect(lp); lp.connect(grind); grind.connect(g); g.connect(panner);
      n.start(); lfo.start(); lfo2.start();
      nodes.push(n, lp, grind, g, lfo, lfoG, lfo2, lfo2G, gflfoG);
    } else if (name === 'whisper') {
      // unsettling sibilant bed: tightly band-passed noise that flutters and
      // drifts, suggesting half-heard words just behind you.
      wet.gain.value = 0.45;
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2000; bp.Q.value = 9;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      // syllable-like amplitude flutter
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 4.5 + Math.random();
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.45;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      // formant drift makes the sibilance feel like shifting consonants
      const flfo = ctx.createOscillator(); flfo.type = 'sine'; flfo.frequency.value = 0.6;
      const flfoG = ctx.createGain(); flfoG.gain.value = 700;
      flfo.connect(flfoG); flfoG.connect(bp.frequency);
      n.connect(hp); hp.connect(bp); bp.connect(g); g.connect(panner);
      n.start(); lfo.start(); flfo.start();
      nodes.push(n, hp, bp, g, lfo, lfoG, flfo, flfoG);
    } else if (name === 'scuttle') {
      // fast skittering: a stream of tiny band-passed noise ticks driven by a
      // fast LFO gate, like many small legs on a hard floor.
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 4;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      // sharp sawtooth-ish gating: square LFO clips noise into ticks
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 13 + Math.random() * 6;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.3;
      const lfoBias = ctx.createConstantSource(); lfoBias.offset.value = 0.3;
      lfo.connect(lfoG); lfoG.connect(g.gain); lfoBias.connect(g.gain);
      n.connect(bp); bp.connect(g); g.connect(panner);
      n.start(); lfo.start(); lfoBias.start();
      nodes.push(n, bp, g, lfo, lfoG, lfoBias);
    } else {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 80;
      o.connect(panner); o.start(); nodes.push(o);
    }

    return {
      node: panner,
      setPosition(nx, ny, nz) {
        const tt = ctx.currentTime;
        panner.positionX.setTargetAtTime(nx, tt, 0.03);
        panner.positionY.setTargetAtTime(ny, tt, 0.03);
        panner.positionZ.setTargetAtTime(nz, tt, 0.03);
      },
      setVolume(v) { out.gain.setTargetAtTime(Math.max(0, v), ctx.currentTime, 0.08); },
      stop() {
        const tt = ctx.currentTime;
        out.gain.setTargetAtTime(0, tt, 0.15);
        setTimeout(() => { for (const n of nodes) { try { n.stop && n.stop(); n.disconnect(); } catch (e) {} } try { panner.disconnect(); out.disconnect(); wet.disconnect(); } catch (e) {} }, 400);
      },
    };
  }

  playAt(name, x, y, z, opts = {}) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const panner = this._panner();
    panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z;
    const out = ctx.createGain(); out.gain.value = opts.volume != null ? opts.volume : 0.9;
    panner.connect(out); out.connect(this.master);
    const wet = ctx.createGain(); wet.gain.value = 0.3; panner.connect(wet); wet.connect(this.reverb);
    let dur = 1.5;

    if (name === 'screamerShriek') {
      // piercing rising shriek that breaks: tone climbs, gains a harsh harmonic,
      // then cracks into noise as it tears.
      wet.gain.value = 0.4;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const o2 = ctx.createOscillator(); o2.type = 'square';
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 800;
      const g = ctx.createGain();
      o.frequency.setValueAtTime(380, t);
      o.frequency.exponentialRampToValueAtTime(2600, t + 0.22);
      o.frequency.exponentialRampToValueAtTime(640, t + 0.95);
      // the "break": a sub-octave grind a beat after the peak
      o2.frequency.setValueAtTime(190, t);
      o2.frequency.exponentialRampToValueAtTime(1300, t + 0.22);
      o2.frequency.exponentialRampToValueAtTime(300, t + 0.95);
      o2.detune.value = 22;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1.0, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.55, t + 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      // breath-tear noise riding the top, swelling as it breaks
      const n = this._noiseSource();
      const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1600;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.25, t + 0.3);
      ng.gain.exponentialRampToValueAtTime(0.7, t + 0.6);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      n.connect(nf); nf.connect(ng); ng.connect(panner);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(panner);
      o.start(t); o.stop(t + 1.2); o2.start(t); o2.stop(t + 1.2); n.start(t); n.stop(t + 1.15);
      dur = 1.5;
    } else if (name === 'wetStep') {
      // a squelch: low filtered noise burst with a quick downward pitch on the
      // filter and a soft sucking tail.
      const n = this._pinkSource();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(220, t + 0.12);
      f.Q.value = 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.55, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      n.connect(f); f.connect(g); g.connect(panner);
      n.start(t); n.stop(t + 0.18);
      dur = 0.6;
    } else if (name === 'scuttle') {
      // a quick burst of skitter ticks, slightly randomized
      for (let k = 0; k < 6; k++) {
        const at = t + k * (0.045 + Math.random() * 0.02);
        const n = this._noiseSource(); const f = ctx.createBiquadFilter(); f.type = 'bandpass';
        f.frequency.value = 2200 + Math.random() * 900; f.Q.value = 5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.3, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
        n.connect(f); f.connect(g); g.connect(panner);
        n.start(at); n.stop(at + 0.06);
      }
      dur = 0.7;
    } else {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.setValueAtTime(200, t);
      g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g); g.connect(panner); o.start(t); o.stop(t + 0.32);
      dur = 0.6;
    }
    setTimeout(() => { try { panner.disconnect(); out.disconnect(); wet.disconnect(); } catch (e) {} }, (dur + 0.3) * 1000);
  }

  // ------------------------------------------------------------------ stingers / sfx (non positional)
  _env(node, at, peak, dur, attack = 0.005) {
    node.gain.setValueAtTime(0.0001, at);
    node.gain.exponentialRampToValueAtTime(peak, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  }

  stinger(name) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    if (name === 'jump' || name === 'screamer') {
      // brutal transient + downward sweep. A sharp noise crack opens it, then a
      // pitch-dropping saw guts the room. Loud but limiter-safe.
      const crack = this._noiseSource();
      const cf = ctx.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 1200;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.exponentialRampToValueAtTime(1.0, t + 0.001);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      crack.connect(cf); cf.connect(cg); cg.connect(this.master); cg.connect(this.reverb);
      crack.start(t); crack.stop(t + 0.14);

      // body sweep of the impact
      const n = this._noiseSource();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass';
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.25); f.Q.value = 1.2;
      const g = ctx.createGain(); this._env(g, t, 0.85, 1.3, 0.003);
      n.connect(f); f.connect(g); g.connect(this.master); g.connect(this.reverb);
      n.start(t); n.stop(t + 1.4);

      // the gut-drop: detuned saws sweeping down hard
      for (const det of [0, 9]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det;
        o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(45, t + 1.2);
        const og = ctx.createGain(); this._env(og, t, 0.42, 1.3, 0.005); o.connect(og); og.connect(this.master);
        o.start(t); o.stop(t + 1.4);
      }
    } else if (name === 'reveal' || name === 'sting') {
      // dissonant cluster swell through reverb: a stack of detuned saws building
      // slowly into a wall, dominantly wet so it blooms in the room.
      const cluster = [110, 116.5, 155.6, 220, 233, 311];
      for (let i = 0; i < cluster.length; i++) {
        const f0 = cluster[i];
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f0;
        o.detune.value = (Math.random() * 2 - 1) * 8;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.1, t + 0.6 + i * 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(500, t);
        lp.frequency.linearRampToValueAtTime(1400, t + 1.6);
        o.connect(lp); lp.connect(g);
        // mostly wet, a little dry presence
        const dry = ctx.createGain(); dry.gain.value = 0.35;
        g.connect(this.reverb); g.connect(dry); dry.connect(this.master);
        o.start(t); o.stop(t + 2.5);
      }
    } else { // 'drone' low gut-drop
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(75, t); o.frequency.exponentialRampToValueAtTime(26, t + 1.6);
      const sub = ctx.createOscillator(); sub.type = 'triangle';
      sub.frequency.setValueAtTime(50, t); sub.frequency.exponentialRampToValueAtTime(20, t + 1.6);
      const g = ctx.createGain(); this._env(g, t, 0.8, 1.9, 0.02);
      const sg = ctx.createGain(); this._env(sg, t, 0.4, 1.9, 0.02);
      o.connect(g); g.connect(this.master);
      sub.connect(sg); sg.connect(this.master); sg.connect(this.reverb);
      o.start(t); o.stop(t + 2.1); sub.start(t); sub.stop(t + 2.1);
    }
  }

  heartSpike() {
    if (!this.ready) return;
    const t = this.now();
    this._thump(t, 0.6, 70); this._thump(t + 0.18, 0.4, 55);
  }

  gunshot() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    // sharp crack
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 1.0, 0.22, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master);
    // a wet tail bus into reverb so the report echoes through the room
    const tail = ctx.createGain(); tail.gain.value = 0.5; g.connect(tail); tail.connect(this.reverb);
    n.start(t); n.stop(t + 0.25);
    // weighty low thump
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    const og = ctx.createGain(); this._env(og, t, 0.75, 0.22, 0.001); o.connect(og); og.connect(this.master); og.connect(this.reverb);
    o.start(t); o.stop(t + 0.24);
  }

  shotgunBlast() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    // bigger, lower, longer than the pistol
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(320, t + 0.3);
    const g = ctx.createGain(); this._env(g, t, 1.0, 0.55, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master);
    const tail = ctx.createGain(); tail.gain.value = 0.7; g.connect(tail); tail.connect(this.reverb);
    n.start(t); n.stop(t + 0.6);
    // deep chest-punch boom
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(100, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.32);
    const og = ctx.createGain(); this._env(og, t, 0.85, 0.45, 0.001); o.connect(og); og.connect(this.master); og.connect(this.reverb);
    o.start(t); o.stop(t + 0.46);
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(60, t); sub.frequency.exponentialRampToValueAtTime(24, t + 0.3);
    const subG = ctx.createGain(); this._env(subG, t, 0.5, 0.4, 0.002); sub.connect(subG); subG.connect(this.master);
    sub.start(t); sub.stop(t + 0.42);
  }

  melee() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    // a fast whoosh: band-passed noise sweeping up then down through the air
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
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + 0.26);
  }

  meleeHit() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    // wet thud: low noise impact plus a short pitch-dropping body tone
    const n = this._pinkSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 2;
    const g = ctx.createGain(); this._env(g, t, 0.7, 0.2, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master);
    const tail = ctx.createGain(); tail.gain.value = 0.3; g.connect(tail); tail.connect(this.reverb);
    n.start(t); n.stop(t + 0.22);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    const og = ctx.createGain(); this._env(og, t, 0.45, 0.16, 0.002); o.connect(og); og.connect(this.master);
    o.start(t); o.stop(t + 0.18);
  }

  reload() {
    if (!this.ready) return;
    const t = this.now();
    this._click(t, 1400, 0.25); this._click(t + 0.14, 900, 0.3); this._click(t + 0.34, 1600, 0.22);
  }

  dryFire() { if (this.ready) this._click(this.now(), 2200, 0.25); }
  click() { if (this.ready) this._click(this.now(), 1800, 0.2); }

  // crisp mechanical click: a very short band-passed noise transient with a
  // tiny bit of high-passing so it reads as a hard metallic tick.
  _click(at, freq, amp) {
    const ctx = this.ctx;
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 6;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(amp, at + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    n.connect(f); f.connect(hp); hp.connect(g); g.connect(this.master);
    n.start(at); n.stop(at + 0.05);
  }

  pickup() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 520 + i * 180;
      const g = ctx.createGain(); this._env(g, t + i * 0.08, 0.18, 0.4, 0.01);
      o.connect(g); g.connect(this.master); g.connect(this.reverb);
      o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.45);
    }
  }

  note() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2000;
    const g = ctx.createGain(); this._env(g, t, 0.25, 0.3, 0.02);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + 0.32);
  }

  door(open = true) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    // creak
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(open ? 140 : 120, t);
    o.frequency.linearRampToValueAtTime(open ? 90 : 200, t + 0.8);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.85);
    o.connect(f); f.connect(g); g.connect(this.master); g.connect(this.reverb);
    o.start(t); o.stop(t + 0.9);
    // thunk
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(90, t + 0.85); o2.frequency.exponentialRampToValueAtTime(40, t + 1.0);
    const g2 = ctx.createGain(); this._env(g2, t + 0.85, 0.5, 0.2, 0.002); o2.connect(g2); g2.connect(this.master);
    o2.start(t + 0.85); o2.stop(t + 1.1);
  }

  // footstep varies by surface, with slight per-step randomization so repeated
  // steps never sound identical (pitch, level, and timbre all jitter a touch).
  footstep(surface = 'wood', intensity = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const jitter = 0.85 + Math.random() * 0.3;

    if (surface === 'water') {
      // splash: pink-noise squelch with a quick filter drop
      const n = this._pinkSource();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime((650 + Math.random() * 120), t);
      f.frequency.exponentialRampToValueAtTime(260, t + 0.1);
      f.Q.value = 3;
      const g = ctx.createGain(); this._env(g, t, 0.16 * intensity * jitter, 0.13, 0.003);
      n.connect(f); f.connect(g); g.connect(this.master);
      const wetTail = ctx.createGain(); wetTail.gain.value = 0.25; g.connect(wetTail); wetTail.connect(this.reverb);
      n.start(t); n.stop(t + 0.15);
      return;
    }

    // wood / concrete: a filtered noise tap, plus a low body knock that gives
    // weight. Concrete is brighter and harder; wood is warmer with a hollow.
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    const base = surface === 'concrete' ? 950 : 540;
    f.frequency.value = base * jitter;
    f.Q.value = surface === 'concrete' ? 0.8 : 1.2;
    const g = ctx.createGain(); this._env(g, t, 0.17 * intensity * jitter, surface === 'concrete' ? 0.07 : 0.1, 0.002);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + 0.12);

    // low knock for body (wood gets a hollower, lower thump)
    const o = ctx.createOscillator(); o.type = 'sine';
    const knock = (surface === 'concrete' ? 120 : 85) * jitter;
    o.frequency.setValueAtTime(knock, t);
    o.frequency.exponentialRampToValueAtTime(knock * 0.55, t + 0.06);
    const og = ctx.createGain(); this._env(og, t, 0.12 * intensity, 0.08, 0.002);
    o.connect(og); og.connect(this.master);
    o.start(t); o.stop(t + 0.1);
  }

  // ------------------------------------------------------------------ phone SFX
  phoneRaise() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 0.12, 0.16, 0.005);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.18);
    this._click(t, 1600, 0.15);
  }

  phoneLower() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(820, t); o.frequency.exponentialRampToValueAtTime(360, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 0.1, 0.14, 0.005);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.16);
  }

  phonePing() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1100 + i * 350;
      const g = ctx.createGain(); this._env(g, t + i * 0.1, 0.06, 0.12, 0.004);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.1); o.stop(t + i * 0.1 + 0.14);
    }
  }

  // a sonar-like ward pulse that pushes Peal back
  wardPulse() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(220, t + 0.5);
    const g = ctx.createGain(); this._env(g, t, 0.5, 0.6, 0.004);
    o.connect(g); g.connect(this.master); g.connect(this.reverb);
    o.start(t); o.stop(t + 0.62);
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.7;
    const ng = ctx.createGain(); this._env(ng, t, 0.25, 0.4, 0.003);
    n.connect(nf); nf.connect(ng); ng.connect(this.master); n.start(t); n.stop(t + 0.42);
  }

  // Peal's bell chime (positional one-shot); pitch/volume scale with proximity
  pealChime(x, y, z, near = 0.3) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const panner = this._panner(); panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z;
    const out = ctx.createGain(); out.gain.value = 0.4 + near * 0.6; panner.connect(out); out.connect(this.master);
    const wet = ctx.createGain(); wet.gain.value = 0.5; panner.connect(wet); wet.connect(this.reverb);
    for (const [f, a] of [[988, 0.5], [1319, 0.32], [1976, 0.16]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * (0.98 + near * 0.04);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(g); g.connect(panner); o.start(t); o.stop(t + 1.5);
    }
    setTimeout(() => { try { panner.disconnect(); out.disconnect(); wet.disconnect(); } catch (e) {} }, 1700);
  }

  // Sickle's signature: a rising electrical whine / dial-up screech
  sickleScreech() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(2200, t + 1.1);
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.setValueAtTime(8, t); lfo.frequency.exponentialRampToValueAtTime(40, t + 1.1);
    const lfg = ctx.createGain(); lfg.gain.value = 400; lfo.connect(lfg); lfg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 4;
    const g = ctx.createGain(); this._env(g, t, 0.4, 1.3, 0.05);
    o.connect(f); f.connect(g); g.connect(this.master); g.connect(this.reverb);
    o.start(t); o.stop(t + 1.4); lfo.start(t); lfo.stop(t + 1.4);
    // a layer of harsh noise
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 2000;
    const ng = ctx.createGain(); this._env(ng, t, 0.18, 1.2, 0.05);
    n.connect(nf); nf.connect(ng); ng.connect(this.master); n.start(t); n.stop(t + 1.3);
  }

  phoneReboot() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(1200, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.4);
    const g = ctx.createGain(); this._env(g, t, 0.16, 0.45, 0.004);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.48);
  }

  phoneRebootDone() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 700 + i * 500;
      const g = ctx.createGain(); this._env(g, t + i * 0.09, 0.12, 0.14, 0.004);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.16);
    }
  }

  // Cumbert's signature: a warm, gentle chime (the only warm sound) so the
  // player learns to associate it with safety
  cumbertChime() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    for (const [i, f] of [[0, 392], [1, 523.25], [2, 659.25]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      const at = t + i * 0.13;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.12, at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
      o.connect(g); g.connect(this.master); g.connect(this.reverb);
      o.start(at); o.stop(at + 1.2);
    }
  }

  // Jeyan's ground-shaking footstep (positional, heavy)
  jeyanStep(x, z, intensity = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const panner = this._panner(); panner.positionX.value = x; panner.positionY.value = 0.2; panner.positionZ.value = z;
    panner.connect(this.master);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70 * (0.9 + Math.random() * 0.1), t); o.frequency.exponentialRampToValueAtTime(28, t + 0.18);
    const g = ctx.createGain(); this._env(g, t, 0.7 * intensity, 0.3, 0.004);
    o.connect(g); g.connect(panner); o.start(t); o.stop(t + 0.34);
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 200;
    const ng = ctx.createGain(); this._env(ng, t, 0.3 * intensity, 0.16, 0.003);
    n.connect(nf); nf.connect(ng); ng.connect(panner); n.start(t); n.stop(t + 0.18);
    setTimeout(() => { try { panner.disconnect(); } catch (e) {} }, 600);
  }

  // Jeyan's charge roar (positional, deep and guttural)
  jeyanRoar(x, z) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const panner = this._panner(); panner.positionX.value = x; panner.positionY.value = 1.6; panner.positionZ.value = z;
    panner.connect(this.master); const wet = ctx.createGain(); wet.gain.value = 0.4; panner.connect(wet); wet.connect(this.reverb);
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.setValueAtTime(700, t); bp.frequency.exponentialRampToValueAtTime(250, t + 0.9);
    for (const f of [60, 63, 90]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.4, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.5);
      const g = ctx.createGain(); this._env(g, t, 0.3, 1.0, 0.04);
      o.connect(bp); o.connect(g); g.connect(panner); o.start(t); o.stop(t + 1.05);
    }
    bp.connect(panner);
    setTimeout(() => { try { panner.disconnect(); wet.disconnect(); } catch (e) {} }, 1300);
  }

  // a piercing wahmirian shriek (positional): rises, cracks, breaks. Used when a
  // threat spots you and as distant dread punctuation through the nights.
  shriek(x, z, vol = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const panner = this._panner(); panner.positionX.value = x; panner.positionY.value = 1.5; panner.positionZ.value = z;
    const out = ctx.createGain(); out.gain.value = vol; panner.connect(out); out.connect(this.master);
    const wet = ctx.createGain(); wet.gain.value = 0.55; panner.connect(wet); wet.connect(this.reverb);
    // main scream: a rising sawtooth that cracks and breaks
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(360, t);
    o.frequency.exponentialRampToValueAtTime(2500, t + 0.32);
    o.frequency.exponentialRampToValueAtTime(1300, t + 0.66);
    o.frequency.exponentialRampToValueAtTime(2100, t + 0.92);
    o.frequency.exponentialRampToValueAtTime(480, t + 1.4);
    const lfo = ctx.createOscillator(); lfo.type = 'sine';
    lfo.frequency.setValueAtTime(16, t); lfo.frequency.linearRampToValueAtTime(58, t + 1.2);
    const lfg = ctx.createGain(); lfg.gain.value = 240; lfo.connect(lfg); lfg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.95, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
    o.connect(f); f.connect(g); g.connect(panner);
    o.start(t); o.stop(t + 1.5); lfo.start(t); lfo.stop(t + 1.5);
    // breathy rasp on top
    const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1900;
    const ng = ctx.createGain(); this._env(ng, t, 0.35, 1.3, 0.04);
    n.connect(nf); nf.connect(ng); ng.connect(panner); n.start(t); n.stop(t + 1.4);
    setTimeout(() => { try { panner.disconnect(); out.disconnect(); wet.disconnect(); } catch (e) {} }, 1700);
  }
}

export const audio = new AudioEngine();
export default audio;
