// Tests for the night clock in src/core/clock.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NightClock, hourLabel, timeLabel } from '../src/core/clock.js';

const FRAME = 1 / 60;
const HOUR_SECS = { 1: 40, 2: 50, 3: 55, 4: 60, 5: 60 };

function record(opts) {
  const hours = [];
  return { hours, clock: new NightClock({ ...opts, onHour: (h) => hours.push(h) }) };
}

test('every night has its own hour length and is over after six of them', () => {
  for (const n of [1, 2, 3, 4, 5]) {
    const clock = new NightClock({ night: n });
    clock.update(HOUR_SECS[n]);
    assert.equal(clock.hour, 1, `night ${n}`);
    clock.update(HOUR_SECS[n] * 5 - 0.5);
    assert.equal(clock.done, false, `night ${n} just before 6 AM`);
    clock.update(0.5);
    assert.equal(clock.done, true, `night ${n} at 6 AM`);
  }
});

test('labels read 12 AM to 6 AM', () => {
  assert.deepEqual([0, 0.99, 1, 2.5, 5.999, 6].map(hourLabel), ['12 AM', '12 AM', '1 AM', '2 AM', '5 AM', '6 AM']);
  const clock = new NightClock({ night: 1 });
  assert.equal(clock.label, '12 AM');
  clock.update(130);
  assert.equal(clock.label, '3 AM');
  assert.equal(clock.elapsed, 130);
  assert.equal(clock.hour, 3.25);
});

test('a time with its minutes', () => {
  assert.deepEqual([0, 0.9, 1, 2.5, 5.999].map(timeLabel), ['12:00 AM', '12:54 AM', '1:00 AM', '2:30 AM', '5:59 AM']);
});

test('at 60 frames a second each hour is announced once, on the frame the label changes', () => {
  const seen = [];
  const clock = new NightClock({ night: 1, onHour: (h) => seen.push([h, clock.label]) });
  let frames = 0;
  while (!clock.done && frames < 20000) { clock.update(FRAME); frames++; }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6].map((h) => [h, h + ' AM']));
  assert.ok(Math.abs(frames * FRAME - 240) < 0.1, `took ${frames * FRAME} s`);
});

test('6 AM is the end: the clock stops there and announces nothing more', () => {
  const { clock, hours } = record({ night: 2 });
  clock.update(10000);
  assert.deepEqual(hours, [1, 2, 3, 4, 5, 6]);
  assert.equal(clock.hour, 6);
  assert.equal(clock.label, '6 AM');
  clock.update(1000);
  assert.equal(clock.elapsed, 300);
  assert.equal(hours.length, 6);
});

test('held stops the clock and loses no time', () => {
  const { clock, hours } = record({ night: 1 });
  clock.update(39);
  clock.held = true;
  clock.update(500);
  assert.equal(clock.elapsed, 39);
  assert.deepEqual(hours, []);
  clock.held = false;
  clock.update(1);
  assert.deepEqual(hours, [1]);
});

test('the time scale speeds the night up', () => {
  const { clock, hours } = record({ night: 1, timeScale: 20 });
  for (let i = 0; i < 5; i++) clock.update(1);
  assert.equal(clock.hour, 2.5);
  assert.deepEqual(hours, [1, 2]);
});

test('zero, negative and broken steps do nothing', () => {
  const clock = new NightClock();
  for (const dt of [0, -5, NaN, undefined]) clock.update(dt);
  assert.equal(clock.elapsed, 0);
});

test('start goes back to 12 AM and announces the hours again', () => {
  const { clock, hours } = record({ night: 1, timeScale: 3 });
  clock.update(30);
  clock.held = true;
  clock.start(4);
  assert.deepEqual([clock.night, clock.hour, clock.held, clock.timeScale], [4, 0, false, 3]);
  clock.update(20);
  assert.deepEqual(hours, [1, 2, 1]);
});

test('starting the next night from inside an hour event drops the old hours', () => {
  const hours = [];
  const clock = new NightClock({ night: 1, onHour: (h) => { hours.push(h); if (h === 2) clock.start(2); } });
  clock.update(240);
  assert.deepEqual(hours, [1, 2]);
  assert.equal(clock.hour, 0);
  assert.equal(clock.done, false);
});

test('skipping ahead announces the hours in between and keeps the time scale', () => {
  const { clock, hours } = record({ night: 5, timeScale: 8 });
  clock.held = true;
  clock.skipTo(3);
  assert.deepEqual([clock.hour, clock.held, clock.timeScale], [3, true, 8]);
  assert.deepEqual(hours, [1, 2, 3]);
  clock.skipTo(1);
  assert.equal(clock.hour, 3, 'never backwards');
});
