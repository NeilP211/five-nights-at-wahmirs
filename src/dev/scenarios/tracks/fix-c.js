// dev/scenarios/tracks/fix-c.js - scenarios for the review's findings in hiding and what creatures see.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';

const DT = 1 / 60;

// the night stopped, nobody in the house, Cumbert silent
function quiet(t, seed) {
  const g = t.start({ seed });
  t.freezeNight(); t.clearEnemies();
  g.cumbert.update = () => {};
  return g;
}

// stand at a hiding spot's way in, facing it, unhurt
function atSpot(t, spot) {
  const g = t.game(), p = g.world.collide(spot.enter.x, spot.enter.z, 0.34);
  g.player.hidden = false; g.player.foundT = 0; g.player.invuln = 0; g.state.health = 100;
  t.place(p.x, p.z, Math.atan2(p.x - spot.pos.x, p.z - spot.pos.z));
  g.player.eyeY = 1.7;
  t.step(0.1);
}

// free floor beside the way in, to the left (-1) or right (1) of somebody who steps out
function beside(t, spot, side) {
  const { world } = t.game(), a0 = Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z);
  for (const a of [1.2, 1, 1.4, 0.8, 0.6]) for (const d of [1.1, 1, 1.2, 0.95, 1.3]) {
    const x = spot.enter.x + Math.sin(a0 + a * side) * d, z = spot.enter.z + Math.cos(a0 + a * side) * d;
    if (world.nav.isFree(x, z, 0.5) && world.los(x, z, spot.enter.x, spot.enter.z)) return { x, z };
  }
  return null;
}

// degrees between the view and a creature
function offView({ camera, THREE }, e) {
  const v = camera.getWorldDirection(new THREE.Vector3()), dx = e.pos.x - camera.position.x, dz = e.pos.z - camera.position.z;
  return Math.round(Math.acos(Math.min(1, (v.x * dx + v.z * dz) / Math.hypot(v.x, v.z) / Math.hypot(dx, dz))) * 180 / Math.PI);
}

// The first time in a wardrobe and under a bed: everything drawn in there was
// built behind the loading screen, so the frames of the way in cost no more than others.
scenario('hide-nothing-built-late', async (t) => {
  const g = quiet(t, 1), { postfx, renderer, world } = g, { memory } = renderer.info;
  if (postfx.image && postfx.image.software) { t.info('note', 'software renderer: nothing to check'); return; }
  await g.loaded; await loading.ready; await world.dressing.ready;
  world._light.storm.wait = 1e9;
  const gl = renderer.getContext(), px = new Uint8Array(4), out = {};
  const count = () => ({ programs: renderer.info.programs.length, textures: memory.textures, geometries: memory.geometries });
  const frames = (n) => {        // the slowest of n frames, in ms, the GPU's part included
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      t.step(DT, DT); postfx.render(DT); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      worst = Math.max(worst, performance.now() - t0);
    }
    return +worst.toFixed(1);
  };
  for (const type of ['wardrobe', 'bed']) {
    const spot = world.hidingSpots.find((s) => s.type === type);
    atSpot(t, spot);
    frames(40);
    const usual = frames(20), was = count(), t0 = performance.now();
    t.pressKey('KeyE');
    const key = performance.now() - t0, first = frames(30), now = count();
    out[type] = { usualMs: usual, keyMs: +key.toFixed(1), slowestGoingInMs: first };
    t.expect(g.player.hiding.phase, `in the ${type}`).toBe('held');
    for (const k in now) t.expect(now[k] - was[k], `${k} made when first in the ${type}`).toBe(0);
    atSpot(t, spot); frames(5);
    t.pressKey('KeyE');
    out[type].againMs = frames(30);
  }
  t.info('ms', out);
});

