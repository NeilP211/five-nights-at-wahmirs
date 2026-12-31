// Tests for the clocked nights in src/core/nights2.js: errands, endings, gating
// and the 12 AM snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NIGHTS, newNightFacts, errandProgress, objectiveFor, outcomeAt, canTake, studyOpens, gateOpens, canDescend,
  freshSnapshot, makeSnapshot, applySnapshot, cleanSnapshot, restock,
} from '../src/core/nights2.js';
import { NightClock } from '../src/core/clock.js';
import { GameState } from '../src/state.js';

const ROOMS = ['foyer', 'hall', 'dining', 'kitchen', 'master', 'parlor', 'bath', 'study', 'backhall', 'nursery', 'stair'];
const ALL = [1, 2, 3, 4, 5];

function clockAt(n, hour) {
  const clock = new NightClock({ night: n });
  clock.update(hour * clock.hourSecs);
  return clock;
}

// facts at 12 AM for a player carrying this snapshot, plus tonight's changes
const factsOf = (snap, extra = {}) => ({
  ...newNightFacts(), notesRead: snap.notesRead, items: snap.items, doorsUnlocked: snap.doorsUnlocked, ...extra,
});
const start = (n, extra) => factsOf(freshSnapshot(n), extra);

// tonight's changes once the errand is done
const ERRAND = {
  1: { phoneRaised: true, pealWards: 1, notesRead: ['dining'] },
  2: { items: { studyKey: true }, rebooted: true },
  3: { items: { studyKey: true, cellarKey: true }, doorsUnlocked: ['study'] },
  4: { letterRead: true, gateTried: true },
  5: { doorsUnlocked: ['study', 'gate'], descended: true },
};

test('five nights, each with its hour length, spawn, card and intro', () => {
  assert.deepEqual(Object.keys(NIGHTS).map(Number), ALL);
  assert.deepEqual(ALL.map((n) => NIGHTS[n].hourSecs), [40, 50, 55, 60, 60]);
  for (const n of ALL) {
    assert.ok(ROOMS.includes(NIGHTS[n].spawn.room) && Number.isFinite(NIGHTS[n].spawn.yaw), `night ${n} spawn`);
    assert.ok(NIGHTS[n].sub && NIGHTS[n].intro && (NIGHTS[n].dawn || n === 5), `night ${n} copy`);
  }
  assert.equal(NIGHTS[4].spawn.room, 'master');
});

test('every step has an id, a short line without compass words and a target the HUD can find', () => {
  for (const n of ALL) {
    const steps = NIGHTS[n].errand;
    assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
    for (const s of steps) {
      assert.ok(s.line.length > 0 && s.line.length < 60, `${s.line} (${s.line.length})`);
      assert.doesNotMatch(s.line, /\b(north|south|east|west)/i);
      assert.ok(s.target === null || s.target === 'gate' || ROOMS.includes(s.target) || /^(note|door|pickup):\w+$/.test(s.target), s.target);
    }
    assert.doesNotMatch(NIGHTS[n].intro + NIGHTS[n].sub, /\b(north|south|east|west|life|lives)\b/i);
  }
});

test('night 1 walks through phone, ward and note, then says survive', () => {
  const clock = clockAt(1, 0);
  const f = start(1);
  const step = () => errandProgress(1, f).step?.id;
  assert.equal(step(), 'phone');
  f.phoneRaised = true; assert.equal(step(), 'ward');
  f.pealWards = 1; assert.equal(step(), 'note');
  assert.equal(objectiveFor(1, f, clock).target, 'note:dining');
  f.notesRead = new Set(['intro']); assert.equal(step(), 'note', 'another note does not count');
  f.notesRead.add('dining');
  assert.deepEqual(errandProgress(1, f), { step: null, done: true });
  assert.deepEqual(objectiveFor(1, f, clock), { line: 'Survive until 6 AM', target: null });
});

