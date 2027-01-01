// entity.js - THE ENTITY. One persistent creature that cannot be killed, only
// evaded. It roams the floor on its own pathing and hunts what it sees and hears
// (core/perception.js). Bullets stagger it for a moment, a shotgun blast up close
// drives it off for a while. When it is near: heartbeat, heavy chromatic
// aberration, the music drops out. The player must hide or run.

import { Enemy, warn } from './base.js';
import { Hunter } from '../core/perception.js';
import { levelAt, paramsFor } from '../core/ai.js';

const STAGGER = 0.8;         // seconds a bullet holds it up
const STAGGER_GAP = 3;       // at most one stagger in this many seconds
const BLAST_RANGE = 6;       // a shotgun hit from this near drives it away
const FLEE_SECS = 30;        // for this long

const ACROSS = 2.9;          // meters it reaches over a desk or a chair it cannot get past,
const ACROSS_SECS = 1.2;     // after standing at it this long

export class Entity extends Enemy {
  constructor(world, audio, opts = {}) {
    super(world, audio, Object.assign({
      type: 'cumshas', health: 999999, speed: 2.95, senseRange: 16,
      attackRange: 1.9, attackDamage: 48, attackInterval: 1.05,   // about half of what a player has
      radius: 0.5, scale: 1.7, color: 0x0a0c0d, eyeColor: 0xc41810, headY: 1.55,
    }, opts));
    this.baseSpeed = this.speed;
    this.hunting = false;
    this.brain = new Hunter({ range: this.senseRange });
    this.stagger = 0;
    this.staggerCd = 0;
    this.fleeT = 0;
    this._refuge = null;     // where it is fleeing to
    this.breathVoice = null;
    this.dragVoice = null;
    this.near = 0;
  }

  // worn only until its model is loaded
  buildStandIn() {
    super.buildStandIn();
    // massive, broad, hunched; long heavy reaching arms, oversized grinning head
    this.parts.torso.scale.set(1.25, 1.35, 1.1); this.parts.torso.position.y = 1.18;
    this.parts.headPivot.scale.setScalar(1.35);  // enlarge head + face + grin together
    this.parts.armL.scale.set(1.3, 1.7, 1.3); this.parts.armL.position.set(-0.44, 1.5, 0);
    this.parts.armR.scale.set(1.3, 1.7, 1.3); this.parts.armR.position.set(0.44, 1.5, 0);
    this.parts.legL.scale.set(1.25, 1.25, 1.25); this.parts.legR.scale.set(1.25, 1.25, 1.25);
    this.mat.color.setHex(0x070809); this.mat.roughness = 1.0;
    this.eyeMat.emissiveIntensity = 4.2;   // burning red, blooms into a glow
  }

  // Cumshas escalates each night: faster, sharper senses, a longer search
  setNight(n) {
    this.speed = this.baseSpeed + (n - 1) * 0.32;
    this.attackInterval = Math.max(0.7, 1.05 - (n - 1) * 0.08);
    // its level once it is up and about (it sleeps through Night 4's first hour)
    const p = paramsFor('cumshas', levelAt(n, 'cumshas', 1) || 1);
    this.senseRange = p.sightRange;
    Object.assign(this.brain, { range: p.sightRange, coneDeg: p.sightConeDeg, confirmSecs: p.confirmSecs, searchPatience: p.searchSecs });
  }

  activate() {
    this.active = true;
    if (!this.breathVoice) this.breathVoice = this.audio.loopAt('entityBreath', this.pos.x, 1.6, this.pos.z, { volume: 0.9 });
    if (!this.dragVoice) this.dragVoice = this.audio.loopAt('entityDrag', this.pos.x, 0.2, this.pos.z, { volume: 0.7 });
  }

  // unkillable. The axe does nothing to it.
  takeDamage(amount, ctx) {
    this.hitFlash = 0.1;
    try { this.world.bloodSpatter(this.pos.x, this.pos.z, 0.7); } catch (e) { warn('blood spatter', e); }
    if (this.sleepT > 0) return;          // nothing wakes it before its hour
    const weapon = ctx.state.currentWeapon;
    if (weapon === 'shotgun' && this.distToPlayerXZ(ctx) <= BLAST_RANGE) {
      this.fleeT = FLEE_SECS; this._refuge = null; this.stagger = 0;
      this.brain.reset();
    } else if (weapon !== 'melee' && this.staggerCd <= 0 && !(this.fleeT > 0)) {   // on the run it does not stop for more
      this.stagger = STAGGER; this.staggerCd = STAGGER_GAP;
    }
  }

