// jeyan.js - JEYAN, the melee brute. The household's protector before the
// gummies turned protection into mindless violence. A large, heavy silhouette:
// slow, but its telegraphed charge is devastating. It rears back (windup), stomps
// (from here its line is fixed), then charges straight down that line - freeze and
// it crushes you, sidestep and it overshoots. A charge into a wall stuns it.
// Up close it swings an arm instead, drawn back with a grunt half a second before it lands.
// Ground-shaking footsteps are its audio signature; it batters through closed doors.

import { Enemy } from './base.js';
import { losClear, pointSegmentDistance } from '../core/geom.js';
import * as THREE from 'three';

const WINDUP = 0.95;        // seconds from rearing back to the charge (tonight's level sets its own: tune, from core/ai.js)
const LOCK_AT = 0.5;        // seconds into the windup when it stomps and its line is set
const SWING = 0.5;          // seconds from drawing back the arm to the blow
const CHARGE_SPEED = 7.6;
const CHARGE_REACH = 1.2;   // it hits a player this close to the line it runs
const OVERSHOOT = 3;        // it runs this far past where the player stood
const STUN = 3;             // seconds down after running into a wall
const STUN_DAMAGE = 3;      // damage multiplier while it is down
const SHAKE_RANGE = 12;     // a stomp closer than this shakes the camera

