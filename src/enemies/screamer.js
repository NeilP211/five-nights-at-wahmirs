// screamer.js - mostly still and twitching until it detects you, then it
// shrieks and sprints. Low health, punishes hesitation. Used for jump-scare
// beats (one bursting from a wardrobe).

import { Enemy } from './base.js';
import { Hunter } from '../core/perception.js';

const BURST_RANGE = 2.8;     // it leaves its wardrobe when the player is this near the doors
const DOOR_SWING = 0.15;     // seconds in which it throws them open
const DOOR_OPEN = { door_left: -1.9, door_right: 1.9 };   // radians

export class Screamer extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'screamer', health: 16, speed: 5.3, senseRange: 10,
      attackRange: 1.5, attackDamage: 24, attackInterval: 0.85,
      radius: 0.34, scale: 0.96, color: 0x3c352c, eyeColor: 0xe2dcc0,
    }, opts));
    this.mode = 'dormant';
    this.brain = new Hunter({ range: 8, searchPatience: 3 });
    this.startled = 0;
    this.doorstep = null;        // where it lands when it bursts out of its wardrobe
    this.wardrobe = null;
    this.doorT = 0;              // seconds its doors still have to swing
  }

  // worn only until its model is loaded
  buildStandIn() {
    super.buildStandIn();
    // gaunt: thin the torso, lengthen the reaching arms, wide staring eyes and
    // a gaping shriek of a mouth
    this.parts.torso.scale.set(0.78, 1.08, 0.78);
    this.parts.armL.scale.set(0.85, 1.4, 0.85); this.parts.armR.scale.set(0.85, 1.4, 0.85);
    this.parts.eyeL.position.x = -0.09; this.parts.eyeR.position.x = 0.09;
    this.parts.eyeL.scale.setScalar(1.25); this.parts.eyeR.scale.setScalar(1.25);
    if (this.parts.grin) this.parts.grin.scale.set(1.15, 2.0, 1.1);
  }

  // wait inside a wardrobe, out of sight, until the player comes near its doors
  hideIn(wardrobe) {
    const { x, z } = wardrobe.position, a = wardrobe.rotation.y;
    this.doorstep = this.world.nav.nearestFree(x + Math.sin(a) * 0.8, z + Math.cos(a) * 0.8, this.radius);
    this.wardrobe = wardrobe;
    if (!wardrobe.userData.doors) {
      const doors = wardrobe.userData.doors = [];      // World.tidy() shuts them again
      wardrobe.traverse((node) => { if (DOOR_OPEN[node.name]) doors.push({ node, shut: node.rotation.y }); });
    }
    this.pos.set(x, 0, z);
    this.facing = this.group.rotation.y = a;
    this.group.visible = false;
  }

  _burstOut(ctx) {
    const p = ctx.playerPos, d = this.doorstep;
    if (ctx.state.hidden || this.distToPlayerXZ(ctx) >= BURST_RANGE || !this.world.los(d.x, d.z, p.x, p.z)) return;
    this.pos.set(d.x, 0, d.z);
    this.group.visible = true;
    this.doorstep = null;
    this.doorT = DOOR_SWING;
    this.audio && this.audio.playAt('doorSlam', d.x, 1.2, d.z);
    this.trigger(ctx);
  }

  update(dt, ctx) {
    super.update(dt, ctx);
    if (this.doorT <= 0) return;
    this.doorT = Math.max(0, this.doorT - dt);
    const k = 1 - (this.doorT / DOOR_SWING) ** 2;      // fast, then slower as they reach the stop
    for (const { node, shut } of this.wardrobe.userData.doors) node.rotation.y = shut + (DOOR_OPEN[node.name] - shut) * k;
  }

  onDeath() { this.audio && this.audio.playAt('screamerShriek', this.pos.x, 1.4, this.pos.z, { volume: 0.7 }); }

  // force the rush
  trigger(ctx) {
    if (this.mode !== 'dormant') return;
    this.mode = 'rush'; this.startled = 0.4;
    this.audio && this.audio.playAt('screamerShriek', this.pos.x, 1.5, this.pos.z, { volume: 1.0 });
    this.audio && this.audio.stinger('jump');
  }

  behave(dt, ctx) {
    const b = this.brain, p = ctx.playerPos;
    if (this.doorstep) { this._burstOut(ctx); return; }
    if (this.startled > 0) {
      this.startled -= dt;
      this.walkAnim(dt, 0.2, 0.0);
      this.faceToward(p.x, p.z, dt, 9);
      if (this.startled <= 0) b.sighted(p.x, p.z);     // it rushes whoever set it off
      return;
    }
    this.sense(dt, ctx);
    if (this.mode === 'dormant') {
      this.idleTwitch(dt);
      if (b.mode === 'hunt') this.trigger(ctx);
      else if (b.mode === 'investigate') this.faceToward(b.goal.x, b.goal.z, dt, 2);   // it only turns to a noise
      return;
    }
    // rush
    if (b.sees && this.inReach(ctx)) {
      this.faceToward(p.x, p.z, dt, 10);
      this.tryAttack(dt, ctx);
      this.walkAnim(dt, 0.6, -0.1);
    } else if (this.pursue(this.speed, dt, ctx)) this.walkAnim(dt, 1.8, -0.1);
    else this.mode = 'dormant';                        // it lost them: still again
  }
}