  onCatch(ctx) {
    // a contact is brutal; repeated contact kills
    ctx.player.takeDamage(this.attackDamage, this.pos);
    this.audio && this.audio.stinger('jump');
  }

  // stop the persistent loops (called on win/death and teardown)
  silence() {
    if (this.breathVoice) { try { this.breathVoice.stop(); } catch (e) { warn('stop voice', e); } this.breathVoice = null; }
    if (this.dragVoice) { try { this.dragVoice.stop(); } catch (e) { warn('stop voice', e); } this.dragVoice = null; }
  }

  remove() { this.silence(); super.remove(); }

  behave(dt, ctx) {
    const st = ctx.state;
    const dist = this.distToPlayerXZ(ctx);

    // proximity drives heartbeat / chromatic aberration / music drop
    this.near = Math.max(0, 1 - dist / 13);
    st.entityNear = Math.max(st.entityNear * 0.9, this.near);
    if (this.near > 0.25) this.audio && this.audio.duckAmbient(0.05, 0.5);

    if (this.attackCd > 0) this.attackCd -= dt;
    if (this.staggerCd > 0) this.staggerCd -= dt;
    if (this.fleeT > 0) this._flee(dt, ctx);
    else this._hunt(dt, ctx);

    if (this.breathVoice) this.breathVoice.setPosition(this.pos.x, 1.6, this.pos.z);
    if (this.dragVoice) this.dragVoice.setPosition(this.pos.x, 0.2, this.pos.z);
  }

  _hunt(dt, ctx) {
    const event = this.sense(dt, ctx), b = this.brain;
    if (event === 'spotted') this.audio && this.audio.spotted(this.pos.x, this.pos.z);
    else if (event === 'gaveUp') this.audio && this.audio.lostYou(this.pos.x, this.pos.z);
    this.hunting = b.mode === 'hunt';
    const { x, z } = this.pos, still = Math.hypot(x - this._stoodX, z - this._stoodZ) < this.speed * dt * 0.3;
    this._stoodX = x; this._stoodZ = z;
    this._acrossT = still && b.sees && this.distToPlayerXZ(ctx) <= ACROSS ? (this._acrossT || 0) + dt : 0;

    if (this.stagger > 0) {
      this.stagger -= dt;
      this.walkAnim(dt, 0.1, 0.4);
    } else if (b.sees && (this.inReach(ctx) || this._acrossT > ACROSS_SECS)) {
      this.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 5);
      if (this.attackCd <= 0 && !ctx.state.reading) { this.attackCd = this.attackInterval; this.onCatch(ctx); }
      this.walkAnim(dt, 0.4, 0.45);
    } else if (this.pursue(this.hunting ? this.speed : this.speed * 0.85, dt, ctx)) {
      this.walkAnim(dt, this.hunting ? 1.1 : 0.9, 0.45);
    } else {
      this.wander(this.speed * 0.7, dt, ctx);
      this.walkAnim(dt, 0.8, 0.45);
    }
  }

  // driven off: from one room far from the player to the next, blind to everything
  _flee(dt, ctx) {
    this.fleeT -= dt;
    this.hunting = false;
    if (!this._refuge) this._refuge = this._pickRefuge(ctx.playerPos);
    if (!this._refuge || this.navMoveTo(this._refuge.x, this._refuge.z, this.speed, dt) === 0) this._refuge = null;
    this.walkAnim(dt, 1.1, 0.45);
  }

  // the spot farthest from the player that it gets to before they could, so its
  // way there never leads past them
  _pickRefuge(player) {
    const { x, z } = this.pos, w = this.world;
    let best = null, most = -Infinity;
    for (const name in w.rooms) {
      const p = w.spawnPoint(name, this.radius);
      if (!p) continue;
      const mine = w.pathDistance(x, z, p.x, p.z, this.radius);
      if (mine === Infinity) continue;
      const first = mine < w.pathDistance(player.x, player.z, p.x, p.z, this.radius);
      const score = Math.hypot(p.x - player.x, p.z - player.z) - (first ? 0 : 1000);
      if (score > most) { most = score; best = p; }
    }
    return best;
  }
}
