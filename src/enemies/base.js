// enemies/base.js - shared enemy behavior: walking the nav grid, line of sight,
// melee attacks, damage, and death. The body and its limb animation live in
// body.js. Each threat type extends this and overrides update().

import * as THREE from 'three';
import * as BODY from './body.js';
import { segmentHit } from '../core/geom.js';

const REPLAN = 0.4;         // seconds a path is good for
const REPLAN_LEAST = 0.1;   // and at least this long, even when its next leg is blocked
const GOAL_MOVED = 1;       // meters the target moves before the path is planned afresh
const DOOR_REACH = 0.8;     // it opens a door this far ahead of it
const STUCK_SECS = 1.5;     // this long without moving STUCK_MOVED meters is stuck,
const STUCK_MOVED = 0.3;
const STUCK_LEFT = 2;       // unless it has less than this left to walk

let _idCounter = 0;

export class Enemy {
  constructor(world, audio, opts = {}) {
    this.id = ++_idCounter;
    this.world = world;
    this.audio = audio;
    this.type = opts.type || 'enemy';
    this.health = opts.health != null ? opts.health : 30;
    this.maxHealth = this.health;
    this.alive = true;
    this.dying = false;
    this.dyingT = 0;
    this.removeMe = false;
    this.radius = opts.radius || 0.4;
    this.speed = opts.speed || 1.4;
    this.senseRange = opts.senseRange || 14;
    this.attackRange = opts.attackRange || 1.5;
    this.attackDamage = opts.attackDamage || 12;
    this.attackCd = 0;
    this.attackInterval = opts.attackInterval || 1.3;
    this.scale = opts.scale || 1;
    this.color = opts.color != null ? opts.color : 0x241d18; // dark: enemies are silhouettes, not lit models
    this.walkPhase = Math.random() * 10;
    this.facing = 0;
    this.eyeColor = opts.eyeColor != null ? opts.eyeColor : 0xc2b83a; // sickly glowing eyes
    this.eyeGlow = opts.eyeGlow;
    this.headY = opts.headY;
    this.hasHair = !!opts.hair;
    this.hairLen = opts.hairLen;
    this.group = new THREE.Group();
    this.parts = {};
    this.faceMats = [];
    this.buildMesh();
    this.group.scale.setScalar(this.scale);
    world.group.add(this.group);
    this.group.visible = false; // until spawned
    this._tmp = new THREE.Vector3();
    this._np = new THREE.Vector3();
    // walking: the path under way, the leg of it, what it leads to, the patrol
    this._path = null; this._leg = 0; this._planT = 0;
    this._goal = { x: 0, z: 0 };
    this._stuck = { x: 0, z: 0, t: 0 };
    this._patrol = null; this._restT = 0; this._resting = false;
  }

  // ---- silhouette ---------------------------------------------------------
  // the body lives in body.js; these stay methods so subclasses can override
  // them and call super
  buildMesh() { BODY.buildMesh(this); }
  _addWounds() { BODY.addWounds(this); }
  _buildFace(headPivot) { BODY.buildFace(this, headPivot); }
  _buildHair(headPivot) { BODY.buildHair(this, headPivot); }

  // ---- placement ----------------------------------------------------------
  spawnAt(x, z) {
    this.group.position.set(x, 0, z);
    this.group.visible = true;
    this.spawned = true;
  }

  get pos() { return this.group.position; }

  distToPlayerXZ(ctx) {
    const p = ctx.playerPos;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    return Math.hypot(dx, dz);
  }

  // ---- perception ---------------------------------------------------------
  canSeePlayer(ctx) {
    if (ctx.state.hidden) return false;
    if (this.distToPlayerXZ(ctx) > this.senseRange) return false;
    this._tmp.set(this.pos.x, 1.5, this.pos.z);
    this._np.set(ctx.playerPos.x, 1.6, ctx.playerPos.z);
    return !this.world.lineBlocked(this._tmp, this._np);
  }

  // is this enemy currently inside the player's view + roughly centered + visible
  isLookedAt(ctx, tolerance = 0.55) {
    const cam = ctx.camera;
    this._tmp.set(this.pos.x, 1.4, this.pos.z);
    const v = this._tmp.clone().project(cam);
    if (v.z > 1) return false;                    // behind camera
    if (Math.abs(v.x) > tolerance || Math.abs(v.y) > tolerance) return false;
    this._np.set(ctx.playerPos.x, 1.6, ctx.playerPos.z);
    return !this.world.lineBlocked(this._tmp, this._np);
  }

