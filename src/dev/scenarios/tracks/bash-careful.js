// dev/scenarios/tracks/bash-careful.js - scenarios for bugs found by the careful playtester:
// a new player who reads everything and does what the game says. Each one fails
// until its bug is fixed.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { freshSnapshot } from '../../../core/nights2.js';
import { loading } from '../../../loading.js';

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

  g.night.nightStart = freshSnapshot(2);
  g.night.retryNight();
  g.hud.hideNightCard();
  t.clearEnemies();
  t.step(12);
  const small = g.world.interactables.find((i) => i.item === 'studyKey'), at = t.standNear(small);
  t.place(at.x, at.z, at.yaw);
  t.step(0.1);
  seen.clear();
  t.pressKey('KeyE');
  t.expect(g.state.items.studyKey, 'the study key was taken').toBeTruthy();
  until(t, () => { seen.add(spoken()); return false; }, 20);
  t.info('after the study key', [...seen].filter(Boolean));
  t.expect([...seen].some((s) => s.startsWith('The study key.')), 'Night 2: what was picked up was on the screen').toBeTruthy();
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
  t.expect(said.filter((s) => /has your scent|then hide|place to hide/i.test(s)).length, 'orders to hide while hidden').toBe(0);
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

// ---- added by the verifier

// Jeyan watches the player get into the wardrobe and drags them out. The card
// talks about stepping aside from a stomp that never came.
scenario('careful-jeyan-card-names-the-cause', (t) => {
  const g = begin(t, 4);
  const spot = g.world.hidingSpots.find((s) => s.type === 'wardrobe');
  t.place(spot.enter.x, spot.enter.z, 0);
  t.step(0.2);
  const at = g.world.nav.nearestFree(spot.enter.x + 0.5, spot.enter.z + 3, 0.6);
  const e = t.spawn('jeyan', at.x, at.z), modes = new Set();
  t.step(DT);
  g.player._enterHide(spot);
  t.step(DT);
  t.expect(!!e._saw, 'it saw the player get in').toBeTruthy();
  const card = until(t, () => { modes.add(e.mode); return g.hud.cardKind() === 'death'; }, 40);
  t.expect(card !== null, 'it caught the player').toBeTruthy();
  t.info('its modes', [...modes]);
  t.info('card', $('cardTitle').textContent + ' / ' + $('cardLines').textContent);
  t.expect(modes.has('charge'), 'it charged').toBe(false);
  t.expect(/stomp|charge/i.test($('cardLines').textContent), 'charge advice for being dragged out').toBe(false);
});

// Night 1 with the errand done and the player hidden, as told: nothing is said or
// shown for more than three minutes. 90 seconds is a generous limit.
scenario('careful-night-one-goes-quiet', (t) => {
  const g = begin(t, 1, { cast: true });
  g.night.clock.skipTo(1.4);
  g.night.tonight.phoneRaised = true;
  g.night._wards0 = g.enemies.wards - 1;
  g.state.notesRead.add('dining');
  t.step(DT);
  t.expect(g.night.errandDone(), 'the errand is done').toBeTruthy();
  g.player._enterHide(g.world.hidingSpots.find((s) => s.type === 'bed'));
  let last = '', quiet = 0, longest = 0, at = 0;
  const words = () => spoken() + '|' + [...document.querySelectorAll('.toast')].map((n) => n.textContent).join('|');
  until(t, () => {
    const now = words();
    if (now !== last && now !== '|') quiet = 0;
    last = now; quiet += DT;
    if (quiet > longest) { longest = quiet; at = g.night.clock.hour; }
    return g.night.transitioning || g.state.dead || g.state.caught;
  }, 260);
  t.info('ended', { how: g.night.ending, health: g.state.health });
  t.info('longest silence', { secs: Math.round(longest), until: +at.toFixed(2) });
  t.expect(longest, 'seconds with nothing said or shown').toBeLessThan(90);
});

