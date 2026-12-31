// dev/scenarios/tracks/bash-hider.js - scenarios for bugs found by the hiding playtester.
// See ../index.js for how to register one and ../harness.js for the helpers.
// Each one fails for as long as its bug is there.

import { scenario } from '../index.js';
import { faceOf } from '../../../enemies/body.js';

const DT = 1 / 60;

// the night stopped, nobody in the house, Cumbert silent
function quiet(t, seed) {
  const g = t.start({ seed });
  t.freezeNight(); t.clearEnemies();
  g.cumbert.update = () => {};
  return g;
}

// stand at a hiding spot's way in, facing it
function atSpot(t, spot) {
  const g = t.game(), p = g.world.collide(spot.enter.x, spot.enter.z, 0.34);
  t.place(p.x, p.z, Math.atan2(p.x - spot.pos.x, p.z - spot.pos.z));
  g.player.eyeY = 1.7;
  t.step(0.1);
}

// get in and be in
function hideIn(t, spot) {
  atSpot(t, spot); t.pressKey('KeyE'); t.step(0.6);
  t.expect(t.game().player.hiding.phase, `in the ${spot.type}`).toBe('held');
}

// a free point `d` meters out into the room from the way in, or nearer where the room is small, with a clear line to it
function before(t, spot, d) {
  const { world } = t.game(), a0 = Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z);
  for (const a of [0, 0.2, -0.2, 0.4, -0.4, 0.7, -0.7, 1, -1]) {
    const x = spot.enter.x + Math.sin(a0 + a) * d, z = spot.enter.z + Math.cos(a0 + a) * d;
    if (world.nav.isFree(x, z, 0.6) && world.los(x, z, spot.enter.x, spot.enter.z)) return { x, z };
  }
  if (d > 1.6) return before(t, spot, d - 0.2);
  t.fail(`nowhere to stand ${d} m from the ${spot.type}`);
  return null;
}

// Cumbert tells a player who is already hidden to put the light out and go and hide.
scenario('hider-told-to-hide-while-hidden', (t) => {
  const g = t.start({ seed: 1 }), said = [], deliver = g.cumbert._deliver.bind(g.cumbert);
  g.night.startNight(5); g.hud.hideNightCard();
  t.clearEnemies();
  g.cumbert._deliver = (text, ctx) => { said.push({ text, hidden: g.state.hidden }); deliver(text, ctx); };
  const spot = g.world.hidingSpots[0];
  hideIn(t, spot);
  const at = before(t, spot, 2), e = t.spawn('cumshas', at.x, at.z);
  e.activate(); e.wander = () => {};
  t.step(60);
  t.expect(g.state.hidden && g.state.health, 'still hidden and not hurt').toBe(100);
  t.expect(said.filter((s) => s.hidden && /find a place to hide/i.test(s.text)).length, 'times in a minute a hidden player is told to find a place to hide').toBe(0);
});

// Nobody ever looks into a hiding place: from the first minute to six there is
// no risk in one and no reason to come out of it, on any night.
scenario('hider-hiding-costs-nothing', (t) => {
  const g = t.start({ seed: 11 }), { world, player, state } = g, out = [];
  let troubled = 0;
  for (const n of [2, 3, 4, 4]) {
    g.night.startNight(n); g.hud.hideNightCard();
    const spot = world.hidingSpots[out.length % world.hidingSpots.length];
    hideIn(t, spot);
    let inRoom = 0, near = 99;
    while (g.night.clock.hour < 5.95 && player.hidden && !state.dead && !state.caught) {
      t.step(0.05, 0.05);
      const here = g.enemies.enemies.filter((e) => ['shambler', 'jeyan', 'cumshas'].includes(e.type) && !(e.sleepT > 0) && world.roomAt(e.pos.x, e.pos.z) === world.roomAt(spot.enter.x, spot.enter.z));
      if (here.length) inRoom += 0.05;
      for (const e of here) near = Math.min(near, Math.hypot(e.pos.x - spot.enter.x, e.pos.z - spot.enter.z));
    }
    if (!player.hidden || state.health < 100) troubled++;
    out.push({ night: n, spot: spot.type, outAt: +g.night.clock.hour.toFixed(1), health: state.health, secsWithSomebodyInTheRoom: Math.round(inRoom), nearest: +near.toFixed(1) });
  }
  t.info('nights', out);
  t.expect(troubled, 'nights, of four spent wholly in one hiding place, on which that had any price').toBeGreaterThan(0);
});

