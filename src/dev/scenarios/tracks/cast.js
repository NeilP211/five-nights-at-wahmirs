// dev/scenarios/tracks/cast.js - scenarios for the cast track: Jeyan's charge,
// Sickle's bursts, Peal and the ward, Cumbert's messages and the phone.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { losClear } from '../../../core/geom.js';
import { NIGHTS } from '../../../core/nights2.js';

const DT = 1 / 60;
const TRIALS = 100;

// record every call of obj[name] as { at (sim seconds), args }; still calls through
function spy(g, obj, name) {
  const calls = [], original = obj[name];
  obj[name] = function (...args) {
    calls.push({ at: g.sim.time, args });
    return original ? original.apply(this, args) : undefined;
  };
  return calls;
}

// the game with nobody in it: no spawns, no night logic, no Cumbert
function emptyHouse(t, seed) {
  const g = t.start({ seed });
  t.freezeNight();
  t.clearEnemies();
  g.cumbert.update = () => {};
  g.player.locked = true;      // the keys move the player
  return g;
}

const gap = (g, e) => Math.hypot(e.pos.x - g.camera.position.x, e.pos.z - g.camera.position.z);

// ---------------------------------------------------------------- Jeyan

// One charge down the hall from 7 m. each(j, g, secs) runs before every frame,
// secs being the time since the windup began (null before it).
function hallCharge(t, g, each) {
  t.clearEnemies();
  const px = (Math.random() - 0.5) * 0.8, jx = (Math.random() - 0.5) * 1.2;
  t.place(px, -11.2, 0);       // facing north, toward Jeyan
  g.player.hidden = g.state.hidden = false;
  g.player.invuln = 0; g.state.health = 100; g.state.stamina = 100;
  const j = t.spawn('jeyan', jx, -18.2);
  let since = null, ended = false, closest = 99;
  for (let i = 0; i < 12 * 60 && !ended; i++) {
    if (j.mode === 'windup' && since === null) since = 0;
    each(j, g, since);
    t.step(DT, DT);
    if (since !== null) since += DT;
    if (j.mode === 'charge') closest = Math.min(closest, gap(g, j));
    ended = since !== null && j.mode !== 'windup' && j.mode !== 'charge';
  }
  if (!ended) t.fail('a charge never started or never ended');
  for (const k of ['KeyA', 'KeyD']) t.keyUp(k);
  return { hit: g.state.health < 100, closest };
}

scenario('jeyan-sidestep', (t) => {
  const g = emptyHouse(t, 11);
  let hits = 0, closest = 99;
  for (let n = 0; n < TRIALS; n++) {
    const react = Math.random() * 0.35;        // a human reaction to the stomp
    let from = null, key = null;
    const r = hallCharge(t, g, (j, _, since) => {
      if (since === null || since < 0.5 + react) return;
      const x = g.camera.position.x;
      if (from === null) { from = x; key = x > 0 ? 'KeyA' : 'KeyD'; t.keyDown(key); }
      else if (Math.abs(x - from) >= 2) t.keyUp(key);
    });
    if (r.hit) hits++;
    closest = Math.min(closest, r.closest);
  }
  t.info('trials', TRIALS); t.info('hits', hits); t.info('closestPassM', +closest.toFixed(2));
  t.expect(hits, 'hits on a player who stepped 2 m aside after the stomp').toBe(0);
});

scenario('jeyan-standing-still', (t) => {
  const g = emptyHouse(t, 12);
  let hits = 0;
  for (let n = 0; n < TRIALS; n++) if (hallCharge(t, g, () => {}).hit) hits++;
  t.info('trials', TRIALS); t.info('hits', hits);
  t.expect(hits, 'hits on a player who froze').toBe(TRIALS);
});