// Night 5 at 12 AM: the arrow leads to a gate that cannot open for five hours,
// and nobody says to hide until then.
scenario('careful-night-five-says-wait', (t) => {
  const g = begin(t, 5);
  const said = listen(g);
  t.step(20);
  t.info('objective', $('objectiveText').textContent);
  t.info('said', said);
  const gate = g.world.interactables.find((i) => i.type === 'gate').pos, to = g.hud._objTarget;
  t.expect(!!to && Math.hypot(to.x - gate.x, to.z - gate.z) < 1.5, 'the arrow leads to the shut gate at 12 AM').toBe(false);
  t.expect(said.some((s) => /hid(e|den)|wardrobe|under a bed/i.test(s)), 'a word about hiding until it is time').toBeTruthy();
});

// Night 1: "the pale ringed dot is Peal" is said over an empty map, and the dot
// comes about 20 seconds later.
scenario('careful-peal-line-with-a-dot', (t) => {
  const RADAR = 17;                               // meters on the map (phone.js RADAR_RANGE)
  const g = begin(t, 1, { cast: true });
  const said = listen(g);
  const peal = () => g.enemies.enemies.find((e) => e.type === 'peal');
  const far = () => Math.hypot(peal().pos.x - g.camera.position.x, peal().pos.z - g.camera.position.z);
  t.step(5);
  t.pressKey('Tab');
  const line = until(t, () => said.some((s) => /pale ringed dot/.test(s)), 60), away = far();
  const dot = until(t, () => far() <= RADAR, 60);
  t.info('the line', { secsAfterThePhone: line && +line.toFixed(1), metersToPeal: +away.toFixed(1), dotSecsLater: dot && +dot.toFixed(1) });
  t.expect(line !== null, 'he explains the dot').toBeTruthy();
  t.expect(away, 'meters to Peal when he points it out').toBeLessThan(RADAR);
});

// Night 1: "the arrow at the edge of your screen" is said with the phone up, when
// there is no arrow, and nothing says how to put the phone away.
scenario('careful-arrow-line-with-an-arrow', (t) => {
  const g = begin(t, 1);
  const said = listen(g);
  t.step(4);
  t.pressKey('Tab');
  t.step(14);
  g.night._wards0 = g.enemies.wards - 1;          // the ward, with the phone up
  let mode = null;
  const line = until(t, () => { if (mode === null && said.some((s) => /arrow at the edge/.test(s))) mode = g.flow.mode(); return mode !== null; }, 30);
  t.expect(line !== null, 'he explains the arrow').toBeTruthy();
  t.info('mode when it is said', mode);
  const tab = said.some((s) => /(tab|put|lower).*(away|down)/i.test(s));
  t.expect(mode === 'playing' || tab, 'the arrow is there, or he says how to put the phone away').toBeTruthy();
});

// The dawn card says the errand was done at 12 AM, when the night began, for
// everything done in the first hour.
scenario('careful-dawn-card-time', (t) => {
  const g = begin(t, 2);
  g.night.clock.skipTo(0.9);
  g.state.items.studyKey = true;
  g.night.tonight.rebooted = true;
  t.step(0.2);
  g.night.clock.skipTo(5.99);
  until(t, () => g.night.transitioning, 5);
  const stats = $('card').textContent.replace(/\s+/g, ' ').trim();
  t.info('card', stats);
  t.expect(/done at 12 AM/.test(stats), 'an errand finished at 12:54 said to be done at 12 AM').toBe(false);
});

// The flashlight burns behind the night card, before the player can see or act.
scenario('careful-light-waits-for-the-card', (t) => {
  const g = t.start({ seed: 5 });
  g.night.nightStart = freshSnapshot(2);
  g.night.retryNight();
  const secs = until(t, () => !g.hud.cardUp(), 10);
  t.info('after the card', { secs: +secs.toFixed(1), battery: +g.state.battery.toFixed(2), clock: g.night.clock.hour });
  t.expect(g.state.battery, 'battery when the night card lifts').toBeGreaterThan(99.9);
});

