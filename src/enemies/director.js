// enemies/director.js - who is in the house tonight, when they come and how
// dangerous they are. night.js begins it at 12 AM, tells it every hour and
// updates it every frame; the numbers come from core/ai.js.
//
// It only sets what the creatures already read (speed, sleepT, the hunter's
// brain, attackCd, interfereT) and hands each one its numbers for tonight's hour
// as `tune` (paramsFor in core/ai.js), for whatever a creature reads itself.

import { AI_LEVELS, FRENZY, LONG_HIDE, FOUND_HIDE, LOOKS_INSIDE, ROAM_ROLL_SECS, levelAt, paramsFor, hauntsFor, roamsToPlayer } from '../core/ai.js';
import { LINKS } from '../world/layout.js';

// No creature starts a night in the player's face.
const START_GAP = 12;        // meters from the player, and out of sight, for every one of them
const ROOM_GAP = 6;          // the same for one that has to be in a certain room
const PEAL_GAP = 18;         // Peal comes straight through the walls
const HUNTER_WALK = 18;      // meters Cumshas would have to walk: two rooms away or more
const START_SLEEP = 15;      // seconds before they stir
const HUNTER_SLEEP = 20;
const TALL_ONE_SLEEP = 40;
const FIRST_BLOW = 2;        // seconds a creature that wakes beside the player needs before its first blow
const WAKE_CLOSE = 9;        // a player this near when Cumshas wakes gets
const WAKE_GRACE = 5;        // this many seconds to be gone
const RECOIL = 3.5;          // seconds Cumshas roars over somebody it has just struck, who gets a second wind
const SPAWN_TRIES = 200;

const PEAL_AWAY = 15;        // meters Peal keeps while a ward holds it off
const LESSON_GAP = 4;        // until the first ward of Night 1 it waits this near, and does not strike
const VISIT_ODDS = 0.3;      // how likely at every roll somebody comes into the room of a player who has hidden for LONG_HIDE,
const VISITORS = ['cumshas', 'jeyan', 'shambler'];   // and who it can be
const SNIFF = 5;             // seconds it stands at the doors before it looks inside
const TOO_LONG = 'You have been in here too long. They will look here next.';
const CLEAR = 9;             // meters somebody up and about must be from the way out before the player is told to leave
const AT_DOORS = 1.6;        // meters from the way in
const PATROL = 0.7;          // how much of its speed Cumshas patrols at (enemies/entity.js)

// rooms the four of them like to start in
const HOMES = {
  peal: ['study'],
  sickle: ['kitchen', 'study', 'master', 'bath', 'parlor'],
  jeyan: ['kitchen'],
  cumshas: ['study', 'backhall', 'bath'],   // the far end of the house from the gate
  asleep: ['bath'],                         // until its hour: out of the way of tonight's errand
  stalker: ['hall', 'backhall'],
  screamer: ['parlor'],
  shambler: ['kitchen', 'parlor', 'bath', 'master'],
};

const d20 = () => 1 + Math.floor(Math.random() * 20);
const isHunter = (e) => e.type === 'cumshas';
export const isAfterPlayer = (e) => !!(e.aggro || e.hunting || e.mode === 'rush' || e.mode === 'windup' || e.mode === 'swing' || e.mode === 'charge');

// up and about, and not after anybody
const isIdle = (e) => e.alive && !(e.sleepT > 0) && !(e.fleeT > 0) && !isAfterPlayer(e) && (!e.brain || e.brain.mode === 'patrol');

export class Director {
  constructor(enemies, world) {
    this.enemies = enemies;
    this.world = world;
    this.night = 0;
    this.hour = 0;
    this.params = {};
    this.appeared = {};      // type -> the hour it first moved about tonight
    this._waiting = [];      // haunts that wait for a moment of the night
    this._moments = new Set();   // the moments that came
    this._rollT = 0;
    this._hiddenT = 0;       // how long the player has been in the hiding spot _hideSpot
    this._hideSpot = null;
    this._toldAt = 0;        // what _hiddenT was when the player was told to leave it, 0 until then
    this._search = null;     // { e, spot, at, t }: who is coming to look inside it, where it will stand, and how long it has
    this._looks = null;      // the odds of that tonight, until it has happened
    this._lured = null;      // { list, spot, t }: who is called away, to where, and for how much longer
  }

