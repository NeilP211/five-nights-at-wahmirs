// sickle.js - SICKLE, the saboteur. Rarely seen; it lives "in the walls / in
// the signal." It does not attack the body - it attacks the PHONE: corrupting
// the radar (static, fake blips, hidden real contacts) and spoofing Cumbert's
// messages. Left uncleared, the lying map can get you killed (it hides Peal or
// Cumshas closing in). The player counters it by rebooting the phone.
// Audio signature: one dial-up screech as a burst starts, then crackles (the
// static bed under them follows the corruption and is played by phone.js).

import { Enemy } from './base.js';
import * as THREE from 'three';

export class Sickle extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'sickle', health: 9999, speed: 1.7, senseRange: 40,
      attackRange: 0, attackDamage: 0, attackInterval: 99,
      radius: 0.3, scale: 1.0,
    }, opts));
    this.interfereT = 9 + Math.random() * 7;   // delay before the first interference
    this.interfering = false;
    this.level = 0;          // the corruption this burst has built up
    this._crackleT = 0;
  }

  // a barely-there in-wall shimmer; you almost never see it directly
  buildMesh() {
    this.mat = new THREE.MeshBasicMaterial({ color: 0x74b0c0, transparent: true, opacity: 0, depthWrite: false });
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), this.mat);
    m.position.y = 1.4;
    this.group.add(m);
    this.parts = { core: m };
  }

  takeDamage() { /* cannot be shot */ }

  // start a burst now (dev.js calls this too)
  interfereNow() {
    this.interfering = true;
    this.level = 0; this._crackleT = 3;
    this.audio && this.audio.sickleScreech();
  }

  behave(dt, ctx) {
    const st = ctx.state;
    this.wander(this.speed, dt, ctx);
    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.parts.core.material.opacity = this.interfering ? 0.04 + Math.random() * 0.06 : 0;

    if (!this.interfering) {
      this.interfereT -= dt;
      if (this.interfereT <= 0) this.interfereNow();
      return;
    }

    // Only a reboot zeroes the corruption: that ends the burst and buys clean signal.
    if (this.level > 0 && !st.phoneSabotage) {
      this.interfering = false;
      this.interfereT = 14 + Math.random() * 12;
      return;
    }
    // ramp the corruption up and hold it there
    this.level = Math.min(0.95, Math.max(this.level, st.phoneSabotage || 0) + dt * 0.45);
    st.phoneSabotage = this.level;
    this._crackleT -= dt;
    if (this._crackleT <= 0) { this._crackleT = 2.6 + Math.random() * 2.5; this.audio && this.audio.sickleGlitch(); }
  }
}
