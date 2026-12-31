// Tests for what Cumbert teaches and when, in src/core/lessons.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LAST_WORDS, Teacher } from '../src/core/lessons.js';

const calm = {
  t: 10, hour: 0, phoneRaised: false, wards: 0, peal: 40, jeyan: Infinity, hunted: false, door: false,
  light: 100, sabotage: 0, errandDone: false, key: false, hidden: false,
};
const id = (teacher, night, extra) => teacher.next(night, { ...calm, ...extra })?.id ?? null;

test('every lesson is short enough to read, plainly written and has a night', () => {
  assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length);
  for (const l of LESSONS) {
    assert.ok(l.text.length < 170, `${l.id}: ${l.text.length} characters`);
    assert.doesNotMatch(l.text, /[\u2013\u2014]/, l.id);
    assert.doesNotMatch(l.text, /\b(north|south|east|west|life|lives)\b/i, l.id);
    assert.ok(l.nights.length && l.nights.every((n) => n >= 1 && n <= 5), l.id);
  }
});

test('Night 1 teaches the phone, Peal, the ward, the pointer and hiding, in that order and one at a time', () => {
  const c = new Teacher();
  assert.equal(id(c, 1, { t: 1 }), null, 'he lets the player look round first');
  assert.equal(id(c, 1), 'phone');
  assert.equal(id(c, 1, { t: 12 }), null, 'said once');
  assert.equal(id(c, 1, { phoneRaised: true, t: 14 }), 'peal');
  assert.equal(id(c, 1, { phoneRaised: true, t: 15 }), null, 'no ward lesson before Peal is near');
  assert.equal(id(c, 1, { phoneRaised: true, peal: 5, t: 20 }), 'ward');
  assert.equal(id(c, 1, { phoneRaised: true, wards: 1, t: 24 }), 'pointer');
  assert.equal(id(c, 1, { phoneRaised: true, wards: 1, errandDone: true, t: 60 }), 'hide');
  assert.equal(id(c, 1, { phoneRaised: true, wards: 1, errandDone: true, t: 90 }), null);
});

test('doors, the light and being hunted are taught when they come up, not before', () => {
  const c = new Teacher(), f = { phoneRaised: true, wards: 1 };
  assert.equal(id(c, 1, f), 'peal');
  assert.equal(id(c, 1, f), 'pointer');
  assert.equal(id(c, 1, f), null);
  assert.equal(id(c, 1, { ...f, door: true }), 'door');
  assert.equal(id(c, 1, { ...f, light: 70 }), 'light');
  assert.equal(id(c, 1, { ...f, hunted: true, hidden: true }), null, 'already hidden');
  assert.equal(id(c, 1, { ...f, hunted: true }), 'hunted');
});

test('the phone and the ward are said again until they are done', () => {
  const c = new Teacher();
  assert.equal(id(c, 1, { t: 5 }), 'phone');
  assert.equal(id(c, 1, { t: 20 }), null);
  assert.equal(id(c, 1, { t: 21 }), 'phone');
  assert.equal(id(c, 1, { t: 40, phoneRaised: true }), 'peal', 'not once it is up');
  assert.equal(id(c, 1, { t: 50, phoneRaised: true, peal: 4 }), 'ward');
  assert.equal(id(c, 1, { t: 62, phoneRaised: true, peal: 4 }), 'ward');
  assert.equal(id(c, 1, { t: 99, phoneRaised: true, peal: 4, wards: 1 }), 'pointer');
});

test('a retry repeats the steps of the night but not what was learned, and a new run repeats it all', () => {
  const c = new Teacher(), all = { phoneRaised: true, wards: 1, door: true, light: 50 };
  const heard = () => { const out = []; for (let k; (k = id(c, 1, all));) out.push(k); return out; };
  assert.deepEqual(heard(), ['peal', 'pointer', 'door', 'light']);
  c.beginNight();
  assert.deepEqual(heard(), ['pointer']);
  c.reset();
  assert.deepEqual(heard(), ['peal', 'pointer', 'door', 'light']);
});

test('the later creatures are introduced when they are there', () => {
  const c = new Teacher();
  assert.equal(id(c, 2), null);
  assert.equal(id(c, 2, { sabotage: 0.6 }), 'sickle');
  assert.equal(id(c, 2, { key: true }), 'kitchen', 'with the key taken, the reboot still to do or not');
  assert.equal(id(c, 3, { jeyan: 20 }), null);
  assert.equal(id(c, 3, { jeyan: 9 }), 'jeyan');
  assert.equal(id(c, 4, { hour: 0.9 }), null);
  assert.equal(id(c, 4, { hour: 1 }), 'cumshas');
  assert.equal(id(c, 5, { hour: 4 }), 'nearly');
  assert.equal(id(c, 5, { hour: 4.5 }), 'cross');
  assert.equal(id(c, 5, { hour: 5, sabotage: 1, jeyan: 3 }), 'five', 'before anything else');
});

test('on Night 4 the line goes dead at three, until the next try', () => {
  const c = new Teacher();
  id(c, 4, { hour: 1 });
  assert.equal(id(c, 4, { hour: 3 }), LAST_WORDS);
  assert.equal(id(c, 4, { hour: 3, sabotage: 1, errandDone: true }), null);
  c.beginNight();
  assert.equal(id(c, 4, { hour: 1 }), 'cumshas');
});
