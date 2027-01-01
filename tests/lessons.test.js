// Tests for what Cumbert teaches and when, in src/core/lessons.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LAST_WORDS, Teacher } from '../src/core/lessons.js';

const calm = {
  t: 10, hour: 0, phoneRaised: false, wards: 0, peal: 40, jeyan: Infinity, tall: Infinity, hunted: false, door: false,
  light: 100, power: 100, sabotage: 0, staticFor: 0, errandDone: false, key: false, hidden: false, hiddenFor: 0,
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
  assert.equal(id(c, 1, { phoneRaised: true, t: 14 }), 'map');
  assert.equal(id(c, 1, { phoneRaised: true, t: 15 }), null, 'no word of a dot that is not on the map');
  assert.equal(id(c, 1, { phoneRaised: true, peal: 16, t: 16 }), 'peal');
  assert.equal(id(c, 1, { phoneRaised: true, peal: 15, t: 17 }), null, 'no ward lesson before Peal is near');
  assert.equal(id(c, 1, { phoneRaised: true, peal: 5, t: 20 }), 'ward');
  assert.equal(id(c, 1, { phoneRaised: true, wards: 1, t: 24 }), 'pointer');
  assert.equal(id(c, 1, { phoneRaised: true, wards: 1, errandDone: true, t: 60 }), 'hide');
  assert.equal(id(c, 1, { phoneRaised: true, wards: 1, errandDone: true, t: 90 }), null);
});

test('doors, the light and being hunted are taught when they come up, not before', () => {
  const c = new Teacher(), f = { phoneRaised: true, wards: 1 };
  assert.equal(id(c, 1, f), 'map');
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
  assert.equal(id(c, 1, { t: 40, phoneRaised: true }), 'map', 'not once it is up');
  assert.equal(id(c, 1, { t: 45, phoneRaised: true, peal: 4 }), 'peal');
  assert.equal(id(c, 1, { t: 50, phoneRaised: true, peal: 4 }), 'ward');
  assert.equal(id(c, 1, { t: 62, phoneRaised: true, peal: 4 }), 'ward');
  assert.equal(id(c, 1, { t: 99, phoneRaised: true, peal: 4, wards: 1 }), 'pointer');
});

test('a retry repeats the steps of the night but not what was learned, and a new run repeats it all', () => {
  const c = new Teacher(), all = { phoneRaised: true, wards: 1, door: true, light: 50 };
  const heard = () => { const out = []; for (let k; (k = id(c, 1, all));) out.push(k); return out; };
  assert.deepEqual(heard(), ['map', 'pointer', 'door', 'light']);
  c.beginNight();
  assert.deepEqual(heard(), ['pointer']);
  c.reset();
  assert.deepEqual(heard(), ['map', 'pointer', 'door', 'light']);
});

test('the later creatures are introduced when they are there', () => {
  const c = new Teacher();
  assert.equal(id(c, 2), 'tallOne', 'before it comes');
  assert.equal(id(c, 2), null);
  assert.equal(id(c, 2, { tall: 4 }), 'tall');
  assert.equal(id(c, 2, { sabotage: 0.6 }), 'sickle');
  assert.equal(id(c, 3), 'taken', 'the parlor wardrobe, before anybody is near it');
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

test('danger is the only thing that cuts in, and it comes first', () => {
  const c = new Teacher(), f = { ...calm, phoneRaised: true, wards: 1, door: true, hunted: true };
  assert.equal(c.next(1, f, true).id, 'hunted');
  assert.equal(c.next(1, f, true), null, 'nothing else may');
  assert.equal(id(new Teacher(), 1, f), 'hunted', 'before the door, the map and the pointer');
  assert.equal(c.next(3, { ...calm, jeyan: 9 }, true).id, 'jeyan');
});

test('the static is explained once, and mentioned again only while it is left alone', () => {
  const c = new Teacher(), burst = { sabotage: 1, t: 50 };
  c.next(3, calm);
  assert.equal(id(c, 3, burst), 'sickle');
  assert.equal(id(c, 3, { ...burst, t: 90, staticFor: 2 }), null, 'the next burst');
  assert.equal(id(c, 3, { ...burst, t: 115, staticFor: 27 }), 'static');
  assert.equal(id(c, 3, { ...burst, t: 150, staticFor: 62 }), null);
  assert.equal(id(c, 3, { ...burst, t: 176, staticFor: 88 }), 'static');
});

test('somebody who hides from the first ward is told to come out for it', () => {
  const c = new Teacher(), f = { phoneRaised: true, hidden: true };
  assert.equal(id(c, 1, { ...f, hiddenFor: 5 }), 'map');
  assert.equal(id(c, 1, { ...f, hiddenFor: 15 }), null);
  assert.equal(id(c, 1, { ...f, hiddenFor: 21, t: 40 }), 'comeOut');
  assert.equal(id(c, 1, { ...f, hiddenFor: 90, t: 109 }), 'comeOut', 'and again');
  assert.equal(id(c, 1, { ...f, hiddenFor: 200, t: 300, wards: 1 }), 'pointer', 'not once it is done');
});

test('in the small hours of Nights 1 to 3 he has a word, once the errand is done and nothing is near', () => {
  for (const n of [1, 2, 3]) {
    const c = new Teacher(), f = { errandDone: true, phoneRaised: true, wards: 1, t: 200 };
    while (id(c, n, { ...f, hour: 2 }));
    assert.equal(id(c, n, { ...f, hour: 3.1, hunted: true, hidden: true }), null);
    assert.ok(id(c, n, { ...f, hour: 3.2 }));
    assert.ok(id(c, n, { ...f, hour: 4.7 }));
    assert.equal(id(c, n, { ...f, hour: 5 }), null);
  }
});

test('crouching behind furniture is taught once, on Night 2, when the kitchen wakes and nothing is at the heels yet', () => {
  const c = new Teacher(), f = { key: true, t: 60 };
  id(c, 2);
  assert.equal(id(c, 2), null, 'not before the key is taken');
  assert.equal(id(c, 2, { ...f, hunted: true }), 'kitchen');
  assert.equal(id(c, 2, { ...f, hunted: true }), null, 'not in the middle of a chase');
  assert.equal(id(c, 2, f), 'cover');
  c.beginNight();
  assert.equal(id(c, 2, f), 'kitchen');
  assert.equal(id(c, 2, f), null, 'not again after a retry');
});
