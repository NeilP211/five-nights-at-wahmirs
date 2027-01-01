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
  // down the sights at its chest, as somebody with a gun does: a level shot goes over a stooped head
  aim(e) {
    const face = e.actor ? e.actor.face(this._v ??= this.pos.clone()) : null, y = face ? face.y - 0.25 : e.aimY;
    this.g.camera.rotation.set(Math.atan2(y - this.pos.y, this.dist(e) || 1e-3), Math.atan2(this.pos.x - e.pos.x, this.pos.z - e.pos.z), 0, 'YXZ');
  }
  // the night is over for this player: caught, a card, or another night
  over(n) { return this.st.dead || this.st.caught || this.st.won || this.st.night !== n || this.g.night.transitioning; }

  tick() {
    this.g.sim.step(DT);
    if (this.st.dead || this.st.caught) this.hold();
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
        // the side with more floor, and no second thoughts
        const { x, z } = this.pos, dx = j.chargeDir.x, dz = j.chargeDir.z;
        const room = (s) => g.world.firstHit(x, z, x - dz * s * 4, z + dx * s * 4);
        this.side ??= room(1) > room(-1) ? 'KeyA' : 'KeyD';
        this.hold(this.side);
        this.tick();
        return true;
      }
      if (!j) this.side = null;
    }
    if (style.flee && this._flee(list)) return true;
    if (style.fight && st.weapons.pistol) {
      const foe = list.filter((e) => ['shambler', 'screamer'].includes(e.type) && this.dist(e) < 9 && this.sees(e)).sort((a, b) => this.dist(a) - this.dist(b))[0];
      if (foe && st.ammo.pistol + st.reserve.pistol > 0) {
        if (st.currentWeapon !== 'pistol') this.t.pressKey('Digit1');
        this.aim(foe);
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
      else if (step.id === 'ward') this.rest(2, { ward: true });
      else if (step.id === 'reboot') this.rest(2, { reboot: true });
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

  // stand still (and answer what comes, with a ward or a reboot in `asked`
  // because the errand asks for it, whatever the style)
  rest(secs, asked = {}) {
    const n = this.st.night, style = this.style;
    this.style = { ...style, ...asked };
    for (let s = 0; s < secs && !this.over(n); s += DT) { if (this.react()) continue; this.hold(); this.tick(); }
    this.style = style;
  }

  // take the pistol: on the dining table, beside the note
  arm(n) {
    const gun = this.find('pickup:pistol');
    if (gun && !this.st.weapons.pistol && this.style.fight) this.use(n, gun);
  }

  // nobody who walks within d meters: the phone's map shows them
  clear(d) { return !this.g.enemies.enemies.some((e) => e.alive && !(e.sleepT > 0) && !e.doorstep && !['peal', 'sickle', 'stalker'].includes(e.type) && this.dist(e) < d); }

  // into the nearest hiding spot, and stay there until something else is due and
  // the map is clear for `gap` meters (or it has waited half a minute for that)
  hide(n, until, gap = 10) {
    let waited = 0;
    const spots = this.g.world.hidingSpots.slice().sort((a, b) => Math.hypot(a.enter.x - this.pos.x, a.enter.z - this.pos.z) - Math.hypot(b.enter.x - this.pos.x, b.enter.z - this.pos.z));
    const spot = spots[0];
    while (!this.over(n)) {
      if (until() && (!this.st.hidden || this.clear(gap) || (waited += DT) > 30)) break;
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
    if (this.late) this.hide(n, () => hour() >= this.late);
    if (n > 1 && n < 4) this.arm(n);
    this.errand(n);
    if (n === 1) this.arm(n);
    const doneAt = g.night.errandDone() ? hour() : null;
    const until = () => (n === 5 ? hour() >= 5 : false);
    const spend = () => (this.style.after === 'hide' ? this.hide(n, until) : this.loiter(n, until));
    if (n === 5) { this.waitForFive(until); this.errand(n); } else spend();
    this.hold();
    const how = this.st.won ? 'won' : this.st.dead || this.st.caught ? 'caught' : g.night.ending;
    this.last = { how, where: g.world.roomAt(this.pos.x, this.pos.z), note: this.doing, secs: +(g.sim.time - t0).toFixed(1), errandHour: doneAt === null ? null : +doneAt.toFixed(1), appeared: { ...g.enemies.director.appeared }, health: Math.round(this.st.health) };
    if (how === 'caught') { this.catches++; this.last.by = null; }
    return how;
  }

  waitForFive(until) {
    if (this.style.after !== 'hide') { this.loiter(5, until); return; }
    // hide until Cumbert says to cross, then go, unless something stands right outside
    this.hide(5, () => this.g.night.clock.hour >= 4.52, 5);
    const by = this.t.standNear(this.find('gate:'));
    this.goTo(5, by.x, by.z, { secs: 60 });
    while (!this.over(5) && !until()) { if (this.react()) continue; this.hold(); this.tick(); }
  }

  // the death card, then RETRY NIGHT
  retry() {
    toDeathCard(this.t);
    const by = $('cardTitle').textContent, b = cardButton('retry night');
    if (!b) { this.t.fail('no RETRY NIGHT on the death card'); return by; }
    b.click();
    return by;
  }
}

// the catch scene plays first, where there is one
function toDeathCard(t) {
  for (let i = 0; i < 6 / DT && t.game().hud.cardKind() !== 'death'; i++) t.step(DT, DT);
}

// what the house does to the player in the middle of the very next frame
function struckNextFrame(g) {
  const update = g.enemies.update;
  g.enemies.update = (dt, ctx) => {
    g.enemies.update = update;
    update.call(g.enemies, dt, ctx);
    g.player.godMode = false; g.player.invuln = 0;
    g.player.takeDamage(1000, g.camera.position);
  };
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
  let last = null, clean = 0;
  for (const n of [1, 2, 3, 4, 5]) {
    t.expect(g.state.night, 'the night that begins').toBe(n);
    const { how, tries } = playNight(t, bot, n);
    nights[n] = { how, minutes: minutes(tries.reduce((a, x) => a + x.secs, 0)), caught: tries.slice(0, -1).map((x) => `${x.by} at ${x.secs} s`) };
    clean += tries[tries.length - 1].secs + 6;      // with the card it ends on
    last = how;
    if (how === 'caught') break;
    if (n < 5) t.step(6.1);
  }
  t.info('nights', nights); t.info('minutes', minutes(clean)); t.info('minutesWithTheCatches', minutes(g.sim.time - t0));
  t.expect(last, 'how the run ends').toBe('won');
  t.step(0.1);
  t.expect(g.hud.cardKind(), 'the card at the end').toBe('escape');
  const total = clean / 60;
  t.expect(total > 24 && total < 40, `a full run takes 24 to 40 minutes (took ${total.toFixed(1)})`).toBe(true);

  // PLAY AGAIN: Night 1 from nothing, with the whole tutorial
  said.length = 0;
  cardButton('play again').click();
  t.step(16);
  t.expect(g.state.night, 'the night after PLAY AGAIN').toBe(1);
  t.expect(g.night.clock.label, 'the clock after PLAY AGAIN').toBe('12 AM');
  t.expect(said.some((s) => s.startsWith('You should not have come in here')), 'Cumbert introduces himself again').toBe(true);
  t.expect(said.some((s) => s.startsWith('Raise your phone')), 'and teaches the phone again').toBe(true);
  t.pressKey('Tab'); t.step(14);
  t.expect(said.some((s) => s.startsWith('Good. That map')), 'and what he says only once a run').toBe(true);
  t.expect(g.world.changed, 'the house is as it was').toBe(false);
  t.expect(g.state.notesRead.size + g.state.pickupsTaken.size + g.state.doorsUnlocked.size, 'notes, pickups and doors carried over').toBe(0);
  t.expect(g.world.doors.find((d) => d.isGate).locked, 'the gate is locked again').toBe(true);
});

// ------------------------------------------------ the errand, left or done late

// The errand left undone at six: the house keeps the player, and the night begins
// again as it was. Then the player hides until one, does it, and sees the dawn.
for (const n of [1, 2, 3, 4]) {
  scenario(`night-${n}-errand-late`, (t) => {
    const g = t.start({ seed: 51 }), save = g.flow.save;
    t.seedRandom(5100 + n);
    startAt(g, n);
    for (let i = 0; i < 200 && g.hud.cardUp(); i++) t.step(DT, DT);
    const pills = g.state.pills, found = g.world.interactables.find((i) => i.item === 'ammo'), replays = save.data.stats.replays;
    g.state.pills = 5;
    g.night.clock.skipTo(5.98);
    t.step(2, DT);
    t.expect($('cardTitle').textContent, 'at six, errand not done').toBe('The house keeps you');
    t.expect($('cardLines').textContent.includes(NIGHTS[n].errand[0].line), 'the card says what was left to do').toBe(true);
    t.expect(save.data.stats.deaths, 'a death is counted for it').toBe(0);
    t.expect(save.data.stats.replays, 'replays counted').toBe(replays + 1);
    t.step(5, DT);
    t.expect(g.state.night, 'the night that begins again').toBe(n);
    t.expect(g.night.clock.label, 'its time').toBe('12 AM');
    t.expect(g.state.pills, 'pills, as the night began').toBe(pills);
    t.expect(g.world.interactables.includes(found), 'what lay in the house is still there').toBe(true);

    // out of hiding after one on Night 4 this player is caught in most tries, and a
    // run of bad luck is not what this checks: there it cannot be hurt, and does not run
    const bot = new Bot(t, n < 4 ? BRISK : { ...BRISK, flee: false, dodge: false });
    g.player.godMode = n === 4;
    bot.late = 1;
    const { how, tries } = playNight(t, bot, n), end = tries[tries.length - 1];
    t.info('errandAt', end.errandHour); t.info('catches', tries.slice(0, -1).map((x) => `${x.by} ${x.secs}`));
    t.expect(how, 'how the night ends').toBe('dawn');
    t.expect(end.errandHour, 'the hour the errand was done').toBeGreaterThan(1);
  });
}

// -------------------------------------------------------- save, reload, continue

// Finish night n - 1, load the page afresh, CONTINUE, and night n is as it was
// left and can be done.
const PHASE = 'wahmirs.nights.phase';
for (const n of [2, 3, 4, 5]) {
  scenario(`night-${n}-continue`, async (t) => {
    const raw = sessionStorage.getItem(PHASE), before = raw ? JSON.parse(raw) : null;
    const g = t.game(), st = g.state;
    const finish = (night) => {
      const bot = new Bot(t, BRISK);
      g.player.godMode = true;
      for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick();
      if (night === 5) { g.night.clock.skipTo(5); bot.tick(); } else bot.arm(night);
      bot.errand(night);
      if (night === 5) return;
      t.expect(g.night.errandDone(), `night ${night}: its errand can be done`).toBe(true);
      g.night.clock.skipTo(5.99);
      t.step(2, DT);
      t.expect(g.hud.cardKind(), `night ${night}: the card at six`).toBe('dawn');
    };
    if (!before) {
      t.start({ seed: 60 + n });
      startAt(g, n - 1);
      finish(n - 1);
      t.step(7, DT);
      t.expect(st.night, 'the night after dawn').toBe(n);
      sessionStorage.setItem(PHASE, JSON.stringify({ failures: t.result.failures, carries: carries(g) }));
      window.location.reload();
      return new Promise(() => {});   // the reload ends this run
    }
    sessionStorage.removeItem(PHASE);
    for (const f of before.failures) t.fail(f);
    await g.loaded;
    t.expect($('btnContinue').textContent, 'the title offers').toBe('Continue Night ' + n);
    t.seedRandom(70 + n);
    g.sim.paused = true;
    g.startDev('continue');
    t.expect(st.night, 'the night CONTINUE starts').toBe(n);
    t.expect(g.night.clock.label, 'at').toBe('12 AM');
    const now = carries(g);
    for (const k of Object.keys(now)) t.expect(JSON.stringify(now[k]), `${k} after the reload`).toBe(JSON.stringify(before.carries[k]));
    t.expect($('objectiveText').textContent, 'the objective').toBe(NIGHTS[n].errand[0].line);
    t.info('carried', now);
    finish(n);
    if (n === 5) t.expect(st.won, 'Night 5 can be won after a reload').toBe(true);
  });
}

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
  t.expect($('objectiveText').textContent, 'the objective with the key in hand').toBe(NIGHTS[2].errand[1].line);
  t.expect(g.night.errandDone(), 'Night 2 is done with the key alone').toBe(false);
  // the reboot counts only with static to clear, and a retry takes it back
  const reboot = () => { if (!g.phone.up) t.pressKey('Tab'); t.step(1, DT); t.pressKey('KeyR'); t.step(3.5, DT); if (g.phone.up) t.pressKey('Tab'); t.step(DT, DT); };
  const static_ = () => { g.enemies.enemies.find((e) => e.type === 'sickle').interfereT = 0; t.step(2, DT); };
  reboot();
  t.expect(g.night.errandDone(), 'R with nothing to clear is the errand').toBe(false);
  static_(); reboot();
  t.expect($('objectiveText').textContent, 'the objective after the reboot').toBe('Survive until 6 AM');
  at('door:study');
  t.expect(door('study').locked && /not tonight/i.test(says()), `the study on Night 2 is locked and says so ("${says()}")`).toBe(true);
  g.flow.retry(); card();
  t.expect(!st.items.studyKey && w.interactables.some((i) => i.item === 'studyKey' && i.object.visible), 'after a retry the study key is back on its dresser').toBe(true);

  // dawn at the moment a note is open, and a death on the stroke of six
  at('pickup:studyKey');
  g.night.clock.skipTo(5.9999);
  g.story.showNote('intro'); t.step(3, DT);
  t.expect(g.night.transitioning || g.hud.cardUp(), 'dawn waits for the open note').toBe(false);
  t.pressKey('KeyE');
  struckNextFrame(g); t.step(DT, DT);
  t.expect(g.night.clock.done, 'six struck in the frame of the blow').toBe(true);
  toDeathCard(t);
  t.expect(g.hud.cardKind(), 'caught on the stroke of six').toBe('death');
  t.expect(g.night.transitioning, 'the night does not end under the death card').toBe(false);
  cardButton('retry night').click(); card();
  t.expect(st.night, 'the night after it').toBe(2);
  t.expect(st.items.studyKey, 'the key after it').toBe(false);

  // Under the dawn card tonight is won and saved: the pause menu's button begins the next night (B162)
  g.player.godMode = true;
  t.expect(g.night.errandDone() || g.night.tonight.rebooted, 'the reboot of the last try still counts').toBe(false);
  at('pickup:studyKey'); static_(); reboot();
  g.night.clock.skipTo(5.99); t.step(2, DT);
  t.expect(g.hud.cardKind(), 'the card at six').toBe('dawn');
  g.flow.pause(); t.step(1, DT);
  $('btnRestart').click(); $('btnRestart').click();
  card(); t.step(8, DT);
  t.expect(st.night, 'the night after the button under the dawn card').toBe(3);
  t.expect(st.items.studyKey, 'the key goes with them').toBe(true);
  t.expect(g.flow.save.continueNight().n, 'and the save agrees').toBe(3);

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
  at('gate:'); t.expect(gate.locked && !g.night.errandDone(), 'the gate on Night 4 holds, and the letter is still to be read').toBe(true);
  t.expect($('objectiveText').textContent, 'the objective with the gate tried first').toBe(NIGHTS[4].errand[0].line);
  at('note:study'); t.expect(g.night.errandDone(), 'and with the letter read it is done').toBe(true);

  // Night 5: not before five, then at once; at six with the player on the stairs the way down stays open
  startAt(g, 5); card();
  at('gate:'); t.expect(gate.locked && /at five/.test(says()), `the gate before five says when ("${says()}")`).toBe(true);
  g.night.clock.skipTo(4.99); t.step(DT, DT);
  at('gate:'); t.expect(gate.locked, 'the gate at a minute to five').toBe(true);
  t.step(1, DT);
  at('gate:'); t.expect(gate.locked, 'the gate after five is locked').toBe(false);
  t.place(7.9, 3.5, -Math.PI / 2);
  g.night.clock.skipTo(6); t.step(1, DT);
  t.expect(g.night.transitioning, 'six strikes with the player on the landing: the house keeps them at once').toBe(false);
  t.keyDown('KeyW'); t.step(8, DT); t.keyUp('KeyW');
  t.expect(st.won, 'the walk down still wins').toBe(true);

  // but only for a moment: nobody waits on the landing for ever
  cardButton('play again').click();
  startAt(g, 5); card();
  g.night.clock.skipTo(5); t.step(DT, DT); at('gate:');
  t.place(7.9, 3.5, -Math.PI / 2);
  g.night.clock.skipTo(6); t.step(9, DT);
  t.expect($('cardTitle').textContent, 'nine seconds past six on the landing').toBe('The house keeps you');
  t.step(6, DT); card();

  // struck down in the very frame that reaches the bottom: a death, and only that
  g.night.clock.skipTo(5); t.step(DT, DT); at('gate:');
  const { aabb } = w.triggers.find((x) => x.kind === 'descend');
  t.place((aabb.minX + aabb.maxX) / 2, (aabb.minZ + aabb.maxZ) / 2, -Math.PI / 2);
  struckNextFrame(g); t.step(DT, DT);
  t.expect(st.won, 'the run is won by somebody just killed').toBe(false);
  toDeathCard(t);
  t.expect(g.hud.cardKind(), 'the card for them').toBe('death');
  cardButton('retry night').click(); card();
  const from = g.night.clock.elapsed; t.step(2, DT);
  t.expect(g.night.clock.elapsed - from, 'seconds the clock runs in 2 s after that retry').toBeCloseTo(2, 0.1);
  g.player.godMode = true;

  // and Night 5 slept through is played again
  g.night.clock.skipTo(6); t.step(1, DT);
  t.expect($('cardTitle').textContent, 'Night 5 at six, still inside').toBe('The house keeps you');
  t.step(6, DT); card();
  t.expect(st.night === 5 && st.items.cellarKey && gate.locked, 'Night 5 again, key in hand and the gate locked').toBe(true);
  t.expect(gate.chain.every((m) => m.visible), 'with its chain on').toBe(true);
});

