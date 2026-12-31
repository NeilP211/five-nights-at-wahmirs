// peal.js - PEAL, the phone-watch threat. The eye finds nothing of it until it is
// almost in reach, and only a glimmer then, flashlight or not; it lives "on the line". You can only track it on the phone radar
// (a distinct cyan blip advancing toward you) and ward it off with the phone's
// ward pulse before it reaches you. Its bell chime is the early warning, audible
// without the phone and louder as it nears.

import { Enemy } from './base.js';

export const WARD_RANGE = 6;   // meters the phone's ward reaches
const SEEN_AT = 6;             // meters: from here on there is nothing for the eye to see
const GLIMMER = 0.3;           // how much of its light shows in arm's reach
const PATIENCE = 8;            // seconds it listens at a hiding spot before it drifts off
const DRIFT_TO = 16;           // how far off it drifts
const GRACE = 2;               // seconds without a strike after the player comes out

export class Peal extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'peal', health: 9999, speed: 1.25, senseRange: 60,
      attackRange: 1.7, attackDamage: 34, attackInterval: 1.0,
      radius: 0.3, scale: 1.0,
    }, opts));
    this.warnDist = opts.warnDist != null ? opts.warnDist : 9;   // phone alert range
    this.wardRange = WARD_RANGE;
    this.chimeT = 0.6;
    this.hiddenT = 0;     // how long the player has been hidden
    this.graceT = 0;
  }

  takeDamage() { /* cannot be shot; only warded */ }

  pushBack(px, pz) {
    const ang = Math.random() * Math.PI * 2;
    const r = 16 + Math.random() * 5;
    this.pos.set(px + Math.cos(ang) * r, 0, pz + Math.sin(ang) * r);
    this.parts.core.material.opacity = 0;   // it may rest there a while before it moves again
    this.audio && this.audio.pealChime(this.pos.x, 1.4, this.pos.z, 0.1);
  }

  behave(dt, ctx) {
    const st = ctx.state, pp = ctx.playerPos;
    const dx = pp.x - this.pos.x, dz = pp.z - this.pos.z;
    const d = Math.hypot(dx, dz) || 0.001;

    if (st.hidden) { this.hiddenT += dt; this.graceT = GRACE; }
    else { this.hiddenT = 0; this.graceT -= dt; }

    // it advances steadily through the house (it is a signal, not a body), and
    // drifts off again when someone stays hidden and silent for long enough
    const lost = this.hiddenT > PATIENCE;
    if (lost ? d < DRIFT_TO : d > this.attackRange) {
      const step = this.speed * dt * (lost ? -1 : 1);
      this.pos.x += (dx / d) * step;
      this.pos.z += (dz / d) * step;
    }
    // a faint glimpse close by, and nothing at all further off (body.js shows five times this)
    const near = Math.max(0, Math.min(1, (SEEN_AT - d) / (SEEN_AT - this.attackRange)));
    this.parts.core.material.opacity = GLIMMER / 5 * near ** 3;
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
    if (d < this.attackRange && !st.hidden && !st.reading && this.graceT <= 0) {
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
