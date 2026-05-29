// sickle.js - SICKLE, the saboteur. Rarely seen; it lives "in the walls / in
// the signal." It does not attack the body - it attacks the PHONE: corrupting
// the radar (static, fake blips, hidden real contacts) and spoofing Cumbert's
// messages. Left uncleared, the lying map can get you killed (it hides Peal or
// Cumshas closing in). The player counters it by rebooting the phone.
// Audio signature: a rising electrical whine / dial-up screech.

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
    this._reT = 0;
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

  // director / dev can force an interference burst immediately
  interfereNow() {
    this.interfering = true;
    this.interfereT = 0;
    this.audio && this.audio.sickleScreech();
  }

  behave(dt, ctx) {
    const st = ctx.state;
    this.wander(this.speed, dt, ctx);
    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.parts.core.material.opacity = this.interfering ? 0.04 + Math.random() * 0.06 : 0;

    if (!this.interfering) {
      this.interfereT -= dt;
      if (this.interfereT <= 0) { this.interfering = true; this.audio && this.audio.sickleScreech(); }
      return;
    }

    // ramp the corruption up; the player must reboot the phone to clear it
    st.phoneSabotage = Math.min(0.95, (st.phoneSabotage || 0) + dt * 0.45);
    this._reT -= dt;
    if (this._reT <= 0) { this._reT = 2.6 + Math.random() * 2.5; this.audio && this.audio.sickleScreech(); }
    // a reboot drops sabotage to ~0, which ends this interference burst
    if (st.phoneSabotage < 0.1) { this.interfering = false; this.interfereT = 14 + Math.random() * 12; }
  }
}