// ------------------------------------------------ 12 AM, however it was reached

// A dawn, a retry and PLAY AGAIN all find the house the same way: doors shut and
// drawn shut, lamps at their first strength, nothing old on the phone.
scenario('nights-midnight', (t) => {
  const g = t.start({ seed: 57, god: true }), st = g.state, w = g.world, bot = new Bot(t, BRISK);
  const card = () => { for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick(); };
  const doors = w.doors.filter((d) => !d.sealed && d.id !== 'study');
  const yaws = () => doors.map((d) => d.leaves.map((l) => +(l.meshes[0].rotation.y).toFixed(3)).join()).join(' ');
  const night = () => w.nurseryLight.def.strength;
  card();
  const shut = yaws(), glow = night();
  const check = (how) => {
    t.step(0.5, DT);
    t.expect(doors.filter((d) => !d.closed).map((d) => d.id).join(), `doors open at 12 AM after ${how}`).toBe('');
    t.expect(yaws(), `where the leaves hang at 12 AM after ${how}`).toBe(shut);
    t.expect(night(), `the nursery's light after ${how}`).toBe(glow);
  };
  const mess = () => {
    for (const d of doors) if (!d.isGate) w.openDoor(d);
    w.applyChange();
    for (let i = 0; i < 3; i++) g.cumbert.say('stale');
    t.step(2, DT);
    t.expect(yaws() !== shut && night() > glow, 'the doors stand open and the light is up').toBe(true);
  };

  mess(); g.phone.setMessage('stale'); g.flow.retry();
  t.expect(g.phone.messages.length, 'messages on the phone after a retry').toBe(0);
  t.expect($('phonePip').classList.contains('show'), 'the unread mark after a retry').toBe(false);
  check('a retry'); card();

  mess();
  g.night.tonight.phoneRaised = true; g.enemies.wards++; st.notesRead.add('dining');
  g.night.clock.skipTo(5.999); t.step(6.2, DT);
  t.expect(st.night, 'the night after the dawn').toBe(2);
  check('a dawn'); card();

  mess(); t.step(DT, DT);
  g.flow.descend(); t.step(1, DT);
  cardButton('play again').click();
  check('PLAY AGAIN');
  t.expect(w.studyLight.on, "the study's lamp is lit on Night 1").toBe(false);
});

