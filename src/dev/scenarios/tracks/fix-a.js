// dev/scenarios/tracks/fix-a.js - scenarios for the review's findings in the guns and the sound.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { AudioEngine } from '../../../audio.js';

const DT = 1 / 60;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// a quiet house, both guns loaded and in the bag, the player in the hall looking down it
function armed(t, seed, weapon = 'pistol') {
  const g = t.start({ seed, god: true }), st = g.state;
  t.freezeNight(); t.clearEnemies();
  t.place(0, -4, 0);
  for (const w of ['pistol', 'shotgun', 'melee']) st.giveWeapon(w);
  st.ammo.pistol = 9; st.ammo.shotgun = 6; st.reserve.pistol = st.reserve.shotgun = 40;
  g.weapons.select(weapon);
  t.step(1);
  return g;
}

async function awake(t, g) {
  await g.audio.whenLoaded();
  for (let i = 0; i < 40 && g.audio.ctx.state !== 'running'; i++) await wait(50);
  t.expect(g.audio.ctx.state, 'the audio context').toBe('running');
}

// RESUME needs the mouse, which a headless page has not got
function unpause(g) { g.state.paused = false; g.hud.hidePause(); }

// put a raised phone away and wait for the first moment a click is remembered
function lowerPhone(t, g) {
  g.phone.raise(); t.step(1);
  t.pressKey('Tab');
  for (let i = 0; i < 60 && (g.phone.up || g.state.phoneUp); i++) t.step(DT);
  t.expect(g.weapons.away, 'how far away the gun is when the trigger is pulled').toBeGreaterThan(0.5);
}

// ---------------------------------------------------------------- the guns
// The shells change on the very frame the game goes on: their sounds are new,
// not what was left of a reload from before the pause.
scenario('review-shells-change-on-resume', async (t) => {
  const g = armed(t, 1001, 'shotgun');
  await awake(t, g);
  g.state.ammo.shotgun = 5;
  g.weapons.fire();
  t.expect(g.weapons.pairT, 'the wait before the shells are changed').toBeGreaterThan(1);
  while (g.weapons.pairT - DT > 0.95) t.step(DT);
  g.flow.togglePause(true); t.step(0.2);
  unpause(g);
  let threw = '';
  try { t.step(DT); } catch (e) { threw = String(e); }
  t.expect(threw, 'what the first frame after the pause threw').toBe('');
  const now = g.audio.now(), at = g.audio._reloadParts.map((p) => +(p.at - now).toFixed(2));
  t.info('soundsIn', at);
  t.expect(at.length, 'sounds of the shell change').toBe(3);
  t.expect(at.every((s) => s > 0 && s < 0.95), 'all of them within the change').toBe(true);
});

scenario('review-phone-cancels-the-click', (t) => {
  const g = armed(t, 1002), w = g.weapons;
  lowerPhone(t, g);
  const rounds = g.state.ammo.pistol;
  w.fire();
  while (w.away - DT / 0.24 > 0.4) t.step(DT);    // the gun is up on the next frame
  t.expect(g.state.ammo.pistol, 'rounds before the phone goes up again').toBe(rounds);
  t.pressKey('Tab');
  t.expect(g.phone.up, 'the phone is going up').toBe(true);
  t.step(DT);
  t.expect(rounds - g.state.ammo.pistol, 'rounds fired on the frame the phone goes up').toBe(0);
  t.step(1); t.pressKey('Tab'); t.step(1);
  t.expect(rounds - g.state.ammo.pistol, 'rounds fired once it is down again').toBe(0);
});

