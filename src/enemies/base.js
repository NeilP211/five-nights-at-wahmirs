// enemies/base.js - shared enemy behavior: nav-graph movement, line of sight,
// melee attacks, damage, and death. The body and its limb animation live in
// body.js. Each threat type extends this and overrides update().

import * as THREE from 'three';
import * as BODY from './body.js';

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

  navMoveToPlayer(speed, dt, ctx) {
    // cache the waypoint: the room graph is tiny and only changes when the
    // player crosses a room boundary, so recomputing every frame is wasteful.
    this._wpT = (this._wpT || 0) - dt;
    if (!this._wp || this._wpT <= 0) {
      this._wp = this.world.nextWaypoint(this.pos, ctx.playerPos);
      this._wpT = 0.35;
    }
    return this.moveToward(this._wp.x, this._wp.z, speed, dt);
  }

  wander(speed, dt, ctx) {
    if (!this._wanderTarget || this._wanderT <= 0 || this.pos.distanceTo(this._wanderTarget) < 1) {
      const room = this.world.roomAt(this.pos.x, this.pos.z) || 'hall';
      this._wanderTarget = this.world.randomPoint(room);
      this._wanderT = 3 + Math.random() * 4;
    }
    this._wanderT -= dt;
    this.moveToward(this._wanderTarget.x, this._wanderTarget.z, speed, dt);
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
  walkAnim(dt, intensity, lurch) { BODY.walkAnim(this, dt, intensity, lurch); }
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