scenario('jeyan-hidden-player', (t) => {
  const g = emptyHouse(t, 13);
  let hits = 0, readingHits = 0;
  for (let n = 0; n < TRIALS; n++) {
    const when = Math.random() * 0.9;          // hides on the charge line, mid windup
    if (hallCharge(t, g, (j, _, since) => {
      if (since !== null && since >= when) g.player.hidden = g.state.hidden = true;
    }).hit) hits++;
  }
  g.player.hidden = g.state.hidden = false;
  for (let n = 0; n < 10; n++) {               // a note opened mid windup holds everything until it is put down
    let read = false;
    hallCharge(t, g, (j, _, since) => {
      if (since === null || read) return;
      read = true;
      const at = j.pos.clone(), left = j.windupT;
      g.story.showNote('intro'); t.step(2, DT); g.story.hide();
      if (g.state.health < 100 || j.pos.distanceTo(at) > 0.001 || j.windupT !== left) readingHits++;
      g.player.hidden = g.state.hidden = true;
    });
  }
  g.player.hidden = g.state.hidden = false;
  t.info('trials', TRIALS); t.info('hits', hits); t.info('readingHits', readingHits);
  t.expect(hits, 'hits on a hidden player').toBe(0);
  t.expect(readingHits, 'notes that did not hold Jeyan still').toBe(0);
});

scenario('jeyan-windup-tell', (t) => {
  const g = emptyHouse(t, 14);
  const pose = (j) => [j.parts.armL.rotation.x, j.parts.armR.rotation.x, j.parts.torso.rotation.x];
  g.player.godMode = true;

  // the walk: a hidden player in another room, so it just wanders
  t.place(0, 4, 0); g.player.hidden = g.state.hidden = true;
  let j = t.spawn('jeyan', 0, -14);
  const walk = [];
  for (let i = 0; i < 300; i++) { t.step(DT, DT); walk.push(pose(j)); }
  t.expect(j.animState, 'animState while wandering').toBe('walk');

  const steps = spy(g, g.audio, 'jeyanStep');
  const states = new Set();
  let nearest = 99, frames = 0, shake = 0, stomps = 0, lockAt = null, turned = 0, startAt = null;
  for (let n = 0; n < 10; n++) {
    let dir = null, last = 0;
    startAt = null;
    hallCharge(t, g, (jj, _, since) => {
      if (since === null) { steps.length = 0; return; }
      if (startAt === null) startAt = g.sim.time;
      states.add(jj.animState);
      if (jj.mode === 'windup' && since > 0) {
        frames++;
        const p = pose(jj);
        for (const w of walk) nearest = Math.min(nearest, Math.max(...p.map((v, k) => Math.abs(v - w[k]))));
        if (since > 0.45) shake = Math.max(shake, Math.abs(g.camera.position.y - last));
        const heavy = steps.find((s) => s.args[2] >= 1.8);
        if (heavy && dir === null) { stomps++; lockAt = heavy.at - startAt; dir = jj.chargeDir.clone(); t.keyDown('KeyD'); }
      }
      last = g.camera.position.y;
      if (dir) turned = Math.max(turned, jj.chargeDir.distanceTo(dir));
    });
  }
  t.info('windupFrames', frames); t.info('leastPoseDifferenceRad', +nearest.toFixed(2));
  t.info('stomps', stomps); t.info('lockAtSecs', lockAt === null ? null : +lockAt.toFixed(2));
  t.info('cameraShakeM', +shake.toFixed(3)); t.info('states', [...states]);
  t.expect(nearest, 'smallest windup to walk pose difference in radians').toBeGreaterThan(0.5);
  t.expect(states.has('windup') && states.has('charge'), 'animState names the windup and the charge').toBe(true);
  t.expect(stomps, 'windups with a stomp').toBe(10);
  t.expect(lockAt === null ? 9 : lockAt, 'seconds from windup to stomp').toBeCloseTo(0.5, 0.05);
  t.expect(turned, 'change of the charge direction after the stomp').toBe(0);
  t.expect(shake, 'camera shake at the stomp').toBeGreaterThan(0.01);
});

