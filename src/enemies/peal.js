// peal.js - PEAL, the phone-watch threat. Near-invisible to the eye and the
// flashlight; it lives "on the line". You can only track it on the phone radar
// (a distinct cyan blip advancing toward you) and ward it off with the phone's
// ward pulse before it reaches you. Its bell chime is the early warning, audible
// without the phone and louder as it nears.

import { Enemy } from './base.js';
import * as THREE from 'three';

export class Peal extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'peal', health: 9999, speed: 1.25, senseRange: 60,
      attackRange: 1.7, attackDamage: 34, attackInterval: 1.0,
      radius: 0.3, scale: 1.0,
    }, opts));
    this.warnDist = opts.warnDist != null ? opts.warnDist : 9;   // phone alert range
    this.chimeT = 0.6;
  }

  // near-invisible shimmer instead of a humanoid body
  buildMesh() {
    this.mat = new THREE.MeshBasicMaterial({ color: 0xaad6ff, transparent: true, opacity: 0.04, depthWrite: false });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), this.mat);
    core.position.y = 1.45;
    this.group.add(core);
    this.parts = { core };
  }

  takeDamage() { /* cannot be shot; only warded */ }

  pushBack(px, pz) {
    const ang = Math.random() * Math.PI * 2;
    const r = 16 + Math.random() * 5;
    this.pos.set(px + Math.cos(ang) * r, 0, pz + Math.sin(ang) * r);
    this.audio && this.audio.pealChime(this.pos.x, 1.4, this.pos.z, 0.1);
  }

  behave(dt, ctx) {
    const st = ctx.state, pp = ctx.playerPos;
    const dx = pp.x - this.pos.x, dz = pp.z - this.pos.z;
    const d = Math.hypot(dx, dz) || 0.001;

    // it advances steadily through the house (it is a signal, not a body)
    if (d > this.attackRange) {
      this.pos.x += (dx / d) * this.speed * dt;
      this.pos.z += (dz / d) * this.speed * dt;
    }
    // a faint shimmer, only really visible point-blank
    this.parts.core.material.opacity = 0.03 + Math.max(0, 0.14 * (1 - d / 7));
    this.parts.core.position.set(0, 1.45 + Math.sin(ctx.time * 3) * 0.05, 0);
    this.group.position.set(this.pos.x, 0, this.pos.z);

    // bell chime: faster and louder as it nears (early warning, no phone needed)
    this.chimeT -= dt;
    if (this.chimeT <= 0) {
      this.chimeT = 0.45 + Math.min(2.4, d / 5.5);
      this.audio && this.audio.pealChime(this.pos.x, 1.45, this.pos.z, Math.max(0, 1 - d / this.warnDist));
    }

    // phone alert level
    const alert = Math.max(0, 1 - d / this.warnDist);
    if (ctx.phone) ctx.phone.pealAlert = Math.max(ctx.phone.pealAlert || 0, alert);

    // if it reaches you unwarded, it strikes, then is flung back
    if (d < this.attackRange && !st.hidden && !st.reading) {
      this.attackCd -= dt;
      if (this.attackCd <= 0) {
        this.attackCd = this.attackInterval;
        ctx.player.takeDamage(this.attackDamage, this.pos);
        this.audio && this.audio.stinger('jump');
        this.pushBack(pp.x, pp.z);
        if (ctx.phone) ctx.phone.pealAlert = 0;
      }
    }
  }
}
