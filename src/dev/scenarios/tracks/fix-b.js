// dev/scenarios/tracks/fix-b.js - scenarios for the review's findings in the subtitles, Cumbert and the phone.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { freshSnapshot } from '../../../core/nights2.js';
import { LESSONS } from '../../../core/lessons.js';

const DT = 1 / 60;
const $ = (id) => document.getElementById(id);
const lesson = (id) => LESSONS.find((l) => l.id === id).text;

// Night n at 12 AM with empty hands, card down, nobody else in the house
function begin(t, n, seed) {
  const g = t.start({ seed, god: true });
  g.night.nightStart = freshSnapshot(n);
  g.night.retryNight();
  g.hud.hideNightCard();
  t.clearEnemies();
  for (const w of ['pistol', 'melee', 'shotgun']) g.state.weapons[w] = false;
  g.state.currentWeapon = 'none';
  return g;
}

// the notices a player can read right now: the subtitle (the phone hides it) and the toasts
function readable() {
  const out = [...$('toasts').children].filter((n) => !n.hidden && !n.classList.contains('out')).map((n) => n.textContent);
  if ($('subtitle').classList.contains('show') && document.body.dataset.mode !== 'phone') out.push($('subtitle').textContent);
  return out;
}

// step for `secs` and count how long each notice could be read: { text: seconds }
function watch(t, secs, each = () => {}, seen = {}) {
  for (let i = 0; i < Math.round(secs / DT); i++) {
    each(i);
    t.step(DT, DT);
    for (const text of readable()) seen[text] = (seen[text] || 0) + DT;
  }
  return seen;
}
const secs = (seen, start) => { const k = Object.keys(seen).find((s) => s.startsWith(start)); return k ? +seen[k].toFixed(2) : 0; };
const short = (seen) => Object.fromEntries(Object.entries(seen).map(([k, v]) => [k.slice(0, 30), +v.toFixed(1)]));

// at the cellar gate, close enough for E
function atTheGate(t, g) {
  t.place(5.6, 3.5, -Math.PI / 2);
  t.step(0.1);
  t.expect(g.player.nearInteract && g.player.nearInteract.type, 'what E is on').toBe('gate');
}

// A key pressed again and again must not hold back what Cumbert has to say, nor a line that waits.
scenario('fixb-repeats-hold-nothing-back', (t) => {
  const g = begin(t, 5, 501);
  g.state.items.cellarKey = true;
  t.step(20);                                    // the lines at midnight are over
  g.night.clock.skipTo(4.99);
  const five = watch(t, 30, (i) => { if (i % 60 === 0) t.pressKey('Digit1'); });
  t.info('one key', short(five));
  t.expect(secs(five, lesson('five')), 'seconds the line about the gate could be read').toBeGreaterThan(4);
  t.expect(secs(five, 'No pistol yet'), 'seconds the answer could be read').toBeGreaterThan(2);

  // the same with a line of the house waiting, and with two keys in turn
  t.freezeNight(); g.cumbert.update = () => {};
  g.hud.clearNotices();
  t.pressKey('Digit1');
  g.hud.message('The house exhales', 5);
  const house = watch(t, 20, (i) => { if (i % 30 === 0) t.pressKey(i % 60 ? 'Digit1' : 'Digit3'); });
  t.info('two keys', short(house));
  t.expect(secs(house, 'The house exhales'), 'seconds the house could be read').toBeGreaterThan(4.5);
});

// What the gate answered before five is not true after it.
scenario('fixb-gate-answer-goes-stale', (t) => {
  for (const first of ['another notice', 'no notice', 'the phone up']) {
    const g = begin(t, 5, 502);
    g.cumbert.update = () => {};
    g.state.items.cellarKey = true;
    g.night.clock.skipTo(4.9);
    g.hud.clearNotices();
    atTheGate(t, g);
    if (first === 'the phone up') { t.pressKey('Tab'); t.step(0.5); }
    if (first === 'another notice') g.hud.message('A spare cell for the flashlight.', 4);
    t.pressKey('KeyE');
    const before = watch(t, 0.5);
    t.expect(secs(before, 'The key turns, but the gate holds'), `${first}: seconds the refusal could be read, before five`).toBeGreaterThan(0.4);
    g.night.clock.skipTo(5.001);
    t.step(DT);
    t.pressKey('KeyE');
    t.expect(g.state.doorsUnlocked.has('gate'), `${first}: the gate is open`).toBe(true);
    const after = watch(t, 12);
    t.info(first, short(after));
    t.expect(secs(after, 'The key turns, but the gate holds'), `${first}: seconds the gate still "holds" once it is open`).toBe(0);
    t.expect(secs(after, 'The gate swings wide'), `${first}: seconds of the line that it opened`).toBeGreaterThan(3);
  }
});