// ---- pictures: these read the pixels the game drew, so they need a GPU

const W = 320, H = 180;

async function furnished(g) {
  await g.loaded;
  await loading.ready;
  await g.world.dressing.ready;
}

// the frame as it is now: rgb(x, y) of a W by H picture
function frame(g) {
  g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
  g.postfx.render(0);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(g.renderer.domElement, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  return (x, y) => { const o = 4 * (y * W + x); return [px[o], px[o + 1], px[o + 2]]; };
}
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// The first view of Night 4 with the flashlight off: the mirror over the dresser
// blazes with the sky map's reflection, brighter than any lamp in the room.
scenario('careful-mirror-is-not-a-lamp', async (t) => {
  const g = begin(t, 4);
  if (g.postfx.image.software) { t.info('note', 'software renderer: nothing to check'); return; }
  await furnished(g);
  g.state.flashlightOn = false;
  t.step(1);
  const at = frame(g);
  let sum = 0, n = 0;
  for (let y = 64; y < 96; y++) for (let x = 266; x < 298; x++) { sum += luma(at(x, y)); n++; }   // the mirror, right of the door
  t.info('mean luma of the mirror, no flashlight', +(sum / n).toFixed(1));
  t.expect(sum / n, 'mean luma of a mirror in a dark room').toBeLessThan(90);
});

// Fresh blood in the dark, flashlight off: it lights itself.
scenario('careful-blood-is-not-a-lamp', async (t) => {
  const g = begin(t, 3);
  if (g.postfx.image.software) { t.info('note', 'software renderer: nothing to check'); return; }
  await furnished(g);
  const c = g.world.roomCenter('master'), f = g.world.nav.nearestFree(c.x, c.z, 0.5);
  t.place(f.x, f.z + 2.2, 0);
  g.camera.rotation.x = -0.65;
  g.state.flashlightOn = false;
  t.step(1);
  const before = frame(g);
  for (let i = 0; i < 6; i++) g.world.bloodSpatter(f.x, f.z, 1.3);
  t.step(DT);
  const after = frame(g);
  let most = 0, brighter = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gain = after(x, y)[0] - before(x, y)[0];
    most = Math.max(most, gain);
    if (gain > 40) brighter++;
  }
  t.info('red added to a dark floor', { most, percentOfThePicture: +(100 * brighter / (W * H)).toFixed(2) });
  t.expect(100 * brighter / (W * H), 'percent of the picture the blood lights up on its own').toBeLessThan(0.2);
});

// The pistol on the dining table, looked down at from the edge: the cloth and the
// gun burn to nearly one tone, mostly under the chandelier. By the beam alone the gun
// has about 0.4 of the cloth's luma.
scenario('careful-pistol-stands-out', async (t) => {
  const g = begin(t, 1);
  if (g.postfx.image.software) { t.info('note', 'software renderer: nothing to check'); return; }
  await furnished(g);
  const gun = g.world.interactables.find((i) => i.item === 'pistol');
  t.place(gun.pos.x, gun.pos.z + 0.75, 0);
  t.step(0.5);
  g.camera.rotation.x = Math.atan2(gun.pos.y - g.camera.position.y, 0.75);
  t.step(DT);
  const shown = frame(g);
  gun.object.visible = false;
  const bare = frame(g);
  gun.object.visible = true;
  let gunSum = 0, clothSum = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = luma(shown(x, y)), b = luma(bare(x, y));
    if (Math.abs(a - b) < 6) continue;
    gunSum += a; clothSum += b; n++;
  }
  t.info('gun and cloth', { pixels: n, gun: Math.round(gunSum / n), cloth: Math.round(clothSum / n) });
  t.expect(n, 'pixels of the gun').toBeGreaterThan(30);
  t.expect(gunSum / clothSum, 'luma of the gun against the cloth under it').toBeLessThan(0.8);
});
