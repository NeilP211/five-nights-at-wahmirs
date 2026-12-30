// night.js - the five nights. Each night has an errand that advances the
// escape; finishing it earns the dawn, a save and the next night. The named
// cast escalates each night (Night 1 is a near-tutorial; by Night 5 all of them
// are in play and Cumshas hunts hard). A catch is not the end: the death card
// offers RETRY NIGHT, which puts the player and the house back the way this
// night began. Reaching the cellar stairs on Night 5 is the win.

import * as THREE from 'three';
import { NIGHTS, nightDone } from './core/nights.js';
import { NIGHTS as PLAN, makeSnapshot, applySnapshot } from './core/nights2.js';
import { restoreWorld } from './worldstate.js';
import { resolveTarget, roomName } from './targets.js';

// What the HUD asks for on each night, a step at a time, and where it points
// (targets as in core/nights2.js). These follow tonight's rules in
// core/nights.js; the night clock and its errands will take this over.
const ERRANDS = {
  1: [{ line: 'Read the note on the stand in the foyer', target: 'note:intro', done: (st) => st.notesRead.size >= 1 }],
  2: [{ line: 'Take the study key from the master bedroom dresser', target: 'pickup:studyKey', done: (st) => st.items.studyKey }],
  3: [
    { line: 'Unlock the study door, off the back hall', target: 'door:study', done: (st) => st.doorsUnlocked.has('study') },
    { line: 'Take the cellar key from the study desk', target: 'pickup:cellarKey', done: (st) => st.items.cellarKey },
  ],
  4: [{ line: 'Carry the cellar key back to the foyer', target: 'foyer', done: () => false }],
  5: [
    { line: 'Open the cellar gate in the foyer', target: 'gate', done: (st) => st.doorsUnlocked.has('gate') },
    { line: 'Go down the cellar stairs', target: 'stair', done: () => false },
  ],
};
const DAWN_SECS = 3;         // the dawn card, then the next night's card cuts in

// A night never starts with a creature in the player's face.
const START_GAP = 12;        // meters from the player, and out of sight, for every one of them
const PEAL_GAP = 18;         // Peal comes straight through the walls
const HUNTER_WALK = 18;      // meters Cumshas would have to walk: two rooms away or more
const START_SLEEP = 15;      // seconds before they stir
const HUNTER_SLEEP = 20;
const SPAWN_TRIES = 200;

export class NightManager {
  constructor(deps) {
    Object.assign(this, deps); // state, world, enemies, hud, cumbert, phone, player, camera, audio, save
    this.active = false;
    this.nightStart = null;     // the snapshot RETRY NIGHT goes back to
    this.onRestore = null;      // flow.js: called after a snapshot is put back
    this.transitioning = false;
    this._transT = 0;
    this._next = 1;
    this._tmp = new THREE.Vector3();
  }

  // start the run at night n (1 for a new game, the saved night for a continue)
  begin(n = 1) {
    this.active = true;
    this.enemies.directorEnabled = false;   // the night director drives all spawns now
    this.startNight(n, { first: n === 1, reposition: true });
  }

  startNight(n, opts = {}) {
    this.state.night = n;
    const def = NIGHTS[n];
    this.transitioning = false;

    // clear threats, reset the phone; reposition only on night 1 / death respawn
    this.enemies.clearAll();
    this.state.phoneSabotage = 0;
    this.phone && this.phone.lower();
    if (opts.reposition) {
      // never a room where the errand is already done, and never facing a wall
      const { room, yaw } = PLAN[n].spawn;
      const c = room === 'foyer' ? this.world.playerStart.pos : this.world.roomCenter(room);
      const pos = this.world.nav.nearestFree(c.x, c.z, 0.45) || c;
      this.player.respawn(pos.x, pos.z, yaw);
    }
    this.state.health = this.state.maxHealth;
    this.state.battery = 100; this.state.phoneBattery = 100; this.state.stamina = 100;
    this.state.wardCharge = 100;

    // what RETRY NIGHT and CONTINUE go back to
    this.nightStart = makeSnapshot(this.state);
    if (this.save) this.save.startNight(this.nightStart);

    this.hud.showNightCard('NIGHT ' + n, def.sub);
    this._showObjective();
    this.cumbert.flush();
    if (def.intro) this.cumbert.say(def.intro);
    if (opts.first) this.cumbert.startTutorial();

    this._spawnCast(def.cast, n);
  }

