// entity.js - THE ENTITY. One persistent creature that cannot be killed, only
// evaded. It roams the floor on its own pathing, drawn by noise and light.
// Bullets stagger it for a moment, nothing more. When it is near: heartbeat,
// heavy chromatic aberration, the music drops out. The player must hide or run.

import { Enemy } from './base.js';
import * as MAT from '../materials.js';

export class Entity extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'entity', health: 999999, speed: 2.95, senseRange: 26,
      attackRange: 1.9, attackDamage: 58, attackInterval: 1.05,
      radius: 0.5, scale: 1.7, color: 0x0a0c0d, eyeColor: 0xc41810,
    }, opts));
    this.hunting = false;
    this.lastKnown = new (this.pos.constructor)(0, 0, 0);
    this.searchT = 0;
    this.stagger = 0;
    this.breathVoice = null;
    this.dragVoice = null;
    this.near = 0;
  }

  buildMesh() {
    super.buildMesh();
    // massive, gaunt, wrong proportions; long reaching arms, low hung head
    this.parts.torso.scale.set(1.1, 1.4, 0.9); this.parts.torso.position.y = 1.3;
    this.parts.head.scale.set(0.9, 0.9, 1.2); this.parts.head.position.set(0, 1.55, 0.12);
    this.parts.armL.scale.set(1.2, 1.6, 1.2); this.parts.armL.position.set(-0.42, 1.45, 0);
    this.parts.armR.scale.set(1.2, 1.6, 1.2); this.parts.armR.position.set(0.42, 1.45, 0);
    this.parts.legL.scale.set(1.2, 1.25, 1.2); this.parts.legR.scale.set(1.2, 1.25, 1.2);
    this.mat.color.setHex(0x070809);
    this.mat.roughness = 1.0;
    // hollow burning eyes, low-set and wide on the wrong-shaped head
    this.parts.eyeL.position.set(-0.1, 1.6, 0.28); this.parts.eyeR.position.set(0.1, 1.6, 0.28);
    this.parts.eyeL.scale.setScalar(1.5); this.parts.eyeR.scale.setScalar(1.5);
    this.eyeMat.emissiveIntensity = 4.0;   // burning red, blooms into a glow
    if (this.parts.mouth) { this.parts.mouth.position.set(0, 1.42, 0.3); this.parts.mouth.scale.set(2.2, 2.0, 1.5); }
  }

  activate() {
    this.active = true;
    if (!this.breathVoice) this.breathVoice = this.audio.loopAt('entityBreath', this.pos.x, 1.6, this.pos.z, { volume: 0.9 });
    if (!this.dragVoice) this.dragVoice = this.audio.loopAt('entityDrag', this.pos.x, 0.2, this.pos.z, { volume: 0.7 });
  }

  takeDamage(amount, ctx) {
    // unkillable: bullets only stagger it briefly
    this.stagger = 0.8;
    this.hitFlash = 0.1;
    this.audio && this.audio.playAt('wetStep', this.pos.x, 1.4, this.pos.z, { volume: 0.6 });
  }

  onCatch(ctx) {
    // a contact is brutal; repeated contact kills
    ctx.player.takeDamage(this.attackDamage, this.pos);
    this.audio && this.audio.stinger('jump');
  }

  // stop the persistent loops (called on win/death and teardown)
  silence() {
    if (this.breathVoice) { try { this.breathVoice.stop(); } catch (e) {} this.breathVoice = null; }
    if (this.dragVoice) { try { this.dragVoice.stop(); } catch (e) {} this.dragVoice = null; }
  }

  remove() { this.silence(); super.remove(); }

  behave(dt, ctx) {
    const st = ctx.state;
    const dist = this.distToPlayerXZ(ctx);

    // proximity drives heartbeat / chromatic aberration / music drop
    this.near = Math.max(0, 1 - dist / 13);
    st.entityNear = Math.max(st.entityNear * 0.9, this.near);
    if (this.near > 0.25) this.audio && this.audio.duckAmbient(0.05, 0.5);

    // target acquisition: drawn by sight, noise, or light (unless hidden)
    const sees = this.canSeePlayer(ctx);
    const drawn = !st.hidden && (sees || st.noise > 0.4 || st.flashlightOn || dist < 5);
    if (drawn) { this.hunting = true; this.lastKnown.set(ctx.playerPos.x, 0, ctx.playerPos.z); this.searchT = 6; }

    if (this.stagger > 0) {
      this.stagger -= dt;
      this.walkAnim(dt, 0.1, 0.4);
    } else if (this.hunting) {
      if (dist > this.attackRange) {
        this.navMoveToPlayer(this.speed, dt, ctx);
        this.walkAnim(dt, 1.1, 0.45);
      } else if (!st.hidden) {
        this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 5);
        if (this.attackCd <= 0 && !st.reading) { this.attackCd = this.attackInterval; this.onCatch(ctx); }
        this.walkAnim(dt, 0.4, 0.45);
      }
      if (this.attackCd > 0) this.attackCd -= dt;
      // reached last known with player gone (hidden) -> search then wander off
      if (this.pos.distanceTo(this.lastKnown) < 1.5 && (!sees || st.hidden)) {
        this.searchT -= dt;
        if (this.searchT <= 0) this.hunting = false;
      }
    } else {
      // patrol toward the player's general area but lose the trail
      this.searchT -= dt;
      this.wander(this.speed * 0.7, dt, ctx);
      this.walkAnim(dt, 0.8, 0.45);
    }

    if (this.breathVoice) this.breathVoice.setPosition(this.pos.x, 1.6, this.pos.z);
    if (this.dragVoice) this.dragVoice.setPosition(this.pos.x, 0.2, this.pos.z);
  }
}