// creatures of a later night, brought in by the dev keys, find no level tonight
scenario('nights-dev-spawns', (t) => {
  const g = t.start({ seed: 58, god: true });
  g.hud.hideCard();
  const j = t.spawn('jeyan', 0, -20), s = t.spawn('sickle', 0, -20), c = t.spawn('cumshas', 0, -20);
  j.mode = 'recover'; j.recoverT = 1;
  s.interfereNow(); t.step(1, DT);
  g.state.phoneSabotage = 0; t.step(1, DT);
  c.attackCd = 3; t.step(1, DT);
  t.expect(g.night.clock.elapsed, 'seconds the night ran').toBeGreaterThan(2.9);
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

  t.pressKey('Tab'); rest(22);
  t.expect(!!heard('Good. That map'), 'the map is explained once the phone is up').toBe(true);
  t.expect(!!heard('The pale ringed dot'), 'and the dot on it').toBe(true);
  t.expect(!!heard('The bell is close'), 'the ward is taught with Peal close by').toBe(true);
  t.expect(line(), 'the next objective').toBe(NIGHTS[1].errand[1].line);
  g.phone.ward(); rest(0.2);
  t.expect(line(), 'the objective after the ward').toBe(NIGHTS[1].errand[2].line);
  t.expect(document.body.dataset.mode, 'the mode').toBe('phone');
  t.pressKey('Tab'); rest(8);
  t.expect(!!heard('It will be back'), 'the pointer is taught after the ward').toBe(true);
  t.expect($('objPointer').classList.contains('show') || $('objMarker').classList.contains('show'), 'something on screen points at the note').toBe(true);

  // at a shut door, with nobody else about yet: what the first ward let in stays where it is for now
  const door = g.world.doors.find((d) => d.id === 'dining'), by = t.standNear(bot.find('door:dining'));
  for (const e of g.enemies.enemies) if (e.type === 'shambler') e.sleepT = 40;
  for (let s = 0; s < 30 && Math.hypot(by.x - bot.pos.x, by.z - bot.pos.z) > 0.6; s += DT) bot.walk(by.x, by.z);
  bot.hold();
  if (!door.closed) g.world.closeDoor(door);
  t.place(by.x, by.z, by.yaw);
  t.expect(!!heard('E opens a door'), 'doors are taught before he is at one').toBe(false);
  for (let s = 0; s < 12 && !heard('E opens a door'); s += DT) bot.tick();
  t.expect(!!heard('E opens a door') && door.closed && g.player.nearInteract?.door === door, 'doors are taught in front of a shut one').toBe(true);

  bot.style = BRISK;
  bot.use(1, bot.find('note:dining'));
  t.expect(g.story.isOpen(), 'the note opens').toBe(true);
  t.expect($('noteTitle').textContent.startsWith("Cumbert's note"), 'and it is his').toBe(true);
  t.pressKey('KeyE'); bot.rest(9);
  t.expect(!!heard('That is all I needed'), 'then hiding').toBe(true);
  t.expect(line(), 'and the objective').toBe('Survive until 6 AM');
  bot.arm(1);
  bot.hide(1, () => false);
  t.expect(g.night.ending, 'the night of somebody who did as he was told').toBe('dawn');
  // never two at once, but for a word of danger, which cuts in
  const gaps = said.slice(1).map((s, i) => (s.text.startsWith('Something has seen you') ? Infinity : s.at - said[i].at));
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
  const near = () => {
    startAt(g, 5); g.hud.hideCard();
    for (const e of g.enemies.enemies.slice()) if (e.type !== 'cumshas') { e.remove(); g.enemies.enemies.splice(g.enemies.enemies.indexOf(e), 1); }
    const c = of('cumshas'), d = g.enemies.director, p = t.freeSpotIn('parlor');
    c.sleepT = 0;
    t.place(p.x, p.z, 0);
    g.state.hidden = g.player.hidden = true;            // it learns nothing about where the player is
    let sent = 0, visits = 0;
    const inside = () => g.world.roomAt(c.pos.x, c.pos.z) === 'parlor';
    const nextTo = d.nextTo.bind(d);
    d.nextTo = (room, e) => { const q = nextTo(room, e); if (q) { sent++; const r = g.world.roomAt(q.x, q.z); if (!['hall', 'bath'].includes(r)) t.fail(`sent to the ${r}`); } return q; };
    for (let i = 0, was = false; i < 240 / DT; i++) {
      t.step(DT, DT);
      if (inside() && !was) visits++;
      was = inside();
    }
    d.nextTo = nextTo;
    g.state.hidden = g.player.hidden = false;
    return { sent, visits };
  };
  const { sent, visits } = near();
  t.info('roamIn240s', { besideThePlayer: sent, intoTheRoom: visits });
  t.expect(visits, 'visits to the room of somebody who hides for four minutes').toBeGreaterThan(0);
  t.expect(sent, 'times the roll sent it beside the player in four minutes of Night 5').toBeGreaterThan(3);
});

