// core/nights.js - the five-night rules as plain data and functions. Nothing
// here imports three.js or touches the DOM, so `npm test` (node --test) can
// load it. night.js drives the game from this table.

export const NIGHTS = {
  1: {
    sub: 'Survive. Learn the phone.',
    intro: 'Night one. Stay near the light. Pick up one of the notes the others left - I will teach you the phone as you go.',
    objective: 'Read a note. Follow Cumbert on the phone.',
    cast: ['peal'],
  },
  2: {
    sub: 'Find the study key.',
    intro: 'Night two. Sickle is in the signal now - when your screen turns to static, reboot it. The study key is in the old bedroom, deep in.',
    objective: 'Find the study key (the master bedroom, deep north-west).',
    cast: ['peal', 'sickle'],
  },
  3: {
    sub: 'Open the study. Take the cellar key.',
    intro: 'Night three. Jeyan wakes - do not freeze when it rears back, step aside and it overshoots. The cellar key and a shotgun are behind the study door.',
    objective: 'Unlock the study and take the cellar key.',
    cast: ['peal', 'sickle', 'jeyan'],
  },
  4: {
    sub: 'Carry the key back to the foyer.',
    intro: 'Night four. Cumshas walks now. When the cold comes and your heart is in your ears, kill the light and hide. Bring the cellar key to the foyer.',
    objective: 'Get the cellar key to the foyer, alive.',
    cast: ['peal', 'sickle', 'jeyan', 'cumshas'],
  },
  5: {
    sub: 'Open the gate. Go down.',
    intro: 'Night five. All of them are awake. Open the gate with the cellar key and go down into the cellar. I will hold them as long as I can. Go.',
    objective: 'Unlock the foyer gate and descend.',
    cast: ['peal', 'sickle', 'jeyan', 'cumshas'],
  },
};

// Is night n's errand done? facts: { notesRead (a count), items: { studyKey,
// cellarKey }, room (the player's room name), won }.
export function nightDone(n, facts) {
  const items = facts.items || {};
  switch (n) {
    case 1: return facts.notesRead >= 1;
    case 2: return !!items.studyKey;
    case 3: return !!items.cellarKey;
    case 4: return facts.room === 'foyer' && !!items.cellarKey;
    case 5: return !!facts.won;
    default: return false;
  }
}

// The night each key starts to work. Before it the pickup is inert, so no night
// can start with its errand already done (or be skipped in one frame).
export const KEY_NIGHT = { studyKey: 2, cellarKey: 3 };

// The cellar gate stays shut, and the descent does not count, before this night.
export const GATE_NIGHT = 5;

// Can this pickup be taken tonight?
export function canTake(item, night) {
  return (night || 0) >= (KEY_NIGHT[item] || 0);
}

// Does the cellar gate open for this player tonight?
export function gateOpens(night, items) {
  return (night || 0) >= GATE_NIGHT && !!(items && items.cellarKey);
}

// Does stepping onto the open descent end the game tonight?
export function canDescend(night) {
  return (night || 0) >= GATE_NIGHT;
}

// The room a caught player restarts the night in. Never one where the errand is
// already done: Night 4 used to restart in the foyer with the cellar key in hand,
// so dying completed it. The master bedroom is on the way back, away from Peal.
export const RESPAWN_ROOM = { 1: 'foyer', 2: 'foyer', 3: 'foyer', 4: 'master', 5: 'foyer' };