// A click while the gun comes up fires once it is up and drawn, unless the
// player does something else first.
scenario('review-click-waits-for-the-draw', (t) => {
  const g = armed(t, 1003), st = g.state;
  const fired = (what, after) => {
    st.ammo.pistol = 9; st.ammo.shotgun = 6;
    g.weapons.select('pistol'); t.step(1.5);
    lowerPhone(t, g);
    what();
    t.step(1.2);
    const n = { pistol: 9 - st.ammo.pistol, shotgun: 6 - st.ammo.shotgun };
    t.info(after, n);
    return n;
  };
  const drawn = fired(() => { t.pressKey('Digit3'); g.weapons.fire(); }, 'switch, then click');
  t.expect(drawn.shotgun, 'shells fired by a click during the draw').toBe(1);
  const plain = fired(() => g.weapons.fire(), 'click');
  t.expect(plain.pistol, 'rounds fired by a click while the gun comes up').toBe(1);
  const other = fired(() => { g.weapons.fire(); t.pressKey('Digit3'); }, 'click, then switch');
  t.expect(other.pistol + other.shotgun, 'shots after a click that a switch took back').toBe(0);
  const paused = fired(() => { g.weapons.fire(); g.flow.togglePause(true); t.step(0.2); unpause(g); }, 'click, then pause');
  t.expect(paused.pistol, 'rounds fired by themselves after a pause').toBe(0);
});

// One blast is one moment: the body in front stops its pellets, dead or not.
scenario('review-blast-stops-in-the-first-body', (t) => {
  const g = armed(t, 1004, 'shotgun');
  let through = 0, killed = 0;
  for (let i = 0; i < 10; i++) {
    t.clearEnemies();
    const [front, back] = [-5.5, -6.6].map((z) => { const e = t.spawn('shambler', 0, z); e.behave = () => {}; return e; });
    t.step(0.2);
    front.health = 45;                        // five pellets of the eight
    const was = back.health;
    g.state.ammo.shotgun = 5; g.weapons.cd = g.weapons.reloadT = g.weapons.pairT = 0;
    g.camera.lookAt(front.pos.x, 0.9, front.pos.z);   // the torso: it stoops, and a high pellet goes over its head
    g.camera.updateMatrixWorld(true);
    g.weapons.fire();
    if (!front.alive) killed++;
    through += (was - back.health) / 9;
  }
  t.info('blasts', { killed, through });
  t.expect(killed, 'blasts of 10 that killed the one in front').toBe(10);
  t.expect(through, 'pellets that went through it into the one behind').toBe(0);
});

// ---------------------------------------------------------------- the sound
// Runs the game at its own pace, as the frame loop would.
async function play(t, ms) { for (const until = performance.now() + ms; performance.now() < until; await wait(30)) t.step(0.03, 0.03); }

// the level, 0 to 1, coming out of a node during ms of play
async function level(t, g, node, ms) {
  const an = g.audio.ctx.createAnalyser(), data = new Float32Array(an.fftSize = 8192);
  node.connect(an);
  let peak = 0;
  for (const until = performance.now() + ms; performance.now() < until;) {
    await play(t, 60);
    an.getFloatTimeDomainData(data);
    for (const v of data) peak = Math.max(peak, Math.abs(v));
  }
  node.disconnect(an);
  return peak;
}

// Three strikes and a pause after the first: nothing of the clock under the
// menu, and the other two once the game goes on.
for (const [name, recorded] of [['review-clock-waits-for-the-pause', true], ['review-synth-clock-waits-for-the-pause', false]]) {
  scenario(name, async (t) => {
    const g = t.start({ seed: 1005, god: true }), a = g.audio;
    await awake(t, g);
    t.freezeNight(); t.clearEnemies(); t.place(-2, 3, 0);
    a.ambientGain.disconnect();             // the bed plays on under the menu: leave the clock alone in the mix
    const strikes = [], shot = a._shot, bell = a._synthBell;
    a._shot = function (sound, o = {}) {
      if (sound !== 'clockStrike') return shot.call(this, sound, o);
      if (!recorded) return null;
      strikes.push(o.at != null ? o.at : a.now());
      return shot.call(this, sound, o);
    };
    a._synthBell = function (out, at, ...rest) { strikes.push(at); return bell.call(this, out, at, ...rest); };

    await play(t, 300);
    a.clockStrike(3, -2.5, 0.9);
    const before = await level(t, g, a.master, 400);
    g.flow.togglePause(true);
    await play(t, 500);
    const from = a.now(), under = await level(t, g, a.master, 4200), to = a.now();
    unpause(g);
    const after = await level(t, g, a.master, 4500), now = a.now();
    const heard = strikes.filter((at) => at <= now), during = heard.filter((at) => at >= from && at < to);
    t.info('levels', { before, under, after });
    t.info('strikes', { heard: heard.length, underTheMenu: during.length });
    t.expect(before, 'the clock before the pause').toBeGreaterThan(0.01);
    t.expect(under, 'the clock under the pause menu').toBeLessThan(before / 100);
    t.expect(during.length, 'strikes under the pause menu').toBe(0);
    t.expect(after, 'the clock after the pause').toBeGreaterThan(before / 4);
    t.expect(heard.length, 'strikes in all').toBe(3);

    // a night started over does not hear the rest of the last one's hour
    const old = strikes.length;
    a.clockStrike(3, -2.5, 0.9);
    g.flow.togglePause(true); await play(t, 300);
    unpause(g);
    a.startAmbient();                       // what RESTART NIGHT and TRY AGAIN call
    await play(t, 2200);
    const late = strikes.slice(old + 1).filter((at) => at <= a.now()).length;
    t.expect(late, 'strikes of the old hour in the new night').toBe(0);
  });
}