// Raising the phone turns the lines that wait into notices: every one of them has to be readable.
scenario('fixb-phone-keeps-what-waits', (t) => {
  const g = begin(t, 2, 503);
  t.freezeNight(); g.cumbert.update = () => {};
  g.hud.clearNotices();
  const lines = ['The study key.', '12 pistol rounds.', 'Pills.', 'A fire axe.', '4 shotgun shells.', 'The house exhales.'];
  for (const l of lines) g.hud.message(l, 4);
  t.step(0.5);
  t.pressKey('Tab');
  let most = 0;
  const seen = watch(t, 30, () => { most = Math.max(most, $('toasts').children.length); });
  t.info('seconds readable', short(seen)); t.info('mostAtOnce', most);
  for (const l of lines) t.expect(secs(seen, l), `seconds "${l}" could be read`).toBeGreaterThan(2.4);
  t.expect(most, 'notices up at once').toBeLessThan(4);

  // lines that come while the phone is up, with other notices about
  g.hud.clearNotices();
  for (const l of lines) g.hud.message(l, 4);
  g.hud.toast('Flashlight low'); g.hud.toast('Errand done');
  const up = watch(t, 30);
  t.info('with the phone up', short(up));
  for (const l of lines) t.expect(secs(up, l), `phone up: seconds "${l}" could be read`).toBeGreaterThan(2.4);

  // and the real thing: every key at once at the gate. The last answer is the one that counts.
  t.pressKey('Tab'); t.step(1);
  g.hud.clearNotices();
  atTheGate(t, g);
  for (const k of ['Digit1', 'Digit2', 'Digit3']) t.pressKey(k);
  g.weapons.fire();
  t.pressKey('KeyE');
  t.step(0.2);
  t.pressKey('Tab');
  const keys = watch(t, 15);
  t.info('all keys', short(keys));
  t.expect(secs(keys, 'The gate is chained'), 'seconds the answer of the gate could be read').toBeGreaterThan(2);
});

// A line of the house on the screen as the phone comes up moves beside the phone.
scenario('fixb-line-moves-beside-the-phone', (t) => {
  const g = begin(t, 2, 504);
  t.freezeNight(); g.cumbert.update = () => {};
  g.hud.clearNotices();
  g.hud.message('The study key. Small, brass, STUDY scratched into it.', 5);
  t.step(1);
  t.pressKey('Tab');
  const seen = watch(t, 6);
  t.expect(secs(seen, 'The study key.'), 'seconds it could be read with the phone up').toBeGreaterThan(3);
  t.pressKey('Tab');
  t.expect(secs(watch(t, 6), 'The study key.'), 'seconds it came back for afterwards').toBe(0);
  // what Cumbert says is on the phone, which is lit: no copy beside it
  g.hud.message('A line of his', 5, { voice: true });
  t.step(0.5);
  t.pressKey('Tab');
  t.expect(secs(watch(t, 6), 'A line of his'), 'seconds a line of his stood beside a lit phone').toBe(0);
  // a notice given again as it fades out is there again
  g.hud.toast('No pills left', 1); t.step(0.8); g.hud.toast('No pills left', 3);
  t.expect(secs(watch(t, 2), 'No pills left'), 'seconds a renewed notice could be read').toBeGreaterThan(1.8);
});

