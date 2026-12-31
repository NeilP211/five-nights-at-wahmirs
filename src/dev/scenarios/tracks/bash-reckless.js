// dev/scenarios/tracks/bash-reckless.js - scenarios for bugs found by the reckless playtester.
// See ../index.js for how to register one and ../harness.js for the helpers.
// Each one fails for as long as its bug is there.

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';

const DT = 1 / 60, W = 320, H = 180;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (id) => $(id).dispatchEvent(new MouseEvent('click', { bubbles: true }));
const pastCard = (t, g) => { for (let i = 0; i < 600 && g.hud.cardUp(); i++) t.step(DT, DT); };

// draw a frame now and read it back as RGBA bytes, W by H
function pixels(g) {
  g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
  g.postfx.render(0);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(g.renderer.domElement, 0, 0, W, H);   // same task: the canvas still holds the frame
  return ctx.getImageData(0, 0, W, H).data;
}

async function furnished(t, g) {
  await g.loaded; await loading.ready; await g.world.dressing.ready;
  t.step(0.5);
}

// Fresh blood is a dark stain. In a room with every lamp out and the flashlight
// off there is nothing for it to show by, so it must not light up the floor.
scenario('reckless-blood-does-not-glow', async (t) => {
  const g = t.start({ seed: 41, god: true });
  t.freezeNight(); t.clearEnemies();
  await furnished(t, g);
  t.place(0, -9, 0);
  g.camera.rotation.x = -0.6;
  g.state.flashlightOn = false;
  for (const lamp of g.world.lights) lamp.on = false;
  t.step(1.5);
  g.camera.rotation.x = -0.6;
  const before = pixels(g);
  for (let i = 0; i < 3; i++) g.world.bloodSpatter(0, -11.2, 0.55);   // three pistol hits
  const after = pixels(g);
  let brightest = 0, lit = 0;
  for (let i = 0; i < after.length; i += 4) {
    const more = after[i] - before[i];
    brightest = Math.max(brightest, more);
    if (more > 60) lit++;
  }
  t.info('reddest', { brightest, lit });
  t.expect(brightest, 'red the blood adds to a pitch dark floor (0 to 255)').toBeLessThan(60);
});

// RETRY NIGHT puts the house back to 12 AM: the blood of the last try goes too.
scenario('reckless-retry-cleans-the-blood', (t) => {
  const g = t.start({ seed: 42, god: true }), gore = g.world._gore;
  const shown = () => [...gore.spatters, ...gore.pools].filter((m) => m.visible && m.parent).length;
  g.enemies.clearAll();
  t.place(0, -9, 0);
  t.expect(shown(), 'blood on the floor of a new game').toBe(0);
  const e = t.spawn('shambler', 0, -11);
  e.takeDamage(999, { state: g.state, player: g.player, playerPos: g.camera.position });
  t.step(0.5);
  t.expect(shown(), 'blood where it died').toBeGreaterThan(0);
  g.flow.retry();
  t.step(0.1);
  t.expect(shown(), 'blood left on the floor after RETRY NIGHT').toBe(0);

  // the same on the way to the next night, and to a new game
  g.enemies.clearAll();
  g.world.bloodSpatter(0, -11, 1);
  g.night.startNight(2);
  t.step(0.1);
  t.expect(shown(), 'blood left on the floor when the next night starts').toBe(0);
  g.world.bloodSpatter(0, -11, 1);
  g.flow.descend();
  t.step(0.1);
  const again = [...document.querySelectorAll('#cardButtons button')].find((b) => /again/i.test(b.textContent));
  if (!again) { t.fail('no PLAY AGAIN on the escape card'); return; }
  again.click();
  t.step(0.1);
  t.expect(g.flow.mode(), 'after PLAY AGAIN').toBe('card');
  t.expect(shown(), 'blood left on the floor after PLAY AGAIN').toBe(0);
});

// The screen says NO POWER, so the phone can neither ward nor reboot.
scenario('reckless-dead-phone-does-nothing', (t) => {
  const g = t.start({ seed: 43, god: true }), st = g.state;
  t.freezeNight(); t.clearEnemies();
  t.place(0, 3, 0);
  t.spawn('peal', 0, -1);
  t.pressKey('Tab');
  t.step(1.2);
  st.phoneBattery = 0; st.wardCharge = 100;
  const wards = g.enemies.wards;
  $('game').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
  t.step(0.1);
  t.expect(g.enemies.wards - wards, 'wards from a phone with no power').toBe(0);
  t.expect(/put the phone away/i.test($('toasts').textContent), 'a notice that says how to charge it').toBe(true);
  st.phoneBattery = 0; st.phoneSabotage = 0.9;
  t.pressKey('KeyR');
  t.step(0.1);
  t.expect(g.phone.rebooting, 'a phone with no power reboots').toBe(false);
});