// Without his recording the grunt before a swing must still not be the roar
// before a charge: rendered on an engine that has only its synthesizer.
scenario('review-synth-grunt-is-not-the-roar', async (t) => {
  const render = async (opts) => {
    const rate = 44100, ctx = new OfflineAudioContext(1, rate * 2, rate), a = new AudioEngine();
    a.init(ctx);
    a.reverbGain.disconnect();
    a.jeyanRoar(0, -12, opts);              // far enough off that the limiter does not even them out
    t.expect(a.stats.synth.jeyanRoar, 'roars from the synthesizer').toBe(1);
    const d = (await ctx.startRendering()).getChannelData(0);
    let peak = 0, end = 0, turns = 0;
    for (const v of d) peak = Math.max(peak, Math.abs(v));
    for (let i = 1; i < d.length; i++) if (Math.abs(d[i]) > peak * 0.15) end = i;
    for (let i = rate * 0.1 + 1; i < rate * 0.4; i++) if (d[i] > 0 !== d[i - 1] > 0) turns++;
    return { peak: +peak.toFixed(3), secs: +(end / rate).toFixed(2), turns };
  };
  // Chrome now and then gives an empty render on a busy machine: ask again
  const heard = async (opts) => { let r; for (let i = 0; i < 6; i++) { r = await render(opts); if (r.peak) break; } return r; };
  const roar = await heard(), grunt = await heard({ volume: 0.7, rate: 1.5 });   // as jeyan.js asks for them
  t.info('charge', roar); t.info('swing', grunt);
  t.expect(roar.peak, 'how loud the roar is').toBeGreaterThan(0.1);
  t.expect(grunt.peak, 'how loud the grunt is').toBeGreaterThan(0.05);
  t.expect(grunt.secs, 'seconds the grunt lasts').toBeLessThan(roar.secs * 0.8);
  t.expect(grunt.peak, 'how loud the grunt is').toBeLessThan(roar.peak * 0.85);
});

// ------------------------------------------------- the review of those fixes
const click = (g) => g.renderer.domElement.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));

// Tab and a click before the next frame: the phone is on its way down, so the
// click is for the gun.
scenario('review2-tab-and-click-in-one-frame', (t) => {
  const g = armed(t, 1011), st = g.state;
  g.phone.raise(); t.step(1);
  t.expect(st.phoneUp, 'the phone is fully raised').toBe(true);
  t.pressKey('Tab'); click(g);
  t.step(1.2);
  t.expect(9 - st.ammo.pistol, 'rounds fired by the click').toBe(1);
  // the other way round the click is the phone's or nobody's
  st.ammo.pistol = 9;
  t.pressKey('Tab'); click(g);
  t.step(1); t.pressKey('Tab'); t.step(1.2);
  t.expect(9 - st.ammo.pistol, 'rounds fired by a click as the phone goes up').toBe(0);
});

