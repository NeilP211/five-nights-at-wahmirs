// night.js - runs the five nights of core/nights2.js. A night goes from 12 AM to
// 6 AM on the clock. Its errand has to be done by then: with it done the player
// has to last until six, and then it is dawn, a save and the next night. Without
// it the house keeps them and the night is played again. A catch puts everything
// back to 12 AM (retryNight). On Night 5 the cellar gate gives at five, and the
// walk down the stairs is the win (main.js).
//
// The clock only runs while the player can act: not behind a card, a note or the
// pause menu. The beats of a night (a figure in the hall, the house changing,
// the lamps failing) are the _on... and _beat... methods below.

import * as THREE from 'three';
import {
  NIGHTS, FINAL_NIGHT, newNightFacts, errandProgress, objectiveFor, outcomeAt,
  makeSnapshot, applySnapshot, restock, studyOpens, STUDY_NOT_YET, canDescend,
} from './core/nights2.js';
import { NightClock, timeLabel } from './core/clock.js';
import { holdGate } from './core/nights.js';
import { restoreWorld } from './worldstate.js';
import { resolveTarget, roomName } from './targets.js';
import { GATE_HOLDS } from './player.js';

const DAWN_SECS = 6;         // the dawn card, with a line from Cumbert to read
const REPLAY_SECS = 5;       // "The house keeps you"
const LAMPS_OUT_SECS = 14;   // how long the lamps stay out when the breaker trips
const CLOCK_AT = { x: -2.5, z: 0.9 };   // the grandfather clock in the foyer
const FOYER_GATE = { x: 5.5, z: 3.5 };
const LAST_STEPS_SECS = 8;   // Night 5: how long past six somebody beyond the gate has to get down the stairs
const LURE_HOUR = 4.25;      // Night 5: Cumbert draws them off, and at half past, with the way clear, he says to cross (core/lessons.js)
const HALL_LAMPS = [-9.6, -14.6];       // where along the hall a figure can be seen
const CHANGED_FROM = 4;      // the first night that begins in the changed house
const TONIGHTS_KEY = { 2: 'studyKey', 3: 'cellarKey' };

export class NightManager {
  constructor(deps) {
    Object.assign(this, deps); // state, world, enemies, hud, cumbert, phone, player, camera, audio, save
    this.active = false;
    this.nightStart = null;     // the snapshot a retry goes back to
    this.onRestore = null;      // flow.js: called after a snapshot is put back
    this.transitioning = false; // the card at the end of a night is up
    this._transT = 0;
    this.ending = null;         // 'dawn' or 'replay' while transitioning
    this.clock = new NightClock({ onHour: (h) => this._onHour(h) });
    this.tonight = newNightFacts();
    this.errandHour = null;     // when tonight's errand was finished
    this._figureSeen = false;
    this._fwd = new THREE.Vector3();
    this._lamps = new Map();    // every lamp -> { on, base, strength } as the house starts
    this._knowLamps();
    this._watchHands();
  }

  // Start the run at night n (1 for a new game, the saved night for a continue).
  begin(n = 1) {
    this.active = true;
    this._figureSeen = false;
    this.cumbert.newRun();
    this.startNight(n);
  }

  // 12 AM of night n
  startNight(n) {
    const st = this.state, def = NIGHTS[n];
    st.night = n;
    this.transitioning = false; this.ending = null;
    this.clock.start(n);
    this.tonight = newNightFacts();
    this.errandHour = null;
    this._wards0 = this.enemies.wards;
    this._keyed = this._rebooting = false;
    this._lateT = 0;
    this._lampsT = 0;
    this._lured = false;
    this._eventHour = n > 1 && n < FINAL_NIGHT ? 2 + Math.floor(Math.random() * 3) : 0;   // one mishap, at 2, 3 or 4
    this._creakT = 8;

    this._setHouse(n >= CHANGED_FROM);
    st.phoneSabotage = 0;
    this.phone.rebooting = false;
    this.phone.lower();
    this.hud.phonePip(false);
    this._placePlayer(def.spawn);
    st.health = st.maxHealth; st.stamina = 100; st.phoneBattery = 100; st.wardCharge = 100;
    st.flashlightOn = true;
    restock(st);
    this.player.damageFlash = 0;

    // what a retry and CONTINUE go back to
    this.nightStart = makeSnapshot(st);
    if (this.save) this.save.startNight(this.nightStart);

    this.player.story.hide();   // a restart from the pause menu can come with a note open
    this.hud.clearNotices();
    this.hud.showNightCard('NIGHT ' + n, def.sub);
    this.cumbert.startNight(n);
    this.cumbert.say(def.intro);
    this.enemies.director.begin(n, this.camera.position);
    this._sync();
  }

