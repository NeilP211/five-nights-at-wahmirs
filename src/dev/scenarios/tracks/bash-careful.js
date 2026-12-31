// dev/scenarios/tracks/bash-careful.js - scenarios for bugs found by the careful playtester:
// a new player who reads everything and does what the game says. Each one fails
// until its bug is fixed.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { freshSnapshot } from '../../../core/nights2.js';

const DT = 1 / 60;
const $ = (id) => document.getElementById(id);
const spoken = () => ($('subtitle').classList.contains('show') ? $('subtitle').textContent : '');

// Night n at 12 AM as a player who only did the errands finds it, card down,
// nobody else in the house unless `cast` is true
function begin(t, n, { cast = false, seed = 5 } = {}) {
  const g = t.start({ seed });
  g.night.nightStart = freshSnapshot(n);
  g.night.retryNight();
  g.hud.hideNightCard();
  if (!cast) t.clearEnemies();
  return g;
}

// step until fn() is true; the seconds it took, or null
function until(t, fn, secs) {
  for (let s = 0; s < secs; s += DT) { t.step(DT, DT); if (fn()) return s; }
  return null;
}

// everything Cumbert says from now on
function listen(g) {
  const said = [], deliver = g.cumbert._deliver.bind(g.cumbert);
  g.cumbert._deliver = (text, ctx) => { said.push(text); deliver(text, ctx); };
  return said;
}

// Night 1: the first creature is at the door the player was sent to, and the
// warning about it waits behind the line about doors until it has struck twice.
scenario('careful-danger-comes-first', (t) => {
  const g = begin(t, 1);
  const said = listen(g);
  g.night.tonight.phoneRaised = true;
  g.night._wards0 = g.enemies.wards - 1;          // the first ward is done
  t.step(20);                                     // the lines before this one are over
  t.place(-1, -5.25, Math.PI / 2);
  const door = until(t, () => said.some((s) => s.startsWith('E opens a door')), 15);
  t.expect(door !== null, 'Cumbert explains the door').toBeTruthy();
  g.world.openDoor(g.world.doors.find((d) => d.id === 'dining'));
  const e = t.spawn('shambler', -5, -5.25);
  e.attackDamage *= 0.6;                          // as on Night 1
  e.brain.sighted(-1, -5.25);
  const warned = () => said.some((s) => s.startsWith('Something has seen you'));
  until(t, () => warned() || g.state.health < 100, 12);
  t.info('health when warned', g.state.health);
  t.expect(warned(), 'the warning comes before the first blow').toBeTruthy();
});

// Two lines in one frame: the later one takes the subtitle, and the other is never seen.
scenario('careful-no-line-covered', (t) => {
  let g = begin(t, 3);
  g.state.doorsUnlocked.add('study');
  g.world.unlock('study');
  const key = g.world.interactables.find((i) => i.item === 'cellarKey');
  t.place(8, -21.6, 0);
  t.step(9);
  const seen = new Set();
  g.player.nearInteract = key;
  g.player.tryInteract();
  until(t, () => { seen.add(spoken()); return false; }, 25);
  t.info('after the cellar key', [...seen].filter(Boolean));
  t.expect([...seen].some((s) => s.startsWith('The house knows what you took')), "Night 3: Cumbert's line was on the screen").toBeTruthy();

  g.night.nightStart = freshSnapshot(4);
  g.night.retryNight();
  g.hud.hideNightCard();
  t.clearEnemies();
  g.night.tonight.letterRead = true;
  t.place(5.6, 3.5, -Math.PI / 2);
  t.step(12);
  seen.clear();
  t.pressKey('KeyE');
  until(t, () => { seen.add(spoken()); return false; }, 15);
  t.info('after the gate', [...seen].filter(Boolean));
  t.expect([...seen].some((s) => s.startsWith('The cellar key turns')), 'Night 4: what the gate did was on the screen').toBeTruthy();
});

// Hidden, light out, exactly as told: Cumbert must not send the player to find a
// hiding place, which can only mean climbing out.
scenario('careful-hidden-is-hidden', (t) => {
  const g = begin(t, 4);
  g.night.clock.skipTo(1.2);
  t.clearEnemies();
  t.step(12);
  const spot = g.world.hidingSpots.find((s) => s.type === 'wardrobe');
  g.player._enterHide(spot);
  t.step(2);
  t.expect(g.state.hidden, 'hidden').toBeTruthy();
  const said = listen(g);
  const e = t.spawn('cumshas', -0.2, -21.6);      // in the hall, a wall between
  until(t, () => { e.pos.x = -0.2; e.pos.z = -21.6; return false; }, 20);
  t.info('said', said);
  t.expect(said.filter((s) => /find a place to hide/i.test(s)).length, 'orders to hide while hidden').toBe(0);
});

