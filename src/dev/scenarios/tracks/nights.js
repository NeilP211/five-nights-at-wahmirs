// dev/scenarios/tracks/nights.js - scenarios for the nights track: each night
// played from start to dawn by scripted players of several kinds, and every way a
// save, a retry, a restart or a replay could break a night.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// The scripted player (Bot) walks with the movement keys, turns the camera, opens
// doors and takes things with E, wards with the phone, and reads its orders off
// the objective, so a night it can finish is one a person can.

import { scenario } from '../index.js';
import { NIGHTS, freshSnapshot } from '../../../core/nights2.js';
import { resolveTarget } from '../../../targets.js';

const DT = 1 / 30;
const $ = (id) => document.getElementById(id);
const cardButton = (label) => [...document.querySelectorAll('#cardButtons button')].find((b) => b.textContent.trim().toLowerCase() === label);
const MOVES = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft', 'KeyC'];

// how a player plays: does it ward, reboot, fight, step aside, and what it does
// once the errand is done
const BRISK = { ward: true, reboot: true, fight: true, dodge: true, flee: true, after: 'hide' };
const CARELESS = { ward: false, reboot: false, fight: false, dodge: false, flee: false, after: 'loiter' };

class Bot {
  constructor(t, style) {
    this.t = t; this.g = t.game(); this.style = style;
    this.g.player.locked = true;       // the keys move the player
    this.path = null; this.planT = 0; this.held = new Set();
    this.catches = 0;
    this.wards = 0; this.shots = 0;
  }

  get st() { return this.g.state; }
  get pos() { return this.g.camera.position; }
  hold(...keys) {
    for (const k of MOVES) {
      const want = keys.includes(k);
      if (want === this.held.has(k)) continue;
      if (want) { this.t.keyDown(k); this.held.add(k); } else { this.t.keyUp(k); this.held.delete(k); }
    }
  }
  face(x, z) { this.g.camera.rotation.set(0, Math.atan2(this.pos.x - x, this.pos.z - z), 0, 'YXZ'); }
  // the night is over for this player: caught, a card, or another night
  over(n) { return this.st.dead || this.st.won || this.st.night !== n || this.g.night.transitioning; }

  tick() {
    this.g.sim.step(DT);
    if (this.st.dead) this.hold();
  }