// Whoever strikes is whom the player faces on the way out, on the first frame it
// can: looked inside by Cumshas, struck on the way in, and with a second one there.
scenario('hide-out-facing-who-struck', (t) => {
  const g = quiet(t, 2), { world, player, state } = g, out = [];
  const until = (secs, fn) => { for (let s = 0; s < secs && !fn(); s += DT) t.step(DT, DT); };
  const check = (name, e, struck) => {
    t.expect(struck, `${name}: struck in there`).toBe(true);
    until(1, () => !player.hiding.phase);
    const angle = offView(g, e);
    out.push({ name, angle });
    t.expect(angle, `${name}: degrees between the view and what dragged them out`).toBeLessThan(15);
  };
  let n = 0;
  for (const spot of world.hidingSpots) for (const side of [-1, 1]) {
    const at = beside(t, spot, side), other = beside(t, spot, -side), where = `${spot.type}, ${world.roomAt(spot.enter.x, spot.enter.z)}, side ${side}`;
    if (!at) continue;
    n++;
    // it has stood at the doors until now, and looks inside
    t.clearEnemies(); atSpot(t, spot); t.pressKey('KeyE'); t.step(1);
    let e = t.spawn('cumshas', at.x, at.z);
    e.wander = () => {}; e.attackCd = 0; e.attackRange = 3;
    const { director } = g.enemies, ctx = { state, player, playerPos: g.camera.position, hud: g.hud };
    director._search = { e, spot, t: 4.99, at };
    t.step(DT, DT);
    t.expect(state.health, `${where}: health before it looks`).toBe(100);
    director._lookInside(DT, ctx);         // the director's turn comes after the creatures'
    until(0.5, () => state.health < 100);
    check(`looked inside: ${where}`, e, player.foundT > 0);

    // already on the player as they climb in
    t.clearEnemies(); atSpot(t, spot);
    e = t.spawn('cumshas', at.x, at.z);
    e.attackCd = 1; e.attackRange = 3; e.facing = Math.atan2(spot.enter.x - at.x, spot.enter.z - at.z);
    until(0.9, () => e.brain.mode === 'hunt');
    e.attackCd = DT;
    t.pressKey('KeyE');
    until(0.5, () => state.health < 100);
    check(`on the way in: ${where}`, e, player.foundT > 0);

    if (!other) continue;
    // two know, and the one that comes first in the list strikes
    t.clearEnemies(); atSpot(t, spot); t.pressKey('KeyE'); t.step(1);
    e = t.spawn('cumshas', at.x, at.z);
    const idle = t.spawn('cumshas', other.x, other.z);
    for (const c of [e, idle]) { c._saw = spot; c.brain.sighted(at.x, at.z); c.attackRange = 3; c.attackCd = 99; }
    t.step(0.1);
    e.attackCd = 0;
    until(0.5, () => state.health < 100);
    check(`two of them: ${where}`, e, player.foundT > 0);
  }
  t.info('views', out);
  t.expect(n, 'places tried').toBeGreaterThan(3);
});

// Crouched behind furniture higher than the light in the player's hand, the light
// does not lead a hunter on the far side to them. What gets past it to a wall does.
scenario('crouch-light-behind-furniture', (t) => {
  const g = quiet(t, 3), { world, state, player, camera } = g, out = [];
  player.godMode = true; player.locked = true;
  // what a hunter at (ex, ez), looking toward `yaw`, makes of the light in 1.5 s: null, or where it is led to
  const led = (px, pz, ex, ez, yaw, crouch) => {
    t.clearEnemies(); t.place(px, pz, Math.atan2(px - ex, pz - ez));
    state.flashlightOn = false; player.held.crouch = crouch; t.step(1);
    const e = t.spawn('cumshas', ex, ez);
    e.wander = () => {}; e.facing = yaw;
    state.battery = 100; state.flashlightOn = true;
    for (let s = 0; s < 1.5; s += DT) {
      t.step(DT, DT);
      if (e.brain.mode !== 'patrol') return +Math.hypot(e.brain.goal.x - camera.position.x, e.brain.goal.z - camera.position.z).toFixed(1);
    }
    return null;
  };
  for (const c of world.colliders.filter((b) => b.h != null && b.h > 1.05 && b.h < 1.2)) {
    const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
    for (const [px, pz, ex, ez] of [[x, c.maxZ + 0.45, x, c.minZ - 4], [x, c.minZ - 0.45, x, c.maxZ + 4], [c.maxX + 0.45, z, c.minX - 4, z], [c.minX - 0.45, z, c.maxX + 4, z]]) {
      if (!world.nav.isFree(px, pz, 0.36) || !world.nav.isFree(ex, ez, 0.6) || !world.los(ex, ez, px, pz)) continue;
      const toPlayer = Math.atan2(px - ex, pz - ez), run = {
        what: c.what, h: +c.h.toFixed(2), standing: led(px, pz, ex, ez, toPlayer, false),
        crouched: led(px, pz, ex, ez, toPlayer, true), crouchedItsBackTurned: led(px, pz, ex, ez, toPlayer + Math.PI, true),
      };
      out.push(run);
      t.expect(run.standing !== null && run.standing < 0.6, `${c.what}: standing, the light gives the player away`).toBe(true);
      t.expect(run.crouched === null || run.crouched > 2, `${c.what}: crouched, it is not led to the player (led to ${run.crouched} m from them)`).toBe(true);
      t.expect(run.crouchedItsBackTurned !== null && run.crouchedItsBackTurned > 2, `${c.what}: it follows the light on the wall it looks at (led to ${run.crouchedItsBackTurned} m from the player)`).toBe(true);
    }
  }
  t.info('places', out);
  t.info('heights', world.colliders.filter((b) => b.dress && b.h >= 1.05).map((b) => `${b.dress} ${b.what} ${b.h.toFixed(2)}`));
  t.expect(out.length, 'places to crouch behind furniture').toBeGreaterThan(0);
});