scenario('jeyan-crash-and-miss', (t) => {
  const g = emptyHouse(t, 15);
  // step off the line: everything from here on ends without a hit
  const away = (j, x, z) => { if (j.mode === 'charge') g.camera.position.set(x, 1.7, z); };
  const recover = (j) => { let n = 0; while (j.mode !== 'idle' && n < 600) { t.step(DT, DT); n++; } return n * DT; };

  // into the south wall of the foyer
  t.place(3, 6.6, 0);
  let j = t.spawn('jeyan', 3, 1.4), i = 0;
  for (; i < 600 && j.mode !== 'stunned' && j.mode !== 'recover'; i++) { away(j, -4, 5.5); t.step(DT, DT); }
  t.expect(j.mode, 'mode after hitting a wall').toBe('stunned');
  t.expect(j.pos.z, 'where the wall stopped it').toBeLessThan(7.3);
  t.step(DT, DT);
  t.expect(j.animState, 'animState after hitting a wall').toBe('stunned');
  let hp = j.health; j.takeDamage(10, {}); const stunnedDamage = hp - j.health;
  g.player.hidden = g.state.hidden = true;      // leave it alone while it comes round
  const stunSecs = recover(j) + DT;
  hp = j.health; j.takeDamage(10, {}); const normalDamage = hp - j.health;
  g.player.hidden = g.state.hidden = false;

  // a clean miss down the empty middle of the hall
  t.clearEnemies();
  t.place(0, -13.5, 0);
  j = t.spawn('jeyan', 0, -19);
  for (i = 0; i < 600 && j.mode !== 'stunned' && j.mode !== 'recover'; i++) { away(j, 0, 6); t.step(DT, DT); }
  t.expect(j.mode, 'mode after a clean miss').toBe('recover');
  g.player.hidden = g.state.hidden = true;
  const missSecs = recover(j);

  t.info('stunSecs', +stunSecs.toFixed(2)); t.info('missSecs', +missSecs.toFixed(2));
  t.info('damageStunned', stunnedDamage); t.info('damageAwake', normalDamage);
  t.expect(stunSecs, 'stun after a wall').toBeCloseTo(3, 0.1);
  t.expect(missSecs, 'recovery after a miss').toBeCloseTo(1.4, 0.1);
  t.expect(stunnedDamage, 'damage from a 10 point hit while stunned').toBe(30);
  t.expect(normalDamage, 'damage from a 10 point hit otherwise').toBe(10);
});

scenario('jeyan-voice', (t) => {
  const g = emptyHouse(t, 16);
  const loops = spy(g, g.audio, 'loopAt');
  hallCharge(t, g, () => {});
  const names = loops.map((c) => c.args[0]);
  t.info('loops', names);
  t.expect(names.includes('jeyanGrowl'), 'Jeyan growls').toBe(true);
  t.expect(names.includes('shamblerGroan'), 'Jeyan borrows the shambler groan').toBe(false);
});

// ---------------------------------------------------------------- Sickle

scenario('sickle-burst', (t) => {
  const g = t.start({ seed: 21, god: true });
  g.night.startNight(2, { reposition: true });
  g.hud.hideNightCard();
  const screeches = spy(g, g.audio, 'sickleScreech');
  const sab = () => g.state.phoneSabotage;
  const runUntil = (secs, fn) => { let n = 0; while (!fn() && n < secs * 60) { t.step(DT, DT); n++; } return n * DT; };

  const onset = runUntil(60, () => sab() > 0.5);
  t.expect(sab(), 'corruption inside 60 s on Night 2').toBeGreaterThan(0.5);
  let low = 1;
  for (let i = 0; i < 20 * 60; i++) { t.step(DT, DT); low = Math.min(low, sab()); }
  t.expect(low, 'lowest corruption over the next 20 s').toBeGreaterThan(0.5);
  t.expect(screeches.length, 'screeches in one burst').toBe(1);

  g.phone.raise(); t.step(0.5);
  g.phone.startReboot(); t.step(3.1);
  t.expect(sab(), 'corruption after a reboot').toBe(0);
  const clean = runUntil(60, () => sab() > 0);
  t.expect(clean, 'clean seconds after a reboot').toBeGreaterThan(13.8);
  t.step(5);
  t.expect(sab(), 'the next burst').toBeGreaterThan(0.5);
  t.expect(screeches.length, 'screeches after two bursts').toBe(2);
  t.info('onsetSecs', +onset.toFixed(1)); t.info('lowestHeld', +low.toFixed(2));
  t.info('cleanSecs', +clean.toFixed(1)); t.info('screeches', screeches.length);
});