  _spawnCast(cast, n) {
    const add = (type, rooms, opts) => {
      const p = this._startSpot(rooms, opts), e = this.enemies.spawnType(type, p.x, p.z);
      e.sleepT = START_SLEEP;
      return e;
    };
    for (const token of cast) {
      if (token === 'peal') {
        const e = add('peal', ['study'], { gap: PEAL_GAP });
        e.speed = 1.15 + (n - 1) * 0.18; e.warnDist = 9;
      } else if (token === 'sickle') {
        add('sickle', ['kitchen', 'study', 'master', 'bath', 'parlor']).sleepT = 0;   // it never touches the player
      } else if (token === 'jeyan') {
        add('jeyan', ['kitchen']);
      } else if (token === 'cumshas') {
        const e = add('cumshas', ['backhall'], { walk: HUNTER_WALK });
        e.sleepT = HUNTER_SLEEP;
        e.setNight(n); e.activate();
      }
    }
    // lesser haunts (faded remnants) to keep rooms populated, scaling with night
    const haunts = Math.min(4, n);
    for (let i = 0; i < haunts; i++) add('shambler', [['dining', 'kitchen', 'parlor', 'master'][i % 4]]);
    if (n >= 2) add('stalker', ['hall', 'backhall']);
    if (n === 3) {
      const { x, z } = this.world.parlorWardrobe.position;
      this.enemies.spawnType('screamer', x, z).hideIn(this.world.parlorWardrobe);
    } else if (n > 3) add('screamer', ['parlor']);
  }

  // A free spot for a creature at a night start: at least `gap` meters from the
  // player, out of their sight, and a walk of at least `walk` meters away. In one
  // of `rooms` when they have one, else anywhere it can walk to the player from.
  _startSpot(rooms, { gap = START_GAP, walk = 0 } = {}) {
    const { world } = this, { x, z } = this.camera.position, R = 0.6;   // room for the biggest of them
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

  // RETRY NIGHT and RESTART NIGHT: the inventory and the house go back to how
  // this night began, and it starts again.
  retryNight() {
    if (!this.active || !this.nightStart) return false;
    applySnapshot(this.state, this.nightStart);
    restoreWorld(this.world, this.state);
    this.state.dead = false; this.state.caught = false;
    if (this.onRestore) this.onRestore();
    this.startNight(this.state.night, { reposition: true });
    return true;
  }

  // the name callers used before the death card: the same retry
  onDeath() { return this.retryNight(); }

  // the step of tonight's errand still to do, on the HUD and the phone
  _showObjective() {
    const st = this.state, steps = ERRANDS[st.night] || [];
    const step = steps.find((s) => !s.done(st)) || steps[steps.length - 1];
    if (!step) return;
    st.objective = step.line;
    this.hud.setObjective({ text: step.line, ...resolveTarget(this.world, step.target) });
    if (this.phone && this.phone.setHeader) {
      const p = this.camera.position;
      this.phone.setHeader({ objective: step.line, room: roomName(this.world.roomAt(p.x, p.z)) });
    }
  }

  update(dt, ctx) {
    if (!this.active) return;
    if (ctx.state.reading) return;   // a note is open: the night and its dawn wait for it
    if (this.transitioning) {
      this._transT -= dt;
      if (this._transT <= 0) { this.transitioning = false; this.startNight(this._next, { reposition: false }); }
      return;
    }
    this._showObjective();
    const def = NIGHTS[this.state.night];
    if (!def) return;

    // distant shrieks punctuate the night (more often as the nights deepen)
    this._shriekT = (this._shriekT == null ? 8 : this._shriekT) - dt;
    if (this._shriekT <= 0) {
      const n = this.state.night;
      this._shriekT = Math.max(5, 16 - n * 2) + Math.random() * 10;
      const room = ['kitchen', 'study', 'master', 'bath', 'nursery', 'parlor'][Math.floor(Math.random() * 6)];
      const p = this.world.randomPoint(room);
      this.audio && this.audio.shriek && this.audio.shriek(p.x, p.z, 0.4 + n * 0.05);
    }

    const facts = {
      notesRead: ctx.state.notesRead.size,
      items: ctx.state.items,
      room: ctx.world.roomAt(ctx.camera.position.x, ctx.camera.position.z),
      won: ctx.state.won,
    };
    if (nightDone(this.state.night, facts)) {
      if (this.state.night >= 5) return;          // night 5 done == won, handled by descend()
      // dawn: survived the night
      this.transitioning = true; this._transT = DAWN_SECS; this._next = this.state.night + 1;
      this.enemies.clearAll();
      this.state.phoneSabotage = 0;
      // the save is written now, so quitting under the dawn card keeps the night
      if (this.save) this.save.startNight({ ...makeSnapshot(this.state), n: this._next, battery: 100 });
      this.hud.showCard({ kind: 'dawn', duration: DAWN_SECS });
      this.cumbert.flush();
      this.cumbert.say('Morning. You made it. Rest while the light holds - it never holds long here.');
      this.audio && this.audio.cumbertChime && this.audio.cumbertChime();
    }
  }
}
