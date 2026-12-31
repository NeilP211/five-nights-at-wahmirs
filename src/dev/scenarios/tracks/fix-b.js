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
  const out = [...$('toasts').children].filter((n) => !n.classList.contains('out')).map((n) => n.textContent);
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