// ---------------------------------------------------------------- Peal

scenario('peal-hiding-spot', (t) => {
  const g = emptyHouse(t, 31);
  g.player.godMode = true;
  const hits = spy(g, g.player, 'takeDamage');
  const spot = g.world.hidingSpots[0];
  const hide = (x, z) => {
    t.clearEnemies(); hits.length = 0;
    g.player.hidden = g.state.hidden = false;
    t.place(spot.enter.x, spot.enter.z, 0);
    t.step(DT, DT);
    t.pressKey('KeyE');
    t.expect(g.state.hidden, 'E hides').toBe(true);
    return t.spawn('peal', x, z);
  };

  // hidden for 30 s: it closes in, loses interest after 8 s and drifts off
  let p = hide(spot.pos.x, spot.pos.z + 3);
  let nearest = 99, at8 = 0;
  for (let i = 0; i < 30 * 60; i++) { t.step(DT, DT); nearest = Math.min(nearest, gap(g, p)); if (i === 8 * 60) at8 = gap(g, p); }
  const at30 = gap(g, p);
  t.info('nearestM', +nearest.toFixed(1)); t.info('at8sM', +at8.toFixed(1)); t.info('at30sM', +at30.toFixed(1));
  t.expect(at30, 'distance after 30 s of hiding').toBeGreaterThan(10);

  // hidden for 5 s with Peal right outside, then out: 2 s of grace, then the hit
  let firstHit = 99;
  for (let n = 0; n < 20; n++) {
    p = hide(spot.pos.x + Math.random() * 2, spot.pos.z + 2 + Math.random());
    t.step(5);
    t.expect(hits.length, 'hits while hidden').toBe(0);
    t.pressKey('KeyE');
    const out = g.sim.time;
    t.step(4);
    if (!hits.length) t.fail('Peal never struck after the grace'); else firstHit = Math.min(firstHit, hits[0].at - out);
  }
  t.info('firstHitAfterLeavingSecs', +firstHit.toFixed(2));
  t.expect(firstHit, 'seconds between leaving and the first hit').toBeGreaterThan(1.95);
});

scenario('peal-ward-spam', (t) => {
  const g = emptyHouse(t, 32);
  g.player.godMode = true;
  const hits = spy(g, g.player, 'takeDamage');
  t.place(0, 4, 0);
  t.spawn('peal', 0, -8);
  let wards = 0;
  for (let i = 0; i < 180; i++) {              // 90 s of raise, ward, lower in one frame
    g.phone.raise(); if (g.phone.ward()) wards++; g.phone.lower();
    t.step(0.5);
  }
  t.info('presses', 180); t.info('wards', wards); t.info('hitsTaken', hits.length);
  t.expect(wards, 'wards that worked').toBe(0);
  t.expect(hits.length, 'hits taken while spamming').toBeGreaterThan(3);
});

