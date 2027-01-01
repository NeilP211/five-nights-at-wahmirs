// enemies/index.js - the EnemyManager: spawns the creatures, updates them,
// carries noises and the flashlight to them, resolves shots, blows and wards, and
// keeps their bodies apart. Who comes on which night, when, and how dangerous
// they are is up to its director (director.js).

import * as THREE from 'three';
import { Shambler } from './shambler.js';
import { Screamer } from './screamer.js';
import { Stalker } from './stalker.js';
import { Entity } from './entity.js';
import { Peal } from './peal.js';
import { Sickle } from './sickle.js';
import { Jeyan } from './jeyan.js';
import { separateCircles, segmentHit } from '../core/geom.js';
import { H, wallColliders } from '../world/layout.js';
import { NOISE } from '../core/perception.js';
import { warn } from './base.js';
import { Director } from './director.js';

const BODILESS = ['peal', 'sickle'];   // these pass through others and through the player
const PLAYER_GAP = 0.45;               // a creature's edge stays this far from the player's center
const SEPARATE_ROUNDS = 3;             // pushing apart can push into a wall, and back out of it into another
const SKIN = 0.1;                      // a shot this near to a body is a hit
const CROWN = 0.2;                     // meters from the middle of a face to the top of its head
const FAINT = 0.15;                    // less solid than this, nothing stops a bullet or a blade
const LANDS = 1.3;                     // seconds into its death at which a body hits the floor
const BEAM_RANGE = 22;                 // how far the flashlight gives the player away
const BEAM_COS = 0.82;                 // and how wide: about 35 degrees to each side

export class EnemyManager {
  constructor(world, audio) {
    this.world = world;
    this.audio = audio;
    this.enemies = [];
    this.t = 0;
    this.entity = null;
    this.wards = 0;                // wards that reached a Peal, ever
    this._posCache = [];
    this._awake = [];
    this._noises = [];             // heard by every creature on the next update
    this._fwd = new THREE.Vector3();
    this._ray = new THREE.Ray();
    this._body = new THREE.Line3();
    this._near = new THREE.Vector3();
    this._onBody = new THREE.Vector3();
    this._normal = new THREE.Vector3();
    this._walls = wallColliders();
    this.director = new Director(this, world);
  }

  clearAll() {
    for (const e of this.enemies) { try { e.remove(); } catch (err) { warn('remove ' + e.type, err); } }
    this.enemies.length = 0;
    this._noises.length = 0;
    this.entity = null;
  }

  spawn(EnemyClass, x, z, opts) {
    const e = new EnemyClass(this.world, this.audio, opts), nav = this.world.nav;
    // The first path for a radius maps the whole floor for it: do that now, not
    // in the middle of a chase.
    nav.randomFree(this.world.rooms.hall, e.radius, () => 0.5);
    const at = (!BODILESS.includes(e.type) && nav.nearestFree(x, z, e.radius)) || { x, z };
    e.spawnAt(at.x, at.z);
    this.enemies.push(e);
    return e;
  }

  spawnType(name, x, z, opts) {
    const C = { shambler: Shambler, screamer: Screamer, stalker: Stalker, entity: Entity, cumshas: Entity, peal: Peal, sickle: Sickle, jeyan: Jeyan }[name];
    const e = C ? this.spawn(C, x, z, opts) : null;
    if (e && e.type === 'cumshas') this.entity = e;   // flow.js silences it behind an end screen
    return e;
  }

  // the phone's ward: throws back every Peal it reaches, true if it reached one
  wardPeal() {
    const p = this._lastPlayerPos;
    let warded = false;
    if (!p) return warded;
    for (const e of this.enemies) {
      if (e.type !== 'peal' || !e.alive || Math.hypot(e.pos.x - p.x, e.pos.z - p.z) > e.wardRange) continue;
      e.pushBack(p.x, p.z);
      warded = true;
    }
    if (warded) this.wards++;
    return warded;
  }

  positions() {
    this._posCache.length = 0;
    for (const e of this.enemies) if (e.alive && e.group.visible) this._posCache.push(e.pos);
    return this._posCache;
  }

  // those that are up and about and open doors: not one still asleep beside it, nor
  // Peal and Sickle, who go through walls and would open them unseen
  awake() {
    this._awake.length = 0;
    for (const e of this.enemies) if (e.alive && e.group.visible && !(e.sleepT > 0) && e.type !== 'peal' && e.type !== 'sickle') this._awake.push(e.pos);
    return this._awake;
  }

  // something made a noise at (x, z) that carries `radius` meters
  noise(x, z, radius, kind) { this._noises.push({ x, z, radius, kind }); }