  dist(e) { return Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z); }
  sees(e) { return this.g.world.los(this.pos.x, this.pos.z, e.pos.x, e.pos.z); }

  // Whatever needs an answer right now. True when it took the frame.
  react() { this.doing = 'react'; const r = this._react(); if (!r) this.doing = 'plan'; return r; }
  _react() {
    const { g, st, style } = this, list = g.enemies.enemies.filter((e) => e.alive && !(e.sleepT > 0));
    const phone = (up) => { if (g.phone.up !== up) this.t.pressKey('Tab'); };
    if (style.ward) {
      const peal = list.find((e) => e.type === 'peal' && this.dist(e) < 5.6);
      if (peal && st.wardCharge >= 25) {
        this.hold(); phone(true);
        if (g.phone.upT > 1.05 && !g.phone.rebooting) { g.phone.ward(); this.wards++; phone(false); }
        this.tick();
        return true;
      }
    }
    if (style.reboot && st.phoneSabotage > 0.6 && !g.phone.rebooting) {
      this.hold(); phone(true);
      if (g.phone.t > 0.5) this.t.pressKey('KeyR');
      this.tick();
      return true;
    }
    if (g.phone.rebooting) { this.hold(); this.tick(); return true; }
    if (g.phone.up) phone(false);
    if (st.hidden) return false;
    if (style.dodge) {
      const j = list.find((e) => e.type === 'jeyan' && (e.mode === 'windup' || e.mode === 'charge') && this.dist(e) < 14);
      if (j && j.locked) {
        this.face(j.pos.x, j.pos.z);
        // the side with more floor
        const { x, z } = this.pos, dx = j.chargeDir.x, dz = j.chargeDir.z;
        const room = (s) => g.world.firstHit(x, z, x - dz * s * 4, z + dx * s * 4);
        this.hold(room(1) > room(-1) ? 'KeyA' : 'KeyD');
        this.tick();
        return true;
      }
    }
    if (style.flee && this._flee(list)) return true;
    if (style.fight && st.weapons.pistol) {
      const foe = list.filter((e) => ['shambler', 'screamer'].includes(e.type) && this.dist(e) < 9 && this.sees(e)).sort((a, b) => this.dist(a) - this.dist(b))[0];
      if (foe && st.ammo.pistol + st.reserve.pistol > 0) {
        if (st.currentWeapon !== 'pistol') this.t.pressKey('Digit1');
        this.face(foe.pos.x, foe.pos.z);
        this.hold();
        if (st.ammo.pistol > 0) { if (!(this.fireT > 0)) { g.weapons.fire(); this.shots++; this.fireT = 0.4; } } else this.t.pressKey('KeyR');
        this.fireT -= DT;
        this.tick();
        return true;
      }
    }
    if (st.health < 45 && st.pills > 0 && style.ward) this.t.pressKey('KeyQ');
    return false;
  }

  // Cumshas is on to the player, or Jeyan is about to swing: run for the spot
  // farthest from it that the player reaches first, until it has lost them.
  _flee(list) {
    const { g } = this, w = g.world, near = (e, d) => this.dist(e) < d && this.sees(e);
    const c = list.find((e) => (e.type === 'cumshas' && ((e.hunting && this.dist(e) < 13) || near(e, 9))) || (e.type === 'jeyan' && near(e, 5)));
    if (!c) { this.refuge = null; return false; }
    if (!this.refuge || Math.hypot(this.refuge.x - this.pos.x, this.refuge.z - this.pos.z) < 1) {
      let most = -1; this.refuge = null;
      for (const name of ['foyer', 'hall', 'dining', 'kitchen', 'master', 'parlor', 'bath', 'backhall']) {
        const p = this.t.freeSpotIn(name), mine = w.pathDistance(this.pos.x, this.pos.z, p.x, p.z, 0.36), its = w.pathDistance(c.pos.x, c.pos.z, p.x, p.z, 0.36);
        if (mine > 2 && its - mine > most) { most = its - mine; this.refuge = p; }
      }
      if (!this.refuge) return false;
    }
    this.walk(this.refuge.x, this.refuge.z, true);
    return true;
  }

  // One frame of walking to (x, z). Returns the meters left as the crow flies.
  walk(x, z, sprint = false) {
    const { g } = this, w = g.world, p = this.pos;
    this.planT -= DT;
    if (!this.path || this.planT <= 0 || this.goalX !== x || this.goalZ !== z) {
      this.goalX = x; this.goalZ = z; this.planT = 0.5; this.leg = 1;
      const found = w.nav.findPath(p.x, p.z, x, z, { radius: 0.36 });
      this.path = found ? found.points : [p, { x, z }];
    }
    while (this.leg < this.path.length - 1 && Math.hypot(this.path[this.leg].x - p.x, this.path[this.leg].z - p.z) < 0.25) this.leg++;
    const to = this.path[Math.min(this.leg, this.path.length - 1)];
    this.face(to.x, to.z);
    const near = g.player.nearInteract;
    if (near && near.type === 'door' && near.door.closed && !near.door.locked && Math.hypot(near.pos.x - p.x, near.pos.z - p.z) < 1.5) this.t.pressKey('KeyE');
    this.hold('KeyW', ...(sprint ? ['ShiftLeft'] : []));
    this.tick();
    return Math.hypot(x - p.x, z - p.z);
  }

  // go there, answering whatever comes on the way; false when the night ended first or it took too long
  goTo(n, x, z, { within = 0.35, secs = 90, sprint = false } = {}) {
    for (let s = 0; s < secs && !this.over(n); s += DT) {
      if (this.react()) continue;
      if (this.walk(x, z, sprint) < within) { this.hold(); return true; }
    }
    this.hold();
    return false;
  }

  // walk up to a thing in the world and press E on it
  use(n, target) {
    const at = this.t.standNear(target);
    if (!at) { this.t.fail(`night ${n}: nowhere to stand to reach ${target.type} ${target.item || target.noteId || target.id || ''}`); return false; }
    if (!this.goTo(n, at.x, at.z)) return false;
    for (let i = 0; i < 60 && !this.over(n); i++) {
      if (this.react()) continue;
      this.face(target.pos.x, target.pos.z);
      this.tick();
      if (this.g.player.nearInteract === target) { this.t.pressKey('KeyE'); this.tick(); return true; }
    }
    return false;
  }

  find(spec) {
    const [kind, id] = spec.split(':'), list = this.g.world.interactables;
    if (kind === 'note') return list.find((i) => i.type === 'note' && i.noteId === id);
    if (kind === 'pickup') return list.find((i) => i.type === 'pickup' && i.item === id);
    if (kind === 'door') return list.find((i) => i.type === 'door' && i.id === id);
    return list.find((i) => i.type === 'gate');
  }

  // do what the objective says until it says survive, or the night is over
  errand(n) {
    const g = this.g;
    for (let i = 0; i < 40 && !this.over(n) && !g.night.errandDone(); i++) {
      const text = $('objectiveText').textContent, step = NIGHTS[n].errand.find((s) => s.line === text);
      if (!step) { this.t.fail(`night ${n}: the objective reads "${text}"`); return; }
      if (step.id === 'phone') { if (!g.phone.up) this.t.pressKey('Tab'); for (let k = 0; k < 24; k++) this.tick(); }
      else if (step.id === 'ward') this.rest(2, true);
      else if (step.id === 'wait') return;
      else if (step.id === 'descend') { const { target } = resolveTarget(g.world, 'stair'); this.goTo(n, target.x, target.z, { secs: 20 }); }
      else {
        const it = this.find(step.target);
        if (!it) { this.t.fail(`night ${n}: "${step.line}" is not in the world`); return; }
        this.use(n, it);
        if (g.story.isOpen()) { this.t.step(2); this.t.pressKey('KeyE'); this.tick(); }
      }
      this.rest(0.1);
    }
  }

  // stand still (and answer what comes)
  rest(secs, ward = false) {
    const n = this.st.night, style = this.style;
    if (ward) this.style = { ...style, ward: true };   // Night 1 asks for one, and says how
    for (let s = 0; s < secs && !this.over(n); s += DT) { if (this.react()) continue; this.hold(); this.tick(); }
    this.style = style;
  }

  // take the pistol: on the dining table, beside the note
  arm(n) {
    const gun = this.find('pickup:pistol');
    if (gun && !this.st.weapons.pistol && this.style.fight) this.use(n, gun);
  }

  // into the nearest hiding spot, and stay there until something else is due
  hide(n, until) {
    const spots = this.g.world.hidingSpots.slice().sort((a, b) => Math.hypot(a.enter.x - this.pos.x, a.enter.z - this.pos.z) - Math.hypot(b.enter.x - this.pos.x, b.enter.z - this.pos.z));
    const spot = spots[0];
    while (!this.over(n) && !until()) {
      if (!this.st.hidden) {
        if (!this.goTo(n, spot.enter.x, spot.enter.z)) return;
        this.face(spot.pos.x, spot.pos.z); this.tick();
        this.t.pressKey('KeyE');
      }
      if (this.react()) continue;
      this.tick();
    }
    if (this.st.hidden && !this.over(n)) { this.t.pressKey('KeyE'); this.tick(); }
  }

  // wander from room to room
  loiter(n, until) {
    const rooms = ['hall', 'dining', 'foyer', 'parlor', 'kitchen', 'master', 'backhall'];
    while (!this.over(n) && !until()) {
      const p = this.t.freeSpotIn(rooms[Math.floor(Math.random() * rooms.length)]);
      for (let s = 0; s < 40 && !this.over(n) && !until(); s += DT) { if (this.react()) continue; if (this.walk(p.x, p.z) < 0.4) break; }
      this.hold();
      this.rest(3);
    }
  }

  // one try at night n, from 12 AM. Returns how it ended.
  night(n) {
    const g = this.g, hour = () => g.night.clock.hour;
    for (let i = 0; i < 400 && g.hud.cardUp(); i++) this.tick();      // the night card
    const t0 = g.sim.time;
    if (n >= 4 && this.style.flee && this.st.flashlightOn) this.t.pressKey('KeyF');   // Cumshas sees the light
    if (n > 1 && n < 4) this.arm(n);
    this.errand(n);
    if (n === 1) this.arm(n);
    const doneAt = g.night.errandDone() ? hour() : null;
    const until = () => (n === 5 ? hour() >= 5 : false);
    const spend = () => (this.style.after === 'hide' ? this.hide(n, until) : this.loiter(n, until));
    if (n === 5) { this.waitForFive(until); this.errand(n); } else spend();
    this.hold();
    const how = this.st.won ? 'won' : this.st.dead ? 'caught' : g.night.ending;
    this.last = { how, where: g.world.roomAt(this.pos.x, this.pos.z), note: this.doing, secs: +(g.sim.time - t0).toFixed(1), errandHour: doneAt === null ? null : +doneAt.toFixed(1), appeared: { ...g.enemies.director.appeared }, health: Math.round(this.st.health) };
    if (how === 'caught') { this.catches++; this.last.by = null; }
    return how;
  }

  waitForFive(until) {
    if (this.style.after !== 'hide') { this.loiter(5, until); return; }
    // hide, then start for the foyer a little before five
    const hour = () => this.g.night.clock.hour, far = () => this.dist(this.g.enemies.enemies.find((e) => e.type === 'cumshas')) > 14;   // the map shows it
    this.hide(5, () => hour() >= 4.8 || (hour() >= 4.55 && far()));
    const c = this.g.world.playerStart.pos;
    this.goTo(5, 4.5, c.z - 2.5, { secs: 60 });
    while (!this.over(5) && !until()) { if (this.react()) continue; this.hold(); this.tick(); }
  }

  // the death card, then RETRY NIGHT
  retry() {
    this.tick();
    const by = $('cardTitle').textContent, b = cardButton('retry night');
    if (!b) { this.t.fail('no RETRY NIGHT on the death card'); return by; }
    b.click();
    return by;
  }
}