// The phone is up and cannot show a message: his warnings have to be somewhere else.
scenario('fixb-warnings-without-power', (t) => {
  for (const [what, darken] of [
    ['no power', (g) => { g.state.phoneBattery = 0; }],
    ['a reboot', (g) => { g.state.phoneSabotage = 0.9; g.phone.startReboot(); }],
  ]) {
    const g = begin(t, 3, 505);
    g.cumbert.newRun(); g.cumbert.startNight(3); g.hud.clearNotices();
    t.step(8);
    t.place(0, -2, 0);
    t.pressKey('Tab'); t.step(1.2);
    darken(g);
    t.step(0.1);
    t.spawn('jeyan', 0, -9);
    const seen = watch(t, 2.5);
    t.info(what, short(seen));
    t.expect(g.phone.messages.some((m) => m.text === lesson('jeyan')), `${what}: he warned about Jeyan`).toBe(true);
    t.expect(secs(seen, lesson('jeyan')), `${what}: seconds the warning could be read`).toBeGreaterThan(2);
    t.clearEnemies();
  }
  // his subtitle was up when a dead phone was raised over it
  const g = begin(t, 3, 506);
  g.cumbert.update = () => {};
  g.hud.clearNotices();
  g.state.phoneBattery = 0;
  g.hud.message('A line of his', 6, { voice: true });
  t.step(0.5);
  t.pressKey('Tab');
  t.expect(secs(watch(t, 6), 'A line of his'), 'seconds his line could be read beside a dead phone').toBeGreaterThan(4);
});

// A reboot needs power to the end; without it nothing is cleared, and it can be tried again.
scenario('fixb-reboot-needs-power', (t) => {
  const g = begin(t, 2, 507), st = g.state;
  g.cumbert.update = () => {};
  t.step(1);
  t.pressKey('Tab'); t.step(1);
  st.phoneSabotage = 0.9; st.phoneBattery = 1.5;
  t.pressKey('KeyR');
  t.expect(g.phone.rebooting, 'the reboot began').toBe(true);
  const seen = watch(t, 5);
  t.info('notices', short(seen));
  t.expect(st.phoneBattery, 'power left').toBe(0);
  t.expect(g.phone.rebooting, 'still rebooting').toBe(false);
  t.expect(st.phoneSabotage, 'Sickle in the phone').toBeGreaterThan(0.5);
  t.expect(!!g.night.tonight.rebooted, 'the errand counts it').toBe(false);
  t.expect(Object.keys(seen).some((s) => /power/i.test(s) && /reboot/i.test(s)), 'a notice says why').toBe(true);
  // charge, and try again
  t.pressKey('Tab'); t.step(12);
  t.pressKey('Tab'); t.step(0.5);
  t.pressKey('KeyR'); t.step(3.2);
  t.expect(st.phoneSabotage, 'Sickle in the phone after the second try').toBe(0);
  t.expect(!!g.night.tonight.rebooted, 'the errand counts the second try').toBe(true);
});

// ---- the second review

// The phone runs out of power on the very frame he warns of Cumshas, or while the warning is being read.
scenario('review2-warning-as-the-power-goes', (t) => {
  const warning = 'Cumshas has your scent';
  for (const [when, left] of [['on that frame', DT / 2], ['a second later', 1]]) {
    const g = begin(t, 4, 508);
    t.step(20);                                  // the lines at midnight are over
    g.cumbert.flush(); g.hud.clearNotices();
    t.place(0, -2, 0);
    t.pressKey('Tab'); t.step(1);
    const e = t.spawn('cumshas', 0, -9);
    e.wander = () => {}; e.attackCd = 99; e.brain.sighted(0, -2);
    g.state.phoneBattery = left;
    t.step(DT);
    t.expect(g.phone.messages[0] && g.phone.messages[0].text.startsWith(warning), `${when}: he warned on that frame`).toBe(true);
    const seen = watch(t, 7);
    t.expect(g.state.phoneBattery, `${when}: power left`).toBe(0);
    t.info(when, short(seen));
    t.expect(secs(seen, warning), `${when}: seconds the warning could be read beside the dead phone`).toBeGreaterThan(3);
    t.clearEnemies();
  }
});