scenario('peal-ward-range', (t) => {
  const g = emptyHouse(t, 33);
  g.player.godMode = true;
  const dry = spy(g, g.audio, 'dryFire');
  const pulses = spy(g, g.audio, 'wardPulse');
  const out = {};
  for (const dist of [5, 10]) {
    t.clearEnemies(); dry.length = 0; pulses.length = 0;
    t.place(0, 4, 0); g.phone.raise(); g.state.wardCharge = 100;
    t.step(0.9);
    const p = t.spawn('peal', 0, 4 - dist);
    t.expect(g.phone.ward(), 'a ward 0.9 s after raising').toBe(false);
    t.expect(g.state.wardCharge, 'charge after an unarmed press').toBe(100);
    dry.length = 0;
    t.step(0.2);
    p.pos.set(0, 0, 4 - dist);
    g.phone.ward();
    out[dist] = { after: +gap(g, p).toFixed(1), charge: Math.round(g.state.wardCharge), dry: dry.length, pulses: pulses.length };
    g.phone.lower(); t.step(0.5);
  }
  t.info('at5m', out[5]); t.info('at10m', out[10]);
  t.expect(out[5].after, 'distance after a ward at 5 m').toBeGreaterThan(15);
  t.expect(out[5].pulses, 'pulses at 5 m').toBe(1);
  t.expect(out[10].after, 'distance after a ward at 10 m').toBeCloseTo(10, 0.1);
  t.expect(out[10].charge, 'charge after a ward that reached nobody').toBe(65);
  t.expect(out[10].dry, 'dry sounds at 10 m').toBe(1);
  t.expect(out[10].pulses, 'pulses at 10 m').toBe(0);

  // two at once: only the one in reach goes
  t.clearEnemies(); t.place(0, 4, 0); g.phone.raise(); g.state.wardCharge = 100; t.step(1.1);
  const near = t.spawn('peal', 0, 0), far = t.spawn('peal', 0, -7);
  g.phone.ward();
  t.expect(gap(g, near), 'the near one').toBeGreaterThan(15);
  t.expect(gap(g, far), 'the far one').toBeCloseTo(11, 0.1);
});

// ---------------------------------------------------------------- Cumbert

scenario('cumbert-queue-flush', (t) => {
  const g = t.start({ seed: 41, god: true });
  const said = spy(g, g.phone, 'setMessage');
  t.step(1);
  const stale = ['stale one', 'stale two', 'stale three', 'stale four', 'stale five'];
  const heard = () => said.map((c) => c.args[0]);

  for (const s of stale) g.cumbert.say(s);
  said.length = 0;
  g.night.startNight(4, { reposition: true });
  g.hud.hideNightCard();
  t.step(20);
  t.info('afterNightChange', heard().map((s) => s.slice(0, 18)));
  t.expect(heard()[0] || '', 'first line of Night 4').toBe(NIGHTS[4].intro);
  t.expect(heard().filter((s) => stale.includes(s)).length, 'stale lines after a night change').toBe(0);

  for (const s of stale) g.cumbert.say(s);
  said.length = 0;
  g.state.lives = 3;
  g.night.onDeath();
  g.hud.hideNightCard();
  t.step(20);
  t.info('afterRetry', heard().map((s) => s.slice(0, 18)));
  t.expect((heard()[0] || '').startsWith('Night four.'), 'the first line after a retry is the night intro').toBe(true);
  t.expect(heard().filter((s) => stale.includes(s)).length, 'stale lines after a retry').toBe(0);

  // dawn: the morning line is on the card, and nothing stale is said behind it
  g.night.startNight(1, { reposition: true });
  g.hud.hideNightCard();
  t.step(1);
  for (const s of stale) g.cumbert.say(s);
  said.length = 0;
  g.state.notesRead.add('dining'); g.night.tonight.phoneRaised = true; g.enemies.wards++;   // the errand
  g.night.clock.skipTo(5.999);
  t.step(4);
  t.info('atDawn', heard().map((s) => s.slice(0, 18)));
  t.expect(g.hud.cardKind(), 'the card at six').toBe('dawn');
  t.expect(document.getElementById('cardLines').textContent.includes(NIGHTS[1].dawn), 'the morning line is on the dawn card').toBe(true);
  t.expect(heard().length, 'lines said behind the dawn card').toBe(0);
});