  // the noise the player makes by moving or by holding the phone up
  _playerNoise({ player, state, playerPos: { x, z } }) {
    if (player.moving && !state.hidden) {
      const gait = player.crouching ? 'crouch' : player.sprinting ? 'sprint' : 'walk';
      this.noise(x, z, NOISE[gait], gait);
    }
    if (state.phoneUp) this.noise(x, z, NOISE.phone, 'phone');
  }

  // The lit flashlight as core/perception.js wants it, with the spot of wall it
  // falls on, or null when it is off or shut in with a hiding player.
  _flashlight({ camera, state, playerPos: { x, z } }) {
    if (!state.flashlightOn || state.hidden) return null;
    const f = camera.getWorldDirection(this._fwd), flat = Math.hypot(f.x, f.z) || 1, dx = f.x / flat, dz = f.z / flat;
    const hit = this.world.firstHit(x, z, x + dx * BEAM_RANGE, z + dz * BEAM_RANGE) * BEAM_RANGE, d = hit - 0.05;
    return { x, z, dx, dz, range: BEAM_RANGE, cos: BEAM_COS, spot: hit <= BEAM_RANGE ? { x: x + dx * d, z: z + dz * d } : null };
  }

  // can a bullet or a blade touch it?
  _solid(e) { return e.alive && e.group.visible && !BODILESS.includes(e.type) && !(e.opacity < FAINT); }

  // one bullet; returns the creature it hit, or null
  shoot(origin, dir, damage, maxDist, ctx) { return this.volley(origin, [dir], damage, maxDist, ctx)[0] || null; }

  // Everything that leaves the gun in one shot, along dirs. Each ends
  // in the first creature, wall, closed door, floor or ceiling it meets. Returns
  // the creatures hit; each of them is heard once, however many pellets it took.
  volley(origin, dirs, damage, maxDist, ctx, mark = 0.09) {
    const hit = new Set(), there = this.enemies.filter((e) => this._solid(e));   // one moment: who falls to a pellet still stops the rest
    let thud = null;
    for (const dir of dirs) {
      const end = this._stop(origin, dir, maxDist), e = this._inTheWay(origin, dir, end.t, there);
      if (e) { e.takeDamage(damage, ctx); hit.add(e); continue; }
      if (end.t >= maxDist) continue;
      const p = this._near.copy(origin).addScaledVector(dir, end.t);
      if (end.normal) this.world.bulletMark(p, end.normal, mark);
      if (!thud) thud = p.clone();
    }
    for (const e of hit) this.audio.playAt('wetStep', e.pos.x, 1.3, e.pos.z, { volume: 0.4 });
    if (thud) this.audio.playAt('stepStone', thud.x, thud.y, thud.z, { volume: 0.8, bus: 'weapons' });   // the nearest there is to a slug going into plaster
    return [...hit];
  }

  // Where the house stops a bullet: { t } in meters along dir, with the normal of
  // the surface when it is one that keeps a mark (not a door or a piece of furniture).
  _stop(o, dir, maxDist) {
    const bx = o.x + dir.x * maxDist, bz = o.z + dir.z * maxDist, n = this._normal;
    let t = this.world.firstHit(o.x, o.z, bx, bz) * maxDist, normal = null;
    if (t <= maxDist) {
      const x = o.x + dir.x * t, z = o.z + dir.z * t;
      for (const w of this._walls) {
        if (Math.abs(segmentHit(o.x, o.z, bx, bz, w) * maxDist - t) > 1e-4) continue;
        const onX = Math.min(Math.abs(x - w.minX), Math.abs(x - w.maxX)) < Math.min(Math.abs(z - w.minZ), Math.abs(z - w.maxZ));
        normal = onX ? n.set(-Math.sign(dir.x), 0, 0) : n.set(0, 0, -Math.sign(dir.z));
        break;
      }
    } else t = maxDist;
    const level = dir.y < 0 ? 0 : H, up = dir.y ? (level - o.y) / dir.y : Infinity;
    if (up < 0 || up >= t) return { t, normal };
    const sunk = !dir.y || (level === 0 && this.world.floorY(o.x + dir.x * up, o.z + dir.z * up) < 0);   // over the cellar stair: no flat floor to mark
    return { t: up, normal: sunk ? null : n.set(0, -Math.sign(dir.y), 0) };
  }