  _placePlayer({ room, yaw }) {
    const c = room === 'foyer' ? this.world.playerStart.pos : this.world.roomCenter(room);
    const pos = this.world.nav.nearestFree(c.x, c.z, 0.45) || c;
    this.player.respawn(pos.x, pos.z, yaw);
  }

  // RETRY NIGHT, RESTART NIGHT and a night the house keeps: the inventory and
  // the house go back to how this night began, and it starts again.
  // Under the dawn card tonight is won and saved already: that begins the next one.
  retryNight() {
    if (!this.active || !this.nightStart) return false;
    if (this.ending === 'dawn') { this.startNight(this.state.night + 1); return true; }
    applySnapshot(this.state, this.nightStart);
    this.state.dead = false; this.state.caught = false;
    if (this.onRestore) this.onRestore();
    this.startNight(this.state.night);
    return true;
  }

  // the name callers used before the death card: the same retry
  onDeath() { return this.retryNight(); }

  // ------------------------------------------------------------- the errand
  // everything the rules read, as they are right now
  facts() {
    const st = this.state;
    return {
      ...this.tonight,
      pealWards: this.enemies.wards - this._wards0,
      notesRead: st.notesRead, items: st.items, doorsUnlocked: st.doorsUnlocked,
      hour: this.clock.hour, dead: st.dead || st.caught,
    };
  }

  errandDone() { return errandProgress(this.state.night, this.facts()).done; }

  keyInHand() { return !!this.state.items[TONIGHTS_KEY[this.state.night]]; }

  // The player's hands: what E was pressed on, for what leaves no trace of
  // tonight in the state: a letter read again, and the key tried in the gate.
  _watchHands() {
    const { player, state } = this, tryInteract = player.tryInteract.bind(player);
    player.tryInteract = () => {
      const it = player.hidden ? null : player.nearInteract;
      if (it && it.taken) return;   // E twice in one slow frame: it is in the pocket already
      tryInteract();
      if (!this.active || !it) return;
      if (it.type === 'note' && it.noteId === 'study') this.tonight.letterRead = true;
      if (it.type !== 'gate' || !state.items.cellarKey || !it.door.locked) return;
      this.tonight.gateTried = true;
    };
  }

  // keep the locks, the objective, the clock on the HUD and the phone's header true
  _sync() {
    const st = this.state, n = st.night, facts = this.facts();
    // shut to somebody struck down this very frame as well: a run never ends both ways
    holdGate(facts.dead || (n === FINAL_NIGHT && !canDescend(n, this.clock.hour)));
    const study = this.world.doors.find((d) => d.id === 'study');
    if (study && study.locked) {
      const early = st.items.studyKey && !studyOpens(n, st.items);   // then its own key is no use to it
      study.lockedBy = early ? null : 'studyKey';
      study.lockedLine = early ? STUDY_NOT_YET : null;
    }
    const { line, target } = objectiveFor(n, facts, this.clock);
    st.objective = line;
    this.hud.setObjective({ text: line, ...resolveTarget(this.world, target) });
    this.hud.setClock(this.clock.label);
    const p = this.camera.position;
    this.phone.setHeader({ clock: this.clock.label, objective: line, room: roomName(this.world.roomAt(p.x, p.z)) });
  }

  // ------------------------------------------------------------- every frame
  update(dt, ctx) {
    if (!this.active || ctx.state.reading) return;
    if (this.transitioning) {
      this._transT -= dt;
      if (this._transT <= 0) this._nextNight();
      return;
    }
    if (this.hud.cardUp()) return;

    const st = this.state;
    if (st.phoneUp) this.tonight.phoneRaised = true;
    if (this._rebooting && !this.phone.rebooting && this.phone.rebootT <= 0) this.tonight.rebooted = true;
    this._rebooting = this.phone.rebooting;
    this.clock.update(dt);

    const facts = this.facts();
    if (this.keyInHand() && !this._keyed) { this._keyed = true; this._onKey(); }
    if (this.errandHour === null && errandProgress(st.night, facts).done) this._onErrand();
    this.enemies.director.update(dt, ctx, { wards: facts.pealWards });
    this._beats(dt);
    this._sync();

    const outcome = outcomeAt(st.night, facts, this.clock);
    if ((outcome === 'dawn' || outcome === 'replay') && !this._onTheWayOut(dt)) this._endNight(outcome);
  }

