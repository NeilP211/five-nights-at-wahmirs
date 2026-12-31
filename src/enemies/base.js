// enemies/base.js - shared enemy behavior: walking the nav grid, sensing the
// player, melee attacks, damage, and death. The body and its animation live in
// body.js. Each threat type extends this and overrides update().

import * as THREE from 'three';
import * as BODY from './body.js';
import { segmentHit } from '../core/geom.js';
import { inBeam } from '../core/perception.js';

const REPLAN = 0.4;         // seconds a path is good for
const REPLAN_LEAST = 0.1;   // and at least this long, even when its next leg is blocked
const GOAL_MOVED = 1;       // meters the target moves before the path is planned afresh
const DOOR_REACH = 0.8;     // it opens a door this far ahead of it
const STUCK_SECS = 1.5;     // this long without moving STUCK_MOVED meters is stuck,
const STUCK_MOVED = 0.3;
const STUCK_LEFT = 2;       // unless it has less than this left to walk
const ARRIVED = 0.3;        // this near the end of a lead it stops and looks around
const FOOT_RATE = 22;       // how fast its height follows the treads of the stairs
const CLOSE_BY = 7;         // meters: this near a hiding place it is heard in there
const CROUCHED = { eyeHeight: 1.05 };   // furniture higher than a crouched player's eyes hides them (player.js EYE_CROUCH)
const CROWDED_SECS = 0.5;   // or when something in the way has held it up this long near the end