test('reading the note first does not skip the phone lesson', () => {
  const p = errandProgress(1, start(1, { notesRead: ['dining'] }));
  assert.equal(p.step.id, 'phone');
  assert.equal(p.done, false);
});

test('every errand has more than one step', () => {
  for (const n of ALL) assert.ok(NIGHTS[n].errand.length > 1, `night ${n}`);
});

test('nights 2, 3 and 4 step through their errands', () => {
  assert.equal(objectiveFor(2, start(2), clockAt(2, 0)).target, 'pickup:studyKey');
  assert.equal(errandProgress(2, start(2, { items: { studyKey: true } })).step.id, 'reboot', 'the key alone is not enough');
  assert.equal(errandProgress(2, start(2, { rebooted: true })).step.id, 'studyKey', 'nor is the reboot');
  assert.equal(errandProgress(2, start(2, ERRAND[2])).done, true);

  assert.equal(objectiveFor(3, start(3), clockAt(3, 0)).target, 'door:study');
  assert.equal(objectiveFor(3, start(3, { doorsUnlocked: ['study'] }), clockAt(3, 0)).target, 'pickup:cellarKey');
  assert.equal(errandProgress(3, start(3, ERRAND[3])).done, true);

  assert.equal(objectiveFor(4, start(4), clockAt(4, 0)).target, 'note:study');
  assert.equal(objectiveFor(4, start(4, { notesRead: ['dining', 'study'] }), clockAt(4, 0)).target, 'note:study', 'read on another night');
  assert.equal(objectiveFor(4, start(4, { letterRead: true }), clockAt(4, 0)).target, 'gate');
  assert.equal(errandProgress(4, start(4, { gateTried: true })).step.id, 'letter', 'the gate first: the letter is still to do');
  assert.equal(errandProgress(4, start(4, { ...ERRAND[4], items: {} })).done, false, 'rattling the gate without the key');
  assert.equal(errandProgress(4, start(4, ERRAND[4])).done, true);
});

test('night 5 waits for 5 AM, then the gate, then the stairs', () => {
  assert.equal(objectiveFor(5, start(5), clockAt(5, 0)).line, 'Survive until 5 AM, when the cellar gate gives');
  assert.equal(objectiveFor(5, start(5), clockAt(5, 4.99)).line, 'Survive until 5 AM, when the cellar gate gives');
  assert.equal(objectiveFor(5, start(5), clockAt(5, 5)).target, 'gate');
  assert.equal(objectiveFor(5, start(5), clockAt(5, 5)).line, 'Open the cellar gate in the foyer');
  assert.equal(objectiveFor(5, start(5, { doorsUnlocked: ['study', 'gate'] }), clockAt(5, 5)).target, 'stair');
});

test('nights 1 to 4 run until 6 AM, then dawn with the errand done and a replay without', () => {
  for (const n of [1, 2, 3, 4]) {
    assert.equal(outcomeAt(n, start(n), clockAt(n, 0)), 'running');
    assert.equal(outcomeAt(n, start(n, ERRAND[n]), clockAt(n, 5.99)), 'running', `night ${n} does not end early`);
    assert.equal(outcomeAt(n, start(n, ERRAND[n]), clockAt(n, 6)), 'dawn', `night ${n}`);
    assert.equal(outcomeAt(n, start(n), clockAt(n, 6)), 'replay', `night ${n}`);
  }
  assert.equal(outcomeAt(1, start(1, { phoneRaised: true, notesRead: ['dining'] }), clockAt(1, 6)), 'replay', 'one step short');
});

test('night 5 is won on the stairs from 5 AM and replays at 6 AM', () => {
  assert.equal(outcomeAt(5, start(5, ERRAND[5]), clockAt(5, 4.99)), 'running', 'the stairs do not count before 5 AM');
  assert.equal(outcomeAt(5, start(5), clockAt(5, 5)), 'running');
  assert.equal(outcomeAt(5, start(5, ERRAND[5]), clockAt(5, 5)), 'won');
  assert.equal(outcomeAt(5, start(5, ERRAND[5]), clockAt(5, 6)), 'won', 'on the stairs as six strikes');
  assert.equal(outcomeAt(5, start(5, { doorsUnlocked: ['study', 'gate'] }), clockAt(5, 6)), 'replay');
  assert.equal(outcomeAt(5, start(5), clockAt(5, 6)), 'replay');
});