  // Six strikes with the gate open and the player already past it: a few seconds to go down.
  _onTheWayOut(dt) {
    const p = this.camera.position;
    this._lateT += dt;
    return this._lateT < LAST_STEPS_SECS && this.state.night === FINAL_NIGHT && this.state.doorsUnlocked.has('gate') && this.world.roomAt(p.x, p.z) === 'stair';
  }

  _endNight(outcome) {
    const st = this.state, n = st.night, { step } = errandProgress(n, this.facts());
    this.transitioning = true; this.ending = outcome;
    this.enemies.clearAll();
    this.phone.lower();
    st.phoneSabotage = 0; st.entityNear = 0; st.threatNear = 0;
    this.cumbert.flush();
    this.hud.clearNotices();
    if (outcome === 'dawn') {
      this._transT = DAWN_SECS;
      // the save is written now, so quitting under the dawn card keeps the night
      if (this.save) {
        this.save.recordErrand(n, this.errandHour);
        this.save.startNight(restock({ ...makeSnapshot(st), n: n + 1 }));
      }
      this.audio.dawn();
      this.hud.showCard({
        kind: 'dawn', duration: DAWN_SECS,
        lines: [{ label: 'Cumbert', text: NIGHTS[n].dawn }],
        stats: { Night: `${n} of ${FINAL_NIGHT}`, Errand: `done at ${timeLabel(Math.min(this.errandHour, 5.99))}` },
      });
    } else {
      this._transT = REPLAY_SECS;
      if (this.save) this.save.recordReplay();
      this.audio.stinger('drone');
      this.hud.showCard({ kind: 'replay', duration: REPLAY_SECS, lines: step ? [{ label: 'Not done', text: step.line }] : [] });
    }
  }

  _nextNight() {
    this.audio.startAmbient();   // six strikes outlast the card: the rest of them are not for midnight
    if (this.ending === 'dawn') this.startNight(this.state.night + 1);
    else this.retryNight();
  }

  // ------------------------------------------------------------- the beats
  // The clock struck: the grandfather clock says so, the creatures get worse.
  _onHour(h) {
    const n = this.state.night;
    this.audio.clockStrike(h, CLOCK_AT.x, CLOCK_AT.z);
    if (h >= 6) return;
    this.enemies.director.setHour(h);
    if (h === this._eventHour) this._mishap();
    if (n === FINAL_NIGHT && h === 5) this._gateGives();
  }

  // the last step of tonight's errand is done
  _onErrand() {
    this.errandHour = this.clock.hour;
    this.enemies.director.moment('errand');
    this.hud.toast('Errand done');
  }

  // the key tonight is about was taken: on Night 2 the kitchen wakes, on Night 3 the whole house
  _onKey() {
    if (this.state.night === 3) { this._houseChanges(); return; }
    this.enemies.director.moment('key');
    this.audio.stinger('reveal');
    const { x, z } = this.world.roomCenter('kitchen');
    this.audio.playAt('shamblerAlert', x, 1.4, z);
  }

  _beats(dt) {
    // the house creaks to itself, more often as the nights deepen
    this._creakT -= dt;
    if (this._creakT <= 0) {
      const n = this.state.night, rooms = ['kitchen', 'study', 'master', 'bath', 'nursery', 'parlor'];
      this._creakT = Math.max(5, 16 - n * 2) + Math.random() * 10;
      const p = this.world.randomPoint(rooms[Math.floor(Math.random() * rooms.length)]);
      this.audio.ambientPunctuation(p.x, p.z);
    }
    if (this._lampsT > 0) {
      this._lampsT -= dt;
      if (this._lampsT <= 0) this._lampsBack();
    }
    this._hallFigure();
    if (this.state.night === FINAL_NIGHT && !this._lured && this.clock.hour >= LURE_HOUR) this._cumbertLures();
  }

  // Night 5, a quarter past four: Cumbert makes a noise far from the way to the gate,
  // and they go to look
  _cumbertLures() {
    this._lured = true;
    const at = this.enemies.director.lure(FOYER_GATE.x, FOYER_GATE.z, (5 - LURE_HOUR) * this.clock.hourSecs);
    if (at) this.audio.playAt('jeyanCrash', at.x, 1.4, at.z);
  }

