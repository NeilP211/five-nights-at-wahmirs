// dev/scenarios/tracks/bash2-careful.js - scenarios for things the second careful playtest found.
// See ../index.js for how to register one and ../harness.js for the helpers.
// Each one fails until its finding is dealt with.

import { scenario } from '../index.js';
import { freshSnapshot } from '../../../core/nights2.js';
import { isAfterPlayer } from '../../../enemies/director.js';

const DT = 1 / 60;
const TOO_LONG = 'You have been in here too long';
const $ = (id) => document.getElementById(id);
const spoken = () => ($('subtitle').classList.contains('show') ? $('subtitle').textContent : '');
const toasts = () => [...document.querySelectorAll('#toasts .toast')].map((e) => e.textContent).join(' | ');
const onScreen = () => spoken() + ' | ' + toasts();

// Night n at 12 AM as a player who only did the errands finds it, card down, the clock
// held, nobody else in the house unless `cast` is true
function begin(t, n, { cast = false, seed = 5 } = {}) {
  const g = t.start({ seed });
  g.night.nightStart = freshSnapshot(n);
  g.night.retryNight();
  g.hud.hideNightCard();
  g.night.clock.update = () => {};
  if (!cast) t.clearEnemies();
  return g;
}

// step until fn() is true; the seconds it took, or null
function until(t, fn, secs) {
  for (let s = 0; s < secs; s += DT) { t.step(DT, DT); if (fn()) return s; }
  return null;
}

// walk up to a hiding place and get in with E
function getIn(t, spot) {
  t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
  t.step(0.1); t.pressKey('KeyE'); t.step(0.6);
}

const hidingIn = (g, room, type = 'wardrobe') => g.world.hidingSpots.find((s) => s.type === type && g.world.roomAt(s.enter.x, s.enter.z) === room);

// Night 3, as played: 75 seconds into the study wardrobe the house says "You have been in
// here too long. They will look here next." with Jeyan standing in the study, 4.4 m from the
// doors. A player who obeys steps out in front of him. It happened in 4 of 6 such moves on
// Night 3 and led to both deaths there.
scenario('careful2-told-to-leave-into-jeyan', (t) => {
  const g = begin(t, 3), spot = hidingIn(g, 'study');
  getIn(t, spot);
  t.expect(!!g.state.hidden, 'hidden in the study wardrobe').toBeTruthy();
  const jeyan = t.spawn('jeyan', 7.3, -20.2);   // where he stood in play
  jeyan.sleepT = 0;
  jeyan.behave = () => {};                      // up and about, and staying where he is
  t.info('meters from Jeyan to the wardrobe doors', +Math.hypot(jeyan.pos.x - spot.enter.x, jeyan.pos.z - spot.enter.z).toFixed(1));
  const told = until(t, () => onScreen().includes(TOO_LONG), 90);
  t.info('told to leave after seconds', told === null ? null : +told.toFixed(1));
  t.expect(told, 'seconds until the player is told to leave, with Jeyan in the room the whole time').toBe(null);
});

// The same line outlives the place it is about. Night 2, as played: told in the wardrobe, out
// and under the bed inside three seconds, and the screen still says "You have been in here
// too long" there. And when a danger line pushes it aside it comes back seconds later, after
// the player has gone.
scenario('careful2-leave-warning-stays-behind', (t) => {
  const g = begin(t, 2), wardrobe = hidingIn(g, 'master'), bed = hidingIn(g, 'master', 'bed');
  getIn(t, wardrobe);
  t.expect(until(t, () => spoken().includes(TOO_LONG), 90) !== null, 'told that the wardrobe is spent').toBeTruthy();
  t.step(0.5);
  t.pressKey('KeyE'); t.step(1.2);              // out, as told
  getIn(t, bed);
  t.expect(g.player.hideSpot === bed && !!g.state.hidden, 'under the bed').toBeTruthy();
  t.expect(onScreen().includes(TOO_LONG), 'the warning about the wardrobe is still on screen under the bed').toBeFalsy();

  // under the bed for its own 75 seconds: this time a danger line cuts in as the warning comes
  t.step(8);
  t.expect(until(t, () => spoken().includes(TOO_LONG), 90) !== null, 'told that the bed is spent').toBeTruthy();
  g.hud.message('That is Jeyan. When it roars and stomps it has chosen its line: step to the side, not back.', 5, { voice: true, urgent: true });
  t.step(0.3);
  t.pressKey('KeyE'); t.step(1.2);              // out at once, as told
  t.place(0, 6, 0);                             // and far away
  let back = 0;
  for (let s = 0; s < 10; s += DT) { t.step(DT, DT); if (onScreen().includes(TOO_LONG)) back += DT; }
  t.info('seconds the warning is shown again after the player has left the bed', +back.toFixed(1));
  t.expect(back, 'seconds the warning comes back for after the player has left').toBeLessThan(0.1);
});