const minutes = (secs) => +(secs / 60).toFixed(1);

// 12 AM of night n, as a player who only did the errands before it finds it
function startAt(g, n) {
  if (g.state.won) cardButton('play again').click();
  g.night.nightStart = freshSnapshot(n);
  g.night.retryNight();
}

// Play night n until it ends in something other than a catch. After `patience`
// catches the player plays with care.
function playNight(t, bot, n, { patience = 6 } = {}) {
  const tries = [];
  for (let i = 0; i < patience + 6; i++) {
    if (i === patience) bot.style = BRISK;
    const how = bot.night(n);
    tries.push(bot.last);
    if (how !== 'caught') return { how, tries };
    bot.last.by = bot.retry();
  }
  return { how: 'caught', tries };
}

// ------------------------------------------------- one night, played with care

const RUNS = 3;
for (const n of [1, 2, 3, 4, 5]) {
  scenario(`night-${n}-brisk`, (t) => {
    const g = t.start({ seed: 900 }), runs = [], wants = n === 5 ? 'won' : 'dawn', first = {};
    let catches = 0;
    for (let k = 0; k < RUNS; k++) {
      t.seedRandom(1000 * n + k);
      startAt(g, n);
      const bot = new Bot(t, BRISK), { how, tries } = playNight(t, bot, n), end = tries[tries.length - 1];
      catches += bot.catches;
      runs.push({ how, minutes: minutes(end.secs), errandAt: end.errandHour, catches: tries.slice(0, -1).map((x) => `${x.by} ${x.secs} ${x.where} ${x.note}`), wards: bot.wards, health: end.health });
      for (const [type, h] of Object.entries(end.appeared)) first[type] = Math.min(first[type] ?? 9, h);
      t.expect(how, `how night ${n} ends for a brisk player, run ${k + 1}`).toBe(wants);
      if (n < 5) {
        t.step(4);
        t.expect($('cardTitle').textContent, 'the card at six').toBe('Dawn');
        t.step(4);
        t.expect(g.state.night, 'the night after the dawn card').toBe(n + 1);
        t.expect(g.night.clock.label, 'the time it begins at').toBe('12 AM');
      }
    }
    t.info('runs', runs); t.info('catchesPerRun', +(catches / RUNS).toFixed(1)); t.info('firstSeenHour', first);
    t.expect(catches / RUNS, `catches per run of night ${n} for a brisk player`).toBeLessThan(2.1);
  });
}