export class Jeyan extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'jeyan', health: 240, speed: 1.45, senseRange: 15,
      attackRange: 2.2, attackDamage: 62, attackInterval: 1.6,
      radius: 0.6, scale: 1.45, color: 0x2c241a, eyeColor: 0xd9701f, headY: 1.66,
    }, opts));
    this.mode = 'idle';           // idle | windup | charge | swing | stunned | recover
    this.animState = 'idle';      // what the body shows: idle | walk | windup | charge | swing | stunned | recover
    this.blow = null;             // 'charge' or 'swing': the last it began, for the death card
    this.windupT = 0; this.swingT = 0; this.chargeT = 0; this.recoverT = 0; this.stepT = 0;
    this.locked = false;
    this.aim = new THREE.Vector3();
    this.chargeDir = new THREE.Vector3();
    this.shakeT = 0; this.shakeAmt = 0;
  }

  // worn only until its model is loaded
  buildStandIn() {
    super.buildStandIn();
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
      const x = d.isH ? d.c : d.fixed, z = d.isH ? d.fixed : d.c;
      const dx = x - this.pos.x, dz = z - this.pos.z;
      if (dx * dx + dz * dz < 3.5 * 3.5) { this.world.openDoor(d); d.opened = false; this.audio && this.audio.playAt('jeyanCrash', x, 1.2, z); }
    }
  }

  takeDamage(amount, ctx) {
    super.takeDamage(this.mode === 'stunned' ? amount * STUN_DAMAGE : amount, ctx);
  }

  // the heavy stomp that sets its line
  _stomp(ctx) {
    this.audio && this.audio.jeyanStep && this.audio.jeyanStep(this.pos.x, this.pos.z, 2);
    this._shake(ctx, 0.09);
  }

  _shake(ctx, amount) {
    const near = 1 - this.distToPlayerXZ(ctx) / SHAKE_RANGE;
    if (near <= 0) return;
    this.shakeT = 0.4; this.shakeAmt = amount * (0.35 + 0.65 * near);
  }

  // The player writes the camera height afresh every frame, so an offset here
  // never adds up. Not while hidden: then nobody writes it.
  _updateShake(dt, ctx) {
    if (this.shakeT <= 0) return;
    this.shakeT -= dt;
    if (ctx.state.hidden) return;
    ctx.camera.position.y += Math.sin(this.shakeT * 70) * this.shakeAmt * Math.max(0, this.shakeT / 0.4);
  }

  // Poses for the modes that stand still. They set every joint the walk sets,
  // and walkAnim does not run in these modes, so nothing overwrites them.
  _pose(arms, torso, legL, legR, head) {
    const p = this.parts;
    p.armL.rotation.x = p.armR.rotation.x = arms;
    p.torso.rotation.x = torso;
    p.legL.rotation.x = legL; p.legR.rotation.x = legR;
    p.headPivot.rotation.z = head;
    this.pos.y = 0;
  }

  onDeath() { this.audio && this.audio.jeyanRoar(this.pos.x, this.pos.z); }

  behave(dt, ctx) {
    if (this.stepT > 0) this.stepT -= dt;
    if (this.attackCd > 0) this.attackCd -= dt;
    if (this.mode === 'windup') this._windup(dt, ctx);
    else if (this.mode === 'charge') this._charge(dt, ctx);
    else if (this.mode === 'swing') this._swing(dt, ctx);
    else if (this.mode === 'stunned' || this.mode === 'recover') this._recover(dt);
    else this._approach(dt, ctx);
    this._updateShake(dt, ctx);
    if (this.voice) this.voice.setPosition(this.pos.x, 1.7, this.pos.z);
  }

  _startSwing(ctx) {
    this.mode = this.blow = 'swing'; this.swingT = SWING;
    this.audio && this.audio.jeyanRoar && this.audio.jeyanRoar(this.pos.x, this.pos.z, { volume: 0.7, rate: 1.5 });
    this._swing(0, ctx);         // winds up this very frame
  }

  // it stands and turns with the player; whoever is out of its reach when the arm comes round is missed
  _swing(dt, ctx) {
    this.animState = 'swing';
    this.swingT -= dt;
    this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 4);
    const k = Math.min(1, 1.4 * (1 - this.swingT / SWING));
    this._pose(-2.6 * k, -0.25 * k, 0.1, -0.15, 0);
    if (this.swingT > 0) return;
    this.mode = 'idle'; this.attackCd = this.attackInterval;
    if (this.inReach(ctx)) ctx.player.takeDamage(this.attackDamage, this.pos);
  }

  // something stands on the line to the player: having run into it once, it walks round
  _blocked({ playerPos: p }) {
    const { x, z } = this.pos, d = this.distToPlayerXZ({ playerPos: p }), k = Math.max(0, d - this.attackRange) / (d || 1);
    return !this.world.nav.segmentClear(x, z, x + (p.x - x) * k, z + (p.z - z) * k, this.radius);
  }

  _startWindup(ctx) {
    this.windup = this.tune ? LOCK_AT + this.tune.windupSecs : WINDUP;
    this.mode = 'windup'; this.blow = 'charge'; this.windupT = this.windup; this.locked = false;
    this.aim.set(ctx.playerPos.x, 0, ctx.playerPos.z);
    this.audio && this.audio.jeyanRoar && this.audio.jeyanRoar(this.pos.x, this.pos.z);
  }

  _windup(dt, ctx) {
    this.animState = 'windup';
    this.windupT -= dt;
    const t = this.windup - this.windupT;
    if (!this.locked) {
      // it follows the player it can see until the stomp, and nothing after it
      if (this.canSeePlayer(ctx)) this.aim.set(ctx.playerPos.x, 0, ctx.playerPos.z);
      this.faceToward(this.aim.x, this.aim.z, dt, 9);
      if (t >= LOCK_AT) {
        this.locked = true;
        this.chargeDir.set(this.aim.x - this.pos.x, 0, this.aim.z - this.pos.z);
        const d = this.chargeDir.length() || 1;
        this.chargeDir.divideScalar(d);
        this.chargeT = (d + OVERSHOOT) / (this.tune?.chargeSpeed ?? CHARGE_SPEED);
        this._stomp(ctx);
      }
    }
    if (!this.locked) {
      // rearing back: arms thrown overhead, one leg coming up for the stomp
      const k = Math.min(1, t / 0.3);
      this._pose(-1.3 - 1.2 * k, -0.1 - 0.35 * k, 0.1, -0.9 * k, 0.12 * Math.sin(t * 40));
    } else {
      // foot down: hunched over the line it is about to run, shaking
      this._pose(-1.5, 0.55, -0.35, 0.35, 0.06 * Math.sin(t * 55));
      this.facing = this.group.rotation.y = Math.atan2(this.chargeDir.x, this.chargeDir.z);
    }
    if (this.windupT <= 0) this.mode = 'charge';
  }

  _charge(dt, ctx) {
    this.animState = 'charge';
    this.chargeT -= dt;
    const st = ctx.state, pp = ctx.playerPos, step = (this.tune?.chargeSpeed ?? CHARGE_SPEED) * dt;
    const x0 = this.pos.x, z0 = this.pos.z;
    const res = this.world.collide(x0 + this.chargeDir.x * step, z0 + this.chargeDir.z * step, this.radius, { forEnemy: true });
    this.pos.x = res.x; this.pos.z = res.z;
    this.walkAnim(dt, 2.4, -0.25);
    this._step(1.4); this._smashDoors();

    // it hits only what stands on the strip it ran this frame, with no wall between
    if (!st.hidden && !st.reading && pointSegmentDistance(pp.x, pp.z, x0, z0, res.x, res.z).d <= CHARGE_REACH
      && losClear(res.x, res.z, pp.x, pp.z, this.world.colliders)) {
      this.attackCd = this.attackInterval;
      ctx.player.takeDamage(this.attackDamage, this.pos);
      this.mode = 'recover'; this.recoverT = 1.9;
      this.audio && this.audio.meleeHit && this.audio.meleeHit();
      return;
    }
    // progress along its line tells a wall from a wall it only grazed
    const along = (res.x - x0) * this.chargeDir.x + (res.z - z0) * this.chargeDir.z;
    if (along < step * 0.35) {
      this.mode = 'stunned'; this.recoverT = STUN;
      this._crashed = true;
      this.audio && this.audio.playAt('jeyanCrash', this.pos.x, 1.2, this.pos.z);
      this._shake(ctx, 0.06);
    } else if (this.chargeT <= 0) { this.mode = 'recover'; this.recoverT = 1.4; }
  }

  _recover(dt) {
    this.animState = this.mode;
    this.recoverT -= dt;
    const t = this.recoverT;
    if (this.mode === 'stunned') this._pose(0.15 + 0.1 * Math.sin(t * 3), 0.85, 0.25, -0.35, 0.45 * Math.sin(t * 4));   // doubled over, head lolling
    else this._pose(0.2, 0.35 + 0.08 * Math.sin(t * 7), 0.15, -0.15, 0.1);   // heaving for breath
    if (this.recoverT <= (this.blow === 'swing' ? SWING : 0)) this.mode = 'idle';   // the rest after a swing includes winding up again
  }

  // did it really move from (x, z) this frame? names the walk or the idle pose
  _walked(x, z, dt) {
    const moving = Math.hypot(this.pos.x - x, this.pos.z - z) > 0.2 * dt;
    this.animState = moving ? 'walk' : 'idle';
    return moving;
  }

  _approach(dt, ctx) {
    const dist = this.distToPlayerXZ(ctx);
    const sees = this.canSeePlayer(ctx);
    if (sees || (dist < 6 && !ctx.state.hidden)) {
      if (!this.voice) this.voice = this.audio.loopAt && this.audio.loopAt('jeyanGrowl', this.pos.x, 1.7, this.pos.z);
      if (sees && dist > this.attackRange + 2.5 && dist < 13 && !(this._crashed && this._blocked(ctx))) {
        this._crashed = false;
        this._startWindup(ctx);
        this._windup(0, ctx);      // rears back this very frame
      } else {
        const x = this.pos.x, z = this.pos.z;
        this.navMoveToPlayer(this.speed, dt, ctx);
        const moving = this._walked(x, z, dt);
        this.walkAnim(dt, moving ? 1.0 : 0.15, 0.4);
        if (moving) this._step(1.0);
        this._smashDoors();
        if (this.attackCd <= SWING && this.inReach(ctx)) this._startSwing(ctx);
      }
    } else {
      const x = this.pos.x, z = this.pos.z;
      this.wander(this.speed * 0.7, dt, ctx);
      const moving = this._walked(x, z, dt);
      this.walkAnim(dt, moving ? 0.7 : 0.15, 0.4);
      if (moving) this._step(0.7);
      if (this.voice) { this.voice.stop(); this.voice = null; }
    }
  }
}
