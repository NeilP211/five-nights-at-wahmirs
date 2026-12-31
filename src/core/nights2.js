// core/nights2.js - the five nights on a clock: errands, what the HUD should
// say, how a night ends, what stays locked until when, and the 12 AM snapshot
// that a retry goes back to. No three.js, no DOM.
//
// The rules read one plain facts object:
//   phoneRaised    the phone has been up tonight
//   pealWards      wards tonight that actually pushed Peal back
//   rebooted       the phone was rebooted tonight with Sickle in it
//   letterRead     Cumbert's letter in the study was read tonight
//   gateTried      the cellar key was tried in the gate tonight
//   descended      the player is on the cellar stairs
//   notesRead      note ids (Set or array)
//   items          { studyKey, cellarKey }
//   doorsUnlocked  door ids (Set or array)
//   hour           0 to 6; objectiveFor and outcomeAt take it from the clock
//   dead           caught, so the night cannot end any other way
// Start every night, retry and replay with the first six from newNightFacts().

export const FINAL_NIGHT = 5;
export const GATE_HOUR = 5;   // the cellar gate gives at 5 AM of the final night

export function newNightFacts() {
  return { phoneRaised: false, pealWards: 0, rebooted: false, letterRead: false, gateTried: false, descended: false };
}

const has = (list, id) => !!list && (list instanceof Set ? list.has(id) : list.includes(id));

// hourSecs: real seconds per in-game hour, the one place to tune night length.
// intro: what Cumbert says as it begins. dawn: what he says on the dawn card.
// spawn: a room and a camera yaw (0 looks from the front door down the hall,
// -PI / 2 looks at the cellar gate from the foyer).
// errand steps: the HUD line (under 60 characters, landmarks only) and what the
// HUD can point at: a room name, note:id, pickup:item, door:id, gate, or null.
export const NIGHTS = {
  1: {
    hourSecs: 40,
    spawn: { room: 'foyer', yaw: 0 },
    sub: 'Learn the phone. Find my note.',
    intro: 'You should not have come in here. I am Cumbert. Do as I say and you will see the morning.',
    dawn: 'Morning. You did that well. Rest while the light holds. It never holds long here.',
    errand: [
      { id: 'phone', line: 'Raise your phone: Tab or right mouse', target: null, done: (f) => !!f.phoneRaised },
      { id: 'ward', line: 'Ward Peal when it is close: phone up, left mouse', target: null, done: (f) => f.pealWards >= 1 },
      { id: 'note', line: "Read Cumbert's note in the dining room", target: 'note:dining', done: (f) => has(f.notesRead, 'dining') },
    ],
  },
  2: {
    hourSecs: 50,
    spawn: { room: 'foyer', yaw: 0 },
    sub: 'Find the study key. Clear the static.',
    intro: 'Night two. Sickle is in the signal now. When your screen turns to static, reboot it with R. The study key is on the dresser in the master bedroom.',
    dawn: 'You have the key. The study is off the back hall. Sleep first.',
    errand: [
      { id: 'studyKey', line: 'Take the study key from the master bedroom dresser', target: 'pickup:studyKey', done: (f) => !!f.items?.studyKey },
      { id: 'reboot', line: 'When the phone fills with static: phone up, then R', target: null, done: (f) => !!f.rebooted },
    ],
  },
  3: {
    hourSecs: 55,
    spawn: { room: 'foyer', yaw: 0 },
    sub: 'Open the study. Take the cellar key.',
    intro: 'Night three. Jeyan wakes. When it stomps it has chosen its line, so step aside. The cellar key is on the study desk, behind the locked door.',
    dawn: 'The cellar key. I had stopped believing anyone would carry it this far.',
    errand: [
      { id: 'studyDoor', line: 'Unlock the study door, off the back hall', target: 'door:study', done: (f) => has(f.doorsUnlocked, 'study') },
      { id: 'cellarKey', line: 'Take the cellar key from the study desk', target: 'pickup:cellarKey', done: (f) => !!f.items?.cellarKey },
    ],
  },
  4: {
    hourSecs: 60,
    spawn: { room: 'master', yaw: Math.PI },
    sub: 'Read my letter. Try the key in the gate.',
    intro: 'Night four. Cumshas wakes at one. When your heart starts to pound, kill your light, crouch and hide. My last letter is in the study. Read it, then try your key in the gate.',
    dawn: 'Still here. It stood at my door until the light came. So the key turns, but the gate gives only at five. Tomorrow, then.',
    errand: [
      { id: 'letter', line: "Read Cumbert's last letter in the study", target: 'note:study', done: (f) => !!f.letterRead },
      { id: 'tryGate', line: 'Try the cellar key in the gate in the foyer', target: 'gate', done: (f) => !!f.gateTried && !!f.items?.cellarKey },
    ],
  },
  5: {
    hourSecs: 60,
    spawn: { room: 'foyer', yaw: -Math.PI / 2 },
    sub: 'The gate opens at 5 AM. Go down.',
    intro: 'Night five. All of them are awake. The cellar gate gives at five and not before. Hide until I call you, then go down. Do not still be here at six.',
    errand: [
      { id: 'wait', line: 'Survive until 5 AM, when the cellar gate gives', target: null, done: (f) => f.hour >= GATE_HOUR },
      { id: 'openGate', line: 'Open the cellar gate in the foyer', target: 'gate', done: (f) => has(f.doorsUnlocked, 'gate') },
      { id: 'descend', line: 'Go down the cellar stairs', target: 'stair', done: (f) => !!f.descended },
    ],
  },
};

