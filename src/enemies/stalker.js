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
      attackRange: 2.2, attackDamage: 26, attackInterval: 2.5,   // it strikes from 2.2 m when unwatched (see update), so its reach must cover that
      radius: 0.36, scale: 1.5, color: 0x14181a,
      eyeColor: 0xd2dad6, eyeGlow: 2.2, hair: true, hairLen: 0.88,
    }, opts));
    this.mode = 'lurk';
    this.opacity = 0;
    this.targetOpacity = 0.0;
    this.lurkDist = 11;
    this.seenCooldown = 0;
    this.reappearT = 0;
    this.appearances = 0;
  }

  // worn only until its model is loaded
  buildStandIn() {
    super.buildStandIn();
    // slender-man proportions: long thin torso, very long limbs, small head,
    // long hair draping over the face. The whole thing fades in and out.
    this.parts.torso.scale.set(0.6, 1.4, 0.6); this.parts.torso.position.y = 1.28;
    this.parts.head.scale.set(0.82, 1.05, 0.82);
    this.parts.armL.scale.set(0.7, 1.55, 0.7); this.parts.armR.scale.set(0.7, 1.55, 0.7);
    this.parts.legL.scale.set(0.85, 1.35, 0.85); this.parts.legR.scale.set(0.85, 1.35, 0.85);
    this.mat.roughness = 1.0; this.mat.metalness = 0; this.mat.color.setHex(0x0c0f10);
    // everything fades together
    this.mat.transparent = true; this.mat.opacity = 0;
    for (const m of this.faceMats) { m.transparent = true; m.opacity = 0; }
    if (this.hairMat) { this.hairMat.transparent = true; this.hairMat.opacity = 0; }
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

  // reposition to an unseen edge point, generally closer to the player: free
  // floor that it could have walked to
  _reposition(ctx) {
    const px = ctx.playerPos.x, pz = ctx.playerPos.z, w = this.world;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = this.lurkDist * (0.6 + Math.random() * 0.6);
      const p = w.nav.nearestFree(px + Math.cos(ang) * r, pz + Math.sin(ang) * r, this.radius);
      if (!p || w.pathDistance(this.pos.x, this.pos.z, p.x, p.z, this.radius) === Infinity) continue;
      // prefer spots NOT currently visible but with a clear lane to appear from
      const score = (w.los(p.x, p.z, px, pz) ? 0 : 2) + Math.random();
      if (score > bestScore) { bestScore = score; best = p; }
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
    for (const m of this.faceMats) m.opacity = this.opacity;
    if (this.hairMat) this.hairMat.opacity = this.opacity;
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
