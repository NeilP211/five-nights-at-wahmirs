// jeyan.js - JEYAN, the melee brute. The household's protector before the
// gummies turned protection into mindless violence. A large, heavy silhouette:
// slow, but its telegraphed charge is devastating. It rears back (windup), then
// charges in a straight, committed line - freeze and it crushes you, sidestep and
// it overshoots and is briefly stunned. Ground-shaking footsteps are its
// audio signature; it batters through closed doors.

import { Enemy } from './base.js';
import * as THREE from 'three';

export class Jeyan extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'jeyan', health: 240, speed: 1.45, senseRange: 15,
      attackRange: 2.2, attackDamage: 62, attackInterval: 1.6,
      radius: 0.6, scale: 1.45, color: 0x2c241a, eyeColor: 0xd9701f, headY: 1.66,
    }, opts));
    this.mode = 'idle';
    this.windupT = 0; this.chargeT = 0; this.recoverT = 0; this.stepT = 0;
    this.chargeDir = new THREE.Vector3();
  }

  buildMesh() {
    super.buildMesh();
    // huge, broad, hunched
    this.parts.torso.scale.set(1.5, 1.3, 1.35); this.parts.torso.position.y = 1.1;
    this.parts.headPivot.scale.setScalar(1.05);
    this.parts.armL.scale.set(1.7, 1.6, 1.7); this.parts.armL.position.set(-0.52, 1.42, 0);
    this.parts.armR.scale.set(1.7, 1.6, 1.7); this.parts.armR.position.set(0.52, 1.42, 0);
    this.parts.legL.scale.set(1.6, 1.1, 1.6); this.parts.legR.scale.set(1.6, 1.1, 1.6);
    this.mat.color.setHex(0x2c241a);
  }

  _step(intensity) {
    if (this.stepT > 0) return;
    this.stepT = intensity > 1.1 ? 0.18 : 0.52;
    this.audio && this.audio.jeyanStep && this.audio.jeyanStep(this.pos.x, this.pos.z, intensity);
  }

  // smash a nearby closed, unlocked door open as it passes
  _smashDoors() {
    for (const d of this.world.doors) {
      if (d.locked || d.sealed || !d.closed) continue;
      const dx = (d.isH ? d.c : d.fixed) - this.pos.x, dz = (d.isH ? d.fixed : d.c) - this.pos.z;
      if (dx * dx + dz * dz < 3.5 * 3.5) { this.world.openDoor(d); this.audio && this.audio.door && this.audio.door(true); }
    }
  }

  behave(dt, ctx) {
    const st = ctx.state;
    const dist = this.distToPlayerXZ(ctx);
    const sees = this.canSeePlayer(ctx);
    if (this.stepT > 0) this.stepT -= dt;
    if (this.attackCd > 0) this.attackCd -= dt;

    if (this.mode === 'windup') {
      this.windupT -= dt;
      this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 6);
      this.parts.armL.rotation.x = -1.3; this.parts.armR.rotation.x = -1.3;
      this.walkAnim(dt, 0.15, 0.5);
      if (this.windupT <= 0) {
        this.chargeDir.set(ctx.playerPos.x - this.pos.x, 0, ctx.playerPos.z - this.pos.z).normalize();
        this.mode = 'charge'; this.chargeT = 0.95;
      }
      return;
    }

    if (this.mode === 'charge') {
      this.chargeT -= dt;
      const spd = 7.6;
      const nx = this.pos.x + this.chargeDir.x * spd * dt, nz = this.pos.z + this.chargeDir.z * spd * dt;
      const res = this.world.collide(nx, nz, this.radius, { forEnemy: true });
      const moved = Math.hypot(res.x - this.pos.x, res.z - this.pos.z);
      this.pos.x = res.x; this.pos.z = res.z;
      this.faceToward(this.pos.x + this.chargeDir.x, this.pos.z + this.chargeDir.z, dt, 2);
      this.walkAnim(dt, 2.4, -0.25);
      this._step(1.4); this._smashDoors();
      if (dist < this.attackRange && this.attackCd <= 0 && !st.reading) {
        this.attackCd = this.attackInterval;
        ctx.player.takeDamage(this.attackDamage, this.pos);
        this.mode = 'recover'; this.recoverT = 1.9;
        this.audio && this.audio.meleeHit && this.audio.meleeHit();
        return;
      }
      // ran into a wall, or charge expired: heavy recovery (stunned if it crashed)
      if (moved < spd * dt * 0.35) { this.mode = 'recover'; this.recoverT = 2.6; this.audio && this.audio.jeyanStep && this.audio.jeyanStep(this.pos.x, this.pos.z, 1.6); }
      else if (this.chargeT <= 0) { this.mode = 'recover'; this.recoverT = 1.4; }
      return;
    }

    if (this.mode === 'recover') {
      this.recoverT -= dt;
      this.parts.armL.rotation.x = 0.2; this.parts.armR.rotation.x = 0.2;
      this.walkAnim(dt, 0.1, 0.3);
      if (this.recoverT <= 0) this.mode = 'idle';
      return;
    }

    // idle / approach
    if (sees || dist < 6) {
      if (!this.voice) this.voice = this.audio.loopAt && this.audio.loopAt('shamblerGroan', this.pos.x, 1.7, this.pos.z, { volume: 0.55 });
      if (sees && dist > this.attackRange + 2.5 && dist < 13) {
        this.mode = 'windup'; this.windupT = 0.95;
        this.audio && this.audio.jeyanRoar && this.audio.jeyanRoar(this.pos.x, this.pos.z);
      } else {
        this.navMoveToPlayer(this.speed, dt, ctx);
        this.walkAnim(dt, 1.0, 0.4);
        this._step(1.0); this._smashDoors();
        if (dist <= this.attackRange) this.tryAttack(dt, ctx);
      }
    } else {
      this.wander(this.speed * 0.7, dt, ctx);
      this.walkAnim(dt, 0.7, 0.4);
      this._step(0.7);
      if (this.voice) { this.voice.stop(); this.voice = null; }
    }
    if (this.voice) this.voice.setPosition(this.pos.x, 1.7, this.pos.z);
  }
}