// The gate refused just before five: at five that is not true any more, and what he says then is up at once.
scenario('review2-five-replaces-the-gate-answer', (t) => {
  for (const phone of ['down', 'up']) {
    const g = begin(t, 5, 509);
    g.state.items.cellarKey = true;
    t.step(20);
    g.night.clock.skipTo(4.7);
    t.step(15);                                  // what he says before five is over: he is free to speak
    t.expect(g.night.clock.hour < 5, 'still before five').toBe(true);
    t.expect(g.hud.speaking() || g.cumbert._cooldown > 0, 'he is speaking').toBe(false);
    g.hud.clearNotices();
    atTheGate(t, g);
    if (phone === 'up') { t.pressKey('Tab'); t.step(0.5); }
    t.pressKey('KeyE');
    t.expect(secs(watch(t, 0.2), 'The key turns, but the gate holds'), `phone ${phone}: seconds of the refusal before five`).toBeGreaterThan(0.1);
    g.night.clock.skipTo(5.001);
    const after = watch(t, 12);
    t.info(`phone ${phone}, after five`, short(after));
    t.expect(secs(after, 'The key turns, but the gate holds'), `phone ${phone}: seconds the gate still "holds" after five`).toBeLessThan(0.05);
    if (phone === 'up') t.expect(g.phone.messages.some((m) => m.text === lesson('five')), 'his line is on the phone').toBe(true);
    else t.expect(secs(after, lesson('five')), 'seconds his line could be read').toBeGreaterThan(4);
  }
});

// The answer to a key is up when he speaks: he is heard at once, and the answer stays as a notice, once.
scenario('review2-he-does-not-wait-for-an-answer', (t) => {
  const g = begin(t, 2, 514), his = 'A line of his.';
  t.freezeNight(); g.cumbert.update = () => {};
  g.hud.clearNotices();
  t.pressKey('Digit1'); t.step(0.2);
  g.hud.message(his, 5, { voice: true });
  const first = watch(t, 0.5);
  t.info('as he speaks', short(first));
  t.expect(secs(first, his), 'seconds of his line in the first half second').toBeGreaterThan(0.45);
  t.expect(secs(first, 'No pistol yet'), 'seconds of the answer in that time').toBeGreaterThan(0.45);
  t.pressKey('Digit1'); t.step(DT);
  t.expect(readable().filter((s) => s.startsWith('No pistol yet')).length, 'places the same answer is in').toBe(1);
});

// Two keys while he speaks: the second answer takes down the first, and his line comes back.
scenario('review2-newer-answer-takes-down-the-older', (t) => {
  const g = begin(t, 2, 510), his = 'A line of his, long enough to be cut off.';
  t.freezeNight(); g.cumbert.update = () => {};
  g.hud.clearNotices();
  g.hud.message(his, 6, { voice: true });
  t.step(0.5);
  t.pressKey('Digit1');
  t.expect(secs(watch(t, 0.5), 'No pistol yet'), 'seconds of the first answer').toBeGreaterThan(0.4);
  t.pressKey('Digit3');
  const after = watch(t, 8);
  t.info('after the second key', short(after));
  t.expect(secs(after, 'No pistol yet'), 'seconds the first answer stays after the second key').toBe(0);
  t.expect(secs(after, 'No shotgun yet'), 'seconds of the second answer').toBeGreaterThan(2);
  t.expect(secs(after, his), 'seconds of his line afterwards').toBeGreaterThan(4);
});

// Three things taken from the study desk with the phone up, then the phone down and up again.
scenario('review2-two-lines-beside-the-phone', (t) => {
  const g = begin(t, 3, 511), { world, player } = g;
  g.cumbert.update = () => {}; t.freezeNight();
  world.unlock('study'); world.toggleDoor(world.doors.find((d) => d.id === 'study'));
  const things = ['shotgun', 'shells', 'cellarKey'].map((item) => world.interactables.find((i) => i.item === item && world.roomAt(i.pos.x, i.pos.z) === 'study'));
  g.hud.clearNotices();
  t.pressKey('Tab'); t.step(0.5);
  for (const it of things) {
    const at = t.standNear(it);
    t.place(at.x, at.z, at.yaw); g.camera.lookAt(it.pos.x, it.pos.y, it.pos.z); t.step(DT);
    t.pressKey('KeyE');
    t.expect(!!it.taken, `took the ${it.item}`).toBe(true);
  }
  const lines = ['A shotgun, loaded', `${things[1].amount || 1} shotgun shells`, 'The cellar key. Cold'];
  let most = 0;
  const beside = () => [...$('toasts').children].filter((n) => !n.classList.contains('out')).map((n) => n.textContent);
  const count = () => { most = Math.max(most, lines.filter((l) => beside().some((s) => s.startsWith(l))).length); };
  const seen = watch(t, 0.3, count);
  t.expect(beside().length, 'lines beside the phone at first').toBe(2);
  for (let i = 0; i < 2; i++) {
    t.pressKey('Tab'); watch(t, DT, () => {}, seen);
    t.pressKey('Tab'); most = 0; watch(t, 0.3, count, seen); count();
    t.expect(most, `lines beside the phone, raised again (${i + 1})`).toBeLessThan(3);
  }
  watch(t, 15, count, seen);
  t.info('seconds readable', short(seen)); t.info('most at once', most);
  t.expect(most, 'most lines at once').toBeLessThan(3);
  for (const l of lines) t.expect(secs(seen, l), `seconds "${l}" could be read`).toBeGreaterThan(2.4);
});