  // is this enemy lit by the player's flashlight cone
  isInFlashlight(ctx) {
    if (!ctx.state.flashlightOn) return false;
    const cam = ctx.camera;
    const dx = this.pos.x - cam.position.x, dz = this.pos.z - cam.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 22) return false;
    cam.getWorldDirection(this._tmp); this._tmp.y = 0; this._tmp.normalize();
    const ndx = dx / dist, ndz = dz / dist;
    const dot = ndx * this._tmp.x + ndz * this._tmp.z;
    return dot > 0.82; // within ~35 degrees of look direction
  }

  // ---- movement -----------------------------------------------------------
  moveToward(tx, tz, speed, dt) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.001) return 0;
    const step = Math.min(speed * dt, d);
    let nx = this.pos.x + (dx / d) * step;
    let nz = this.pos.z + (dz / d) * step;
    const res = this.world.collide(nx, nz, this.radius, { forEnemy: true });
    this.pos.x = res.x; this.pos.z = res.z;
    this.faceToward(tx, tz, dt, 6);
    return d;
  }

  // Walk to (x, z) around walls and furniture and through any door that is not
  // locked or sealed. A spot it cannot reach or fit in is walked to as closely
  // as it can. Returns the meters left to walk, 0 at the end of the path.
  navMoveTo(x, z, speed, dt) {
    const nav = this.world.nav, pos = this.pos;
    this._planT -= dt;
    let to = this._path && this._path[this._leg];
    if (!this._path || this._planT <= 0 || Math.hypot(x - this._goal.x, z - this._goal.z) > GOAL_MOVED
      || (to && this._planT < REPLAN - REPLAN_LEAST && !nav.segmentClear(pos.x, pos.z, to.x, to.z, this.radius))) {
      const path = nav.findPath(pos.x, pos.z, x, z, { radius: this.radius });
      if (!path) return this.moveToward(x, z, speed, dt);
      this._path = path.points; this._leg = 1; this._planT = REPLAN;
      this._goal.x = x; this._goal.z = z;
      to = this._path[1];
    }
    if (!to) return 0;
    this._openDoors(to);

    let step = speed * dt, nx = pos.x, nz = pos.z;
    while (to && step > 0) {
      const dx = to.x - nx, dz = to.z - nz, d = Math.hypot(dx, dz);
      if (d > step) { nx += dx / d * step; nz += dz / d * step; break; }
      nx = to.x; nz = to.z; step -= d;
      to = this._path[++this._leg];
    }
    const res = this.world.collide(nx, nz, this.radius, { forEnemy: true });
    pos.x = res.x; pos.z = res.z;
    if (!to) return 0;
    this.faceToward(to.x, to.z, dt, 6);

    let left = Math.hypot(to.x - pos.x, to.z - pos.z);
    for (let i = this._leg + 1; i < this._path.length; i++) left += Math.hypot(this._path[i].x - this._path[i - 1].x, this._path[i].z - this._path[i - 1].z);
    this._checkStuck(left, dt);
    return left;
  }

  // open the closed doors just ahead on the way to a point
  _openDoors(to) {
    const { x, z } = this.pos, len = Math.hypot(to.x - x, to.z - z);
    for (const d of this.world.doors) {
      if (!d.closed || d.locked || d.sealed) continue;
      const t = segmentHit(x, z, to.x, to.z, d.collider, this.radius);
      if (t >= 0 && t * len < DOOR_REACH) this.world.openDoor(d);
    }
  }

  // held on one spot with a way still to go: step to free floor and plan afresh
  _checkStuck(left, dt) {
    const pos = this.pos, s = this._stuck;
    if (left < STUCK_LEFT || Math.hypot(pos.x - s.x, pos.z - s.z) > STUCK_MOVED) { s.x = pos.x; s.z = pos.z; s.t = 0; return; }
    s.t += dt;
    if (s.t < STUCK_SECS) return;
    s.t = 0;
    const free = this.world.nav.nearestFree(pos.x, pos.z, this.radius);
    if (free) { pos.x = free.x; pos.z = free.z; }
    this._path = this._patrol = null;
  }

  // Close in until the player is within attack range with nothing between. The
  // manager keeps every body out of the player's own space.
  navMoveToPlayer(speed, dt, ctx) {
    const p = ctx.playerPos;
    this._patrol = null; this._restT = 0;
    if (this.distToPlayerXZ(ctx) <= this.attackRange && this.world.los(this.pos.x, this.pos.z, p.x, p.z)) {
      this.faceToward(p.x, p.z, dt, 6);
      return 0;
    }
    return this.navMoveTo(p.x, p.z, speed, dt);
  }

  // patrol: walk to a spot in another room, stand a little, pick the next
  wander(speed, dt, ctx) {
    if (this._restT > 0) { this._restT -= dt; this._resting = true; return; }
    if (!this._patrol) this._patrol = this._pickPatrol();
    if (this._patrol && this.navMoveTo(this._patrol.x, this._patrol.z, speed, dt) > 0) return;
    this._patrol = null;
    this._restT = 1.5 + Math.random() * 2.5;
  }

  // a free spot in one of the other rooms it can walk to, nearer ones more often
  _pickPatrol() {
    const { x, z } = this.pos, here = this.world.roomAt(x, z);
    let pick = null, total = 0;
    for (const name in this.world.rooms) {
      const p = name !== here && this.world.spawnPoint(name, this.radius);
      if (!p) continue;
      const weight = 1 / (1 + this.world.pathDistance(x, z, p.x, p.z, this.radius)) ** 2;   // 0 when there is no way
      total += weight;
      if (Math.random() * total < weight) pick = p;
    }
    return pick;
  }

  faceToward(tx, tz, dt, rate = 5) {
    const want = Math.atan2(tx - this.pos.x, tz - this.pos.z);
    let diff = want - this.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facing += diff * Math.min(1, dt * rate);
    this.group.rotation.y = this.facing;
  }

  // ---- animation ----------------------------------------------------------
  walkAnim(dt, intensity, lurch) {
    if (this._resting) { intensity = Math.min(intensity, 0.1); this._resting = false; }   // no walking on the spot
    BODY.walkAnim(this, dt, intensity, lurch);
  }
  idleTwitch(dt) { BODY.idleTwitch(this, dt); }

  // ---- combat -------------------------------------------------------------
  tryAttack(dt, ctx) {
    if (ctx.state.reading) return false;   // no damage while the player is reading a note
    if (this.attackCd > 0) { this.attackCd -= dt; return false; }
    if (this.distToPlayerXZ(ctx) <= this.attackRange && this.canSeePlayer(ctx)) {
      this.attackCd = this.attackInterval;
      ctx.player.takeDamage(this.attackDamage, this.pos);
      this.onAttack && this.onAttack(ctx);
      return true;
    }
    return false;
  }

  takeDamage(amount, ctx) {
    if (!this.alive) return;
    this.health -= amount;
    this.hitFlash = 0.12;
    try { this.world.bloodSpatter(this.pos.x, this.pos.z, 0.55); } catch (e) {}
    if (this.health <= 0) this.die(ctx);
  }

  die(ctx) {
    this.alive = false; this.dying = true; this.dyingT = 0;
    if (this.eyeMat) this.eyeMat.emissiveIntensity = 0;   // the light goes out
    // a spreading blood pool plus splatter left behind (gore that persists)
    try {
      this.world._floorDecal('blood', this.pos.x, this.pos.z, 2.0, (this.id * 29) % 89 + 1);
      for (let i = 0; i < 4; i++) this.world.bloodSpatter(this.pos.x, this.pos.z, 1.0 + Math.random() * 0.7);
    } catch (e) {}
    this.onDeath && this.onDeath(ctx);
    if (this.voice) { this.voice.stop(); this.voice = null; }
  }

  _updateDeath(dt) {
    this.dyingT += dt;
    // crumple forward and sink into the floor, then remove
    const k = Math.min(1, this.dyingT / 1.2);
    this.group.rotation.x = k * 1.4;
    this.group.position.y = -k * 0.9;
    this.group.scale.setScalar(this.scale * (1 - k * 0.2));
    if (this.dyingT > 1.6) this.removeMe = true;
  }

  remove() {
    if (this.voice) { try { this.voice.stop(); } catch (e) {} this.voice = null; }
    this.world.group.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }

  // ---- per-frame ----------------------------------------------------------
  update(dt, ctx) {
    if (this.dying) { this._updateDeath(dt); return; }
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      if (this.mat && this.mat.emissive) this.mat.emissive.setRGB(this.hitFlash > 0 ? 0.5 : 0, 0, 0);
    }
    this.behave(dt, ctx);
  }

  // subclasses override
  behave(dt, ctx) { this.walkAnim(dt, 0); }
}