const SURVIVE = { line: 'Survive until 6 AM', target: null };

// ------------------------------------------------------------------ errands

// The first step still to do (null when there is none) and whether all are done.
export function errandProgress(n, facts) {
  const step = NIGHTS[n].errand.find((s) => !s.done(facts)) || null;
  return { step, done: !step };
}

// What the HUD shows right now: { line, target }.
export function objectiveFor(n, facts, clock) {
  const { step } = errandProgress(n, { ...facts, hour: clock.hour });
  if (step) return { line: step.line, target: step.target };
  return { ...SURVIVE };
}

// 'running', 'dawn' (save, next night), 'replay' ("The house keeps you.") or
// 'won'. A catch is never an ending here: the caller retries from the snapshot.
export function outcomeAt(n, facts, clock) {
  if (facts.dead) return 'running';
  const { done } = errandProgress(n, { ...facts, hour: clock.hour });
  if (n === FINAL_NIGHT && done) return 'won';
  if (!clock.done) return 'running';
  return done ? 'dawn' : 'replay';
}

// ------------------------------------------------------------------- gating

// The night each key and door starts to work. Before it they are inert, so no
// night can start with a step of its errand already done.
export const KEY_NIGHT = { studyKey: 2, cellarKey: 3 };
export const STUDY_NIGHT = 3;

// Can this pickup be taken tonight?
export function canTake(item, night) {
  return night >= (KEY_NIGHT[item] || 0);
}

// Does the study key turn in the study door tonight? Without this, a player who
// took the key on Night 2 could finish Night 3's first step a night early.
export function studyOpens(night, items) {
  return night >= STUDY_NIGHT && !!items?.studyKey;
}

// Does the cellar gate open for this player right now?
export function gateOpens(night, items, hour) {
  return canDescend(night, hour) && !!items?.cellarKey;
}

// Do the cellar stairs count right now?
export function canDescend(night, hour) {
  return night === FINAL_NIGHT && hour >= GATE_HOUR;
}

// What the study door says to a player who has its key before its night.
export const STUDY_NOT_YET = 'The study key fits, but the lock will not turn. Not tonight.';

// ----------------------------------------------------------------- supplies

// Nobody starts a night with nothing: a full flashlight, a spare cell and some
// pills at least. Changes the state.
export function restock(state) {
  state.battery = 100;
  state.spareBatteries = Math.max(1, state.spareBatteries);
  state.pills = Math.max(1, state.pills);
  return state;
}

// ----------------------------------------------------------------- snapshot

const MAG = { pistol: 9, shotgun: 6 };   // state.magSize