// Night 2, as played: 28 seconds after 12 AM the bath, parlor, dining and kitchen doors stood
// open with nobody to be seen near them. Sickle walks the house unseen and every door opens
// for it, so a door the player shut behind them, as Cumbert teaches, does not stay shut.
scenario('careful2-unseen-sickle-opens-doors', (t) => {
  const g = t.start({ seed: 1 }), w = g.world, opened = {};
  for (const seed of [1, 2, 3]) {
    t.seedRandom(seed);
    g.night.startNight(2); g.hud.hideCard();
    g.night.clock.update = () => {};
    for (const e of g.enemies.enemies) if (e.type !== 'sickle') e.removeMe = true;
    t.step(0.1);
    for (const d of w.doors) if (!d.closed && !d.locked && !d.sealed) w.closeDoor(d);
    t.step(60);                                 // the player reads Cumbert's two lines in the foyer
    opened[seed] = w.doors.filter((d) => !d.closed).map((d) => d.id);
  }
  t.info('doors open after one minute with only Sickle about, by seed', opened);
  t.expect(Object.values(opened).flat().length, 'doors opened in three first minutes by a creature that cannot be seen').toBe(0);
});

// Night 3, as played: the phone went up to ward Peal, Cumbert's "Hide, but never long in one
// place" arrived on it 0.3 s later, and the phone was down again 1.7 s after that. A line that
// takes seven seconds to read was then gone: no subtitle, and no mark that he had written.
scenario('careful2-line-lost-on-a-raised-phone', (t) => {
  const g = begin(t, 3);
  t.step(20);                                   // tonight's first two lines are over
  g.phone.raise(); t.step(0.4);
  const line = 'The house knows what you took. It is moving things. Do not trust the way you came. Hide, but never long in one place.';
  g.cumbert.say(line);
  const sent = until(t, () => g.phone.messages.length && g.phone.messages[0].text === line, 20);
  t.expect(sent !== null, 'the line reaches the phone').toBeTruthy();
  t.step(1.5);                                  // the ward is done
  t.pressKey('Tab'); t.step(0.6);
  t.expect(g.phone.up, 'the phone is up').toBeFalsy();
  const mark = $('phonePip').classList.contains('show');
  t.info('after lowering the phone', { subtitle: spoken(), mark });
  t.expect(spoken() === line || mark, 'the line is still offered: as a subtitle, or by the Cumbert mark').toBeTruthy();
});

// Night 1, as played twice: the first shambler of the game was hunting me at the dining room
// table within seconds of my opening the door Cumbert had just taught me to open, before a
// weapon or hiding had been mentioned. How often does the first walk to the note end that way?
scenario('careful2-first-errand-is-an-ambush', (t) => {
  const g = t.start({ seed: 1 }), w = g.world, hunted = [], where = [];
  g.player.godMode = true;
  for (let seed = 1; seed <= 10; seed++) {
    t.seedRandom(seed);
    g.night.startNight(1); g.hud.hideCard();
    g.night.clock.update = () => {};
    g.night.tonight.phoneRaised = true;
    t.step(30);                                 // the phone lesson
    g.night._wards0 = g.enemies.wards - 1;      // the first ward: the first shambler comes into the house
    t.step(22);                                 // the next line read, the phone put away, the hall walked
    const sh = g.enemies.enemies.find((e) => e.type === 'shambler');
    where.push(sh ? `${w.roomAt(sh.pos.x, sh.pos.z)}${isAfterPlayer(sh) ? ', after the player already' : ''}` : 'none');
    t.place(-1, -5.25, Math.PI / 2);
    t.step(0.3); t.pressKey('KeyE'); t.step(0.8);   // the dining room door, opened with E as taught
    const note = w.interactables.find((i) => i.type === 'note' && i.noteId === 'dining'), at = t.standNear(note);
    t.place(at.x, at.z, at.yaw);
    const after = until(t, () => g.enemies.enemies.some((e) => e.type === 'shambler' && isAfterPlayer(e)), 12);
    hunted.push(after === null ? null : +after.toFixed(1));
  }
  t.info('where the shambler was as the player reached the door, by seed', where);
  t.info('seconds at the note until a shambler hunts the player, by seed (null: not in 12 s)', hunted);
  t.expect(hunted.filter((s) => s !== null).length, 'first walks out of 10 that end with a shambler hunting an unarmed player at the note').toBeLessThan(4);
});