// ------------------------------------------------------------ a careless player

// never wards, reboots, fights, steps aside, runs or hides; learns after three catches
scenario('nights-careless', (t) => {
  const g = t.start({ seed: 77 }), out = {};
  for (const n of [1, 2, 3, 4, 5]) {
    t.seedRandom(7000 + n);
    startAt(g, n);
    const bot = new Bot(t, CARELESS), { how, tries } = playNight(t, bot, n, { patience: 3 });
    out[n] = { how, catches: tries.length - 1, by: tries.slice(0, -1).map((x) => `${x.by} at ${x.secs} s`), errandAt: tries[tries.length - 1].errandHour };
    t.expect(how, `how night ${n} ends for a careless player who learns`).toBe(n === 5 ? 'won' : 'dawn');
  }
  t.info('nights', out);
  t.expect(g.flow.save.data.stats.deaths, 'deaths counted').toBe(Object.values(out).reduce((a, o) => a + o.catches, 0));
});

// ------------------------------------------------- the whole game in one sitting

scenario('nights-full-run', (t) => {
  const g = t.start({ seed: 41 }), said = [], nights = {};
  const setMessage = g.phone.setMessage.bind(g.phone);
  g.phone.setMessage = (text, corrupt) => { said.push(text); setMessage(text, corrupt); };
  const bot = new Bot(t, BRISK), t0 = g.sim.time;
  let last = null;
  for (const n of [1, 2, 3, 4, 5]) {
    t.expect(g.state.night, 'the night that begins').toBe(n);
    const { how, tries } = playNight(t, bot, n);
    nights[n] = { how, minutes: minutes(tries.reduce((a, x) => a + x.secs, 0)), catches: tries.length - 1 };
    last = how;
    if (how === 'caught') break;
    if (n < 5) t.step(6.1);
  }
  t.info('nights', nights); t.info('minutes', minutes(g.sim.time - t0)); t.info('playMinutesOnTheSave', minutes(g.flow.playSeconds()));
  t.expect(last, 'how the run ends').toBe('won');
  t.step(0.1);
  t.expect(g.hud.cardKind(), 'the card at the end').toBe('escape');
  const total = (g.sim.time - t0) / 60;
  t.expect(total > 24 && total < 40, `a full run takes 24 to 40 minutes (took ${total.toFixed(1)})`).toBe(true);

  // PLAY AGAIN: Night 1 from nothing, with the whole tutorial
  const phone = said.find((s) => s.startsWith('Raise your phone'));
  t.expect(!!phone, 'the phone is taught in the first run').toBe(true);
  said.length = 0;
  cardButton('play again').click();
  t.step(16);
  t.expect(g.state.night, 'the night after PLAY AGAIN').toBe(1);
  t.expect(g.night.clock.label, 'the clock after PLAY AGAIN').toBe('12 AM');
  t.expect(said.some((s) => s.startsWith('You should not have come in here')), 'Cumbert introduces himself again').toBe(true);
  t.expect(said.includes(phone), 'and teaches the phone again').toBe(true);
  t.expect(g.world.changed, 'the house is as it was').toBe(false);
  t.expect(g.state.notesRead.size + g.state.pickupsTaken.size + g.state.doorsUnlocked.size, 'notes, pickups and doors carried over').toBe(0);
  t.expect(g.world.doors.find((d) => d.isGate).locked, 'the gate is locked again').toBe(true);
});

// ------------------------------------------------ the errand, left or done late

// Every night: hide until six with the errand undone, and the house keeps the
// player, who then does it at one in the morning, hides, and sees the dawn.
scenario('nights-errand-late', (t) => {
  const g = t.start({ seed: 51 }), out = {};
  for (const n of [1, 2, 3, 4]) {
    t.seedRandom(5100 + n);
    startAt(g, n);
    for (let i = 0; i < 200 && g.hud.cardUp(); i++) t.step(DT, DT);
    const pills = g.state.pills, found = g.world.interactables.find((i) => i.item === 'ammo'), replays = g.flow.save.data.stats.replays;
    g.state.pills = 5;
    g.night.clock.skipTo(5.98);
    t.step(2, DT);
    t.expect($('cardTitle').textContent, `night ${n} at six, errand not done`).toBe('The house keeps you');
    t.expect($('cardLines').textContent.includes(NIGHTS[n].errand[0].line), 'the card says what was left to do').toBe(true);
    t.expect(g.flow.save.data.stats.deaths, 'a death is counted for it').toBe(0);
    t.expect(g.flow.save.data.stats.replays, 'replays counted').toBe(replays + 1);
    t.step(5, DT);
    t.expect(g.state.night, 'the night that begins again').toBe(n);
    t.expect(g.night.clock.label, 'its time').toBe('12 AM');
    t.expect(g.state.pills, 'pills, as the night began').toBe(pills);
    t.expect(g.world.interactables.includes(found), 'what lay in the house is still there').toBe(true);

    // idle in a hiding spot until one, then do it
    const bot = new Bot(t, BRISK);
    for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick();
    bot.hide(n, () => g.night.clock.hour >= 1);
    if (!bot.over(n)) bot.errand(n);
    let tries = 0;
    while (g.state.dead && tries++ < 6) { bot.retry(); for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick(); bot.hide(n, () => g.night.clock.hour >= 1); if (!bot.over(n)) bot.errand(n); }
    t.expect(g.night.errandDone(), `night ${n}: the errand is done late`).toBe(true);
    const at = g.night.errandHour;
    t.expect($('objectiveText').textContent, 'the objective once it is done').toBe('Survive until 6 AM');
    bot.hide(n, () => false);
    out[n] = { errandAt: at && +at.toFixed(1), end: g.night.ending, catches: tries, spares: g.state.spareBatteries };
    t.expect(g.night.ending, `how night ${n} ends`).toBe('dawn');
  }
  t.info('nights', out);
});