// "Kill your light, crouch and hide": crouching changes nothing about being seen.
scenario('hider-crouch-is-not-seen-less', (t) => {
  const g = quiet(t, 5), secs = {};
  g.player.godMode = true; g.player.locked = true;
  for (const stance of ['standing', 'crouched']) for (const type of ['shambler', 'cumshas']) {
    t.clearEnemies(); t.place(0, -2, Math.PI);
    g.state.flashlightOn = false; g.player.held.crouch = stance === 'crouched';
    t.step(0.5);
    const e = t.spawn(type, 0, -12);
    if (e.activate) { e.setNight(4); e.activate(); }
    e.facing = 0; e.wander = () => {};
    let s = 0;
    while (s < 10 && e.brain.mode !== 'hunt') { t.step(DT, DT); s += DT; }
    secs[`${type} ${stance}`] = +s.toFixed(2);
  }
  t.info('secondsToBeSeenAt10m', secs);
  for (const type of ['shambler', 'cumshas']) t.expect(secs[`${type} crouched`], `${type}: seconds to spot a still, crouched player with the light off at 10 m, against ${secs[type + ' standing']} standing`).toBeGreaterThan(secs[type + ' standing'] * 1.3);
});

// Jeyan sees all round him, at once and in the dark.
scenario('hider-jeyan-sees-behind-him', (t) => {
  const g = quiet(t, 5);
  g.player.godMode = true; g.player.locked = true;
  t.place(0, -2, Math.PI); g.state.flashlightOn = false; g.player.held.crouch = true; t.step(0.5);
  const e = t.spawn('jeyan', 0, -14);
  e.facing = e.group.rotation.y = Math.PI; e.wander = () => {};      // his back to the player
  let s = 0;
  while (s < 3 && e.mode === 'idle') { t.step(DT, DT); s += DT; }
  t.info('secondsToTheRoar', +s.toFixed(2));
  t.expect(e.mode, 'what Jeyan does, his back to a still, crouched player 12 m away in the dark').toBe('idle');
});

// The Step out prompt sits over the phone: over the middle of the map, where the
// player and the nearest dots are, and over the reboot line.
scenario('hider-prompt-over-the-phone', (t) => {
  const g = quiet(t, 6);
  for (const spot of g.world.hidingSpots) {
    hideIn(t, spot); t.pressKey('Tab'); t.step(5);
    t.expect(g.state.phoneUp, `${spot.type}: the phone is up`).toBe(true);
    const p = t.promptOverPhone();
    t.expect(p.shown, `${spot.type}: the prompt is still there`).toBe(true);
    t.expect(p.over, `${spot.type}: the prompt lies over the phone`).toBe(false);
    t.pressKey('Tab'); t.step(1); t.pressKey('KeyE'); t.step(1);
  }
});

// The house and the clock wait behind a note, the flashlight's cell does not.
scenario('hider-battery-behind-a-note', (t) => {
  const g = t.start({ seed: 7 });
  t.step(0.2);
  g.story.showNote('dining'); t.step(DT, DT);
  const cell = g.state.battery, clock = g.night.clock.elapsed;
  t.step(30);
  t.expect(g.night.clock.elapsed - clock, 'seconds the clock ran behind the note').toBe(0);
  t.expect(cell - g.state.battery, 'percent of the cell used up in half a minute of reading').toBeLessThan(0.5);
});