scenario('cumbert-first-apparition', (t) => {
  const g = t.start({ seed: 42, god: true });
  t.freezeNight(); t.clearEnemies();
  const c = g.cumbert, cam = g.camera.position;
  const reset = () => {
    c.group.visible = false; c.opacity = c.targetOpacity = c.holdT = 0;
    c._started = c._appear = false; c._queue.length = 0; c._cooldown = 0;
    c.startTutorial();
  };
  // seconds until he shows, and where he stands from the player's point of view
  const appears = (secs) => {
    for (let i = 0; i < secs * 60; i++) {
      t.step(DT, DT);
      if (c.targetOpacity === 0) continue;
      const x = c.group.position.x, z = c.group.position.z, dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz);
      const f = g.camera.getWorldDirection(new g.THREE.Vector3());
      const angle = Math.acos(Math.min(1, (dx * f.x + dz * f.z) / (d * Math.hypot(f.x, f.z)))) * 180 / Math.PI;
      const ok = !!g.world.roomAt(x, z) && losClear(cam.x, cam.z, x, z, g.world.colliders) && d > 3.95 && d < 6.05 && angle < 30;
      return { secs: +(i * DT).toFixed(1), d: +d.toFixed(1), angle: Math.round(angle), ok };
    }
    return null;
  };

  // at the spawn point, nose to the front door: he waits until the player turns
  t.place(0, 6, Math.PI); reset();
  const facingDoor = appears(8);
  if (facingDoor) t.expect(facingDoor.ok, 'an apparition while facing the front door is visible').toBe(true);
  else { t.place(0, 6, 0); const turned = appears(2); t.info('afterTurning', turned); t.expect(turned && turned.ok, 'he appears once the player turns round').toBe(true); }
  t.info('facingDoor', facingDoor);

  let seen = 0, hiddenFromView = 0, none = 0;
  for (let n = 0; n < 60; n++) {
    const room = ['foyer', 'hall', 'dining', 'kitchen', 'master', 'parlor'][n % 6];
    const p = g.world.randomPoint(room), q = g.world.collide(p.x, p.z, 0.34);
    t.place(q.x, q.z, Math.random() * Math.PI * 2); reset();
    const r = appears(4);
    if (!r) none++; else if (r.ok) seen++; else hiddenFromView++;
  }
  t.info('trials', 60); t.info('seen', seen); t.info('outOfView', hiddenFromView); t.info('waiting', none);
  t.expect(hiddenFromView, 'apparitions the player could not see').toBe(0);
  t.expect(seen, 'apparitions seen').toBeGreaterThan(20);
});

scenario('cumbert-subtitles', (t) => {
  const g = t.start({ seed: 43, god: true });
  t.clearEnemies();
  const pips = spy(g, g.hud, 'phonePip');
  const said = spy(g, g.phone, 'setMessage');
  const chimes = spy(g, g.audio, 'cumbertChime');
  const pings = spy(g, g.audio, 'phonePing');
  const shown = spy(g, g.hud, 'message');

  t.step(9);                                     // the intro and the first lesson, phone down
  t.expect(said.length, 'messages in the first 9 s').toBeGreaterThan(1);
  t.expect(shown.length, 'subtitles for them').toBe(said.length);
  t.expect(shown[0] && shown[0].args[0], 'the subtitle').toBe(said[0].args[0]);
  t.expect(document.getElementById('subtitle').classList.contains('show'), 'the subtitle is on screen').toBe(true);
  t.expect(pips.filter((c) => c.args[0] === true).length, 'phonePip(true) calls').toBe(said.length);

  // a note, the night card and the pause menu all hold the tutorial back
  const held = {};
  const hold = (name, on, off) => { on(); const n = said.length; t.step(30); held[name] = said.length - n; off(); };
  hold('note', () => g.story.showNote('intro'), () => g.story.hide());
  hold('card', () => g.hud.showNightCard('NIGHT 1', '', 1e9), () => g.hud.hideNightCard());
  hold('pause', () => { g.state.paused = true; }, () => { g.state.paused = false; });
  t.info('messagesWhileHeld', held);
  for (const k in held) t.expect(held[k], `messages behind the ${k}`).toBe(0);

  // phone up: no subtitle over it, and looking at the phone clears the pip
  g.phone.raise(); t.step(0.5);
  t.expect(pips.length && pips[pips.length - 1].args[0], 'the last phonePip call once the phone is up').toBe(false);
  const n = said.length, s = shown.length;
  t.step(20);
  t.expect(said.length, 'messages with the phone up').toBeGreaterThan(n);
  t.expect(shown.length, 'subtitles with the phone up').toBe(s);
  t.step(40);
  t.info('messages', said.length); t.info('chimes', chimes.length); t.info('pings', pings.length);
  t.info('leastGapSecs', +Math.min(...said.slice(1).map((c, i) => c.at - said[i].at)).toFixed(1));
  t.expect(said.length, 'the intro, the phone, the map and, a minute into holding it up, its power: the rest waits until it is needed').toBe(4);
  t.expect(chimes.length + pings.length, 'chimes, one per message').toBe(said.length);
});

