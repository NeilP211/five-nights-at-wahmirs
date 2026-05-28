// enemies/base.js - shared enemy behavior: stylized low-poly humanoid
// silhouettes (the dark and fog hide detail), nav-graph movement, line of
// sight, lurching limb animation, melee attacks, damage, and death. Each threat
// type extends this and overrides update().

import * as THREE from 'three';
import * as MAT from '../materials.js';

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
    this.group = new THREE.Group();
    this.parts = {};
    this.buildMesh();
    this.group.scale.setScalar(this.scale);
    world.group.add(this.group);
    this.group.visible = false; // until spawned
    this._tmp = new THREE.Vector3();
    this._np = new THREE.Vector3();
  }

  // ---- silhouette ---------------------------------------------------------
  buildMesh() {
    const mat = MAT.makeFleshMaterial({ color: this.color, seed: 10 + this.id });
    this.mat = mat;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.7, 4, 8), mat);
    torso.position.y = 1.15; torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), mat);
    head.position.y = 1.66; head.castShadow = true;
    const mkLimb = (w, h, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.castShadow = true; return m; };
    const armL = mkLimb(0.12, 0.7, 0.12); armL.position.set(-0.32, 1.2, 0);
    const armR = mkLimb(0.12, 0.7, 0.12); armR.position.set(0.32, 1.2, 0);
    const legL = mkLimb(0.15, 0.85, 0.15); legL.position.set(-0.13, 0.42, 0);
    const legR = mkLimb(0.15, 0.85, 0.15); legR.position.set(0.13, 0.42, 0);
    // pivots for swinging (translate geometry so it rotates from the top)
    for (const limb of [armL, armR]) limb.geometry.translate(0, -0.35, 0), limb.position.y += 0.35;
    for (const limb of [legL, legR]) limb.geometry.translate(0, -0.42, 0), limb.position.y += 0.42;
    // faintly glowing eyes: the single biggest "monstrous in the dark" read.
    // emissiveIntensity kept just under the bloom threshold so they glow softly.
    this.eyeMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(this.eyeColor), emissiveIntensity: 3.2, roughness: 1, metalness: 0 });
    const eyeGeo = new THREE.SphereGeometry(0.05, 7, 6);
    const eyeL = new THREE.Mesh(eyeGeo, this.eyeMat); eyeL.position.set(-0.07, 1.67, 0.15);
    const eyeR = new THREE.Mesh(eyeGeo, this.eyeMat); eyeR.position.set(0.07, 1.67, 0.15);
    // a dark agape mouth
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.04), new THREE.MeshBasicMaterial({ color: 0x050302 }));
    mouth.position.set(0, 1.56, 0.16);
    this.group.add(torso, head, armL, armR, legL, legR, eyeL, eyeR, mouth);
    this.parts = { torso, head, armL, armR, legL, legR, eyeL, eyeR, mouth };
  }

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
  walkAnim(dt, intensity = 1, lurch = 0.2) {
    this.walkPhase += dt * (4 + this.speed) * intensity;
    const s = Math.sin(this.walkPhase), c = Math.cos(this.walkPhase * 0.5);
    const { armL, armR, legL, legR, torso, head } = this.parts;
    if (legL) { legL.rotation.x = s * 0.6 * intensity; legR.rotation.x = -s * 0.6 * intensity; }
    if (armL) { armL.rotation.x = -s * 0.4 * intensity + lurch; armR.rotation.x = s * 0.4 * intensity + lurch; }
    if (torso) torso.rotation.x = lurch * 0.5 + Math.abs(c) * 0.05;
    if (head) head.rotation.z = lurch * 0.3;
    if (head && Math.random() < 0.03) head.rotation.z = (Math.random() - 0.5) * 0.6; // sudden sickening head jerk
    if (intensity > 0.01) this.group.position.y = Math.abs(s) * 0.04;
  }

  idleTwitch(dt) {
    this.walkPhase += dt * 2;
    const { head, armR } = this.parts;
    if (Math.random() < 0.02 && head) head.rotation.z = (Math.random() - 0.5) * 0.8;
    if (Math.random() < 0.01 && armR) armR.rotation.x = (Math.random() - 0.5) * 0.6;
  }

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
    if (this.health <= 0) this.die(ctx);
  }

  die(ctx) {
    this.alive = false; this.dying = true; this.dyingT = 0;
    if (this.eyeMat) this.eyeMat.emissiveIntensity = 0;   // the light goes out
    // a spreading blood pool left behind (gore that persists)
    try { this.world._floorDecal('blood', this.pos.x, this.pos.z, 1.7, (this.id * 29) % 89 + 1); } catch (e) {}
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