test('the gate opens only on night 5, from 5 AM, with the cellar key', () => {
  const key = { cellarKey: true };
  for (const n of [1, 2, 3, 4]) for (const h of [0, 5, 6]) {
    assert.equal(gateOpens(n, key, h), false);
    assert.equal(canDescend(n, h), false);
  }
  assert.equal(gateOpens(5, key, 4.999), false);
  assert.equal(canDescend(5, 4.999), false);
  assert.equal(gateOpens(5, key, 5), true);
  assert.equal(canDescend(5, 5), true);
  assert.equal(gateOpens(5, {}, 5), false);
  assert.equal(gateOpens(5, key, undefined), false);
});

test('keys and the study door are inert before their night', () => {
  assert.deepEqual(ALL.map((n) => canTake('studyKey', n)), [false, true, true, true, true]);
  assert.deepEqual(ALL.map((n) => canTake('cellarKey', n)), [false, false, true, true, true]);
  assert.equal(canTake('battery', 1), true);
  assert.deepEqual(ALL.map((n) => studyOpens(n, { studyKey: true })), [false, false, true, true, true]);
  assert.equal(studyOpens(3, {}), false);
});

test('every night starts with a full light, a spare cell and pills, and keeps what was saved up', () => {
  const s = new GameState();
  s.battery = 3; s.spareBatteries = 0; s.pills = 0;
  restock(s);
  assert.deepEqual([s.battery, s.spareBatteries, s.pills], [100, 1, 1]);
  s.spareBatteries = 4; s.pills = 2;
  restock(s);
  assert.deepEqual([s.spareBatteries, s.pills], [4, 2]);
});

// Plays every night the way the greediest player could: reads every note, takes
// every key and opens every door the rules let it, after the errand is done too.
test('no step is done at the start of its night, however greedy the player', () => {
  const s = new GameState();
  s.doorsUnlocked = new Set(); s.pickupsTaken = new Set();
  for (const n of ALL) {
    s.night = n;
    const facts = factsOf(makeSnapshot(s), { hour: 0 });
    for (const step of NIGHTS[n].errand) assert.equal(!!step.done(facts), false, `night ${n}: ${step.id} starts done`);

    for (const id of ['intro', 'dining', 'kitchen', 'master']) s.notesRead.add(id);
    if (canTake('studyKey', n)) s.items.studyKey = true;
    if (studyOpens(n, s.items)) s.doorsUnlocked.add('study');
    if (s.doorsUnlocked.has('study') && canTake('cellarKey', n)) s.items.cellarKey = true;
    if (n < 5 && gateOpens(n, s.items, 6)) s.doorsUnlocked.add('gate');
  }
});

test('dying never completes a night', () => {
  for (const n of ALL) {
    for (const h of [0, 5, 6]) assert.equal(outcomeAt(n, start(n, { ...ERRAND[n], dead: true }), clockAt(n, h)), 'running', `night ${n} at ${h}`);
    // the retry: back to the snapshot, new night facts, 12 AM
    const s = applySnapshot(new GameState(), freshSnapshot(n));
    const facts = factsOf(makeSnapshot(s));
    assert.equal(errandProgress(n, facts).done, false);
    assert.equal(outcomeAt(n, facts, clockAt(n, 0)), 'running');
    assert.equal(outcomeAt(n, facts, clockAt(n, 6)), 'replay', `night ${n} still needs its errand`);
  }
});

// ----------------------------------------------------------------- snapshot