// Cumshas sees the player while he is in the middle of a line: the warning goes up
// at once, and the line it cut short comes back after it.
scenario('cumbert-warns-at-once', (t) => {
  const g = t.start({ seed: 44, god: true }), sub = document.getElementById('subtitle');
  g.night.startNight(5); g.hud.hideNightCard(); t.clearEnemies();
  t.step(1);
  t.expect(sub.textContent.startsWith('Night five'), 'he is speaking').toBe(true);
  t.place(0, -2, 0);
  const e = t.spawn('cumshas', 0, -9), shown = [];
  e.activate(); e.facing = 0;
  let hunted = null, warned = null;
  for (let s = 0; s < 20; s += 1 / 60) {
    t.step(1 / 60);
    if (e.hunting && hunted === null) hunted = s;
    if (sub.textContent.startsWith('Cumshas has your scent') && warned === null) { warned = s; e.removeMe = true; }
    if (shown[shown.length - 1] !== sub.textContent) shown.push(sub.textContent);
  }
  t.info('shown', shown.map((s) => s.slice(0, 24))); t.info('secsToTheWarning', +(warned - hunted).toFixed(2));
  t.expect(hunted !== null && warned !== null, 'it hunts, and he says so').toBe(true);
  t.expect(warned - hunted, 'seconds from the hunt to the warning').toBeLessThan(0.1);
  t.expect(shown.slice(0, 3).map((s) => s.slice(0, 10)).join(' / '), 'what was on screen, in order').toBe('Night five / Cumshas ha / Night five');
});

// An answer to a key does not wait for Cumbert; two notices wait for each other;
// and nothing that waited is left once the notices are cleared.
scenario('subtitle-queue', (t) => {
  const g = emptyHouse(t, 45), sub = document.getElementById('subtitle');
  const on = () => (sub.classList.contains('show') ? sub.textContent : '');
  g.cumbert.update = () => {};
  g.hud.clearNotices();
  g.hud.message('A long line', 8, { voice: true }); t.step(1);
  g.hud.message('Locked', 2); g.hud.message('Locked', 2);
  t.expect(on(), 'the answer').toBe('Locked');
  g.hud.message('The house exhales', 3);
  t.step(2.1);
  t.expect(on(), 'then the line it pushed aside').toBe('A long line');
  t.step(7.1);
  t.expect(on(), 'then what came last').toBe('The house exhales');
  t.step(3.1);
  t.expect(on(), 'and nothing twice').toBe('');
  g.hud.message('One', 5); g.hud.message('Two', 5); g.hud.clearNotices(); t.step(0.1);
  t.expect(on(), 'cleared').toBe('');
  t.step(6);
  t.expect(on(), 'and none that waited').toBe('');
});

// ---------------------------------------------------------------- the phone