// The gun is up and ready on the very frame the night ends: the click that
// waited for it is gone.
scenario('review2-no-shot-after-the-night', (t) => {
  for (const end of ['dawn', 'replay', 'death']) {
    const g = t.game().state.started ? t.game() : t.start({ seed: 1012, god: true }), st = g.state, w = g.weapons, night = g.night;
    night.startNight(1);
    g.hud.hideCard(); g.hud.hideNightCard(); t.step(0.2);
    t.clearEnemies(); t.place(0, -4, 0);
    st.giveWeapon('pistol'); st.ammo.pistol = 9; st.reserve.pistol = 40;
    w.select('pistol'); t.step(1);
    if (end === 'dawn') { st.notesRead.add('dining'); night.tonight.phoneRaised = true; g.enemies.wards++; }
    lowerPhone(t, g);
    click(g);
    while (w.away - DT / 0.24 > 0.4) t.step(DT);    // the gun is up on the next frame
    t.expect(w._clicked && w.cd <= 0 && st.ammo.pistol === 9, `${end}: the click still waits, and only for the gun`).toBe(true);
    if (end === 'death') { const e = t.spawn('shambler', 0, -5.5); e.update = () => { st.dead = true; }; }
    else { night.clock.elapsed = night.clock.hourSecs * 6 - DT / 2; night.clock._fired = 5; }
    t.step(DT);
    t.expect(end === 'death' ? st.dead || st.caught : night.ending === end, `${end}: the night ended on this frame`).toBe(true);
    t.expect(9 - st.ammo.pistol, `${end}: rounds fired on the frame the night ends`).toBe(0);
    t.step(1);
    t.expect(9 - st.ammo.pistol, `${end}: rounds fired in the second after`).toBe(0);
  }
});

// every strike of the grandfather clock, when it is heard on the audio clock
function strikesOf(a) {
  const heard = [], shot = a._shot;
  a._shot = function (sound, o) { if (sound === 'clockStrike') heard.push(a.now()); return shot.call(this, sound, o); };
  return heard;
}

// as play(), but the game never falls behind the sound on a slow machine
async function playInTime(t, g, until) {
  for (let at = g.audio.now(); !until();) {
    await wait(15);
    for (; g.audio.now() - at >= DT; at += DT) t.step(DT);
  }
}

// Paused a frame short of three o'clock: it strikes three when the game goes on.
scenario('review2-hour-on-the-resume-frame', async (t) => {
  const g = t.start({ seed: 1013, god: true }), a = g.audio, { clock } = g.night;
  await awake(t, g);
  t.step(0.2); t.clearEnemies();
  const heard = strikesOf(a);
  clock.elapsed = clock.hourSecs * 3 - DT / 2; clock._fired = 2;
  g.flow.togglePause(true); t.step(DT);
  const from = a.now();
  await playInTime(t, g, () => a.now() > from + 3);
  t.expect(heard.length, 'strikes under the menu').toBe(0);
  unpause(g);
  const resumed = a.now();
  t.step(DT);
  t.expect(clock._fired, 'the hour that came on the first frame').toBe(3);
  await playInTime(t, g, () => a.now() > resumed + 4.5);
  const at = heard.map((s) => +(s - resumed).toFixed(2));
  t.info('secondsAfterResuming', at);
  t.expect(at.length, 'strikes in the 4.5 seconds after resuming').toBe(3);
  t.expect(at[0], 'seconds to the first').toBeLessThan(0.2);
});

// Six strikes take longer than the card at the end of a night: none of them
// sounds at the next midnight.
for (const end of ['dawn', 'replay']) {
  scenario('review2-clock-is-silent-at-midnight-after-' + end, async (t) => {
    const g = t.start({ seed: 1014, god: true }), a = g.audio, { night } = g;
    await awake(t, g);
    t.step(0.2); t.clearEnemies();
    const heard = strikesOf(a);
    if (end === 'dawn') { g.state.notesRead.add('dining'); night.tonight.phoneRaised = true; g.enemies.wards++; }
    night.clock.elapsed = night.clock.hourSecs * 6 - DT / 2; night.clock._fired = 5;
    t.step(DT);
    t.expect(night.ending, 'how the night ended').toBe(end);
    const six = a.now();
    await playInTime(t, g, () => !night.transitioning || a.now() > six + 9);
    const midnight = a.now();
    t.expect(night.clock.hour, 'the clock of the new night').toBe(0);
    await playInTime(t, g, () => a.now() > midnight + 5);
    t.info('secondsAfterSix', heard.map((s) => +(s - six).toFixed(2)));
    t.info('midnightAt', +(midnight - six).toFixed(2));
    t.expect(heard.filter((s) => s < midnight).length, 'strikes of six before the card is gone').toBeGreaterThan(2);
    t.expect(heard.filter((s) => s >= midnight).length, 'strikes of the old hour after midnight').toBe(0);
  });
}