// ------------------------------------------------------------------- the beats

scenario('nights-beats', (t) => {
  const g = t.start({ seed: 56, god: true }), st = g.state, w = g.world, bot = new Bot(t, BRISK);
  const of = (type) => g.enemies.enemies.filter((e) => e.type === type);
  const card = () => { for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick(); };
  t.step(0.1, DT);
  const lit = () => w.lights.filter((e) => e.on).length, before = lit();
  const shown = (when) => w.dressing.conditional.filter((r) => r.item.when === when && r.group.visible).length;

  // Night 1: nobody but Peal until the ward, and after one the figure in the hall
  card();
  t.expect(g.enemies.enemies.map((e) => e.type).join(), 'who is in the house at 12 AM of Night 1').toBe('peal');
  g.night.tonight.phoneRaised = true; g.enemies.wards++; t.step(0.1, DT);
  t.expect(of('shambler').length, 'shamblers after the first ward').toBe(0);
  st.notesRead.add('dining'); t.step(0.1, DT);
  t.expect(of('shambler').length, 'and once the note is read').toBe(1);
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
  t.expect(of('shambler').map((e) => w.roomAt(e.pos.x, e.pos.z)).join(), 'where the shamblers are after it').toBe('kitchen,kitchen');
  t.expect(Math.min(...of('shambler').map((e) => bot.dist(e))), 'meters to the nearest').toBeGreaterThan(5.9);
  // from the corner of the bedroom nearest the kitchen as well, where no spot in it is far away
  for (let i = 0; i < 20; i++) {
    g.enemies.clearAll();
    const d = g.enemies.director;
    d._player = { x: -11.6, z: -18.2 };
    const e = d._add('shambler', { room: 'kitchen' });
    if (w.roomAt(e.pos.x, e.pos.z) !== 'kitchen' || w.los(e.pos.x, e.pos.z, -11.6, -18.2)) t.fail(`a shambler for the kitchen stands in the ${w.roomAt(e.pos.x, e.pos.z)}, in sight`);
  }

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

  // Night 5: Cumbert stands in the hall at five
  startAt(g, 5); card();
  g.night.clock.skipTo(5); t.step(1.5, DT);
  t.expect(g.cumbert.group.visible && g.cumbert.opacity > 0.5, 'Cumbert stands in the arch at five').toBe(true);
});