  // 12 AM: clear the house and put tonight's cast in it. player is { x, z }.
  begin(n, player) {
    this.enemies.clearAll();
    this.night = n;
    this.appeared = {};
    this._rollT = 0;
    this._hiddenT = this._toldAt = 0; this._hideSpot = this._search = null;
    this._looks = LOOKS_INSIDE[n] || null;
    this._lured = null;
    this._player = player;
    this._setLevels(0);
    for (const type of ['peal', 'sickle', 'jeyan', 'cumshas']) if (AI_LEVELS[n][type]) this._add(type);
    this._waiting = hauntsFor(n);
    this._moments.clear();
    this._haunts();
  }

  // the clock struck: everybody gets worse, and who slept until now wakes
  setHour(hour) {
    this._setLevels(hour);
    this._haunts(hour);
    const asleep = this.enemies.enemies.find((e) => isHunter(e) && e.sleepT === Infinity);
    if (asleep && this.params.cumshas) {
      asleep.sleepT = asleep.distToPlayerXZ({ playerPos: this._player }) < WAKE_CLOSE ? WAKE_GRACE : 0;
      asleep.activate();
      this._rollT = 0;
    }
  }

  // a moment of the night came: 'errand' or 'key'
  moment(name) { this._haunts(name); }

  _setLevels(hour) {
    this.hour = hour;
    for (const type of ['peal', 'sickle', 'jeyan', 'cumshas']) this.params[type] = paramsFor(type, levelAt(this.night, type, hour));
    for (const e of this.enemies.enemies) this._tune(e);
  }

  // hand a creature its numbers for this hour
  _tune(e) {
    const p = this.params[e.type];
    if (!p) return;
    e.tune = p;
    if (e.type === 'peal') e.speed = p.driftSpeed;
    else if (e.type === 'jeyan') e.speed = p.walkSpeed;
    else if (isHunter(e)) {
      e.setNight(this.night);
      Object.assign(e.brain, { range: p.sightRange, coneDeg: p.sightConeDeg, confirmSecs: p.confirmSecs, searchPatience: p.searchSecs });
      e.senseRange = p.sightRange;
    }
  }

  // ---------------------------------------------------------------- arrivals
  _add(type, { room = null, sleep = START_SLEEP } = {}) {
    const reach = room ? { gap: ROOM_GAP } : type === 'peal' ? { gap: PEAL_GAP } : type === 'cumshas' ? { walk: HUNTER_WALK } : {};
    const at = this._startSpot(room ? [room] : HOMES[type === 'cumshas' && !this.params.cumshas ? 'asleep' : type], reach);
    const e = this.enemies.spawnType(type, at.x, at.z);
    e.sleepT = sleep;
    e.attackCd = e._lastCd = FIRST_BLOW;
    if (type === 'peal') {
      // thrown back by a ward or by its own strike, it stays gone for a while
      const pushBack = e.pushBack.bind(e);
      e.pushBack = (x, z) => { pushBack(x, z); e.sleepT = this.params.peal.awaySecs; };
    }
    if (type === 'sickle') { e.sleepT = 0; e.interfereT = this._sickleGap(); }   // it never touches the player
    if (isHunter(e)) {
      // with no level yet it stands asleep in the house until its hour
      e.sleepT = this.params.cumshas ? HUNTER_SLEEP : Infinity;
      if (this.params.cumshas) e.activate();
    }
    this._tune(e);
    return e;
  }

  _haunts(moment) {
    if (moment !== undefined) this._moments.add(moment);
    const due = this._waiting.filter((h) => [h.after ?? []].flat().every((m) => this._moments.has(m)));
    this._waiting = this._waiting.filter((h) => !due.includes(h));
    for (const h of due) for (let i = 0; i < h.count; i++) {
      if (h.type === 'screamer') {
        const { x, z } = this.world.parlorWardrobe.position;
        this.enemies.spawnType('screamer', x, z).hideIn(this.world.parlorWardrobe);
      } else this._add(h.type, { room: h.room, sleep: h.type === 'stalker' ? TALL_ONE_SLEEP : START_SLEEP }).attackDamage *= h.power || 1;
    }
  }