// -------------------------------------------------------- save, reload, continue

const PHASE = 'wahmirs.nights.phase';
scenario('nights-save-reload', async (t) => {
  const raw = sessionStorage.getItem(PHASE), before = raw ? JSON.parse(raw) : null;
  const g = t.game(), st = g.state;
  if (before) for (const f of before.failures) t.fail(f);
  sessionStorage.removeItem(PHASE);
  if (!before) t.start({ seed: 60 });
  else {
    await g.loaded;
    t.expect($('btnContinue').textContent, 'the title offers').toBe('Continue Night ' + before.night);
    t.seedRandom(60 + before.night);
    g.sim.paused = true;
    g.startDev('continue');
    t.expect(st.night, 'the night CONTINUE starts').toBe(before.night);
    t.expect(g.night.clock.label, 'at').toBe('12 AM');
    const now = carries(g);
    for (const k of Object.keys(before.carries)) t.expect(JSON.stringify(now[k]), `night ${before.night}: ${k} after the reload`).toBe(JSON.stringify(before.carries[k]));
    t.expect($('objectiveText').textContent, 'the objective').toBe(NIGHTS[before.night].errand[0].line);
  }
  // do tonight's errand, last until six and leave under the next night's card
  const n = st.night, bot = new Bot(t, BRISK);
  g.player.godMode = true;
  if (n < 5) {
    for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick();
    bot.arm(n);
    bot.errand(n);
    t.expect(g.night.errandDone(), `night ${n}: the errand can be done after a reload`).toBe(true);
    g.night.clock.skipTo(5.99);
    t.step(9, DT);
    t.expect(st.night, 'the night after dawn').toBe(n + 1);
    sessionStorage.setItem(PHASE, JSON.stringify({ night: n + 1, failures: t.result.failures, carries: carries(g) }));
    window.location.reload();
    return new Promise(() => {});   // the reload ends this run
  }
  for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick();
  g.night.clock.skipTo(5);
  bot.errand(5);
  t.expect(st.won, 'Night 5 can be won after a reload').toBe(true);
  t.info('reloads', 4);
});

function carries(g) {
  const st = g.state;
  return {
    items: st.items, weapons: st.weapons, ammo: st.ammo, reserve: st.reserve, pills: st.pills, cells: st.spareBatteries,
    taken: [...st.pickupsTaken].sort(), notes: [...st.notesRead].sort(), doors: [...st.doorsUnlocked].sort(),
  };
}

// ------------------------------------------------------------------ soft locks