// ------------------------------------------------- the way to the gate on Night 5

// Cumbert calls Jeyan and Cumshas away and then tells the player to cross: from that
// moment until five neither may stand near any part of the way from the hiding
// place to the gate. The wardrobe stands against the hall's wall, so the room it is
// in and the nearest floor to it are not the same.
scenario('nights-lure', (t) => {
  const g = t.start({ seed: 59, god: true }), w = g.world, out = [];
  for (const spot of w.hidingSpots) for (let k = 0; k < 4; k++) {
    startAt(g, 5); g.hud.hideCard();
    t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
    t.step(0.1, DT); t.pressKey('KeyE'); t.step(1, DT);
    t.expect(g.state.hidden, `in the ${spot.type}`).toBe(true);
    const two = g.enemies.enemies.filter((e) => ['jeyan', 'cumshas'].includes(e.type));
    for (const e of two) { e.sleepT = k ? 0 : 3; const p = t.freeSpotIn(['hall', 'kitchen', 'backhall', 'dining'][k]); e.pos.set(p.x, 0, p.z); }
    const way = w.nav.findPath(spot.enter.x, spot.enter.z, 5.5, 3.5, { radius: 0.36 }).points;
    g.night.clock.skipTo(4.24);   // every fourth time they still sleep as the noise comes
    t.step(k ? 16 : 20, DT);      // half past four
    let least = Infinity;
    for (let i = 0; i < 24; i++) {
      for (const e of two) for (const p of way) least = Math.min(least, w.pathDistance(e.pos.x, e.pos.z, p.x, p.z, 0.36));
      t.step(1, DT);
    }
    out.push(`${spot.type}: ${two.map((e) => w.roomAt(e.pos.x, e.pos.z)).join()} ${least.toFixed(0)} m`);
    t.expect(least, `the nearest either comes to the way from the ${spot.type} to the gate between half past four and five, meters`).toBeGreaterThan(8);
  }
  t.info('whereTheyWait', out);
});