// ------------------------------------------------- a blow, and what it leaves
// Both halves of a blow wait while a note is open: the safe half second and the slow one.
scenario('review3-a-note-does-not-shake-off-a-blow', (t) => {
  const g = t.start({ seed: 1015 }), { player } = g;
  t.freezeNight(); t.clearEnemies();
  const note = g.world.interactables.find((i) => i.type === 'note'), by = t.standNear(note);
  player.locked = true;
  // a blow beside the note, the note read for `reading` seconds or not at all, then off at
  // a run: how fast, and how much of the two halves was spent behind the note
  const run = (reading) => {
    player.releaseAll(); player.invuln = player.hurtSlow = 0;
    t.place(by.x, by.z, by.yaw); g.camera.lookAt(note.pos.x, note.pos.y, note.pos.z);
    t.step(2);
    player.takeDamage(5, { x: by.x, z: by.z + 1 });
    t.expect(player.hurtSlow, 'a blow slows for about half a second').toBeGreaterThan(0.4);
    const safe = player.invuln, slow = player.hurtSlow;
    if (reading) {
      t.pressKey('KeyE');
      t.expect(g.story.isOpen(), 'the note is open').toBe(true);
      t.step(reading);
      t.pressKey('KeyE');
      t.expect(g.story.isOpen(), 'the note is closed').toBe(false);
    }
    const spent = { safe: +(safe - player.invuln).toFixed(2), slow: +(slow - player.hurtSlow).toFixed(2) };
    t.keyDown('ShiftLeft'); t.keyDown('KeyW');
    let fastest = 0;
    for (let i = 0; i < 24; i++) { t.step(DT); fastest = Math.max(fastest, Math.hypot(player.vel.x, player.vel.z)); }
    const safeStill = player.invuln > 0;
    t.step(0.5);
    const after = Math.hypot(player.vel.x, player.vel.z);
    player.releaseAll();
    return { fastest: +fastest.toFixed(2), safeStill, after: +after.toFixed(2), spent };
  };
  const plain = run(0), read = run(0.6);
  t.info('no note', plain); t.info('note open for 0.6 s', read);
  t.expect(read.spent.safe, 'seconds of safety spent behind the note').toBeLessThan(0.05);
  t.expect(read.spent.slow, 'seconds of slowness spent behind the note').toBeLessThan(0.05);
  t.expect(read.safeStill, 'still safe 0.4 s after the note').toBe(true);
  t.expect(read.fastest, 'top speed in that time, with the note as without').toBeCloseTo(plain.fastest, 0.1);
  t.expect(read.after, 'and the slowness runs out in play (m/s)').toBeGreaterThan(plain.fastest + 1);
});

// A creature that dies at (x, z) on the cellar stair or the landing above it, in the
// furnished house with the gate open. Returns its shown pools, first frame on.
async function fallen(t, seed, type, x, z) {
  const g = t.start({ seed, god: true }), w = g.world;
  t.freezeNight(); t.clearEnemies();
  await g.loaded; await w.dressing.ready;
  w.unlock('gate');
  t.place(5.9, 3.5, -Math.PI / 2);
  t.step(2);
  return { g, w, ...kill(t, g, type, x, z) };
}
function kill(t, g, type, x, z) {
  g.world.tidy();
  const e = t.spawn(type, x, z);
  e.behave = () => {};
  e.spawnAt(x, z); t.step(0.3); e.group.position.x = x; e.group.position.z = z;
  e.takeDamage(99999, g.weapons._ctx());
  return { e, pools: g.world._gore.pools.filter((m) => m.visible) };
}
const widths = (pools) => pools.map((m) => +m.scale.z.toFixed(2));