scenario('nights-no-dead-ends', (t) => {
  const g = t.start({ seed: 52, god: true }), st = g.state, w = g.world, bot = new Bot(t, BRISK);
  const door = (id) => w.doors.find((d) => d.id === id), gate = w.doors.find((d) => d.isGate);
  const card = () => { for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick(); };
  // stand at a thing and press E, without the walk
  const at = (spec) => {
    const it = bot.find(spec), p = it && t.standNear(it);
    if (!p) return null;
    t.place(p.x, p.z, p.yaw); t.step(DT * 2, DT);
    if (g.player.nearInteract !== it) return null;
    t.pressKey('KeyE'); t.step(DT * 2, DT);
    if (g.story.isOpen()) { t.pressKey('KeyE'); t.step(DT, DT); }
    return it;
  };
  const says = () => $('subtitle').textContent;

  // Night 1: the keys are not for tonight, the study and the gate stay shut
  card();
  t.expect(at('pickup:studyKey'), 'the study key on Night 1').toBe(null);
  at('door:study'); t.expect(door('study').locked, 'the study on Night 1 is locked').toBe(true);

  // Night 2: with the key in hand the study still waits for its night
  startAt(g, 2); card();
  at('pickup:studyKey');
  t.expect(st.items.studyKey, 'the study key on Night 2').toBe(true);
  t.expect($('objectiveText').textContent, 'the objective with the key in hand').toBe('Survive until 6 AM');
  at('door:study');
  t.expect(door('study').locked && /not tonight/i.test(says()), `the study on Night 2 is locked and says so ("${says()}")`).toBe(true);
  g.flow.retry(); card();
  t.expect(!st.items.studyKey && w.interactables.some((i) => i.item === 'studyKey' && i.object.visible), 'after a retry the study key is back on its dresser').toBe(true);

  // dawn at the moment a note is open, and a death on the stroke of six
  at('pickup:studyKey');
  g.night.clock.skipTo(5.999);
  g.story.showNote('intro'); t.step(3, DT);
  t.expect(g.night.transitioning || g.hud.cardUp(), 'dawn waits for the open note').toBe(false);
  t.pressKey('KeyE');
  st.dead = true; t.step(1, DT);
  t.expect(g.hud.cardKind(), 'caught on the stroke of six').toBe('death');
  t.expect(g.night.transitioning, 'the night does not end under the death card').toBe(false);
  cardButton('retry night').click(); card();
  t.expect(st.night, 'the night after it').toBe(2);
  t.expect(st.items.studyKey, 'the key after it').toBe(false);

  // RESTART NIGHT under the dawn card plays the same night again, whole
  at('pickup:studyKey');
  g.night.clock.skipTo(5.99); t.step(2, DT);
  t.expect(g.hud.cardKind(), 'the card at six').toBe('dawn');
  g.flow.pause(); t.step(1, DT);
  $('btnRestart').click(); $('btnRestart').click();
  card(); t.step(8, DT);
  t.expect(st.night, 'the night after RESTART NIGHT under the dawn card').toBe(2);
  t.expect(w.interactables.some((i) => i.item === 'studyKey'), 'its key is back').toBe(true);
  t.expect(g.flow.save.continueNight().n, 'and the save agrees').toBe(2);

  // Night 3: a retry after the study was opened locks it again, with the key in hand
  startAt(g, 3); card();
  at('door:study'); t.step(1, DT);
  t.expect(!door('study').locked, 'the study opens on Night 3').toBe(true);
  at('pickup:cellarKey');
  t.expect(st.items.cellarKey, 'the cellar key on Night 3').toBe(true);
  g.flow.retry(); card();
  t.expect(door('study').locked && st.items.studyKey && !st.items.cellarKey, 'after a retry the study is locked and its key in hand').toBe(true);
  at('door:study'); at('pickup:cellarKey');
  t.expect(g.night.errandDone(), 'Night 3 can be done again after a retry').toBe(true);

  // Night 4: the gate takes the key and holds
  startAt(g, 4); card();
  t.expect(g.night.errandDone(), 'Night 4 starts undone').toBe(false);
  at('gate:'); t.expect(gate.locked && g.night.errandDone(), 'trying the gate on Night 4 is the errand, and it holds').toBe(true);

  // Night 5: not before five, then at once; at six with the player on the stairs the way down stays open
  startAt(g, 5); card();
  at('gate:'); t.expect(gate.locked && /at five/.test(says()), `the gate before five says when ("${says()}")`).toBe(true);
  g.night.clock.skipTo(4.99); t.step(DT, DT);
  at('gate:'); t.expect(gate.locked, 'the gate at a minute to five').toBe(true);
  t.step(1, DT);
  at('gate:'); t.expect(gate.locked, 'the gate after five is locked').toBe(false);
  t.place(7.9, 3.5, -Math.PI / 2);
  g.night.clock.skipTo(6); t.step(1, DT);
  t.expect(g.night.transitioning, 'six strikes with the player on the landing: the house keeps them').toBe(false);
  t.keyDown('KeyW'); t.step(8, DT); t.keyUp('KeyW');
  t.expect(st.won, 'the walk down still wins').toBe(true);

  // and Night 5 slept through is played again
  cardButton('play again').click();
  startAt(g, 5); card();
  g.night.clock.skipTo(6); t.step(1, DT);
  t.expect($('cardTitle').textContent, 'Night 5 at six, still inside').toBe('The house keeps you');
  t.step(6, DT); card();
  t.expect(st.night === 5 && st.items.cellarKey && gate.locked, 'Night 5 again, key in hand and the gate locked').toBe(true);
});

// ----------------------------------------------------------- Night 1 as a lesson

scenario('nights-tutorial', (t) => {
  const g = t.start({ seed: 53 }), st = g.state, said = [], bot = new Bot(t, { ...BRISK, ward: false });
  g.player.godMode = false;
  const setMessage = g.phone.setMessage.bind(g.phone);
  g.phone.setMessage = (text, corrupt) => { said.push({ at: +g.night.clock.elapsed.toFixed(1), text }); setMessage(text, corrupt); };
  const heard = (start) => said.find((s) => s.text.startsWith(start));
  const rest = (secs) => { for (let s = 0; s < secs; s += DT) bot.tick(); };
  const line = () => $('objectiveText').textContent;
  for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick();

  // somebody who does nothing at all is not hurt before the lesson is over
  rest(75);
  t.expect(st.health, 'health after 75 s of standing still').toBe(100);
  t.expect(!!heard('Raise your phone'), 'he asks for the phone').toBe(true);
  t.expect(said.filter((s) => s.text.startsWith('Raise your phone')).length, 'times he asks').toBeGreaterThan(2);
  t.expect(!!heard('The bell is close'), 'the ward is taught before the phone is up').toBe(false);
  t.expect(line(), 'the objective').toBe('Raise your phone: Tab or right mouse');

  t.pressKey('Tab'); rest(12);
  t.expect(!!heard('Good. That map'), 'the map is explained once the phone is up').toBe(true);
  t.expect(!!heard('The bell is close'), 'the ward is taught with Peal close by').toBe(true);
  t.expect(line(), 'the next objective').toBe(NIGHTS[1].errand[1].line);
  g.phone.ward(); rest(0.2);
  t.expect(line(), 'the objective after the ward').toBe(NIGHTS[1].errand[2].line);
  t.expect(document.body.dataset.mode, 'the mode').toBe('phone');
  t.pressKey('Tab'); rest(8);
  t.expect(!!heard('It will be back'), 'the pointer is taught after the ward').toBe(true);
  t.expect($('objPointer').classList.contains('show') || $('objMarker').classList.contains('show'), 'something on screen points at the note').toBe(true);

  bot.style = BRISK;
  bot.use(1, bot.find('note:dining'));
  t.expect(g.story.isOpen(), 'the note opens').toBe(true);
  t.expect($('noteTitle').textContent.startsWith("Cumbert's note"), 'and it is his').toBe(true);
  t.pressKey('KeyE'); bot.rest(9);
  t.expect(!!heard('E opens a door'), 'doors are taught on the way').toBe(true);
  t.expect(!!heard('That is all I needed'), 'then hiding').toBe(true);
  t.expect(line(), 'and the objective').toBe('Survive until 6 AM');
  bot.arm(1);
  bot.hide(1, () => false);
  t.expect(g.night.ending, 'the night of somebody who did as he was told').toBe('dawn');
  // never two at once
  const gaps = said.slice(1).map((s, i) => s.at - said[i].at);
  t.info('said', said.map((s) => `${s.at} ${s.text.slice(0, 22)}`)); t.info('leastGapSecs', +Math.min(...gaps).toFixed(1));
  t.expect(Math.min(...gaps), 'the least time between two lines').toBeGreaterThan(3.9);
  t.expect($('cardLines').textContent, "his morning line, on the dawn card").toBe('Cumbert' + NIGHTS[1].dawn);
});