// ------------------------------------------------------------- at odd moments

scenario('nights-odd-moments', (t) => {
  const g = t.start({ seed: 60, god: true }), st = g.state, w = g.world, bot = new Bot(t, BRISK);
  const card = () => { for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick(); };
  const standAt = (it) => { const p = t.standNear(it); t.place(p.x, p.z, p.yaw); t.step(DT * 2, DT); };

  // RESTART NIGHT with a letter open (a switch to another window pauses over it)
  startAt(g, 4); card();
  standAt(bot.find('note:study')); t.pressKey('KeyE'); t.step(DT, DT);
  t.expect(g.story.isOpen(), 'the letter is open').toBe(true);
  g.flow.pause(); t.step(DT, DT);
  $('btnRestart').click(); $('btnRestart').click(); t.step(DT, DT);
  t.expect(g.story.isOpen(), 'the old letter lies over the night that begins again').toBe(false);
  t.expect(g.flow.mode(), 'the mode under the night card').toBe('card');
  card();
  t.expect(g.night.errandDone(), 'and it counts for the new try').toBe(false);

  // nor does having read it on Night 3, where the study is open as well
  startAt(g, 4); st.notesRead.add('study'); card(); t.step(DT, DT);
  t.expect($('objectiveText').textContent, 'the first step of Night 4 for somebody who has read the letter before').toBe(NIGHTS[4].errand[0].line);

  // E twice before the next frame, as on a slow machine: one thing is taken once
  startAt(g, 1); card();
  for (const [item, count] of [['pills', () => st.pills], ['battery', () => st.spareBatteries], ['pistol', () => st.reserve.pistol]]) {
    const it = bot.find('pickup:' + item);
    const before = count(), one = item === 'pistol' ? 14 : it.amount || 1;
    standAt(it);
    t.pressKey('KeyE'); t.pressKey('KeyE'); t.step(DT, DT);
    t.expect(count() - before, `${item} taken with a double press`).toBe(one);
  }

  // the study unlocked while the breaker is out: its lamp is lit once the others are
  startAt(g, 3); card();
  const random = Math.random; Math.random = () => 0.1; g.night._mishap(); Math.random = random;
  t.step(1, DT);
  standAt(bot.find('door:study')); t.pressKey('KeyE');
  t.step(16, DT);
  t.expect(w.studyLight.on, "the study's lamp once the breaker is back").toBe(true);

  // six strikes on somebody hiding, going in or climbing out: the next night they stand at its start and can walk
  for (const how of ['replay', 'dawn']) for (const when of ['going in', 'inside', 'coming out']) {
    startAt(g, 1); card();
    if (how === 'dawn') { g.night.tonight.phoneRaised = true; g.enemies.wards++; st.notesRead.add('dining'); }
    const s = w.hidingSpots[0];
    t.place(s.enter.x, s.enter.z, Math.atan2(s.enter.x - s.pos.x, s.enter.z - s.pos.z)); t.step(0.1, DT);
    t.pressKey('KeyE'); t.step(when === 'going in' ? DT : 2, DT);
    if (when === 'coming out') { t.pressKey('KeyE'); t.step(DT, DT); }
    g.night.clock.skipTo(6); t.step(DT, DT);
    t.expect(g.hud.cardKind(), `the card at six, ${when}`).toBe(how);
    t.step(7, DT); card();
    const from = g.camera.position.clone(), { pos } = w.playerStart;
    t.expect(Math.hypot(from.x - pos.x, from.z - pos.z), `meters from the start after a ${how}, ${when}`).toBeLessThan(1.5);
    t.expect(st.hidden || g.player.hidden, `hidden after a ${how}, ${when}`).toBe(false);
    t.expect(st.flashlightOn, `the light after a ${how}, ${when}`).toBe(true);
    t.keyDown('KeyW'); t.step(1, DT); t.keyUp('KeyW');
    t.expect(from.distanceTo(g.camera.position), `meters walked in a second after a ${how}, ${when}`).toBeGreaterThan(1.5);
  }

  // the errand done in the last moment before six is done
  startAt(g, 2); card();
  g.night.tonight.rebooted = true;
  standAt(bot.find('pickup:studyKey'));
  g.night.clock.skipTo(5.9999);
  t.pressKey('KeyE'); t.step(DT, DT);
  t.expect(g.hud.cardKind(), 'the key taken on the stroke of six').toBe('dawn');
  t.expect(g.flow.save.continueNight().n, 'the night CONTINUE starts for somebody who quits under that card').toBe(3);
  t.expect($('cardStats').textContent.includes('5:59 AM'), `and the card says when ("${$('cardStats').textContent}")`).toBe(true);
});