// Blood runs while the body falls, and waits when it does: under the pause menu, a note and a card.
scenario('review3-blood-waits-with-the-body', (t) => {
  const g = t.start({ seed: 1016, god: true });
  t.freezeNight();
  const hold = {
    pause: [() => g.flow.togglePause(true), () => unpause(g)],
    note: [() => g.story.showNote('dining'), () => g.story.hide()],
    card: [() => g.hud.showNightCard('NIGHT 2', '', 99), () => g.hud.hideNightCard()],
  };
  for (const [what, [begin, end]] of Object.entries(hold)) {
    t.clearEnemies(); t.place(0, -6, 0);
    const { e, pools } = kill(t, g, 'shambler', 0, -9);
    t.step(0.2);
    begin(); t.step(DT);
    const was = widths(pools)[0], fell = e.dyingT;
    t.step(5);
    const then = widths(pools)[0];
    t.info(what, { poolBefore: was, poolAfter5s: then, bodyFellFor: +(e.dyingT - fell).toFixed(2) });
    t.expect(e.dyingT - fell, `${what}: seconds the body fell on`).toBeLessThan(0.05);
    t.expect(then - was, `${what}: meters the pool grew while the body hung there`).toBeLessThan(0.05);
    end(); t.step(5);
    t.expect(widths(pools)[0], `${what}: the pool is whole 5 s after`).toBe(2);
  }
});

// On the flight the pool lies on four treads: all of it spreads, and most of it is under the body.
scenario('review3-stair-blood-spreads-on-every-tread', async (t) => {
  const { w, pools } = await fallen(t, 1017, 'jeyan', 10.2, 3.5);
  t.step(DT);
  const first = widths(pools), depth = pools.map((m) => +m.scale.x.toFixed(2));
  t.step(1.5);
  const mid = widths(pools);
  t.step(4);
  const last = widths(pools);
  t.info('meters wide on each tread at first, after 1.5 s and in the end', [first, mid, last]);
  t.expect(pools.length, 'treads with blood on them').toBe(4);
  pools.forEach((m, i) => {
    t.expect(first[i], `tread ${i}: hardly begun on the first frame (m)`).toBeLessThan(last[i] * 0.4);
    t.expect(depth[i], `tread ${i}: nor along the tread (m)`).toBeLessThan(0.1);
    t.expect(mid[i] > first[i] && mid[i] < last[i], `tread ${i}: on its way after 1.5 s`).toBe(true);
    t.expect(m.position.y - w.floorY(m.position.x, m.position.z), `tread ${i}: meters above it`).toBeLessThan(0.05);
  });
  t.expect(Math.max(...first), 'the widest at first is the one under the body (m)').toBe(first[1]);
  t.expect(Math.max(...last), 'and in the end (m)').toBe(last[1]);
});

// At the top of the stairs the pool begins under the body and backs off the edge as it
// grows, without a jump, also where the body lies to one side of the flight.
scenario('review3-blood-at-the-stair-mouth-starts-under-the-body', async (t) => {
  const edge = 8.65;   // the top nosing
  const { g, pools: at } = await fallen(t, 1018, 'jeyan', 8.55, 3.5);
  for (const [x, z] of [[8.55, 3.5], [8.1, 3.5], [8.55, 4.7]]) {
    const m = x === 8.55 && z === 3.5 ? at[0] : kill(t, g, 'jeyan', x, z).pools[0], where = `${x}, ${z}`;
    t.step(DT);
    const off = Math.hypot(m.position.x - x, m.position.z - z);
    let over = 0, jump = 0, last = m.position.x;
    for (let i = 0; i < 330; i++) {
      over = Math.max(over, m.position.x + m.scale.x / 2 - edge);
      t.step(DT);
      jump = Math.max(jump, Math.abs(m.position.x - last)); last = m.position.x;
    }
    t.info(where, { metersFromTheBodyAtFirst: +off.toFixed(2), overTheEdge: +over.toFixed(3), mostInAFrame: +jump.toFixed(3), endsAt: +m.position.x.toFixed(2) });
    t.expect(off, `${where}: meters from the body to its blood at first`).toBeLessThan(0.2);
    t.expect(over, `${where}: meters past the top step, at any time`).toBeLessThan(0.001);
    t.expect(jump, `${where}: the most it moves in a frame (m)`).toBeLessThan(0.03);
    t.expect(m.scale.x, `${where}: meters across in the end`).toBe(2);
    t.expect(m.position.x, `${where}: where it ends, short of the stairs`).toBeCloseTo(edge - 1, 0.001);
  }
});