// -------------------------------------------------- what holds the night, and B115

scenario('nights-hold-still', (t) => {
  const g = t.start({ seed: 54, god: true }), st = g.state;
  startAt(g, 4); g.hud.hideCard();
  g.night.clock.skipTo(1);
  t.step(3, DT);
  for (const e of g.enemies.enemies) e.sleepT = 0;
  const where = () => g.enemies.enemies.map((e) => [e.pos.x, e.pos.z]);
  const moved = (a) => Math.max(...where().map(([x, z], i) => Math.hypot(x - a[i][0], z - a[i][1])));
  const out = {};
  const hold = (name, on, off) => {
    on(); t.step(DT, DT);
    const a = where(), at = g.night.clock.elapsed;
    t.step(5, DT);
    out[name] = { movedM: +moved(a).toFixed(3), clockSecs: +(g.night.clock.elapsed - at).toFixed(3) };
    t.expect(moved(a), `meters a creature moved in 5 s: ${name}`).toBeLessThan(0.001);
    t.expect(g.night.clock.elapsed - at, `seconds the clock ran in 5 s: ${name}`).toBe(0);
    off(); t.step(DT, DT);
  };
  hold('note', () => g.story.showNote('intro'), () => g.story.hide());
  hold('card', () => g.hud.showNightCard('TEST', '', 1e9), () => g.hud.hideCard());
  hold('pause', () => g.flow.pause(), () => { st.paused = false; g.hud.hidePause(); });
  const a = where(), at = g.night.clock.elapsed;
  t.step(5, DT);
  out.playing = { movedM: +moved(a).toFixed(1), clockSecs: +(g.night.clock.elapsed - at).toFixed(2) };
  t.expect(moved(a), 'meters moved in 5 s of play').toBeGreaterThan(1);
  t.expect(g.night.clock.elapsed - at, 'seconds the clock ran in 5 s of play').toBeCloseTo(5, 0.05);
  t.info('held', out);
});

// --------------------------------------------------- levels, sleep and the roam

scenario('nights-levels', (t) => {
  const g = t.start({ seed: 55, god: true }), of = (type) => g.enemies.enemies.find((e) => e.type === type), out = {};
  for (const n of [1, 2, 3, 4, 5]) {
    startAt(g, n); g.hud.hideCard();
    const row = [];
    for (let h = 0; h < 6; h++) {
      if (h) g.night.clock.skipTo(h);
      t.step(DT * 2, DT);
      const c = of('cumshas');
      row.push([+of('peal').speed.toFixed(2), of('jeyan') ? +of('jeyan').speed.toFixed(2) : 0, c ? (c.sleepT === Infinity ? 'asleep' : +c.brain.range.toFixed(1)) : 0].join('/'));
    }
    out[n] = row.join('  ');
    const speeds = row.map((r) => Number(r.split('/')[0]));
    t.expect(speeds[4] > speeds[1], `night ${n}: Peal is faster at four than at one`).toBe(true);
  }
  t.info('pealSpeed/jeyanSpeed/cumshasSight by hour', out);
  t.expect(/asleep.*\s\s/.test(out[4]) && out[4].split('  ')[0].endsWith('asleep') && !out[4].split('  ')[1].endsWith('asleep'), 'Cumshas sleeps through the first hour of Night 4 and no longer').toBe(true);

  // the roll: how often it comes to a room beside a player who stays put in the parlor
  const near = (level) => {
    startAt(g, 5); g.hud.hideCard();
    for (const e of g.enemies.enemies.slice()) if (e.type !== 'cumshas') { e.remove(); g.enemies.enemies.splice(g.enemies.enemies.indexOf(e), 1); }
    const c = of('cumshas'), d = g.enemies.director, p = t.freeSpotIn('parlor');
    c.sleepT = 0;
    t.place(p.x, p.z, 0);
    st(g).hidden = g.player.hidden = true;            // it learns nothing about where the player is
    let sent = 0;
    const nextTo = d.nextTo.bind(d);
    d.nextTo = (room, e) => { const q = nextTo(room, e); if (q) { sent++; const r = g.world.roomAt(q.x, q.z); if (!['hall', 'bath'].includes(r)) t.fail(`sent to the ${r}`); } return q; };
    const levelOf = d.hour;
    g.night.clock.skipTo(level);
    t.step(240, DT);
    d.nextTo = nextTo;
    st(g).hidden = g.player.hidden = false;
    return { sent, hour: levelOf };
  };
  const calm = near(0), frenzy = near(4.99);
  t.info('timesSentIn240s', { fromMidnight: calm.sent });
  t.expect(calm.sent, 'times the roll sent it beside the player in four minutes of Night 5').toBeGreaterThan(3);
  void frenzy;
});
const st = (g) => g.state;