// Night 3: the crosshair is on the cellar key, the errand, and E offers the shotgun.
scenario('careful-aimed-item-wins', (t) => {
  const g = begin(t, 3);
  g.world.unlock('study');
  const key = g.world.interactables.find((i) => i.item === 'cellarKey');
  const wrong = {};
  let spots = 0;
  for (let x = key.pos.x - 1.5; x <= key.pos.x + 1.5; x += 0.1) {
    for (let z = key.pos.z - 1.5; z <= key.pos.z + 1.5; z += 0.1) {
      const d = Math.hypot(x - key.pos.x, z - key.pos.z);
      if (d > 1.5 || d < 0.4 || !g.world.nav.isFree(x, z, 0.34)) continue;
      spots++;
      t.place(x, z, Math.atan2(x - key.pos.x, z - key.pos.z));
      g.camera.rotation.x = Math.atan2(key.pos.y - g.camera.position.y, d);
      g.camera.updateMatrixWorld();
      const it = g.player._scanInteract();
      if (it !== key) { const k = it ? it.item || it.noteId || it.type : 'nothing'; wrong[k] = (wrong[k] || 0) + 1; }
    }
  }
  t.info('spots', spots);
  t.info('offered instead', wrong);
  t.expect(Object.keys(wrong).length, 'other things offered with the key in the crosshair').toBe(0);
});

// The [E] prompt is drawn over the middle of the raised phone, on top of the
// radar's centre and the reboot bar.
scenario('careful-prompt-off-the-phone', (t) => {
  const g = begin(t, 2);
  g.player._enterHide(g.world.hidingSpots.find((s) => s.type === 'wardrobe'));
  t.step(2);
  t.pressKey('Tab');
  t.step(1.5);
  t.expect(g.flow.mode(), 'mode').toBe('phone');
  const box = $('interactPrompt').getBoundingClientRect(), shown = $('interactPrompt').classList.contains('show');
  const w = window.innerWidth, h = window.innerHeight;
  const over = shown && box.left < w * 0.6 && box.right > w * 0.4 && box.top < h * 0.8 && box.bottom > h * 0.2;
  t.info('prompt', { shown, left: box.left / w, right: box.right / w, top: box.top / h });
  t.expect(over, 'a prompt over the phone screen').toBe(false);
});

// Jeyan walks up and takes 62 of 100 health in the frame it arrives: no roar, no
// stomp, no raised arm, and the card then tells the player to step aside from a stomp.
scenario('careful-jeyan-swing-is-shown', (t) => {
  const g = begin(t, 3);
  t.place(0, -12, 0);
  t.step(3);
  const e = t.spawn('jeyan', 0, -15.5);
  const shown = [];
  const hit = until(t, () => { shown.push(e.animState); return g.state.health < 100; }, 15);
  t.expect(hit !== null, 'it struck').toBeTruthy();
  const last = [...new Set(shown.slice(-25, -1))];
  t.info('health left', g.state.health);
  t.info('what it showed in the 0.4 s before', last);
  t.expect(last.some((s) => s !== 'walk' && s !== 'idle'), 'a sign before the blow').toBeTruthy();
  g.player.invuln = 0;
  until(t, () => g.hud.cardKind() === 'death', 20);
  const card = $('cardLines').textContent;
  t.info('card', card);
  t.expect(/^Next timeWhen it stomps it has chosen its line/.test(card), 'charge advice for a swing').toBe(false);
});

// Cumbert says get in a wardrobe; on Night 3 the one in the parlor kills, and
// nobody has said a word about it. The tall one of Night 2 is never named either.
// Whatever he says from 12 AM to the meeting counts.
scenario('careful-new-creatures-are-taught', (t) => {
  let g = null;
  for (const [n, type, about] of [[2, 'stalker', /tall one|face it|look away|look at it/i], [3, 'screamer', /wardrobe|cupboard/i]]) {
    if (!g) g = begin(t, n, { cast: true });
    const said = listen(g);
    g.night.nightStart = freshSnapshot(n);
    g.night.retryNight();
    g.hud.hideNightCard();
    t.clearEnemies();
    g.player.godMode = true;
    t.step(14);
    if (type === 'screamer') {
      const w = g.world.parlorWardrobe;
      t.place(w.position.x, w.position.z + 3.6, 0);
      t.spawn('screamer', w.position.x, w.position.z).hideIn(w);
    } else {
      t.place(0, -4, 0);
      t.spawn('stalker', 0, -12);
    }
    t.step(12);
    t.info(type, [...said]);
    t.expect(said.some((s) => about.test(s)), `Night ${n}: a word about the ${type}`).toBeTruthy();
  }
});

// The same words about the static at every burst, up to nine times a night.
scenario('careful-static-line-once-learnt', (t) => {
  const g = begin(t, 3);
  const said = listen(g);
  t.step(12);
  for (let i = 0; i < 6; i++) {
    g.state.phoneSabotage = 1;
    t.step(2);
    t.pressKey('Tab'); t.step(0.5); t.pressKey('KeyR'); t.step(3.3); t.pressKey('Tab');
    t.step(26);
  }
  const n = said.filter((s) => s.startsWith('That static is Sickle')).length;
  t.info('times said', n);
  t.expect(n, 'the static line in one night, to a player who reboots every time').toBeLessThan(4);
});

// The game is won, and the title still offers Night 5 as if it were not.
scenario('careful-title-after-the-win', (t) => {
  const g = begin(t, 5);
  g.flow.save.startNight(g.night.nightStart);
  g.flow.descend();
  t.step(0.5);
  g.flow.refreshTitle();
  const btn = $('btnContinue');
  t.info('button', btn.hidden ? 'hidden' : btn.textContent);
  t.expect(!btn.hidden && btn.textContent === 'Continue Night 5', 'an unfinished Night 5 offered after the escape').toBe(false);
});