// Coming out, by choice or dragged, turns the player round to face the furniture:
// their back is to the room, and to whatever has just torn the doors open.
scenario('hider-out-with-the-back-to-the-room', (t) => {
  const g = quiet(t, 8), { world, player, state, camera, THREE } = g, v = new THREE.Vector3(), out = [];
  const off = (x, z) => {       // degrees between the view and a point
    camera.getWorldDirection(v);
    const dx = x - camera.position.x, dz = z - camera.position.z;
    return Math.round(Math.acos(Math.min(1, (v.x * dx + v.z * dz) / Math.hypot(v.x, v.z) / Math.hypot(dx, dz))) * 180 / Math.PI);
  };
  for (const spot of world.hidingSpots) {
    t.clearEnemies(); state.health = 100; player.invuln = 0;
    atSpot(t, spot);
    const at = before(t, spot, 3), e = t.spawn('shambler', at.x, at.z);
    for (let k = 0; k < 90 && e.brain.mode !== 'hunt'; k++) {       // it looks at them until it is sure
      e.facing = Math.atan2(spot.enter.x - e.pos.x, spot.enter.z - e.pos.z); t.step(DT, DT);
    }
    t.pressKey('KeyE');
    for (let s = 0; s < 12 && (player.hidden || player.hiding.phase); s += DT) t.step(DT, DT);
    t.expect(state.health, `${spot.type} (${world.roomAt(spot.enter.x, spot.enter.z)}): health after being dragged out`).toBeLessThan(100);
    const angle = off(e.pos.x, e.pos.z);
    camera.updateMatrixWorld();
    const face = faceOf(e, v).project(camera);      // facing it is not enough: a hunched one is below a level view
    out.push({ spot: spot.type, degreesFromTheAttacker: angle, faceInThePicture: [+face.x.toFixed(2), +face.y.toFixed(2)] });
    t.expect(Math.max(Math.abs(face.x), Math.abs(face.y)), `${spot.type}: how far its face is from the middle of the picture (1 is the edge)`).toBeLessThan(0.9);
    t.expect(angle, `${spot.type}: degrees between where the player looks and what dragged them out`).toBeLessThan(60);
  }
  t.info('views', out);
});

// Struck dead in a hiding place by something that watched them get in: the card
// gives the creature's usual advice and never says that hiding failed, or why.
scenario('hider-card-says-why-hiding-failed', (t) => {
  const g = quiet(t, 9), { world, player, state } = g, spot = world.hidingSpots[0], cards = {};
  for (const type of ['jeyan', 'shambler']) {
    t.clearEnemies(); state.dead = state.caught = false; state.health = 15; player.invuln = 0;
    atSpot(t, spot);
    const at = before(t, spot, 3), e = t.spawn(type, at.x, at.z);
    e.facing = Math.atan2(spot.enter.x - at.x, spot.enter.z - at.z);
    if (e.brain) for (let k = 0; k < 90 && e.brain.mode !== 'hunt'; k++) t.step(DT, DT); else t.step(DT, DT);
    t.pressKey('KeyE');
    let inside = false;
    for (let s = 0; s < 15 && !state.dead && !state.caught; s += DT) { inside = player.hidden; t.step(DT, DT); }
    t.expect(inside, `${type}: struck while hidden`).toBe(true);
    for (let s = 0; s < 6 && g.hud.cardKind() !== 'death'; s += DT) t.step(DT, DT);
    cards[type] = document.getElementById('cardLines').textContent;
    t.expect(/saw you|watch|seen/i.test(cards[type]), `${type}: the card says it saw the player hide`).toBe(true);
    g.night.active = true; g.flow.retry(); g.hud.hideNightCard(); t.freezeNight();
  }
  t.info('cards', cards);
});