const DEV = new URLSearchParams(location.search).get('dev') === '1';
// an error not worth stopping the game for: reported in dev mode only
export function warn(what, err) { if (DEV) console.warn(what, err); }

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
    this.brain = null;      // a Hunter (core/perception.js) in the creatures that use sense() and pursue()
    this._floor = 0;        // height of the floor it stands on
    this._saw = null;       // the hiding spot it watched the player get into
    this.sleepT = 0;        // seconds before it stirs, set at a night start
    this._lookT = 0; this._look = 0;
    this._heldT = 0; this._was = { x: 0, z: 0 };
    this._los = (ax, az, bx, bz, low) => world.los(ax, az, bx, bz, low ? CROUCHED : undefined);
  }

  // ---- silhouette ---------------------------------------------------------
  // the body lives in body.js; these stay methods so subclasses can override
  // them and call super
  buildMesh() { BODY.build(this); }
  buildStandIn() { BODY.buildStandIn(this); }     // worn until its model is loaded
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
  // A clear line to a player who is not hiding, whichever way it faces. Seen
  // going in is not hidden: on the way in the player still stands in the open,
  // and whoever watched that knows where they are until they come out: it walks
  // up to the hiding place (wander), and at arm's length it has them.
  canSeePlayer(ctx) {
    if (this._knowsHide(ctx)) return this.distToPlayerXZ(ctx) <= this.attackRange;
    const p = this._inTheOpen(ctx);
    return !!p && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) <= this.senseRange
      && this._los(this.pos.x, this.pos.z, p.x, p.z, this._crouched(ctx));
  }

  // down behind the furniture, not on the way into a hiding place
  _crouched(ctx) { return !!ctx.state.crouching && !ctx.state.hidden; }

  // where the player can be seen standing, or null when they are hidden
  _inTheOpen(ctx) {
    if (!ctx.state.hidden) return ctx.playerPos;
    return (ctx.player && ctx.player.hiding && ctx.player.hiding.goingIn) || null;
  }

  _knowsHide(ctx) { return !!this._saw && ctx.state.hidden && ctx.player.hideSpot === this._saw; }

  // after its own move: did it see the player get into a hiding place just now?
  _watchHiding(ctx) {
    const { player } = ctx, spot = ctx.state.hidden && player && player.hiding ? player.hideSpot : null;
    if (!spot) { this._saw = null; return; }
    const d = this.distToPlayerXZ(ctx);
    player.closeBy = Math.max(player.closeBy, 1 - d / CLOSE_BY);
    if (this._saw === spot || !player.hiding.goingIn) return;
    // Jeyan has no brain to ask: he sees all round him
    if (this.brain ? this.brain.sees : this.type === 'jeyan' && this.canSeePlayer(ctx)) this._saw = spot;
  }

  // the player is close enough to strike, with nothing between
  inReach(ctx) { return this.distToPlayerXZ(ctx) <= this.attackRange && this.canSeePlayer(ctx); }

  // Let the brain take in this frame's sights and sounds (ctx.noises and
  // ctx.light come from the manager). Returns 'spotted', 'gaveUp' or null.
  sense(dt, ctx) {
    if (this._saw && this.brain.mode === 'patrol') this._saw = null;   // driven off, it forgets
    if (this._knowsHide(ctx)) return this.brain.sighted(ctx.playerPos.x, ctx.playerPos.z);
    const p = this._inTheOpen(ctx) || ctx.playerPos, hidden = !this._inTheOpen(ctx);
    return this.brain.sense(dt, { x: this.pos.x, z: this.pos.z, facing: this.facing }, {
      player: { x: p.x, z: p.z, hidden, lit: !!ctx.light, crouched: this._crouched(ctx) }, noises: ctx.noises, light: ctx.light, los: this._los,
    });
  }

  // Walk where the brain leads, or look around when it searches. False when it
  // has nothing to follow, so the caller can patrol.
  pursue(speed, dt, ctx) {
    const b = this.brain;
    if (b.mode === 'patrol') return false;
    this._patrol = null; this._restT = 0;
    if (b.mode === 'search') this._lookAround(dt);
    else if (b.sees) this.navMoveToPlayer(speed, dt, ctx);
    else {
      const { x, z } = this.pos, held = Math.hypot(x - this._was.x, z - this._was.z) < speed * dt * 0.3;
      this._was.x = x; this._was.z = z;
      const left = this.navMoveTo(b.goal.x, b.goal.z, speed, dt);
      this._heldT = held && left < STUCK_LEFT ? this._heldT + dt : 0;
      if (left < ARRIVED || this._heldT > CROWDED_SECS) { this._heldT = 0; b.arrive(); }
    }
    return true;
  }

  // stand and turn to one side, then another
  _lookAround(dt) {
    this._resting = true;
    this._lookT -= dt;
    if (this._lookT <= 0) {
      this._lookT = 1.2 + Math.random();
      this._look = this.facing + (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 1.6);
    }
    this.faceToward(this.pos.x + Math.sin(this._look), this.pos.z + Math.cos(this._look), dt, 3);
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

  // is this enemy lit by the player's flashlight
  isInFlashlight(ctx) { return !!ctx.light && inBeam(ctx.light, this.pos, this._los); }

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
    if (this.distToPlayerXZ(ctx) <= this.attackRange && this._los(this.pos.x, this.pos.z, p.x, p.z, this._crouched(ctx))) {
      this.faceToward(p.x, p.z, dt, 6);
      return 0;
    }
    return this.navMoveTo(p.x, p.z, speed, dt);
  }

  // patrol: walk to a spot in another room, stand a little, pick the next
  wander(speed, dt, ctx) {
    if (this._knowsHide(ctx)) { this.navMoveToPlayer(speed, dt, ctx); return; }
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
    if (this.inReach(ctx)) {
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
    this.sleepT = 0;
    this.hitFlash = 0.12;
    try { this.world.bloodSpatter(this.pos.x, this.pos.z, 0.55); } catch (e) { warn('blood spatter', e); }
    if (this.health <= 0) this.die(ctx);
  }

  die(ctx) {
    this.alive = false; this.dying = true; this.dyingT = 0;
    if (this.eyeMat) this.eyeMat.emissiveIntensity = 0;   // the light goes out
    // a spreading blood pool plus splatter left behind (gore that persists)
    try {
      this.world._floorDecal('blood', this.pos.x, this.pos.z, 2.0, (this.id * 29) % 89 + 1);
      for (let i = 0; i < 4; i++) this.world.bloodSpatter(this.pos.x, this.pos.z, 1.0 + Math.random() * 0.7);
    } catch (e) { warn('blood pool', e); }
    this.onDeath && this.onDeath(ctx);
    if (this.voice) { this.voice.stop(); this.voice = null; }
  }

  _updateDeath(dt) { BODY.updateDeath(this, dt); }

  remove() {
    if (this.voice) { try { this.voice.stop(); } catch (e) { warn('stop voice', e); } this.voice = null; }
    this.world.group.remove(this.group);
    BODY.dispose(this);
  }

  // ---- per-frame ----------------------------------------------------------
  update(dt, ctx) {
    BODY.animate(this, dt, ctx);
    if (this.dying) { this._updateDeath(dt); return; }
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      if (this.mat && this.mat.emissive) this.mat.emissive.setRGB(this.hitFlash > 0 ? 0.5 : 0, 0, 0);
    }
    if (this.sleepT > 0) { this.sleepT -= dt; return; }
    if (ctx.state.hidden && ctx.player) ctx.player.finder = this;   // a blow that lands now is this one's
    this.behave(dt, ctx);
    this._watchHiding(ctx);
    this._stand(dt);
    if (this.audio) this.audio.stride(this);   // SOUND: its footfalls
  }

  // feet on the floor under it: only the cellar stairs are not level
  _stand(dt) {
    const { x, z } = this.pos, floor = this.world.floorY ? this.world.floorY(x, z) : 0;
    if (!floor && !this._floor) return;
    this._floor = Math.abs(floor - this._floor) < 0.002 ? floor : this._floor + (floor - this._floor) * Math.min(1, dt * FOOT_RATE);
    this.pos.y = this._floor;
    this.aimY = 1.2 + this._floor;   // where a shot at its chest goes
  }

  // subclasses override
  behave(dt, ctx) { this.walkAnim(dt, 0); }
}