// The save moves on to the next night as the dawn card goes up, so quitting
// there keeps the night. RESTART NIGHT there must not take it back.
scenario('reckless-restart-at-dawn-keeps-the-night', (t) => {
  const g = t.start({ seed: 44, god: true });
  g.night.tonight.phoneRaised = true; g.enemies.wards++; g.state.notesRead.add('dining');
  g.night.clock.skipTo(5.99);
  t.step(1);
  t.expect(g.hud.cardKind(), 'the card at six').toBe('dawn');
  t.expect(g.flow.save.continueNight().n, 'the night saved under the dawn card').toBe(2);
  t.pressKey('Escape');
  t.expect(g.flow.mode(), 'Esc on the dawn card').toBe('paused');
  if ($('btnRestart').disabled || !$('btnRestart').offsetParent) return;   // not offered here: fine
  click('btnRestart'); click('btnRestart');
  t.step(0.1);
  const kept = g.flow.save.continueNight();  // null: the title offers no CONTINUE at all
  t.expect(kept ? kept.n : 0, 'the night CONTINUE offers after RESTART NIGHT at dawn').toBe(2);
  t.expect(g.state.night, 'the night that starts').toBe(2);
});

// A key lies in plain sight before its night: E has to say something about it,
// or it must not be there yet.
scenario('reckless-key-in-sight-answers', async (t) => {
  const g = t.start({ seed: 45, god: true });
  g.enemies.clearAll();
  await furnished(t, g);
  pastCard(t, g);
  const key = g.world.interactables.find((i) => i.item === 'studyKey');
  if (!key || !key.object.visible) return;   // not there yet: fine
  g.state.night = 2;                         // where a player would stand to take it
  const at = t.standNear(key);
  g.state.night = 1;
  if (!at) { t.fail('nowhere to stand at the study key'); return; }
  t.place(at.x, at.z, at.yaw);
  t.step(0.2);
  t.expect($('interactPrompt').classList.contains('show'), 'a prompt at the study key that lies on the dresser on Night 1').toBe(true);
});

// The bare eye finds nothing of Peal from 4 m on, with the flashlight on or off,
// and only a glimpse of it close by: the phone is what tracks it. Cumbert and
// the death card say so.
scenario('reckless-peal-only-on-the-phone', async (t) => {
  const g = t.start({ seed: 46, god: true });
  t.freezeNight(); t.clearEnemies();
  await furnished(t, g);
  const { LESSONS } = await import('../../../core/lessons.js');
  g.hud.showDeathCard({ creature: 'peal' });
  for (const [who, says] of [['Cumbert', LESSONS.find((l) => l.id === 'peal').text], ['the death card', $('card').textContent]]) {
    t.expect(/only the phone (can )?sees? it/i.test(says), `${who} says that only the phone sees it`).toBe(false);
    t.expect(/your eyes .*until it is almost on you|your eyes .*only when it is almost on you/i.test(says), `${who} says when the eye can find it`).toBe(true);
  }
  g.night.active = true;                    // a frozen night cannot be retried, and the dead see nothing move
  g.flow.retry(); g.hud.hideCard(); g.night.active = false; g.enemies.clearAll();
  t.expect(g.state.dead, 'dead after the retry').toBe(false);
  t.place(0, -2, 0);
  t.step(1);
  const peal = t.spawn('peal', 0, -6);
  peal.speed = 0;
  // pixels of a 320x180 picture in which it stands out by more than `by`
  const seen = (dist, light, by) => {
    g.state.flashlightOn = light;
    peal.pos.z = -2 - dist; peal.attackCd = 99;
    t.step(0.5);
    const there = pixels(g);
    peal.group.visible = false;
    const gone = pixels(g);
    peal.group.visible = true;
    let n = 0;
    for (let i = 0; i < there.length; i += 4) {
      if (Math.abs(there[i] - gone[i]) + Math.abs(there[i + 1] - gone[i + 1]) + Math.abs(there[i + 2] - gone[i + 2]) > by) n++;
    }
    return n;
  };
  const counts = {};
  for (const light of [true, false]) {
    for (const dist of [10, 6.5, 4]) {
      const n = counts[`${dist} m, light ${light ? 'on' : 'off'}`] = seen(dist, light, 60);
      t.expect(n, `pixels in which Peal stands out at ${dist} m, light ${light ? 'on' : 'off'}`).toBeLessThan(30);
    }
    const n = counts[`2.5 m, light ${light ? 'on' : 'off'}`] = seen(2.5, light, 20);
    t.expect(n, `pixels in which Peal glimmers at 2.5 m, light ${light ? 'on' : 'off'}`).toBeGreaterThan(100);
  }
  t.info('seen', counts);
});