// the bed and the wardrobe of the master bedroom, a way to stand at one, and a blow inside it
function masterBedroom(t, g) {
  const { world, player } = g, spot = (type) => world.hidingSpots.find((s) => s.type === type && world.roomAt(s.enter.x, s.enter.z) === 'master');
  const at = (s) => { t.place(s.enter.x, s.enter.z, Math.atan2(s.enter.x - s.pos.x, s.enter.z - s.pos.z)); t.step(DT); };
  player.godMode = false; g.cumbert.update = () => {}; t.freezeNight();
  return {
    bed: spot('bed'), wardrobe: spot('wardrobe'), at,
    offered: (s) => { at(s); const it = player.nearInteract; return !!it && it.type === 'hide' && it.spot === s; },
    dragged: (s) => {
      at(s); t.pressKey('KeyE'); t.step(1);
      t.expect(player.hideSpot === s, `in the ${s.type}`).toBe(true);
      player.takeDamage(10, { x: s.enter.x, z: s.enter.z });
      t.expect(player.hidden, `dragged out of the ${s.type}`).toBe(false);
    },
  };
}

// Each place somebody was dragged out of stays shut for its own eight seconds.
scenario('review2-each-place-keeps-its-eight-seconds', (t) => {
  const g = begin(t, 3, 512), m = masterBedroom(t, g), T = g.sim;
  m.dragged(m.bed);
  const first = T.time;
  t.step(2);
  m.dragged(m.wardrobe);
  const second = T.time;
  t.step(1.5);
  const early = T.time - first;
  t.info('seconds after the first drag', +early.toFixed(1));
  t.expect(early, 'seconds since the first drag').toBeLessThan(7);
  t.expect(m.offered(m.bed), 'the bed is offered early').toBe(false);
  t.expect(m.offered(m.wardrobe), 'the wardrobe is offered early').toBe(false);
  t.step(8.1 - (T.time - first));
  t.expect(m.offered(m.bed), 'the bed is offered after its eight seconds').toBe(true);
  t.expect(m.offered(m.wardrobe), 'the wardrobe is offered before its eight seconds').toBe(false);
  t.step(8.1 - (T.time - second));
  t.expect(m.offered(m.wardrobe), 'the wardrobe is offered after its eight seconds').toBe(true);
});

// A note left open does not run out the eight seconds: nothing else in the house moves meanwhile.
scenario('review2-a-note-does-not-open-the-bed', (t) => {
  const g = begin(t, 3, 513), m = masterBedroom(t, g);
  const note = g.world.interactables.find((i) => i.type === 'note' && i.noteId === 'master'), by = t.standNear(note);
  m.dragged(m.bed);
  t.step(1);
  t.place(by.x, by.z, by.yaw); g.camera.lookAt(note.pos.x, note.pos.y, note.pos.z); t.step(DT);
  t.pressKey('KeyE');
  t.expect(g.story.isOpen(), 'the note is open').toBe(true);
  t.step(9);
  t.pressKey('KeyE');
  t.expect(g.story.isOpen(), 'the note is still open').toBe(false);
  t.expect(m.offered(m.bed), 'the bed is offered after one second of play').toBe(false);
  t.step(6);
  t.expect(m.offered(m.bed), 'the bed is offered after seven').toBe(false);
  t.step(1.2);
  t.expect(m.offered(m.bed), 'the bed is offered after eight').toBe(true);
});