function busyState() {
  const s = new GameState();
  s.night = 3;
  s.items.studyKey = true;
  s.giveWeapon('pistol'); s.currentWeapon = 'pistol';
  s.ammo.pistol = 4; s.reserve.pistol = 11;
  s.battery = 62; s.spareBatteries = 2; s.pills = 3;
  s.notesRead.add('dining'); s.notesRead.add('intro');
  s.doorsUnlocked = new Set();
  s.pickupsTaken = new Set(['studyKey', 'pistol', 'battery-foyer']);
  return s;
}

test('a snapshot survives JSON and brings back everything it holds', () => {
  const snap = makeSnapshot(busyState());
  const back = JSON.parse(JSON.stringify(snap));
  assert.deepEqual(back, snap);
  assert.deepEqual(makeSnapshot(applySnapshot(new GameState(), back)), snap);
});

test('a retry undoes the night, as many times as it takes', () => {
  const s = busyState();
  const snap = makeSnapshot(s);
  const before = structuredClone(snap);
  for (let i = 0; i < 2; i++) {
    s.items.cellarKey = true; s.weapons.shotgun = true; s.currentWeapon = 'shotgun';
    s.ammo.pistol = 0; s.reserve.pistol = 0; s.spareBatteries = 0; s.pills = 0; s.battery = 1;
    s.notesRead.add('study'); s.doorsUnlocked.add('study'); s.pickupsTaken.add('cellarKey');
    assert.deepEqual(snap, before, 'playing on does not change the snapshot');
    applySnapshot(s, snap);
    assert.deepEqual(makeSnapshot(s), before, `retry ${i + 1}`);
  }
  assert.ok(s.notesRead instanceof Set && s.doorsUnlocked instanceof Set && s.pickupsTaken instanceof Set);
});

test('a state without the world sets still makes a snapshot', () => {
  const s = new GameState(); s.night = 1;
  assert.deepEqual(makeSnapshot(s), freshSnapshot(1));
});

test('cleaning leaves a good snapshot alone', () => {
  assert.deepEqual(cleanSnapshot(makeSnapshot(busyState())), makeSnapshot(busyState()));
  for (const n of ALL) assert.deepEqual(cleanSnapshot(freshSnapshot(n)), freshSnapshot(n));
});

test('cleaning repairs a damaged snapshot and gives up only without a night', () => {
  for (const bad of [null, undefined, 7, 'x', [], {}, { n: 0 }, { n: 6 }, { n: '3' }, { n: 'constructor' }, { n: 2.5 }]) assert.equal(cleanSnapshot(bad), null);
  assert.deepEqual(cleanSnapshot({ n: 4 }), freshSnapshot(4));
  const c = cleanSnapshot({
    n: 4, items: { cellarKey: 'no' }, weapons: { pistol: true, bazooka: true }, currentWeapon: 'shotgun',
    ammo: { pistol: 900 }, reserve: { pistol: -4 }, battery: NaN, spareBatteries: 1e9, pills: '3',
    notesRead: [1, 'intro', null], doorsUnlocked: 'study', pickupsTaken: ['x', 'x'],
  });
  assert.deepEqual(c, {
    ...freshSnapshot(4), weapons: { pistol: true, melee: false, shotgun: false }, ammo: { pistol: 9, shotgun: 0 },
    spareBatteries: 999, notesRead: ['dining', 'intro'], pickupsTaken: ['studyKey', 'cellarKey', 'x'],
  });
});

test('a damaged save can neither finish an errand early nor make a night impossible', () => {
  for (const n of ALL) {
    const c = cleanSnapshot({
      n, items: { studyKey: true, cellarKey: true }, notesRead: ['dining'], doorsUnlocked: ['study', 'gate'], pickupsTaken: ['studyKey', 'cellarKey'],
    });
    for (const step of NIGHTS[n].errand) assert.equal(!!step.done(factsOf(c, { hour: 0 })), false, `night ${n}: ${step.id}`);
    for (const key of ['studyKey', 'cellarKey']) assert.equal(c.pickupsTaken.includes(key), c.items[key], `night ${n}: ${key} is held or still there`);
  }
});