// Just dragged out, the player stands at the way in: E must not offer that place
// again, or put them back in it, until the moment has passed. Any other place will do.
scenario('hide-not-back-in-at-once', (t) => {
  const g = quiet(t, 4), { world, player, state } = g, prompt = () => document.getElementById('interactPrompt');
  for (const type of ['wardrobe', 'bed']) {
    const spot = world.hidingSpots.find((s) => s.type === type), foe = { x: spot.enter.x, z: spot.enter.z };
    t.clearEnemies(); atSpot(t, spot); t.pressKey('KeyE'); t.step(1);
    t.expect(player.hidden, `${type}: in there`).toBe(true);
    player.takeDamage(10, foe);
    t.expect(player.hidden, `${type}: dragged out`).toBe(false);
    let offered = 0, back = 0, secs = 0;
    for (; player.foundT > 0 && secs < 20; secs += DT) {
      t.step(DT, DT);
      if (player.foundT <= 0) break;
      if (player.hiding.phase !== 'out') t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
      if (/^\W*E?\W*Hide/.test(prompt().textContent) && prompt().classList.contains('show')) offered++;
      t.pressKey('KeyE');
      if (player.hidden) { back++; player.hidden = false; }
    }
    t.info(type, { secs: +secs.toFixed(1), framesOffered: offered, timesBackIn: back });
    t.expect(offered, `${type}: frames in which E offers the place they were dragged out of`).toBe(0);
    t.expect(back, `${type}: times E puts them back in`).toBe(0);
    t.step(0.1);
    t.expect(player.nearInteract && player.nearInteract.type, `${type}: offered again afterwards`).toBe('hide');
    // another place is still a way out
    const next = world.hidingSpots.find((s) => s !== spot);
    atSpot(t, spot); t.pressKey('KeyE'); t.step(1); player.takeDamage(10, foe); t.step(1);
    t.place(next.enter.x, next.enter.z, Math.atan2(next.enter.x - next.pos.x, next.enter.z - next.pos.z)); t.step(0.1);
    t.pressKey('KeyE');
    t.expect(player.hideSpot === next, `${type}: into another place meanwhile`).toBe(true);
    player.hidden = false; state.health = 100;
  }
});

// ---------------------------------------------------------------- the layout
// The windows the page must hold together in, the smallest first: below 760 by 430
// flow.js says the window is too small to play in.
const WINDOWS = [[760, 430], [1024, 600], [1280, 720], [1470, 956], [1920, 1080], [3440, 1440], [1920, 430], [3440, 430]];

// The page as it is now, its text, classes and mode, laid out in each of WINDOWS:
// look(document, 'WxH') is called once per window. The scenario page itself is 320
// by 180, so a copy of the markup without its scripts goes in a frame of that size,
// where vw, vh and the media queries are the frame's.
async function inWindows(look) {
  const copy = document.documentElement.cloneNode(true), frame = document.createElement('iframe');
  for (const n of copy.querySelectorAll('script, canvas, iframe')) n.remove();
  copy.querySelector('head').insertAdjacentHTML('beforeend', '<style>* { transition: none !important; animation: none !important; }</style>');
  frame.style.cssText = 'position: fixed; left: 0; top: 0; border: 0; visibility: hidden;';
  frame.srcdoc = '<!DOCTYPE html>' + copy.outerHTML;
  await new Promise((done) => { frame.onload = done; document.body.append(frame); });
  frame.style.visibility = '';
  for (const [w, h] of WINDOWS) {
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    frame.contentDocument.body.getBoundingClientRect();
    await frame.contentDocument.fonts.ready;
    look(frame.contentDocument, `${w}x${h}`);
  }
  frame.remove();
}