  // A free spot for a creature: at least `gap` meters from the player, out of
  // their sight, and a walk of at least `walk` meters away. In one of `rooms`
  // when they have one, else anywhere it can walk to the player from.
  _startSpot(rooms, { gap = START_GAP, walk = 0 } = {}) {
    const { world } = this, { x, z } = this._player, R = 0.6;   // room for the biggest of them
    const all = Object.keys(world.rooms), door = world.nav.nearestFree(x, z, 0.3) || { x, z };   // the player may be in a wardrobe
    let best = null, most = -1;
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const from = i < SPAWN_TRIES / 4 ? rooms : all;
      const p = world.spawnPoint(from[Math.floor(Math.random() * from.length)], R);
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > most) { most = d; best = p; }
      if (d < gap || world.los(p.x, p.z, x, z)) continue;
      const path = world.pathDistance(p.x, p.z, door.x, door.z, 0.3);
      if (path >= walk && (path < Infinity || from === rooms)) return p;
    }
    return best;
  }

  // ---------------------------------------------------------------- every frame
  // facts: { wards } this night. ctx is the frame's context.
  update(dt, ctx, facts) {
    // a wardrobe stands against a wall: from inside it the nearest floor can be the next room's
    this._player = ctx.player.hidden && ctx.player.hideSpot ? ctx.player.hideSpot.enter : ctx.playerPos;
    this._keepAway(dt, ctx);
    for (const e of this.enemies.enemies) {
      const tonight = !!this.params[e.type];   // false for one that only the dev keys brought in
      if (tonight && e.type === 'peal') this._peal(e, ctx.playerPos, facts);
      else if (tonight && e.type === 'sickle') this._sickle(e);
      else if (tonight && e.type === 'jeyan') this._jeyan(e);
      else if (tonight && isHunter(e)) this._hunter(e, ctx.state);
      if (!(e.sleepT > 0) && !(e.type in this.appeared) && e.type !== 'sickle' && !e.doorstep) this.appeared[e.type] = this.hour;
    }
    this._countHiding(dt, ctx);
    if (this._search) this._lookInside(dt, ctx);
    this._roam(dt, ctx.playerPos, ctx.state.hidden);
  }

  // Peal keeps its distance while it is thrown off, needs a moment in reach
  // before it strikes, and before the first ward of Night 1 only waits close by.
  _peal(e, p, { wards }) {
    const q = this.params.peal, away = () => Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
    const lesson = this.night === 1 && !wards;
    const least = e.sleepT > 0 ? PEAL_AWAY : lesson ? LESSON_GAP : 0, d = away();
    if (d < least && d > 0.01) {
      e.pos.x = p.x + (e.pos.x - p.x) / d * least;
      e.pos.z = p.z + (e.pos.z - p.z) / d * least;
    }
    if (lesson || away() > e.attackRange + 0.5) e.attackCd = q.strikeSecs;
  }

  // Jeyan gets its breath back after a charge before it can rear up again, and
  // after a swing: the next one would kill before anybody could move
  _jeyan(e) {
    e.speed = this.params.jeyan.walkSpeed * (this._calledAway(e) ? 2 : 1);
    if (e.mode === 'idle' && e.attackCd > (e._lastCd || 0)) { e.mode = 'recover'; e.recoverT = 0; }
    e._lastCd = e.attackCd;
    if (e.mode === 'recover' && e._lastMode !== 'recover') e.recoverT = Math.max(e.recoverT, this.params.jeyan.restSecs);
    e._lastMode = e.mode;
  }

  // Cumshas: its pace, and one chance to run for somebody who lived through a blow
  _hunter(e, state) {
    const { huntSpeed, patrolSpeed } = this.params.cumshas;
    e.speed = e.hunting ? huntSpeed : (this._calledAway(e) ? huntSpeed : patrolSpeed) / PATROL;   // it runs to a noise
    if (e.attackCd > (e._lastCd || 0)) { e.stagger = RECOIL; state.stamina = 100; }
    e._lastCd = e.attackCd;
  }

  _sickleGap() { return this.params.sickle.gapSecs * (0.8 + Math.random() * 0.2); }

  // the calm between two of Sickle's bursts
  _sickle(e) {
    if (e.interfering && !('sickle' in this.appeared)) this.appeared.sickle = this.hour;
    if (e._burst && !e.interfering) e.interfereT = this._sickleGap();
    e._burst = e.interfering;
  }

  // Stepping out for a moment does not start the count again; another place does.
  _countHiding(dt, { state, player, hud }) {
    const spot = state.hidden ? player.hideSpot : null;
    if (this._toldAt && spot !== this._hideSpot) hud.withdraw(TOO_LONG);
    if (spot && spot !== this._hideSpot) { this._hideSpot = spot; this._hiddenT = this._toldAt = 0; return; }
    this._hiddenT = Math.max(0, this._hiddenT + (spot ? dt : -dt));
    if (this._hiddenT < LONG_HIDE) this._toldAt = 0;
    else if (spot && this._untold() && this._wayOutClear(spot.enter)) { this._toldAt = this._hiddenT; hud.message(TOO_LONG, 6); }
  }

  // tonight the player is told before anybody comes to look, and has not been yet
  _untold() { return !!(this._looks && this._looks.told && !this._toldAt); }

  // nobody who walks the house would see the player step out, or stand close by
  _wayOutClear({ x, z }) {
    return !this.enemies.enemies.some((e) => VISITORS.includes(e.type) && e.alive && !(e.sleepT > 0)
      && (Math.hypot(e.pos.x - x, e.pos.z - z) < CLEAR || this.world.los(e.pos.x, e.pos.z, x, z)));
  }

  // It comes to the hiding place itself, stands there and listens, and then it knows.
  // Whoever has left by then is not found.
  _lookInside(dt, { state, player }) {
    const s = this._search, { e, spot } = s;
    if (!state.hidden || player.hideSpot !== spot || !isIdle(e) || this._lured) { this._search = null; return; }
    if (Math.hypot(e.pos.x - spot.enter.x, e.pos.z - spot.enter.z) > AT_DOORS) { e._patrol = e._patrol || s.at; return; }
    if (!s.t) this.enemies.audio.doorAt(spot.pos.x, spot.pos.z, 'creak');
    s.t += dt;
    spot.listened = s.t;                                // seen from inside: the doors stir, a shadow crosses (hide.js)
    e._restT = 1;                                       // it stays,
    e.faceToward(spot.pos.x, spot.pos.z, dt, 4);        // and faces the doors
    if (s.t < SNIFF) return;
    e._saw = player.lookedIn = spot;
    if (e.brain) e.brain.sighted(spot.pos.x, spot.pos.z);
    this._looks = this._search = null;
  }

  // on the last night the player has to come out then
  _lastHour() { return this.night === FRENZY.night && this.hour >= FRENZY.hour - 1; }

  // Every ROAM_ROLL_SECS while Cumshas patrols, a d20 at or under its level sends
  // it to a room next to the player's. It is never told where in it, or that it is
  // right. And somebody who has hidden in one place for LONG_HIDE may get a visit.
  _roam(dt, p, hidden) {
    this._rollT += dt;
    if (this._rollT < ROAM_ROLL_SECS) return;
    this._rollT = 0;
    const room = this.world.roomAt(p.x, p.z), send = (e, spot) => { if (spot) { e._patrol = spot; e._restT = 0; } };

    const hunter = this.enemies.enemies.find((e) => isHunter(e) && isIdle(e) && !(this._search && this._search.e === e));
    if (hunter && roamsToPlayer(levelAt(this.night, 'cumshas', this.hour), d20())) send(hunter, this.nextTo(room, hunter));
    if (!hidden || this._search || this._hiddenT < LONG_HIDE || this._untold() || this._lastHour()) return;
    const inside = this._hiddenT >= Math.max(FOUND_HIDE, this._toldAt + FOUND_HIDE - LONG_HIDE) && this._looks && Math.random() < this._looks.odds;
    if (!inside && Math.random() > VISIT_ODDS) return;
    const walkers = this.enemies.enemies.filter((e) => VISITORS.includes(e.type) && isIdle(e));
    const e = walkers[Math.floor(Math.random() * walkers.length)], spot = this._hideSpot;
    if (!e) return;
    if (!inside) { send(e, this.world.spawnPoint(room, e.radius)); return; }
    this._search = { e, spot, t: 0, at: this.world.nav.nearestFree(spot.enter.x, spot.enter.z, e.radius) || spot.enter };
    send(e, this._search.at);
  }

  // Something calls Jeyan and Cumshas away: whoever does not have the player in
  // front of them goes to the room farthest from the player's whole way to (x, z),
  // and looks about there for `secs`. Returns where the noise was.
  lure(x, z, secs) {
    const { world } = this, p = this._player, R = 0.6;
    const from = world.nav.nearestFree(p.x, p.z, 0.3) || p;
    const path = world.nav.findPath(from.x, from.z, x, z, { radius: 0.3 });
    const way = [from, ...(path ? [path.points[path.points.length >> 1]] : []), { x, z }];
    let spot = null, most = -1;
    for (const name of Object.keys(world.rooms)) {
      const q = world.spawnPoint(name, R);
      if (!q) continue;
      const far = Math.min(...way.map((w) => world.pathDistance(w.x, w.z, q.x, q.z, 0.3)));
      if (far > most && far < Infinity) { most = far; spot = q; }
    }
    if (!spot) return null;
    for (const e of this.enemies.enemies) {
      if ((e.type !== 'jeyan' && !isHunter(e)) || e.sleepT > 0 || (e.brain ? e.brain.sees : isAfterPlayer(e))) continue;
      e._restT = 0;
      if (e.brain) e.brain.reset();
    }
    this._lured = { list: [], spot, t: secs };
    this._rollT = -secs;
    return spot;
  }

  _calledAway(e) { return !!this._lured && this._lured.list.includes(e); }

  // Until the time is up they keep to that room, all but one that has seen or heard
  // the player. One that has lost the player again, or only now wakes, goes there too.
  _keepAway(dt, ctx) {
    if (!this._lured) return;
    this._lured.t -= dt;
    if (this._lured.t <= 0) { this._lured = null; return; }
    this._lured.list = this.enemies.enemies.filter((e) => !(e.sleepT > 0)
      && (isHunter(e) ? e.brain.mode === 'patrol' : e.type === 'jeyan' && !isAfterPlayer(e) && !e.canSeePlayer(ctx)));
    for (const e of this._lured.list) e._patrol = { ...this._lured.spot };
  }

  // a free spot in one of the rooms beside `room` that this creature can walk to
  nextTo(room, e) {
    const doors = LINKS.filter((l) => l[0] === room || l[1] === room).map((l) => (l[0] === room ? l[1] : l[0]));
    for (let i = doors.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [doors[i], doors[k]] = [doors[k], doors[i]]; }
    for (const name of doors) {
      const p = this.world.spawnPoint(name, e.radius);
      if (p && this.world.pathDistance(e.pos.x, e.pos.z, p.x, p.z, e.radius) < Infinity) return p;
    }
    return null;
  }

  // ---------------------------------------------------------------- the figure
  // Someone stands at (x, z), looks at the player and is gone again. It cannot
  // touch anybody.
  figure(x, z, { fadeIn = 0.5, hold = 1.5, fadeOut = 0.5 } = {}) {
    const e = this.enemies.spawnType('stalker', x, z);
    let t = 0;
    e.behave = (dt, ctx) => {
      t += dt;
      const left = fadeIn + hold + fadeOut - t;
      e.opacity = 0.8 * Math.max(0, Math.min(1, t / fadeIn, left / fadeOut));
      e.mat.opacity = e.opacity;
      for (const m of e.faceMats) m.opacity = e.opacity;
      if (e.hairMat) e.hairMat.opacity = e.opacity;
      e.group.visible = e.opacity > 0.02;
      e.faceToward(ctx.playerPos.x, ctx.playerPos.z, dt, 8);
      if (left <= 0) e.removeMe = true;
    };
    e.takeDamage = () => { t = Math.max(t, fadeIn + hold + fadeOut * (1 - e.opacity / 0.8)); };   // shot, it goes at once
    this.appeared.stalker = this.appeared.stalker ?? this.hour;
    return e;
  }
}