// ------------------------------------------------------------ two runs in a row

// PLAY AGAIN gives the same game as the first one, every night of it
scenario('nights-second-run', (t) => {
  const g = t.start({ seed: 61, god: true }), runs = [];
  for (let run = 0; run < 2; run++) {
    const bot = new Bot(t, { ...BRISK, dodge: false, flee: false, fight: false }), begins = [];
    for (const n of [1, 2, 3, 4, 5]) {
      t.expect(g.state.night, `run ${run + 1}: the night that begins`).toBe(n);
      for (let i = 0; i < 400 && g.hud.cardUp(); i++) bot.tick();
      begins.push(JSON.stringify({ ...carries(g), locked: g.world.doors.filter((d) => d.locked).map((d) => d.id), changed: g.world.changed, there: g.world.interactables.length, line: $('objectiveText').textContent, deaths: g.flow.save.data.stats.deaths }));
      if (n === 5) { g.night.clock.skipTo(5); bot.tick(); }
      bot.errand(n);
      if (n === 5) break;
      t.expect(g.night.errandDone(), `run ${run + 1}: the errand of night ${n} is done`).toBe(true);
      g.night.clock.skipTo(5.999); t.step(6.3, DT);
    }
    t.expect(g.state.won, `run ${run + 1} is won`).toBe(true);
    runs.push(begins);
    cardButton('play again').click(); t.step(DT, DT);
  }
  runs[0].forEach((row, i) => t.expect(runs[1][i], `night ${i + 1} of the second run, as it begins`).toBe(row));
});

// ----------------------------------------------------------- anything, any time