// In a wardrobe the gap is how the player knows whether it is safe. A shambler
// right in front of it, 4 m off, hardly changes the picture.
scenario('hider-sees-what-is-outside', async (t) => {
  const g = quiet(t, 10), { world, camera, player } = g, W = 320, H = 180;
  // one with free floor straight ahead: a creature off to the side is behind the boards
  const ahead = ({ enter: e, pos: p }) => { const d = Math.hypot(e.x - p.x, e.z - p.z); return { x: e.x + (e.x - p.x) / d * 2.8, z: e.z + (e.z - p.z) / d * 2.8 }; };
  const spot = world.hidingSpots.find((s) => { const { x, z } = ahead(s); return s.type === 'wardrobe' && world.nav.isFree(x, z, 0.6) && world.los(x, z, s.enter.x, s.enter.z); });
  camera.aspect = 16 / 9; camera.updateProjectionMatrix();
  const picture = () => {
    g.postfx.render(DT);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'); ctx.drawImage(g.renderer.domElement, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data, out = [];
    for (let i = 0; i < d.length; i += 4) out.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    return out;
  };
  hideIn(t, spot); t.step(3);
  const at = ahead(spot), e = t.spawn('shambler', at.x, at.z);
  e.behave = () => e.walkAnim(DT, 0.1, 0.3);
  e.facing = e.group.rotation.y = Math.atan2(spot.enter.x - at.x, spot.enter.z - at.z);
  t.step(1); await new Promise((r) => setTimeout(r, 1500)); t.step(0.1);
  // both from the same moment: the view moves with the player's breath
  const with_ = picture();
  e.group.visible = false;
  const empty = picture(), again = picture();
  let n = 0, sum = 0, noise = 0;
  for (let i = 0; i < empty.length; i++) { noise = Math.max(noise, Math.abs(again[i] - empty[i])); const d = Math.abs(with_[i] - empty[i]); if (d > 1) { n++; sum += d; } }
  t.info('picture', { room: world.roomAt(spot.enter.x, spot.enter.z), metersFromTheEyes: +e.distToPlayerXZ({ playerPos: camera.position }).toFixed(1), pixelsItChanges: n, ofAll: W * H, meanChange: +(sum / Math.max(1, n)).toFixed(1), noise: +noise.toFixed(1) });
  t.expect(player.hidden, 'still hidden').toBe(true);
  // 6.3 before the eyes opened to the dark in there
  t.expect(sum / Math.max(1, n), 'how much darker or lighter (0 to 255) the gap gets where a shambler stands in it').toBeGreaterThan(10);
});

// Night 1's errand is to ward Peal when it is close. In a hiding place it never
// is: Peal drifts off and waits 16 m away, and nobody says so.
scenario('hider-ward-lesson-goes-silent', (t) => {
  const g = t.start({ seed: 12 }), said = [], deliver = g.cumbert._deliver.bind(g.cumbert);
  g.cumbert._deliver = (text, ctx) => { said.push(+g.night.clock.hour.toFixed(1)); deliver(text, ctx); };
  hideIn(t, g.world.hidingSpots[1]);
  t.pressKey('Tab'); t.step(1); t.pressKey('Tab');
  g.player.godMode = true;
  while (g.night.clock.hour < 5.5 && g.player.hidden) t.step(0.05, 0.05);
  t.expect(document.getElementById('objectiveText').textContent, 'the objective at half past five').toBe('Ward Peal when it is close: phone up, left mouse');
  t.info('hoursOfCumbertsLines', said);
  t.expect(said.filter((h) => h > 1.5).length, 'lines from Cumbert in four hours of waiting for a ward that cannot happen').toBeGreaterThan(0);
});

// A line Cumbert repeats fills the phone's log with copies of itself.
scenario('hider-same-line-three-times', (t) => {
  const g = t.start({ seed: 13 });
  t.clearEnemies();
  t.step(45);
  const log = g.phone.messages.map((m) => (typeof m === 'string' ? m : m.text));
  t.info('log', log);
  t.expect(log.length - new Set(log).size, 'lines in the phone log that are copies of another').toBe(0);
});