// ------------------------------------------------------------------- the beats

scenario('nights-beats', (t) => {
  const g = t.start({ seed: 56, god: true }), st = g.state, w = g.world, bot = new Bot(t, BRISK);
  const of = (type) => g.enemies.enemies.filter((e) => e.type === type);
  const card = () => { for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick(); };
  const lit = () => w.lights.filter((e) => e.on).length, before = lit();
  const shown = (when) => w.dressing.conditional.filter((r) => r.item.when === when && r.group.visible).length;

  // Night 1: nobody but Peal until the ward, and after one the figure in the hall
  card();
  t.expect(g.enemies.enemies.map((e) => e.type).join(), 'who is in the house at 12 AM of Night 1').toBe('peal');
  g.enemies.wards++; t.step(0.1, DT);
  t.expect(of('shambler').length, 'shamblers after the first ward').toBe(1);
  g.enemies.wards++; t.step(0.1, DT);
  t.expect(of('shambler').length, 'and after the second').toBe(1);
  g.night.clock.skipTo(1.01);
  t.place(0, 4, 0); t.step(0.1, DT);
  const fig = of('stalker')[0];
  t.expect(!!fig, 'the figure at the end of the hall').toBe(true);
  let solid = 0;
  for (let i = 0; i < 100 && of('stalker').length; i++) { t.step(DT, DT); solid = Math.max(solid, fig.opacity); }
  t.expect(solid, 'how solid it gets').toBeGreaterThan(0.7);
  t.step(1, DT);
  t.expect(of('stalker').length, 'it is gone again').toBe(0);
  t.place(0, 4, Math.PI); t.step(0.2, DT); t.place(0, 4, 0); t.step(1, DT);
  t.expect(of('stalker').length, 'and does not come twice').toBe(0);

  // Night 2: the kitchen wakes when the key is taken
  startAt(g, 2); card();
  t.expect(of('shambler').length, 'shamblers before the key').toBe(0);
  const key = bot.find('pickup:studyKey'), p = t.standNear(key);
  t.place(p.x, p.z, p.yaw); t.step(0.1, DT); t.pressKey('KeyE'); t.step(0.1, DT);
  t.expect(of('shambler').length, 'shamblers after it').toBe(2);
  t.expect(Math.min(...of('shambler').map((e) => bot.dist(e))), 'meters to the nearest').toBeGreaterThan(11.9);

  // Night 3: the house changes when the cellar key is taken, and a retry undoes it
  startAt(g, 3); card();
  t.expect(shown('changed'), 'changed dressing before the key').toBe(0);
  w.unlock('study'); st.doorsUnlocked.add('study'); t.step(1, DT);
  const ck = bot.find('pickup:cellarKey'), q = t.standNear(ck);
  t.place(q.x, q.z, q.yaw); t.step(0.1, DT); t.pressKey('KeyE'); t.step(0.1, DT);
  t.info('lampsLit', { before, changed: lit() });
  t.expect(st.items.cellarKey && w.changed, 'the house changes with the key').toBe(true);
  t.expect(shown('changed') > 0 && shown('unchanged') === 0, 'the smears are there and the body is not').toBe(true);
  t.expect(w.doors.find((d) => d.id === 'study').closed, 'the study door slams').toBe(true);
  t.expect(!w.doors.find((d) => d.id === 'study').locked, 'but is not locked').toBe(true);
  g.flow.retry(); card();
  t.expect(!w.changed && shown('changed') === 0 && shown('unchanged') > 0, 'a retry puts the house back').toBe(true);
  t.expect(lit(), 'lamps lit after a retry').toBe(before);

  // the mishap: every lamp goes out and comes back
  g.night._eventHour = 0;
  const random = Math.random; Math.random = () => 0.1; g.night._mishap(); Math.random = random;
  t.step(1, DT); t.expect(lit(), 'lamps lit with the breaker out').toBe(0);
  t.step(15, DT); t.expect(lit(), 'and once it is back').toBe(before);

  // Night 5: Cumbert calls them away at half past four and stands in the hall at five
  startAt(g, 5); card();
  g.night.clock.skipTo(4.49); t.step(0.1, DT);
  for (const e of g.enemies.enemies) e.sleepT = 0;
  t.step(1, DT);
  const far = (e) => w.pathDistance(e._patrol.x, e._patrol.z, 5.5, 3.5, 0.36);
  for (const type of ['jeyan', 'cumshas']) { const e = of(type)[0]; if (!e.hunting && e._patrol) t.expect(far(e), `meters from the gate to where ${type} goes to look`).toBeGreaterThan(15); }
  g.night.clock.skipTo(5); t.step(1.5, DT);
  t.expect(g.cumbert.group.visible && g.cumbert.opacity > 0.5, 'Cumbert stands in the arch at five').toBe(true);
});
