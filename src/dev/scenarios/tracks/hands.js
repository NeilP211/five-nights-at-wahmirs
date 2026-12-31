// dev/scenarios/tracks/hands.js - scenarios for held items.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

const DT = 1 / 60;
const GUNS = { pistol: 'pistol', shotgun: 'shotgun', melee: 'axe' };   // what the state calls it, what weapons.models does

// a quiet night with every weapon and spare rounds in the bag
function armed(t, seed, weapon = 'pistol') {
  const g = t.start({ seed, god: true }), st = g.state;
  t.freezeNight();
  t.clearEnemies();
  t.place(0, -10, 0);
  for (const w of Object.keys(GUNS)) st.giveWeapon(w);
  st.ammo.pistol = 9; st.ammo.shotgun = 6; st.reserve.pistol = 20; st.reserve.shotgun = 20;
  g.weapons.select(weapon);
  t.step(1);
  return g;
}

const shown = (g) => ['pistol', 'shotgun', 'axe'].filter((k) => g.weapons.models[k].visible).join(' ');

// every call to audio[name] from now on
function heard(g, name) {
  const calls = [], was = g.audio[name];
  g.audio[name] = function (...args) { calls.push(args); return was.apply(this, args); };
  return calls;
}

function count(state) { return JSON.stringify({ ammo: state.ammo, reserve: state.reserve }); }

// ------------------------------------------------------------------- reloads

// the sound gets the weapon and the length of the animation (B112)
scenario('hands-reload-sound', (t) => {
  const g = armed(t, 801), st = g.state, calls = heard(g, 'reload');
  for (const [w, mag] of [['pistol', 9], ['shotgun', 6]]) {
    g.weapons.select(w); t.step(1);
    st.ammo[w] = 1;
    calls.length = 0;
    g.weapons.reload();
    const secs = g.weapons.reloadT;
    t.expect(JSON.stringify(calls), `${w}: what the reload sound is told`).toBe(JSON.stringify([[w, secs]]));
    t.step(secs - 0.05);
    t.expect(st.ammo[w], `${w}: rounds in just before the end`).toBe(1);
    t.step(0.1);
    t.expect(st.ammo[w], `${w}: rounds in after it`).toBe(mag);
  }
});

// a switch drops the reload: the next weapon must not get it, and it must not
// come back for free
scenario('hands-switch-mid-reload', (t) => {
  const g = armed(t, 802), st = g.state;
  for (const [from, to] of [['pistol', 'shotgun'], ['pistol', 'melee'], ['shotgun', 'pistol'], ['shotgun', 'melee']]) {
    g.weapons.select(from); t.step(1);
    st.ammo.pistol = 2; st.ammo.shotgun = 1;
    g.weapons.reload(); t.step(0.4);
    t.expect(g.weapons.reloadT, `${from}: the reload is under way`).toBeGreaterThan(0.1);
    const before = count(st);
    g.weapons.select(to); t.step(3);
    t.expect(count(st), `rounds after ${from} to ${to} half way through`).toBe(before);
    t.expect(g.weapons.reloadT > 0, `${from} to ${to}: a reload left running`).toBe(false);
    t.expect(shown(g), `${from} to ${to}: in the hand`).toBe(GUNS[to]);
  }
});

// both hands are on the phone: the gun goes away, the reload waits, and it
// starts over when the phone is down
scenario('hands-phone-mid-reload', (t) => {
  const g = armed(t, 803), st = g.state;
  st.ammo.pistol = 0;
  g.weapons.reload(); t.step(0.4);
  g.phone.raise(); t.step(4);
  t.expect(shown(g), 'in the hand with the phone up').toBe('');
  t.expect(st.ammo.pistol, 'rounds loaded with both hands on the phone').toBe(0);
  g.phone.lower(); t.step(3);
  t.expect(shown(g), 'in the hand with the phone down').toBe('pistol');
  t.expect(st.ammo.pistol, 'rounds in once the phone is down again').toBe(9);
  t.expect(st.reserve.pistol, 'rounds left over').toBe(11);
});

// a pause and a note both stop the hands where they are
scenario('hands-pause-and-note', (t) => {
  const g = armed(t, 804), st = g.state;
  st.ammo.pistol = 3;
  g.weapons.reload(); t.step(0.3);
  const left = g.weapons.reloadT;
  g.flow.togglePause(true); t.step(3);
  t.expect(g.weapons.reloadT, 'the reload behind the pause menu').toBe(left);
  st.paused = false; g.hud.hidePause();
  g.story.showNote('intro'); t.step(3);
  t.expect(g.weapons.reloadT, 'the reload behind an open note').toBeCloseTo(left, DT * 1.5);
  t.expect(st.ammo.pistol, 'rounds loaded behind them').toBe(3);
  g.story.hide(); t.step(3);
  t.expect(st.ammo.pistol, 'rounds in after both').toBe(9);
});

// ------------------------------------------------------------- other states

// in a wardrobe or under a bed there is nothing in front of the lens
scenario('hands-hidden', (t) => {
  const g = armed(t, 805);
  for (const type of ['wardrobe', 'bed']) {
    const spot = g.world.hidingSpots.find((s) => s.type === type);
    if (!t.expect(spot, `a ${type} to hide in`).toBeTruthy()) continue;
    for (const w of Object.keys(GUNS)) {
      g.weapons.select(w); t.step(1);
      g.player._enterHide(spot); t.step(DT);
      t.expect(Object.values(g.weapons.models).some((m) => m.visible), `${w}: in the picture in the ${type}`).toBe(false);
      t.step(1);
      t.expect(Object.values(g.weapons.models).some((m) => m.visible), `${w}: in the picture a second later`).toBe(false);
      g.player._exitHide(); t.step(1);
      t.expect(shown(g), `${w}: back in the hand`).toBe(GUNS[w]);
    }
  }
});

// a death half way through a reload, and the night it starts over
scenario('hands-death-and-retry', (t) => {
  const g = t.start({ seed: 806 }), st = g.state;
  t.clearEnemies();
  t.expect(shown(g), 'in the hand at the start of Night 1').toBe('');
  for (const w of Object.keys(GUNS)) st.giveWeapon(w);
  st.ammo.shotgun = 1; st.reserve.shotgun = 9;
  g.weapons.select('shotgun'); t.step(1);
  g.weapons.fire(); t.step(DT);
  t.expect(g.weapons.reloadT, 'an empty gun reloads').toBeGreaterThan(0);
  t.step(0.3);
  st.damage(500); t.step(DT * 2);
  t.expect(shown(g), 'in the picture while something has you').toBe('');
  for (let i = 0; i < 600 && !g.hud.cardUp(); i++) t.step(DT);
  t.expect(g.hud.cardUp(), 'the death card').toBe(true);
  g.night.retryNight(); g.hud.hideCard(); t.step(3);
  t.expect(st.dead || st.caught, 'still dead').toBe(false);
  t.expect(st.currentWeapon, 'what the night began with').toBe('none');
  t.expect(shown(g), 'in the hand after the retry').toBe('');
  t.expect(g.weapons.reloadT > 0 || g.weapons.muzzle.intensity > 0, 'a reload or a flash left over').toBe(false);
});