  // Nights 1 and 2, once a run: someone under one of the hall's lamps while the
  // player looks down it. A door slams, and there is nobody there.
  _hallFigure() {
    const n = this.state.night, p = this.camera.position;
    if (this._figureSeen || n > 2 || (n === 1 && this.clock.hour < 1)) return;
    if (Math.abs(p.x) > 1.6 || p.z > 6 || p.z < -10 || this.player.hidden || this.phone.up) return;
    if (this.camera.getWorldDirection(this._fwd).z > -0.94) return;
    const z = HALL_LAMPS.find((lamp) => p.z - lamp > 8 && this.world.los(p.x, p.z, 0, lamp));
    if (z === undefined) return;
    this._figureSeen = true;
    this.enemies.director.figure(0, z);
    this.audio.duckAmbient(0.06, 0.2, 3);
    this.audio.stinger('sting');
    this.audio.doorAt(0, -26, 'slam');
  }

  // Night 3, the cellar key: the study door slams, the lamps die, and what lay
  // in the kitchen is not there any more.
  _houseChanges() {
    if (this._lampsT > 0) this._lampsBack();
    this._knowLamps();
    this.world.applyChange();
    this.enemies.director.moment('key');
    this._slam((d) => d.id === 'study');
    this.audio.duckAmbient(0, 0.8, 4);
    this.audio.stinger('drone');
    this.hud.message('The house exhales. Something heavy shifts in the dark behind you.', 6, { urgent: true });
  }

  // once a night, on the hour: the breaker trips, or the doors slam
  _mishap() {
    if (Math.random() < 0.5) {
      this._knowLamps();
      this._lampsWere = this.world.lights.map((lamp) => [lamp, lamp.on]);
      for (const lamp of this.world.lights) lamp.on = false;
      this._lampsT = LAMPS_OUT_SECS;
      this.audio.click();
      this.audio.duckAmbient(0.1, 0.4, 3);
      this.hud.message('Every lamp in the house goes out at once.');
    } else this._slam(() => true);
  }

  _lampsBack() {
    this._lampsT = 0;
    for (const [lamp, on] of this._lampsWere) lamp.on = on || lamp.on;   // one lit since, in a study just opened, stays lit
  }

  // shut the open doors that match, unless somebody stands in the doorway
  _slam(match) {
    const bodies = [this.camera.position, ...this.enemies.positions()];
    for (const d of this.world.doors) {
      if (d.closed || d.locked || d.sealed || d.isGate || !match(d)) continue;
      const x = d.isH ? d.c : d.fixed, z = d.isH ? d.fixed : d.c;
      if (bodies.some((p) => Math.hypot(p.x - x, p.z - z) < 1.3)) continue;
      this.world.closeDoor(d);
      this.audio.doorAt(x, z, 'slam');
    }
  }

  // Night 5, five o'clock: the gate gives, everything wakes, and Cumbert stands
  // in the arch to the hall.
  _gateGives() {
    this.hud.withdraw(GATE_HOLDS);   // not true any more
    this.audio.stinger('reveal');
    this.audio.doorAt(7, 3.5, 'unlock');
    this.cumbert.manifest(0, -0.6, 12);
  }

  // ------------------------------------------------------------- the house
  // remember how each lamp starts, before anything here touches it (one or two are
  // only built once the furniture they stand on is there)
  _knowLamps() {
    for (const lamp of this.world.lights) if (!this._lamps.has(lamp)) this._lamps.set(lamp, { on: lamp.on, base: lamp.base, strength: lamp.def.strength });
  }

  _restoreLamps() {
    this._knowLamps();
    for (const [lamp, { on, base, strength }] of this._lamps) {
      if (lamp.base !== base) lamp.base = base;
      lamp.handle.setStrength(strength);   // setting its base may have turned it up
      lamp.on = on;
    }
    if (this.state.doorsUnlocked.has('study')) this.world.enterStudy();
  }

  // The house as this night finds it, the same after a dawn, a retry and a
  // CONTINUE: before or after it changed, what was not taken in its place, the
  // doors shut, every lamp and the gate's chain back.
  _setHouse(changed) {
    this.world.tidy();
    restoreWorld(this.world, this.state);
    for (const d of this.world.doors) if (!d.sealed) d.rattle = Math.max(d.rattle, 1e-3);   // a door that was put back is only drawn again once it moves
    this.world.changed = changed;
    for (const r of this.world.dressing.conditional) r.group.visible = r.item.when === (changed ? 'changed' : 'unchanged');
    this._restoreLamps();
    const gate = this.world.doors.find((d) => d.isGate);
    for (const link of gate.chain || []) link.visible = gate.locked;   // back round the bars once it is locked again
  }
}