// The half second in which a second blow cannot land belongs to play, like everything else
// that waits while a note is open.
scenario('review2-a-note-does-not-spend-the-safe-moment', (t) => {
  const g = begin(t, 3, 513), { player } = g;
  player.godMode = false; g.cumbert.update = () => {}; t.freezeNight();
  const note = g.world.interactables.find((i) => i.type === 'note' && i.noteId === 'master'), by = t.standNear(note);
  t.place(by.x, by.z, by.yaw); g.camera.lookAt(note.pos.x, note.pos.y, note.pos.z); t.step(DT);
  player.takeDamage(5, { x: by.x, z: by.z + 1 });
  const safe = player.invuln;
  t.expect(safe > 0.4, 'a blow leaves about half a second of safety').toBe(true);
  t.pressKey('KeyE');
  t.expect(g.story.isOpen(), 'the note is open').toBe(true);
  t.step(2);
  t.info('spentBehindTheNote', +(safe - player.invuln).toFixed(2));
  t.expect(safe - player.invuln, 'seconds of safety spent behind the note').toBeLessThan(0.05);
  t.pressKey('KeyE');
  t.step(1);
  t.expect(player.invuln > 0, 'and it runs out in play').toBe(false);
});

// ---- the third review

// Night 3, the cellar key, with a phone that is up and has no power: what was picked up, what the
// house did and what Cumbert says of it all go beside the phone, and "Errand done" stays with them.
scenario('review3-errand-done-beside-a-dead-phone', (t) => {
  for (const [when, busy] of [['he is free', 0], ['he is free a second later', 1]]) {
    const g = begin(t, 3, 515), { world } = g;
    world.unlock('study'); g.state.doorsUnlocked.add('study'); world.toggleDoor(world.doors.find((d) => d.id === 'study'));
    t.step(20);                                  // the lines at midnight are over
    g.cumbert.flush(); g.hud.clearNotices(); t.clearEnemies();
    const key = world.interactables.find((i) => i.item === 'cellarKey'), at = t.standNear(key);
    t.place(at.x, at.z, at.yaw); g.camera.lookAt(key.pos.x, key.pos.y, key.pos.z);
    g.state.phoneBattery = 0;
    t.pressKey('Tab'); t.step(0.5);
    g.hud.clearNotices();
    g.cumbert._cooldown = busy;
    t.pressKey('KeyE');
    t.expect(!!g.state.items.cellarKey, `${when}: the key was taken`).toBe(true);
    let most = 0, first = null, n = 0;
    const seen = watch(t, 25, () => {
      t.clearEnemies();                          // nobody to warn of
      most = Math.max(most, readable().filter((s) => s !== 'Errand done').length);
      if (first === null && readable().some((s) => s === lesson('changed'))) first = +(n * DT).toFixed(1);
      n++;
    });
    t.info(when, { seen: short(seen), most, hisLineAfter: first });
    t.expect(secs(seen, 'Errand done'), `${when}: seconds "Errand done" could be read`).toBeGreaterThan(2.5);
    for (const l of ['The cellar key. Cold', 'The house exhales', lesson('changed')]) t.expect(secs(seen, l), `${when}: seconds "${l.slice(0, 24)}" could be read`).toBeGreaterThan(3);
    t.expect(most, `${when}: most lines at once`).toBeLessThan(3);
  }
});

// The same with a warning: that one does not wait for room, and takes nobody's place.
scenario('review3-warning-beside-a-full-column', (t) => {
  const g = begin(t, 3, 516), warning = lesson('jeyan');
  t.step(20);
  t.freezeNight(); g.cumbert.flush(); g.cumbert.update = () => {};
  g.state.phoneBattery = 0;
  t.pressKey('Tab'); t.step(0.5);
  g.hud.clearNotices();
  for (const l of ['The cellar key.', 'The house exhales.']) g.hud.message(l, 5);
  g.hud.toast('Errand done');
  t.step(0.2);
  g.cumbert._deliver(warning, { hud: g.hud }, { urgent: true });
  const first = watch(t, 0.5);
  t.expect(secs(first, warning), 'seconds of the warning in the first half second').toBeGreaterThan(0.45);
  const seen = watch(t, 12, () => {}, first);
  t.info('seconds readable', short(seen));
  t.expect(secs(seen, 'Errand done'), 'seconds "Errand done" could be read').toBeGreaterThan(2.3);
  for (const l of ['The cellar key.', 'The house exhales.']) t.expect(secs(seen, l), `seconds "${l}" could be read`).toBeGreaterThan(4);
});

