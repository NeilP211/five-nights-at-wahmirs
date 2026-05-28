// stalker.js - tall, slender, hides. Avoids the flashlight, lurks at the edge
// of sightlines, vanishes when looked at directly and reappears closer. Rarely
// attacks head on. Pure psychological dread: the player should think they saw
// it more than they actually did.

import { Enemy } from './base.js';
import * as MAT from '../materials.js';

export class Stalker extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'stalker', health: 9999, speed: 2.3, senseRange: 30,
      attackRange: 1.5, attackDamage: 26, attackInterval: 2.5,
      radius: 0.36, scale: 1.5, color: 0x14181a, eyeColor: 0xccd4d0,
    }, opts));
    this.mode = 'lurk';
    this.opacity = 0;
    this.targetOpacity = 0.0;
    this.lurkDist = 11;
    this.seenCooldown = 0;
    this.reappearT = 0;
    this.appearances = 0;
  }

  buildMesh() {
    super.buildMesh();
    // tall and thin: stretch vertically, shrink width, tiny head, long limbs
    this.group.scale.set(1, 1, 1);
    this.parts.torso.scale.set(0.55, 1.5, 0.55);
    this.parts.torso.position.y = 1.5;
    this.parts.head.scale.set(0.8, 1.1, 0.8);
    this.parts.head.position.y = 2.25;
    this.parts.armL.scale.set(0.7, 1.7, 0.7); this.parts.armL.position.set(-0.28, 1.7, 0);
    this.parts.armR.scale.set(0.7, 1.7, 0.7); this.parts.armR.position.set(0.28, 1.7, 0);
    this.parts.legL.scale.set(0.8, 1.5, 0.8); this.parts.legR.scale.set(0.8, 1.5, 0.8);
    // matte dark, fades in/out
    this.mat.transparent = true;
    this.mat.opacity = 0;
    this.mat.roughness = 1.0; this.mat.metalness = 0;
    this.mat.color.setHex(0x0c0f10);
    // tall head: lift the eyes/mouth and make them fade with the body
    this.parts.eyeL.position.set(-0.06, 2.34, 0.13); this.parts.eyeR.position.set(0.06, 2.34, 0.13);
    this.parts.eyeL.scale.setScalar(0.85); this.parts.eyeR.scale.setScalar(0.85);
    this.eyeMat.transparent = true; this.eyeMat.opacity = 0; this.eyeMat.emissiveIntensity = 2.2;
    if (this.parts.mouth) { this.parts.mouth.position.set(0, 2.2, 0.13); this.parts.mouth.material.transparent = true; this.parts.mouth.material.opacity = 0; }
  }

  takeDamage() { /* shooting it only makes it vanish */ this._vanish(); }

  _vanish() {
    this.mode = 'vanish';
    this.targetOpacity = 0;
    this.seenCooldown = 1.2 + Math.random() * 1.5;
    if (this.audio && Math.random() < 0.5) {
      const w = this.audio.loopAt('whisper', this.pos.x, 1.6, this.pos.z, { volume: 0.4 });
      if (w) setTimeout(() => w.stop(), 1600);
    }
  }

  // reposition to an unseen edge point, generally closer to the player
  _reposition(ctx) {
    const px = ctx.playerPos.x, pz = ctx.playerPos.z;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = this.lurkDist * (0.6 + Math.random() * 0.6);
      const x = px + Math.cos(ang) * r, z = pz + Math.sin(ang) * r;
      const room = this.world.roomAt(x, z);
      if (!room) continue;
      this._tmp.set(x, 1.6, z); this._np.set(px, 1.6, pz);
      const blocked = this.world.lineBlocked(this._tmp, this._np);
      // prefer spots NOT currently visible but with a clear lane to appear from
      const score = (blocked ? 2 : 0) + Math.random();
      if (score > bestScore) { bestScore = score; best = { x, z }; }
    }
    if (best) {
      this.pos.set(best.x, 0, best.z);
      this.lurkDist = Math.max(5, this.lurkDist - 0.8); // creep closer each time
      this.appearances++;
    }
  }

  behave(dt, ctx) {
    // opacity easing
    this.opacity += (this.targetOpacity - this.opacity) * Math.min(1, dt * 4);
    this.mat.opacity = this.opacity;
    this.eyeMat.opacity = this.opacity;
    if (this.parts.mouth) this.parts.mouth.material.opacity = this.opacity;
    this.group.visible = this.opacity > 0.02;

    const lookedAt = this.opacity > 0.05 && this.isLookedAt(ctx, 0.5);
    const lit = this.isInFlashlight(ctx);
    const dist = this.distToPlayerXZ(ctx);

    if (this.seenCooldown > 0) this.seenCooldown -= dt;

    if (this.mode === 'vanish') {
      if (this.opacity < 0.03) {
        if (this.seenCooldown <= 0) { this._reposition(ctx); this.mode = 'lurk'; this.targetOpacity = 0.0; }
      }
      this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 3);
      return;
    }

    // looked at directly, or caught in the beam -> vanish (it was never quite there)
    if (lookedAt || (lit && dist < 9)) { this._vanish(); return; }

    // lurk: fade partially in at the edge of sight, drift slowly closer
    this.mode = 'lurk';
    this.targetOpacity = 0.85;
    this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 2);
    if (dist > this.lurkDist) {
      this.navMoveToPlayer(this.speed, dt, ctx);
      this.walkAnim(dt, 0.5, 0.0);
    } else {
      // very rare lunge if extremely close and unobserved
      if (dist < 2.2 && !lookedAt) { this.tryAttack(dt, ctx); this._vanish(); }
      else this.walkAnim(dt, 0.1, 0.0);
    }
  }
}