// Peal comes through walls and the eye does not find it, but the doors it drifts past open
// too, so leaving out Sickle alone does not keep a shut door shut.
scenario('careful2-unseen-peal-opens-doors', (t) => {
  const g = begin(t, 2), w = g.world;
  for (const d of w.doors) if (!d.closed && !d.locked && !d.sealed) w.closeDoor(d);
  t.place(0, 6, 0);
  t.spawn('peal', 6, -12).sleepT = 0;            // in the bath: its way to the foyer is over the bath and parlor doors
  t.step(20);
  t.expect(w.doors.filter((d) => !d.closed).map((d) => d.id).join(', '), 'doors opened by Peal, which walks through walls').toBe('');
});

// Night 5 says "Hide until I call you". Somebody who does hears nothing from 12 AM until he
// calls at 4. The limit is the one careful-night-one-goes-quiet has.
scenario('careful2-night-five-goes-quiet', (t) => {
  const g = t.start({ seed: 5, god: true });
  g.night.nightStart = freshSnapshot(5);
  g.night.retryNight(); g.hud.hideNightCard();
  t.clearEnemies();                              // whoever may come to look is a matter of luck: this is about the words
  t.step(10);
  getIn(t, hidingIn(g, 'foyer'));
  t.expect(!!g.state.hidden, 'hidden in the foyer wardrobe').toBeTruthy();
  let last = '', quiet = 0, longest = 0;
  until(t, () => {
    const now = onScreen();
    if (now !== last && now !== ' | ') quiet = 0;
    last = now; quiet += DT; longest = Math.max(longest, quiet);
    return g.night.clock.hour >= 4.1;
  }, 300);
  t.expect(longest, 'seconds with nothing said or shown').toBeLessThan(90);
});

// The phone lasts 100 seconds raised, and Night 1 asks for it to be held up and watched. Is
// its power mentioned before it is gone?
scenario('careful2-phone-power-is-taught', (t) => {
  const g = begin(t, 1), said = [];
  t.pressKey('Tab');
  until(t, () => { const now = onScreen() + ' | ' + g.phone.messages.map((m) => m.text).join(' | '); if (now !== said[said.length - 1]) said.push(now); return g.state.phoneBattery < 10; }, 120);
  t.expect(g.state.phoneBattery, 'percent of phone power left').toBeLessThan(10);
  t.expect(said.some((s) => /power|charge|runs? (down|out)|battery/i.test(s)), 'a word about the phone running down before it is under 10 percent').toBeTruthy();
});

// Esc on the dawn card: the night is won, and the menu still says to survive it.
scenario('careful2-pause-at-dawn-objective', (t) => {
  const g = t.start({ seed: 44, god: true });
  g.night.tonight.phoneRaised = true; g.enemies.wards++; g.state.notesRead.add('dining');
  g.night.clock.skipTo(5.99);
  t.step(1);
  t.expect(g.hud.cardKind(), 'the card at six').toBe('dawn');
  t.pressKey('Escape');
  t.expect(g.flow.mode(), 'Esc on the dawn card').toBe('paused');
  t.expect(/until 6 AM/i.test($('pauseObjective').textContent), 'the menu says "' + $('pauseObjective').textContent + '" after six').toBe(false);
});