  // The nearest of `bodies` within `most` meters along the ray. A body is an upright
  // capsule from its feet to the top of its head, wherever its pose has put that.
  _inTheWay(origin, dir, most, bodies) {
    const ray = this._ray.set(origin, dir), { start, end } = this._body, near = this._near, on = this._onBody;
    let best = null, bestT = Infinity;
    for (const e of bodies) {
      const r = e.radius + SKIN, floor = e.pos.y;
      if (e.actor) e.actor.face(end); else end.set(e.pos.x, floor + 1.35 * e.scale, e.pos.z);   // the stand-in worn until its model is loaded
      end.y = Math.max(end.y + CROWN - r, floor + r);
      start.set(e.pos.x, floor + r, e.pos.z);
      ray.distanceSqToSegment(start, end, near, on);
      let t = near.distanceTo(origin);
      if (t > most - 0.01) {            // it ends before that: as near as it gets to the body
        t = Math.max(0, most - 0.01);
        ray.at(t, near);
        this._body.closestPointToPoint(near, true, on);
      }
      // a body is wider than a wall is thick, so a bullet in this room can be that
      // near to a creature in the next one: nothing may stand between them
      if (t > 0 && t < bestT && near.distanceToSquared(on) < r * r && this.world.los(near.x, near.z, e.pos.x, e.pos.z)) { bestT = t; best = e; }
    }
    return best;
  }

  // melee: hit all enemies in a short arc in front of the player, but none
  // behind a wall or a closed door
  melee(origin, dir, damage, range, ctx) {
    let hit = 0;
    for (const e of this.enemies) {
      if (!this._solid(e)) continue;
      const dx = e.pos.x - origin.x, dz = e.pos.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range) continue;
      const dot = (dx / dist) * dir.x + (dz / dist) * dir.z;
      if (dot < 0.4 || !this.world.los(origin.x, origin.z, e.pos.x, e.pos.z)) continue;
      e.takeDamage(damage, ctx);
      hit++;
    }
    if (hit) this.audio.meleeHit();
    return hit;
  }

  // Push apart the bodies that overlap, and out of the player's space, then out
  // of the walls. A bigger one gives less ground, and nothing bends a charge or
  // moves one that sleeps.
  _separate(player) {
    const solid = this.enemies.filter((e) => e.alive && e.group.visible && !BODILESS.includes(e.type));
    const circles = solid.map((e) => ({ x: e.pos.x, z: e.pos.z, r: e.radius, weight: e.mode === 'charge' || e.sleepT > 0 ? Infinity : e.radius * e.radius }));
    circles.push({ x: player.x, z: player.z, r: PLAYER_GAP, weight: Infinity });
    for (let i = 0; i < SEPARATE_ROUNDS; i++) {
      separateCircles(circles);
      solid.forEach((e, k) => Object.assign(circles[k], this.world.collide(circles[k].x, circles[k].z, e.radius, { forEnemy: true })));
    }
    // A shove never carries a body across a wall or a shut door: the far side
    // of a thin wall is otherwise the shortest way out of the overlap.
    solid.forEach((e, k) => {
      const c = circles[k], t = this.world.firstHit(e.pos.x, e.pos.z, c.x, c.z);
      if (t > 0 && t <= 1) return;
      e.pos.x = c.x; e.pos.z = c.z;
    });
  }

  update(dt, ctx) {
    if (ctx.state.reading) return;   // a note is open: everything in the house waits
    this.t += dt;
    ctx.playerPos = ctx.camera.position;
    ctx.time = this.t;
    this._lastPlayerPos = ctx.playerPos;
    if (ctx.phone) ctx.phone.pealAlert = 0;   // Peal re-raises it each frame if active

    // decay entity proximity; the entity (if any) re-raises it
    ctx.state.entityNear *= 0.92;
    if (ctx.state.entityNear < 0.01) ctx.state.entityNear = 0;

    this._playerNoise(ctx);
    ctx.noises = this._noises;
    ctx.light = this._flashlight(ctx);
    for (const e of this.enemies) {
      const falling = e.dying && e.dyingT < LANDS;
      e.update(dt, ctx);
      if (falling && e.dyingT >= LANDS) this.audio.playAt('bodyFall', e.pos.x, 0.2, e.pos.z);
    }
    this._noises = [];
    this._separate(ctx.playerPos);

    let threat = 0;
    for (const e of this.enemies) {
      if (e.alive && (e.aggro || e.mode === 'rush' || e.hunting)) {
        const d = e.distToPlayerXZ(ctx);
        threat = Math.max(threat, 1 - d / 10);
      }
    }
    ctx.state.threatNear = threat;

    // reap the dead
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].removeMe) {
        const e = this.enemies[i];
        e.remove();
        if (e.type === 'entity' || e.type === 'cumshas') this.entity = null;
        this.enemies.splice(i, 1);
        ctx.state.killCount++;
      }
    }
  }
}