// Night 2: 3 is pressed without a shotgun, and the tall one comes near. He warns at once, and
// what the key was answered stays at the top for the rest of its time.
scenario('review3-a-warning-keeps-the-answer', (t) => {
  const g = begin(t, 2, 517), warning = lesson('tall'), hint = 'No shotgun yet';
  t.step(20);
  g.cumbert.flush(); g.hud.clearNotices(); t.clearEnemies();
  t.place(0, -2, 0);                             // looking up the hall
  t.step(1);
  g.hud.clearNotices();
  const e = t.spawn('stalker', 0, 3.6);          // behind, just outside five meters
  let near = null, n = 0;
  t.pressKey('Digit3');
  const seen = {}, both = {};
  watch(t, 6, () => {
    if (n++ === 12) e.pos.set(0, 0, 2.8);        // a fifth of a second later it is inside them
    if (near === null && e.aggro) near = n;
    if (near !== null && n > near + 1 && n < near + 30) for (const s of readable()) both[s] = (both[s] || 0) + 1;
    if (near !== null && n === near + 2) t.info('on the screen then', { subtitle: $('subtitle').textContent, top: $('toasts').textContent });
  }, seen);
  t.info('seconds readable', short(seen)); t.info('near at frame', near);
  t.expect(near !== null, 'the tall one came near').toBe(true);
  t.expect(both[warning] || 0, 'frames of the warning in the half second after it came near').toBeGreaterThan(26);
  t.expect(secs(seen, hint), 'seconds the answer could be read').toBeGreaterThan(1.9);
  t.expect(secs(seen, hint), 'seconds the answer stood').toBeLessThan(2.6);
});

// The phone could not show his line, so it went beside it. Once the phone can, it is there alone.
scenario('review3-his-line-is-in-one-place', (t) => {
  const line = 'The house knows what you took. It is moving things. Do not trust the way you came. Hide, but never long in one place.';
  const onPhone = (g) => g.phone.up && g.state.phoneBattery > 0 && !g.phone.rebooting && g.phone.messages.some((m) => m.text === line);
  const count = (g, each) => {
    const c = { both: 0, phone: 0, beside: 0, neither: 0 };
    watch(t, each, () => {
      const a = onPhone(g), b = readable().includes(line);
      c[a && b ? 'both' : a ? 'phone' : b ? 'beside' : 'neither'] += DT;
    });
    for (const k in c) c[k] = +c[k].toFixed(2);
    return c;
  };
  // it dies under the line, charges in the pocket for a second, comes up again, and dies again
  const g = begin(t, 3, 518);
  t.step(20);
  t.freezeNight(); g.cumbert.flush(); g.hud.clearNotices();
  t.pressKey('Tab'); t.step(0.5);
  g.state.phoneBattery = 1.5;
  g.cumbert.say(line);
  const before = count(g, 2);
  t.expect(g.state.phoneBattery, 'power left').toBe(0);
  t.expect(before.beside, 'seconds beside the dead phone').toBeGreaterThan(0.4);
  t.pressKey('Tab'); t.step(1);
  t.pressKey('Tab');
  const again = count(g, 2);
  t.info('raised again', again);
  t.expect(again.phone + again.both, 'seconds the phone had power for').toBeGreaterThan(0.3);
  t.expect(again.both, 'seconds the line stood on the phone and beside it').toBeLessThan(0.04);
  t.expect(again.beside, 'seconds beside the phone once that is dead again').toBeGreaterThan(1);
  t.expect(again.neither, 'seconds it was nowhere').toBeLessThan(0.04);

  // a warning in the middle of a reboot, and the reboot ends
  g.hud.clearNotices(); g.cumbert.flush();
  g.cumbert.update = () => {};
  g.state.phoneBattery = 80; g.state.phoneSabotage = 0.9;
  t.step(0.1);
  g.phone.startReboot(); t.step(1.5);
  g.cumbert._deliver(line, { hud: g.hud }, { urgent: true, clear: true });
  const reboot = count(g, 4);
  t.info('a reboot', reboot);
  t.expect(reboot.beside, 'seconds beside the phone while it reboots').toBeGreaterThan(1.3);
  t.expect(reboot.both, 'seconds in two places after the reboot').toBeLessThan(0.04);
});