// Presses, pickups, notes, hiding, catches, pauses, restarts and reloads in any
// order. Whatever happens, what is taken and what lies in the house agree, no
// lock or key is ahead of its night, 12 AM is always the same clean start, and
// the night can still be done.
for (const seed of [1, 2]) scenario(`nights-anything-${seed}`, (t) => {
  const g = t.start({ seed: 600 + seed }), st = g.state, w = g.world, bot = new Bot(t, { ...BRISK, dodge: false, flee: false, fight: false }), log = [];
  const some = (list) => list[Math.floor(Math.random() * list.length)], chance = (p) => Math.random() < p;
  const wrong = (what) => { if (t.result.failures.length < 10) t.fail(`${what}, after ${log.slice(-7).join(', ')}`); };
  const door = (id) => w.doors.find((d) => d.id === id), gate = w.doors.find((d) => d.isGate);
  const card = () => { for (let i = 0; i < 400 && g.hud.cardUp() && !g.hud.cardInteractive(); i++) t.step(DT, DT); };
  const restart = () => { $('btnRestart').click(); $('btnRestart').click(); };
  const revive = () => { if (st.paused) g.flow.resume(); if (st.dead || st.caught) { toDeathCard(t); cardButton('retry night').click(); } };

  const checkHouse = () => {
    for (const it of w._all) if (it.type === 'pickup' && (st.pickupsTaken.has(it.id) === w.interactables.includes(it) || !!it.taken !== st.pickupsTaken.has(it.id))) wrong(`${it.id} is both taken and there, or neither`);
    for (const [key, night] of [['studyKey', 2], ['cellarKey', 3]]) {
      if (st.items[key] !== st.pickupsTaken.has(key)) wrong(`the ${key} is not where the pockets say`);
      if (st.items[key] && st.night < night) wrong(`the ${key} on night ${st.night}`);
    }
    if (gate.locked === st.doorsUnlocked.has('gate') || (!gate.locked && st.night < 5)) wrong(`the gate on night ${st.night}`);
    if (door('study').locked === st.doorsUnlocked.has('study') || (!door('study').locked && st.night < 3)) wrong(`the study on night ${st.night}`);
  };
  const checkMidnight = () => {
    if (st.items.studyKey !== st.night > 2 || st.items.cellarKey !== st.night > 3) wrong(`the keys at 12 AM of night ${st.night}`);
    if (g.night.errandDone()) wrong('the errand is done at 12 AM');
    if (st.dead || st.caught || st.hidden || st.phoneSabotage || g.story.isOpen() || g.phone.up || g.phone.rebooting) wrong('something of the last try is left at 12 AM');
    const now = g.night.nightStart, saved = g.flow.save.data.nightStart, guns = ({ pistol, shotgun }) => ({ pistol, shotgun }), plain = (s) => JSON.stringify({ ...s, ammo: guns(s.ammo), reserve: guns(s.reserve), notesRead: [...s.notesRead].sort(), doorsUnlocked: [...s.doorsUnlocked].sort(), pickupsTaken: [...s.pickupsTaken].sort() });
    if (plain(now) !== plain(saved)) wrong('the save is not what the night began with');
  };
  const startNight = g.night.startNight;
  g.night.startNight = function (n) { startNight.call(this, n); checkMidnight(); };

  const acts = {
    use() { const it = some(w.interactables), p = t.standNear(it); if (!p || st.hidden) return; t.place(p.x, p.z, p.yaw); t.step(DT * 2, DT); t.pressKey('KeyE'); if (chance(0.3)) t.pressKey('KeyE'); return it.item || it.noteId || it.id || it.type; },
    key() { const k = some(['Tab', 'KeyR', 'KeyF', 'KeyQ', 'KeyE', 'Digit1', 'Digit2', 'Digit3', 'KeyC']); t.pressKey(k); return k; },
    ward() { g.phone.ward(); },
    wait() { t.step(Math.random() * 6, DT); },
    later() { if (!st.dead && !st.won) g.night.clock.skipTo(Math.min(5.999, g.night.clock.hour + Math.random())); },
    static() { const s = g.enemies.enemies.find((e) => e.type === 'sickle'); if (s) s.interfereT = 0; },
    hide() { if (st.hidden) return; const s = some(w.hidingSpots); if (door('study').locked && w.roomAt(s.enter.x, s.enter.z) === 'study') return 'not behind a lock'; t.place(s.enter.x, s.enter.z, Math.atan2(s.enter.x - s.pos.x, s.enter.z - s.pos.z)); t.step(DT * 2, DT); t.pressKey('KeyE'); },
    die() { if (chance(0.4) && !st.paused && !g.hud.cardUp() && !g.story.isOpen()) { g.player.invuln = 0; g.player.takeDamage(1000, null); } },
    pause() { g.flow.pause(); t.step(DT, DT); if (!st.paused) return; if (chance(0.4)) { restart(); return 'and restart'; } g.flow.resume(); },
    reload() {           // what a page load does to the game: the save is read again and CONTINUE pressed
      const saved = g.flow.save.load().nightStart;
      if (chance(0.6) || !saved || saved.n < 2) return;
      revive(); if (st.won) return;
      g.story.hide(); g.hud.hideCard(); g.phone.lower(); st.started = false; g.flow.startGame('continue');
      if (st.night !== saved.n) wrong(`CONTINUE of night ${saved.n} starts night ${st.night}`);
    },
  };
  for (let round = 0; round < 12; round++) {
    for (let i = 0; i < 25; i++) {
      const name = some(Object.keys(acts)), what = acts[name]();
      log.push(name + (what ? ' ' + what : ''));
      t.step(DT * (1 + Math.floor(Math.random() * 3)), DT);
      if (st.won) cardButton('play again').click();
      if ((st.dead || st.caught) && chance(0.6)) { revive(); log.push('retry'); }
      checkHouse();
    }
    // and from there the night is finished
    revive();
    if (g.story.isOpen()) t.pressKey('KeyE');
    t.step(1, DT); card(); t.step(1, DT);
    if (st.dead || st.caught) { revive(); card(); }
    g.player.godMode = true;
    if (g.story.isOpen()) { t.pressKey('KeyE'); t.step(DT, DT); }
    if (g.night.clock.hour > 3) { g.flow.retry(); card(); }
    if (st.hidden) { t.pressKey('KeyE'); t.step(1, DT); }
    const n = st.night;
    if (n === 5) { g.night.clock.skipTo(5); t.step(DT, DT); }
    bot.errand(n); log.push(`night ${n} done`);
    if (n === 5) { if (st.won) cardButton('play again').click(); else wrong('night 5 cannot be won'); }
    else {
      if (!g.night.errandDone()) wrong(`the errand of night ${n} cannot be done ("${$('objectiveText').textContent}")`);
      g.night.clock.skipTo(5.999); t.step(0.2, DT);
      if (g.hud.cardKind() !== 'dawn') wrong(`no dawn after night ${n}`);
      if (chance(0.3)) { g.flow.pause(); t.step(DT, DT); restart(); log.push('restart under the dawn card'); } else { t.step(6.2, DT); if (st.night !== n + 1) wrong(`night ${st.night} after the dawn of night ${n}`); }
    }
    g.player.godMode = false; card();
  }
  g.night.startNight = startNight;
  t.info('things done', log.length);
});
