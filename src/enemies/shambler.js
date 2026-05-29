// shambler.js - slow, groaning, telegraphed humanoid. The bread-and-butter
// threat. Killing them earns the player confidence (and unlocks the axe). Still
// dangerous in groups and in the dark.

import { Enemy } from './base.js';
import * as MAT from '../materials.js';

export class Shambler extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'shambler', health: 42, speed: 1.5, senseRange: 14,
      attackRange: 1.6, attackDamage: 20, attackInterval: 1.3,
      radius: 0.42, scale: 1.0, color: 0x2a221c, eyeColor: 0xa6b038,
    }, opts));
    this.aggro = false;
    this.memory = 0;
    this._lk = { x: 0, z: 0 };
  }

  onDeath() {
    this.world && this.audio && this.audio.playAt('wetStep', this.pos.x, 1.0, this.pos.z, { volume: 0.5 });
  }

  behave(dt, ctx) {
    const dist = this.distToPlayerXZ(ctx);
    const sees = this.canSeePlayer(ctx);
    const heard = ctx.state.noise > 0.5 && dist < 9;

    if (sees || heard) {
      if (!this.aggro) this.audio && this.audio.shriek && this.audio.shriek(this.pos.x, this.pos.z, 0.7); // it spots you
      this.aggro = true; this.memory = 4.5;
      this._lk.x = ctx.playerPos.x; this._lk.z = ctx.playerPos.z;
      if (!this.voice) this.voice = this.audio.loopAt('shamblerGroan', this.pos.x, 1.3, this.pos.z, { volume: 0.8 });
    } else if (this.memory > 0) {
      this.memory -= dt;
      if (this.memory <= 0) this.aggro = false;
    }

    if (this.aggro) {
      if (dist > this.attackRange) {
        this.navMoveToPlayer(this.speed, dt, ctx);
        this.walkAnim(dt, 1.0, 0.35);
      } else {
        this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 4);
        this.walkAnim(dt, 0.3, 0.35);
        this.tryAttack(dt, ctx);
      }
    } else {
      this.wander(this.speed * 0.6, dt, ctx);
      this.walkAnim(dt, 0.6, 0.3);
      if (this.voice) { this.voice.stop(); this.voice = null; }
    }

    if (this.voice) this.voice.setPosition(this.pos.x, 1.3, this.pos.z);
  }
}
