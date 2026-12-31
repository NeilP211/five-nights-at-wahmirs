// stalker.js - the tall one. Its rule: it only comes while nobody looks. Unwatched
// it closes in from behind, whispering louder the nearer it is, stands at the
// player's back for a moment, and strikes. Looked at, or caught in the light, it is
// gone, and stays away for a while. In the corner of the eye it stands still for a
// moment, and then comes from another side.

import { Enemy } from './base.js';
import * as MAT from '../materials.js';

const SEEN = 0.5;          // this near the middle of the picture (1 is its edge) it is looked at
const LIT_RANGE = 9;       // the beam drives it off from this near
const HEARD = 9;           // its whisper starts this near
const NEAR = 5;            // from here in it slows down, and the heart starts to beat
const NEAR_PACE = 0.5;     // to this much of its speed
const AT_BACK = 2.2;       // seconds within reach before it strikes,
const BREATH = 1.1;        // while it comes on to this near
const LOST = 14;           // farther off than this, with a wall between, for
const LOST_SECS = 8;       // this long, it gives up walking and turns up nearer
const AWAY = [16, 26];     // seconds it is gone once it was seen, or has struck
const CORNER = 2;          // seconds it stands in the corner of the eye,
const ROUND = 4;           // and then this many to come round
const LEAST = 5;           // meters: it never turns up nearer than this

export class Stalker extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'stalker', health: 9999, speed: 2.3, senseRange: 30,
      attackRange: 1.9, attackDamage: 34, attackInterval: 2.5,   // two blows are a lesson, the third kills
      radius: 0.36, scale: 1.5, color: 0x14181a,
      eyeColor: 0xd2dad6, eyeGlow: 2.2, hair: true, hairLen: 0.88,
    }, opts));
    this.mode = 'lurk';          // lurk | vanish
    this.opacity = 0;
    this.targetOpacity = 0.0;
    this.lurkDist = 11;          // about how far off it turns up
    this.awayT = 0;              // seconds before it comes again
    this.backT = 0;              // how long it has stood at the player's back
    this.lostT = 0;
    this.cornerT = 0;
    this.aggro = false;          // near enough for the heart to beat (index.js, threatNear)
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

  takeDamage() { this._vanish(); }   // shooting it only makes it vanish

  _vanish(secs = AWAY[0] + Math.random() * (AWAY[1] - AWAY[0])) {
    this.mode = 'vanish';
    this.targetOpacity = 0;
    this.awayT = secs;
    this.backT = this.lostT = this.cornerT = 0;
    this.aggro = false;
    if (this.voice) { this.voice.stop(); this.voice = null; }
  }

  // Turn up somewhere out of the player's sight, a little closer every time: free
  // floor that it could have walked to. False when there is no such place now.
  _reposition(ctx) {
    const px = ctx.playerPos.x, pz = ctx.playerPos.z, w = this.world;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = this.lurkDist * (0.6 + Math.random() * 0.6);
      const p = w.nav.nearestFree(px + Math.cos(ang) * r, pz + Math.sin(ang) * r, this.radius);
      if (!p || Math.hypot(p.x - px, p.z - pz) < LEAST) continue;
      const open = w.los(p.x, p.z, px, pz);
      if (open && this._inFront(ctx, p)) continue;
      if (w.pathDistance(this.pos.x, this.pos.z, p.x, p.z, this.radius) === Infinity) continue;
      const score = (open ? 0 : 1) + Math.random();
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) return false;
    this.pos.set(best.x, 0, best.z);
    this._path = null;
    this.lurkDist = Math.max(LEAST + 2, this.lurkDist - 0.8);
    return true;
  }

  // is that floor on the side the player looks to?
  _inFront(ctx, p) {
    const f = ctx.camera.getWorldDirection(this._np);
    return (p.x - ctx.playerPos.x) * f.x + (p.z - ctx.playerPos.z) * f.z > 0;
  }

  behave(dt, ctx) {
    // opacity easing
    this.opacity += (this.targetOpacity - this.opacity) * Math.min(1, dt * 4);
    this.mat.opacity = this.opacity;
    for (const m of this.faceMats) m.opacity = this.opacity;
    if (this.hairMat) this.hairMat.opacity = this.opacity;
    this.group.visible = this.opacity > 0.02;

    if (this.mode === 'vanish') {
      this.awayT -= dt;
      if (this.opacity < 0.03 && this.awayT <= 0) { if (this._reposition(ctx)) this.mode = 'lurk'; else this.awayT = 1; }
      this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 3);
      return;
    }

    const dist = this.distToPlayerXZ(ctx), shown = this.opacity > 0.05;
    if ((shown && this.isLookedAt(ctx, SEEN)) || (dist < LIT_RANGE && this.isInFlashlight(ctx))) { this._vanish(); return; }
    if (ctx.state.hidden) { this._vanish(6); return; }     // it finds nobody

    this.targetOpacity = 0.85;
    this.aggro = dist < NEAR;
    this._whisper(dist);
    this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 2);

    if (shown && this.isLookedAt(ctx, 1)) {
      this.walkAnim(dt, 0.1, 0);
      this.cornerT += dt;
      if (this.cornerT > CORNER) this._vanish(ROUND);
      return;
    }
    if (this.inReach(ctx)) {
      if (dist > BREATH) this.moveToward(ctx.playerPos.x, ctx.playerPos.z, this.speed * NEAR_PACE * 0.5, dt);
      this.walkAnim(dt, 0.1, 0);
      this.backT += dt;
      if (this.backT >= AT_BACK && this.tryAttack(dt, ctx)) this._vanish();
      return;
    }
    this.backT = 0;
    this.lostT = dist > LOST && !this.canSeePlayer(ctx) ? this.lostT + dt : 0;
    if (this.lostT > LOST_SECS) { this._vanish(1); return; }
    this.navMoveToPlayer(dist < NEAR ? this.speed * NEAR_PACE : this.speed, dt, ctx);
    this.walkAnim(dt, 0.5, 0);
  }

  // the tell: heard from HEARD meters, and plainly at the player's back
  _whisper(dist) {
    if (dist > HEARD) { if (this.voice) { this.voice.stop(); this.voice = null; } return; }
    if (!this.voice) this.voice = this.audio && this.audio.loopAt('whisper', this.pos.x, 1.6, this.pos.z, { volume: 0.3 });
    if (!this.voice) return;
    this.voice.setPosition(this.pos.x, 1.6, this.pos.z);
    this.voice.setVolume(0.3 + 0.9 * (1 - dist / HEARD));
  }
}