// Tab and Enter during the loading screen press NEW GAME behind it: the night
// card and the first seconds of Night 1 go by unseen.
scenario('reckless-no-start-behind-the-loading-screen', async (t) => {
  // a copy of the game whose pictures take eight seconds to arrive
  const slow = () => {
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', { get: src.get, set(url) { setTimeout(() => src.set.call(this, url), 8000); } });
  };
  const html = await (await fetch('./index.html')).text(), frame = document.createElement('iframe');
  frame.width = 960; frame.height = 540;
  frame.srcdoc = html.replace('<head>', `<head><script>(${slow})()</script>`);
  document.body.append(frame);
  const end = performance.now() + 60000;
  while (!(frame.contentWindow.__wahmirs && frame.contentDocument.getElementById('btnNew')) && performance.now() < end) await sleep(20);
  const doc = frame.contentDocument, g = frame.contentWindow.__wahmirs;
  if (!g) { t.fail('the copy of the game never started'); return; }
  const covered = () => !doc.getElementById('loading').classList.contains('done');
  t.expect(covered(), 'the loading screen is up').toBe(true);
  const button = doc.getElementById('btnNew');
  button.focus();
  if (doc.activeElement === button) {        // Tab can reach it, so Enter can press it
    button.click();
    for (let i = 0; i < 20 && covered() && !g.state.started && !g.hud.gateUp(); i++) await sleep(50);
    t.expect(covered(), 'the loading screen is still up').toBe(true);
    // a script has no right to the mouse, so here it gets as far as asking for it
    t.expect(g.state.started || g.hud.gateUp(), 'NEW GAME answers behind the loading screen').toBe(false);
  }
  frame.remove();
});

// Nothing runs behind the night card, so the flashlight is full at 12 AM.
scenario('reckless-light-full-at-midnight', (t) => {
  const g = t.start({ seed: 48 });
  g.night.startNight(1);
  t.expect(g.hud.cardUp(), 'the night card is up').toBe(true);
  pastCard(t, g);
  t.expect(g.night.clock.hour, 'the clock when the card is gone').toBeLessThan(0.01);
  t.expect(g.state.battery, 'the flashlight when the card is gone').toBeGreaterThan(99.9);
});

// Whoever comes to look around a room after a long hide (director.js _roam) is
// some danger to the player in it: over two whole nights in one place something
// has to strike or drive them out at least once.
scenario('reckless-long-hide-has-a-price', (t) => {
  const g = t.start({ seed: 47 });
  let price = 0, closest = 99;
  for (const [n, k] of [[3, 1], [4, 0]]) {
    g.night.begin(n);
    pastCard(t, g);
    const spot = g.world.hidingSpots[k];
    t.place(spot.enter.x, spot.enter.z);
    g.player._enterHide(spot);
    t.expect(g.state.hidden, `hidden on Night ${n}`).toBe(true);
    for (let i = 0; i < 5.95 * g.night.clock.hourSecs * 30; i++) {
      t.step(1 / 30, 1 / 30);
      for (const e of g.enemies.enemies) {
        if (e.sleepT > 0 || !['cumshas', 'jeyan', 'shambler'].includes(e.type)) continue;
        closest = Math.min(closest, Math.hypot(e.pos.x - spot.enter.x, e.pos.z - spot.enter.z));
      }
      if (g.state.health < g.state.maxHealth || !g.state.hidden || g.state.dead) { price++; break; }
    }
  }
  t.info('closest', +closest.toFixed(2));
  t.expect(price, 'of two nights spent in one hiding place, those that cost anything').toBeGreaterThan(0);
});