// drawn, and not behind the screen or the card that is up
function drawn(doc, n) {
  const css = (e) => doc.defaultView.getComputedStyle(e), r = n.getBoundingClientRect();
  if (!r.width || !r.height || css(n).visibility === 'hidden') return false;
  for (let p = n; p; p = p.parentElement) if (+css(p).opacity === 0) return false;
  return true;
}

const named = (n) => `${n.id || n.className || n.tagName} "${n.textContent.trim().slice(0, 24)}"`;

// in a wardrobe with the phone down, the weapons in `owned` in the bar
function inWardrobe(t, owned) {
  const g = t.game(), st = g.state, spot = g.world.hidingSpots.find((s) => s.type === 'wardrobe');
  for (const w of owned) st.weapons[w] = true;
  st.currentWeapon = 'pistol'; st.ammo.pistol = 12; st.reserve.pistol = 36; st.spareBatteries = 12;
  atSpot(t, spot); t.pressKey('KeyE'); t.step(1.5);
  t.expect(g.player.hiding.phase, 'in the wardrobe').toBe('held');
}

// Nothing of the HUD lies over anything else of it, in a hiding place or out of it.
// At 760 by 430 the way-out prompt lay over the weapon bar by 13 px, and the bar
// with three weapons over the readouts by 20.
scenario('review3-prompt-clear-of-the-weapons', async (t) => {
  const g = quiet(t, 91), over = [], gaps = {};
  const parts = ['#hudTop', '#objective', '#toasts', '.readout', '#subtitle', '#weaponBar', '#phonePip', '#interactPrompt'];
  const look = (what) => inWindows((doc, size) => {
    const box = parts.map((s) => [s, doc.querySelector(s)]).filter(([, n]) => drawn(doc, n)).map(([s, n]) => [s, n.getBoundingClientRect()]);
    for (const [s, a] of box) {
      if (a.left < 0 || a.top < 0 || a.right > doc.defaultView.innerWidth || a.bottom > doc.defaultView.innerHeight) over.push(`${size} ${what}: ${s} leaves the window`);
      for (const [s2, b] of box) {
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (s < s2 && w > 0 && h > 0) over.push(`${size} ${what}: ${s} and ${s2} by ${w.toFixed(1)} x ${h.toFixed(1)} px`);
      }
    }
    const at = Object.fromEntries(box);
    if (at['#interactPrompt'] && at['#weaponBar']) (gaps[what] ||= {})[size] = +(at['#weaponBar'].top - at['#interactPrompt'].bottom).toFixed(1);
  });
  inWardrobe(t, ['pistol']);
  await look('pistol, hidden');
  t.expect(Object.keys(gaps['pistol, hidden'] || {}).length, 'windows with both the prompt and the weapon bar on screen').toBe(WINDOWS.length);
  g.state.weapons.melee = g.state.weapons.shotgun = true;
  g.hud.phonePip(true);
  g.hud.message('Night two. Sickle is in the signal now. When your screen turns to static, reboot it with R.', 99);
  t.step(0.1);
  await look('all weapons and a line from Cumbert, hidden');
  g.player.hidden = false; t.step(1);
  g.hud.setObjective({ text: 'Take the study key from the master bedroom dresser' });
  g.hud.toast('Flashlight dead. F loads a spare (1 left)', 99);
  t.step(0.1);
  await look('all weapons and a line from Cumbert, standing');
  t.info('px between the prompt and the weapon bar', gaps);
  for (const o of over) t.fail(o);
});

