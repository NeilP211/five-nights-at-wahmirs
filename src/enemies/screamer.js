// screamer.js - mostly still and twitching until it detects you, then it
// shrieks and sprints. Low health, punishes hesitation. Used for jump-scare
// beats (one bursting from a wardrobe).

import { Enemy } from './base.js';
import * as MAT from '../materials.js';

export class Screamer extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'screamer', health: 16, speed: 5.3, senseRange: 10,
      attackRange: 1.5, attackDamage: 24, attackInterval: 0.85,
      radius: 0.34, scale: 0.96, color: 0x3c352c, eyeColor: 0xe2dcc0,
    }, opts));
    this.mode = 'dormant';
    this.detectRange = opts.detectRange != null ? opts.detectRange : 8;
    this.startled = 0;
  }

  buildMesh() {
    super.buildMesh();
    // gaunt: thin the torso, lengthen the reaching arms, wide staring eyes and
    // a gaping shriek of a mouth
    this.parts.torso.scale.set(0.78, 1.08, 0.78);
    this.parts.armL.scale.set(0.85, 1.4, 0.85); this.parts.armR.scale.set(0.85, 1.4, 0.85);
    this.parts.eyeL.position.x = -0.09; this.parts.eyeR.position.x = 0.09;
    this.parts.eyeL.scale.setScalar(1.25); this.parts.eyeR.scale.setScalar(1.25);
    if (this.parts.grin) this.parts.grin.scale.set(1.15, 2.0, 1.1);
  }

  // force the rush (used by the director for the wardrobe burst)
  trigger(ctx) {
    if (this.mode !== 'dormant') return;
    this.mode = 'rush'; this.startled = 0.4;
    this.audio && this.audio.playAt('screamerShriek', this.pos.x, 1.5, this.pos.z, { volume: 1.0 });
    this.audio && this.audio.stinger('jump');
  }

  behave(dt, ctx) {
    const dist = this.distToPlayerXZ(ctx);
    if (this.mode === 'dormant') {
      this.idleTwitch(dt);
      const sees = this.canSeePlayer(ctx);
      if ((sees && dist < this.detectRange) || dist < 2.4) this.trigger(ctx);
      return;
    }
    // rush
    if (this.startled > 0) { this.startled -= dt; this.walkAnim(dt, 0.2, 0.0); this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 9); return; }
    if (dist > this.attackRange) {
      this.navMoveToPlayer(this.speed, dt, ctx);
      this.walkAnim(dt, 1.8, -0.1);
    } else {
      this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 10);
      this.tryAttack(dt, ctx);
      this.walkAnim(dt, 0.6, -0.1);
    }
  }
}