// The same without anybody about: a plain step out ends with the face to the furniture.
scenario('hider-steps-out-facing-the-room', (t) => {
  const g = quiet(t, 14), { world, camera, THREE } = g, v = new THREE.Vector3();
  for (const spot of world.hidingSpots) {
    hideIn(t, spot); t.step(1);
    const inside = camera.getWorldDirection(v).clone();
    t.pressKey('KeyE'); t.step(1);
    t.expect(g.player.hiding.phase, `${spot.type}: out again`).toBe('');
    t.expect(Math.round(inside.angleTo(camera.getWorldDirection(v)) * 180 / Math.PI), `${spot.type}: degrees the view is turned round on the way out`).toBeLessThan(60);
  }
});

// A crouched player's eyes are at 1.05 m. Furniture higher than that and right in
// front of them hides nothing: every sight line is tested at 1.2 m.
scenario('hider-crouch-behind-furniture', (t) => {
  const g = quiet(t, 15), { world, state, player } = g;
  player.godMode = true; player.locked = true;
  let tried = 0, seen = 0;
  for (const c of world.colliders.filter((b) => b.h != null && b.h > 1.05 && b.h < 1.2)) {
    const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
    for (const [px, pz, ex, ez] of [[x, c.maxZ + 0.45, x, c.minZ - 4], [x, c.minZ - 0.45, x, c.maxZ + 4], [c.maxX + 0.45, z, c.minX - 4, z], [c.minX - 0.45, z, c.maxX + 4, z]]) {
      if (!world.nav.isFree(px, pz, 0.36) || !world.nav.isFree(ex, ez, 0.45) || !world.los(ex, ez, px, pz)) continue;
      tried++; t.clearEnemies(); t.place(px, pz); state.flashlightOn = false; player.held.crouch = true; t.step(1);
      const e = t.spawn('shambler', ex, ez);
      e.facing = Math.atan2(px - ex, pz - ez); e.wander = () => {};
      for (let s = 0; s < 3 && e.brain.mode !== 'hunt'; s += DT) t.step(DT, DT);
      if (e.brain.mode === 'hunt') seen++;
    }
  }
  t.info('places', { tried, seen });
  t.expect(tried, 'places to crouch behind furniture').toBeGreaterThan(0);
  t.expect(seen, 'of them where a shambler on the far side sees the player').toBe(0);
});

// "Cumshas has your scent" while it only patrols, with a wall between, and has
// no idea where the player is.
scenario('hider-scent-only-when-hunted', (t) => {
  const g = t.start({ seed: 8 }), { world } = g, said = [], deliver = g.cumbert._deliver.bind(g.cumbert);
  g.night.startNight(5); g.hud.hideNightCard(); t.clearEnemies();
  const m = t.freeSpotIn('master'); t.place(m.x, m.z);
  let at = null;
  for (let r = 4; r < 8 && !at; r += 0.5) for (let k = 0; k < 24 && !at; k++) {
    const x = m.x + Math.sin(k / 12 * Math.PI) * r, z = m.z + Math.cos(k / 12 * Math.PI) * r, room = world.roomAt(x, z);
    if (room && room !== 'master' && world.nav.isFree(x, z, 0.6) && !world.los(x, z, m.x, m.z)) at = { x, z };
  }
  const e = t.spawn('cumshas', at.x, at.z);
  e.activate(); e.wander = () => {};
  g.cumbert._deliver = (text, ctx) => { said.push({ text, mode: e.brain.mode }); deliver(text, ctx); };
  t.step(20);
  t.expect(e.brain.mode, 'Cumshas, in the next room').toBe('patrol');
  t.expect(said.filter((s) => /has your scent/i.test(s.text) && s.mode === 'patrol').length, 'times he says it has the player\'s scent').toBe(0);
});
