// shambler.js - slow, groaning, telegraphed humanoid. The bread-and-butter
// threat. Killing them earns the player confidence (and unlocks the axe). Still
// dangerous in groups and in the dark.

import { Enemy } from './base.js';
import { Hunter } from '../core/perception.js';

export class Shambler extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'shambler', health: 42, speed: 1.5, senseRange: 14,
      attackRange: 1.6, attackDamage: 20, attackInterval: 1.3,
      radius: 0.42, scale: 1.0, color: 0x2a221c, eyeColor: 0xa6b038,
    }, opts));
    this.brain = new Hunter({ range: this.senseRange, searchPatience: 4.5 });
    this.aggro = false;
  }

  onDeath() {
    this.world && this.audio && this.audio.playAt('wetStep', this.pos.x, 1.0, this.pos.z, { volume: 0.5 });
  }

  behave(dt, ctx) {
    const b = this.brain;
    const event = this.sense(dt, ctx);
    if (event === 'spotted') this.audio && this.audio.shriek && this.audio.shriek(this.pos.x, this.pos.z, 0.7); // it spots you
    else if (event === 'gaveUp') this.audio && this.audio.lostYou(this.pos.x, this.pos.z, 'shambler');   // SOUND
    this.aggro = b.mode === 'hunt';

    // it groans from the moment it is on to the player until it gives up
    if (this.aggro && !this.voice) this.voice = this.audio.loopAt('shamblerGroan', this.pos.x, 1.3, this.pos.z, { volume: 0.8 });
    else if (b.mode === 'patrol' && this.voice) { this.voice.stop(); this.voice = null; }

    if (b.sees && this.inReach(ctx)) {
      this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 4);
      this.walkAnim(dt, 0.3, 0.35);
      this.tryAttack(dt, ctx);
    } else if (this.pursue(this.aggro ? this.speed : this.speed * 0.8, dt, ctx)) {
      this.walkAnim(dt, 1.0, 0.35);
    } else {
      this.wander(this.speed * 0.6, dt, ctx);
      this.walkAnim(dt, 0.6, 0.3);
    }

    if (this.voice) this.voice.setPosition(this.pos.x, 1.3, this.pos.z);
  }
}