// What a player who only did the errands carries into night n at 12 AM.
export function freshSnapshot(n) {
  const studyKey = n > KEY_NIGHT.studyKey, cellarKey = n > KEY_NIGHT.cellarKey;
  return {
    n,
    items: { studyKey, cellarKey },
    weapons: { pistol: false, melee: false, shotgun: false },
    currentWeapon: 'none',
    ammo: { pistol: 0, shotgun: 0 },
    reserve: { pistol: 0, shotgun: 0 },
    battery: 100,
    spareBatteries: 1,
    pills: 1,
    notesRead: n > 1 ? ['dining'] : [],
    doorsUnlocked: n > STUDY_NIGHT ? ['study'] : [],
    pickupsTaken: [...(studyKey ? ['studyKey'] : []), ...(cellarKey ? ['cellarKey'] : [])],
  };
}

// Take this at 12 AM. Plain JSON-safe data that shares nothing with the state.
// Besides GameState's own fields it reads two sets the world must keep:
// state.doorsUnlocked (door ids) and state.pickupsTaken (pickup ids; the keys
// use their item names, studyKey and cellarKey).
export function makeSnapshot(state) {
  return {
    n: state.night,
    items: { ...state.items },
    weapons: { ...state.weapons },
    currentWeapon: state.currentWeapon,
    ammo: { ...state.ammo },
    reserve: { ...state.reserve },
    battery: state.battery,
    spareBatteries: state.spareBatteries,
    pills: state.pills,
    notesRead: [...(state.notesRead || [])],
    doorsUnlocked: [...(state.doorsUnlocked || [])],
    pickupsTaken: [...(state.pickupsTaken || [])],
  };
}

// Put a snapshot back. The snapshot is not changed, so it can be used again.
// Health, stamina, the phone and the world's meshes are the caller's to reset.
export function applySnapshot(state, snap) {
  state.night = snap.n;
  state.items = { ...snap.items };
  state.weapons = { ...snap.weapons };
  state.currentWeapon = snap.currentWeapon;
  state.ammo = { ...snap.ammo };
  state.reserve = { ...snap.reserve };
  state.battery = snap.battery;
  state.spareBatteries = snap.spareBatteries;
  state.pills = snap.pills;
  state.notesRead = new Set(snap.notesRead);
  state.doorsUnlocked = new Set(snap.doorsUnlocked);
  state.pickupsTaken = new Set(snap.pickupsTaken);
  return state;
}

// A snapshot read back from disk, made safe to apply: bad values fall back to
// freshSnapshot. The keys, the study, the gate and Night 1's note depend only on
// the night, so those always come from freshSnapshot: a damaged save can neither
// make a night impossible nor start it with its errand done. null if hopeless.
export function cleanSnapshot(raw) {
  if (!raw || !Number.isInteger(raw.n) || !NIGHTS[raw.n]) return null;
  const snap = freshSnapshot(raw.n);
  const count = (v, fallback, max = 999) => (Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : fallback);
  const ids = (v, fixed, decided) => [...new Set([...fixed, ...(Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && !decided.includes(x))])];

  for (const w of Object.keys(snap.weapons)) snap.weapons[w] = raw.weapons?.[w] === true;
  if (Object.hasOwn(snap.weapons, raw.currentWeapon) && snap.weapons[raw.currentWeapon]) snap.currentWeapon = raw.currentWeapon;
  for (const w of Object.keys(MAG)) {
    snap.ammo[w] = count(raw.ammo?.[w], 0, MAG[w]);
    snap.reserve[w] = count(raw.reserve?.[w], 0);
  }
  snap.battery = count(raw.battery, snap.battery, 100);
  snap.spareBatteries = count(raw.spareBatteries, snap.spareBatteries);
  snap.pills = count(raw.pills, snap.pills);
  snap.notesRead = ids(raw.notesRead, snap.notesRead, ['dining']);
  snap.doorsUnlocked = ids(raw.doorsUnlocked, snap.doorsUnlocked, ['study', 'gate']);
  snap.pickupsTaken = ids(raw.pickupsTaken, snap.pickupsTaken, Object.keys(KEY_NIGHT));
  return snap;
}