scenario('phone-battery', (t) => {
  const g = emptyHouse(t, 51);
  g.phone.raise(); t.step(20);
  const up = 100 - g.state.phoneBattery;
  g.phone.lower(); t.step(20);
  const back = g.state.phoneBattery - (100 - up);
  g.state.paused = true; const p0 = g.state.phoneBattery; t.step(10); g.state.paused = false;
  t.info('drainPerSec', +(up / 20).toFixed(3)); t.info('refillPerSec', +(back / 20).toFixed(3));
  t.expect(up, 'percent used in 20 s raised').toBeCloseTo(20, 0.1);
  t.expect(back, 'percent refilled in 20 s lowered').toBeCloseTo(10, 0.1);
  t.expect(g.state.phoneBattery, 'refill while paused').toBe(p0);
  g.state.phoneBattery = 99.9; t.step(5);
  t.expect(g.state.phoneBattery, 'the cap').toBe(100);
});

scenario('phone-messages', (t) => {
  const g = emptyHouse(t, 52);
  const ph = g.phone, W = 256, H = 420;
  const lines = [
    'an old line that has scrolled away',
    'Raise your phone. TAB, or the right mouse. It is how you see them coming when the dark will not.',
    'Cumshas has your scent. Light off. Get out of its sight, then hide.',
    'Night three. Jeyan wakes - do not freeze when it rears back, step aside and it overshoots. The cellar key and a shotgun are behind the study door.',
  ];
  for (const l of lines) ph.setMessage(l);
  ph.raise(); t.step(1.5);
  g.camera.updateMatrixWorld(true);
  // the height of a canvas row on the player's screen, -1 bottom to 1 top
  const v = new g.THREE.Vector3();
  const screenY = (y) => v.set(0, 0.335 * (0.5 - y / H), 0).applyMatrix4(ph.screen.matrixWorld).project(g.camera).y;
  const BAR = -1 + 2 * 62 / 720;                 // the top of the weapon bar on a 720 px screen

  const check = (label) => {
    const rows = [], ctx = ph.ctx, fill = ctx.fillText;
    ctx.fillText = function (text, x, y) {
      const w = ctx.measureText(text).width;
      rows.push({ text: String(text), y, right: ctx.textAlign === 'center' ? x + w / 2 : x + w });
      return fill.call(ctx, text, x, y);
    };
    ph._draw();
    delete ctx.fillText;
    const all = rows.map((r) => r.text).join(' ').replace(/\s+/g, ' ');
    const newest = rows.filter((r) => r.text.trim().length > 3 && lines[3].includes(r.text.trim()));
    const top = Math.min(...newest.map((r) => r.y)), bottom = Math.max(...newest.map((r) => r.y));
    t.info(label, { newestRows: newest.length, topRow: top, bottomRow: bottom, lowestTextOnScreen: +Math.min(...rows.map((r) => screenY(r.y))).toFixed(2), widest: Math.round(Math.max(...rows.map((r) => r.right))) });
    t.expect(all.includes(lines[3]), `${label}: the newest line is drawn whole`).toBe(true);
    t.expect(all.includes('Cumshas has your scent.'), `${label}: the line before it`).toBe(true);
    t.expect(all.includes('Raise your phone.'), `${label}: the line before that`).toBe(true);
    t.expect(all.includes('scrolled away'), `${label}: a fourth line`).toBe(false);
    t.expect(Math.max(...rows.map((r) => r.right)), `${label}: right edge of the text`).toBeLessThan(W + 0.01);
    t.expect(bottom, `${label}: the strip is at the top`).toBeLessThan(H / 2);
    t.expect(Math.min(...rows.map((r) => screenY(r.y))), `${label}: lowest text against the weapon bar`).toBeGreaterThan(BAR);
    return all;
  };
  check('plain');
  if (!ph.setHeader) { t.fail('phone.setHeader is missing'); return; }
  ph.setHeader({ clock: '2 AM', objective: 'Find the study key. It is in the old bedroom, past the kitchen.', room: 'Dining room' });
  const all = check('withHeader');
  for (const s of ['2 AM', 'Dining room', 'Find the study key.', 'past the kitchen.']) t.expect(all.includes(s), `the header shows "${s}"`).toBe(true);
});