// Every button and setting a player may need is inside the window, whole. At 3440 by
// 430 the type grew with the width, and the fullscreen button went below the edge.
scenario('review3-controls-inside-the-window', async (t) => {
  const g = t.game(), out = [], room = {};
  const look = (what, root) => inWindows((doc, size) => {
    const W = doc.defaultView.innerWidth, H = doc.defaultView.innerHeight, all = [...doc.querySelectorAll(`${root} :is(h1, h2, h3, p, li, button, input, output, .lab, .pause-foot, .title-foot, .title-pre)`)].filter((n) => drawn(doc, n));
    if (!all.some((n) => n.tagName === 'BUTTON')) t.fail(`${what}: no button drawn at ${size}`);
    let least = Infinity;
    for (const n of all) {
      const r = n.getBoundingClientRect(), d = Math.min(r.left, r.top, W - r.right, H - r.bottom);
      least = Math.min(least, d);
      if (d < 0) out.push(`${size} ${what}: ${named(n)} is ${(-d).toFixed(0)} px outside`);
    }
    (room[what] ||= {})[size] = Math.round(least);
  });
  g.hud.setTitle({ continueNight: 3 });
  await look('title', '#startScreen');
  document.getElementById('btnNew').click();
  await look('title, starting over', '#startScreen');

  quiet(t, 92);
  g.hud.setObjective({ text: 'Take the study key from the master bedroom dresser' });
  t.step(0.1);
  g.flow.pause(); t.step(0.1);
  document.querySelector('#crouchSeg [data-crouch="ctrl"]').click();
  document.getElementById('btnRestart').click();
  t.expect(document.getElementById('ctrlWarn').hidden, 'the Ctrl warning hidden').toBe(false);
  await look('pause menu, Ctrl', '#pauseScreen');
  document.querySelector('#crouchSeg [data-crouch="c"]').click();
  document.getElementById('btnResume').click(); t.step(0.1);

  g.hud.showDeathCard({ creature: 'cumshas', also: 'Sickle was in the phone tonight, and the radar was lying. R reboots it.', stats: { Night: 3, Deaths: 12 } });
  await look('death card', '#card');
  g.hud.showEscapeCard({ stats: { Nights: 5, Deaths: 12, Time: '1:02:33' } });
  await look('escape card', '#card');
  t.info('least px between anything on the screen and the edge', room);
  for (const o of out) t.fail(o);
});

// No text of the title, the HUD, the pause menu, a card or a note is under 11 px.
// In a small window one rem is 13 px: the clock was 9.6, the rounds left 9.4.
scenario('review3-no-text-under-11px', async (t) => {
  const g = t.game(), small = new Map(), seen = {};
  const look = (what, root) => inWindows((doc, size) => {
    let n = 0;
    for (const e of doc.querySelectorAll(`${root}, ${root} *`)) {
      if (![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) || !drawn(doc, e)) continue;
      n++;
      const px = parseFloat(doc.defaultView.getComputedStyle(e).fontSize);
      if (px < 10.99 && !small.has(what + named(e))) small.set(what + named(e), `${what}, ${size}: ${named(e)} is ${px.toFixed(2)} px`);
    }
    if (!n) t.fail(`${what}: no text drawn at ${size}`);
    seen[what] = n;
  });
  await look('title', '#startScreen');
  quiet(t, 93);
  inWardrobe(t, ['pistol', 'melee', 'shotgun']);
  g.hud.phonePip(true);
  g.hud.setClock('12:30 AM');
  g.hud.toast('Flashlight dead. F loads a spare (1 left)', 99);
  g.hud.message('Night two. Sickle is in the signal now.', 99);
  g.hud.setObjective({ text: 'Take the study key', target: { x: 0, z: 4 }, room: 'Foyer' });
  t.step(0.1);
  await look('HUD', 'body > :is(#hud, #interactPrompt)');
  g.player.hidden = false; t.step(1);
  g.flow.pause(); t.step(0.1);
  document.querySelector('#crouchSeg [data-crouch="ctrl"]').click();
  await look('pause menu', '#pauseScreen');
  document.querySelector('#crouchSeg [data-crouch="c"]').click();
  document.getElementById('btnResume').click(); t.step(0.1);
  g.hud.showGate('Click to resume');
  await look('click to resume', '#lockGate');
  g.hud.hideGate();
  g.story.showNote('intro');
  await look('note', '#noteOverlay');
  g.story.hide();
  g.hud.showCard({ kind: 'dawn', duration: 99, lines: [{ label: 'Cumbert', text: 'One more like that.' }], stats: { Night: '3 of 5', Errand: 'done at 3:10 AM' } });
  await look('dawn card', '#card');
  g.hud.showDeathCard({ creature: 'cumshas', stats: { Night: 3, Deaths: 12 } });
  await look('death card', '#card');
  t.info('pieces of text seen', seen);
  for (const s of small.values()) t.fail(s);
});
