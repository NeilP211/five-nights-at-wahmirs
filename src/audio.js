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

import * as THREE from 'three';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.master = null;
    this.reverb = null;
    this.reverbGain = null;
    this.ambientGain = null;
    this.bioGain = null;
    this._ambientNodes = [];
    this._noise = null;
    this._tmpV = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._heart = { gain: null, rate: 0, last: 0, intensity: 0 };
    this._breath = { gain: null, intensity: 0, phase: 0 };
    this.masterVolume = 0.85;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.masterVolume;
    this.master.connect(ctx.destination);

    // dank room reverb via synthesized impulse
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 3.2);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.5;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.0;
    this.ambientGain.connect(this.master);

    this.bioGain = ctx.createGain();
    this.bioGain.gain.value = 0.9;
    this.bioGain.connect(this.master);

    this._noise = this._noiseBuffer(2.0);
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

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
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
    // sub drone (two detuned low oscillators)
    for (const f of [38, 41.3]) {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = 0.5;
      o.connect(g); g.connect(this.ambientGain);
      o.start();
      this._ambientNodes.push(o, g);
    }
    // breathing low-pass filtered noise wind
    const n = this._noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 0.4;
    const ng = ctx.createGain(); ng.gain.value = 0.12;
    n.connect(lp); lp.connect(ng); ng.connect(this.ambientGain);
    // slow LFO swelling the wind
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.06;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.07;
    lfo.connect(lfoG); lfoG.connect(ng.gain);
    n.start(); lfo.start();
    this._ambientNodes.push(n, lp, ng, lfo, lfoG);
    // a faint dissonant high shimmer through reverb
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 92.5;
    const o2f = ctx.createBiquadFilter(); o2f.type = 'bandpass'; o2f.frequency.value = 400; o2f.Q.value = 6;
    const o2g = ctx.createGain(); o2g.gain.value = 0.015;
    o2.connect(o2f); o2f.connect(o2g); o2g.connect(this.reverb);
    o2.start();
    this._ambientNodes.push(o2, o2f, o2g);

    this.ambientGain.gain.cancelScheduledValues(t);
    this.ambientGain.gain.setValueAtTime(0.0, t);
    this.ambientGain.gain.linearRampToValueAtTime(0.5, t + 4);
  }

  stopAmbient() {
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
    this.ambientGain.gain.setTargetAtTime(target, t, time);
  }

  // ------------------------------------------------------------------ bio
  _initHeart() {
    this._heart.gain = this.ctx.createGain();
    this._heart.gain.gain.value = 0.0;
    this._heart.gain.connect(this.bioGain);
  }

  setHeartbeat(intensity) { this._heart.intensity = Math.max(0, Math.min(1, intensity)); }

  _updateHeart(t) {
    const h = this._heart;
    if (h.intensity <= 0.02) return;
    // rate from ~50bpm calm to ~150bpm terrified
    const bpm = 52 + h.intensity * 100;
    const interval = 60 / bpm;
    if (t - h.last >= interval) {
      h.last = t;
      this._thump(t, 0.32 * h.intensity, 60);
      // second beat of the lub-dub
      this._thump(t + interval * 0.32, 0.2 * h.intensity, 52);
    }
  }

  _thump(at, amp, freq) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    const g = ctx.createGain();
    o.frequency.setValueAtTime(freq, at);
    o.frequency.exponentialRampToValueAtTime(28, at + 0.16);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(amp, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    o.connect(g); g.connect(this.bioGain);
    o.start(at); o.stop(at + 0.24);
  }

  _initBreath() {
    const ctx = this.ctx;
    const n = this._noiseSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 1.3;
    const g = ctx.createGain(); g.gain.value = 0.0;
    n.connect(bp); bp.connect(g); g.connect(this.bioGain);
    n.start();
    this._breath.gain = g;
    this._breath.filter = bp;
  }

  setBreathing(intensity) { this._breath.intensity = Math.max(0, Math.min(1, intensity)); }

  _updateBreath(dt) {
    const b = this._breath;
    const rate = 0.22 + b.intensity * 0.9;     // breaths per second-ish
    b.phase += dt * rate * Math.PI * 2;
    // shaped inhale/exhale envelope
    const env = Math.max(0, Math.sin(b.phase));
    const amp = (0.015 + b.intensity * 0.14) * env;
    b.gain.gain.setTargetAtTime(amp, this.now(), 0.04);
    b.filter.frequency.setTargetAtTime(420 + env * 700 + b.intensity * 300, this.now(), 0.05);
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
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 64;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 67;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 300; bp.Q.value = 4;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.5 + Math.random() * 0.4;
      const lfoG = ctx.createGain(); lfoG.gain.value = 90;
      lfo.connect(lfoG); lfoG.connect(bp.frequency);
      o1.connect(bp); o2.connect(bp); bp.connect(panner);
      o1.start(); o2.start(); lfo.start();
      nodes.push(o1, o2, bp, lfo, lfoG);
    } else if (name === 'entityBreath') {
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 240; bp.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.value = 0.0;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.33;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.6;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      n.connect(bp); bp.connect(g); g.connect(panner);
      n.start(); lfo.start();
      nodes.push(n, bp, g, lfo, lfoG);
    } else if (name === 'entityDrag') {
      const n = this._noiseSource();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.Q.value = 2;
      const g = ctx.createGain(); g.gain.value = 0.0;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 1.1;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      n.connect(lp); lp.connect(g); g.connect(panner);
      n.start(); lfo.start();
      nodes.push(n, lp, g, lfo, lfoG);
    } else if (name === 'whisper') {
      const n = this._noiseSource();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 7;
      const g = ctx.createGain(); g.gain.value = 0.0;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 5.5;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      n.connect(bp); bp.connect(g); g.connect(panner);
      n.start(); lfo.start();
      nodes.push(n, bp, g, lfo, lfoG);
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
      setVolume(v) { out.gain.setTargetAtTime(v, ctx.currentTime, 0.08); },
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

    if (name === 'screamerShriek') {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900;
      const g = ctx.createGain();
      o.frequency.setValueAtTime(420, t);
      o.frequency.exponentialRampToValueAtTime(2400, t + 0.18);
      o.frequency.exponentialRampToValueAtTime(700, t + 0.9);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1.0, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      const n = this._noiseSource(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1500;
      const ng = ctx.createGain(); ng.gain.value = 0.5;
      n.connect(nf); nf.connect(ng); ng.connect(panner);
      o.connect(f); f.connect(g); g.connect(panner);
      o.start(t); o.stop(t + 1.2); n.start(t); n.stop(t + 1.0);
    } else if (name === 'wetStep') {
      const n = this._noiseSource(); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      n.connect(f); f.connect(g); g.connect(panner);
      n.start(t); n.stop(t + 0.14);
    } else if (name === 'scuttle') {
      for (let k = 0; k < 5; k++) {
        const at = t + k * 0.06;
        const n = this._noiseSource(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.3, at + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
        n.connect(f); f.connect(g); g.connect(panner);
        n.start(at); n.stop(at + 0.06);
      }
    } else {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.setValueAtTime(200, t);
      g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g); g.connect(panner); o.start(t); o.stop(t + 0.32);
    }
    setTimeout(() => { try { panner.disconnect(); out.disconnect(); wet.disconnect(); } catch (e) {} }, 1500);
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
      const n = this._noiseSource();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.25); f.Q.value = 1.2;
      const g = ctx.createGain(); this._env(g, t, 0.9, 1.3, 0.003);
      n.connect(f); f.connect(g); g.connect(this.master); g.connect(this.reverb);
      n.start(t); n.stop(t + 1.4);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(60, t + 1.2);
      const og = ctx.createGain(); this._env(og, t, 0.5, 1.3, 0.005); o.connect(og); og.connect(this.master);
      o.start(t); o.stop(t + 1.4);
    } else if (name === 'reveal' || name === 'sting') {
      // dissonant cluster swell
      for (const f of [110, 116.5, 220, 233]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.12, t + 0.5);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
        o.connect(lp); lp.connect(g); g.connect(this.master); g.connect(this.reverb);
        o.start(t); o.stop(t + 2.3);
      }
    } else { // 'drone' low hit
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 1.5);
      const g = ctx.createGain(); this._env(g, t, 0.8, 1.8, 0.02); o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 2.0);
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
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(4500, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 1.0, 0.22, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master); g.connect(this.reverb);
    n.start(t); n.stop(t + 0.25);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const og = ctx.createGain(); this._env(og, t, 0.7, 0.2, 0.001); o.connect(og); og.connect(this.master);
    o.start(t); o.stop(t + 0.22);
  }

  shotgunBlast() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(380, t + 0.25);
    const g = ctx.createGain(); this._env(g, t, 1.0, 0.5, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master); g.connect(this.reverb);
    n.start(t); n.stop(t + 0.55);
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.3);
    const og = ctx.createGain(); this._env(og, t, 0.8, 0.4, 0.001); o.connect(og); og.connect(this.master);
    o.start(t); o.stop(t + 0.42);
  }

  melee() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(1200, t); f.frequency.exponentialRampToValueAtTime(300, t + 0.18); f.Q.value = 0.7;
    const g = ctx.createGain(); this._env(g, t, 0.5, 0.22, 0.004);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + 0.25);
  }

  meleeHit() {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    const g = ctx.createGain(); this._env(g, t, 0.7, 0.18, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + 0.2);
  }

  reload() {
    if (!this.ready) return;
    const t = this.now();
    this._click(t, 1400, 0.25); this._click(t + 0.14, 900, 0.3); this._click(t + 0.34, 1600, 0.22);
  }

  dryFire() { if (this.ready) this._click(this.now(), 2200, 0.25); }
  click() { if (this.ready) this._click(this.now(), 1800, 0.2); }

  _click(at, freq, amp) {
    const ctx = this.ctx;
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 3;
    const g = ctx.createGain(); this._env(g, at, amp, 0.05, 0.001);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(at); n.stop(at + 0.06);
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

  footstep(surface = 'wood', intensity = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = this.now();
    const n = this._noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = surface === 'concrete' ? 900 : surface === 'water' ? 600 : 520;
    const g = ctx.createGain(); this._env(g, t, 0.18 * intensity, 0.1, 0.002);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + 0.12);
  }
}

export const audio = new AudioEngine();
export default audio;
