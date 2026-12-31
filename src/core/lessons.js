// core/lessons.js - what Cumbert teaches and when. One thing at a time, and
// only once the player needs it. No three.js, no DOM.
//
// A lesson: { id, nights, when(f), text, again, once }. It is said the first
// time when(f) holds on one of its nights, in table order. `again`: said once
// more every that many seconds for as long as it still holds, for the few things
// a night cannot go on without. `once`: said once in a run, not after a retry.
// The facts f, all of them plain values:
//   t            seconds since the night began (cards and notes do not count)
//   hour         the clock's 0 to 6
//   phoneRaised  the phone has been up tonight
//   wards        wards tonight that pushed Peal back
//   peal         meters to Peal, Infinity when there is none about
//   jeyan        the same for Jeyan, when nothing stands between
//   hunted       something is after the player, and near
//   door         a shut door that opens is in front of the player
//   light        percent left in the flashlight, 0 when it is off
//   sabotage     0 to 1, Sickle in the phone
//   errandDone   tonight's errand is finished
//   key          the key tonight is about is in the player's hand
//   hidden       the player is in a hiding spot

const PEAL_CLOSE = 7;        // meters: about to come into the ward's reach
const JEYAN_CLOSE = 13;

export const LESSONS = [
  // ---- before anything else: the way out is open
  {
    id: 'five', nights: [5],
    when: (f) => f.hour >= 5,
    text: 'Five. The gate will give. Open it and go down. I am holding the hall. Do not look back at me.',
  },

  // ---- Night 1: the phone, Peal, the pointer, doors, the light, hiding
  {
    id: 'phone', nights: [1], again: 16,
    when: (f) => f.t > 2 && !f.phoneRaised,
    text: 'Raise your phone: Tab, or the right mouse. Walk slowly while it is up.',
  },
  {
    id: 'peal', nights: [1], once: true,
    when: (f) => f.phoneRaised,
    text: 'Good. That map shows what moves near you. The pale ringed dot is Peal. It walks through walls, and your eyes will not find it until it is almost on you. Listen for its bell.',
  },
  {
    id: 'ward', nights: [1], again: 12,
    when: (f) => f.phoneRaised && !f.wards && f.peal < PEAL_CLOSE,
    text: 'The bell is close. Phone up, wait one breath, then the left mouse. That is a ward. It throws Peal back.',
  },
  {
    id: 'pointer', nights: [1],
    when: (f) => f.wards > 0 && !f.errandDone,
    text: 'It will be back, so ward it again when the bell quickens. Now find my note. The arrow at the edge of your screen points to it.',
  },
  {
    id: 'door', nights: [1], once: true,
    when: (f) => f.door,
    text: 'E opens a door, and shuts it behind you. What cannot see you has to find you by ear.',
  },
  {
    id: 'light', nights: [1], once: true,
    when: (f) => f.wards > 0 && f.light < 75,
    text: 'F turns your light off and on. It shows you the room, and it shows the room you. When the cell dies, F loads a spare.',
  },
  {
    id: 'hunted', nights: [1], once: true,
    when: (f) => f.hunted && !f.hidden,
    text: 'Something has seen you. Do not stand and look at it. Run with Shift, shut a door between you, and get out of its sight.',
  },
  {
    id: 'hide', nights: [1],
    when: (f) => f.errandDone,
    text: 'That is all I needed. Now last until six. When something comes, get in a wardrobe or under a bed with E, before it sees you do it.',
  },

  // ---- the later nights: each new creature, when it is there
  {
    id: 'sickle', nights: [2, 3, 4, 5], again: 25,
    when: (f) => f.sabotage > 0.5,
    text: 'That static is Sickle. The map lies while it is in there. Phone up, then R. It takes three seconds.',
  },
  {
    id: 'tall', nights: [2], once: true,
    when: (f) => f.tall < Infinity,
    text: 'You hear whispering? It is behind you. Turn round and look at it. It cannot bear that.',
  },
  {
    id: 'kitchen', nights: [2],
    when: (f) => f.key,
    text: 'You have it. I felt the kitchen wake when you picked it up. Go by the back hall, and stay out of sight until six.',
  },
  {
    id: 'jeyan', nights: [3, 4, 5], once: true,
    when: (f) => f.jeyan < JEYAN_CLOSE,
    text: 'That is Jeyan. When it roars and stomps it has chosen its line. Step to the side, not back.',
  },
  {
    id: 'changed', nights: [3],
    when: (f) => f.errandDone,
    text: 'The house knows what you took. It is moving things. Do not trust the way you came. Hide until six.',
  },
  {
    id: 'cumshas', nights: [4],
    when: (f) => f.hour >= 1,
    text: 'One in the morning. Cumshas is awake. It follows light and sound. When you feel the cold, put the light out and hide.',
  },
  {
    id: 'turned', nights: [4],
    when: (f) => f.errandDone,
    text: 'It turned? Then it only waits for its hour. Get away from there, and live until six.',
  },
  {
    id: 'silence', nights: [4],
    when: (f) => f.hour >= 3,
    text: 'It is outside my door. Whatever you hear from me after this, do not',
  },
  {
    id: 'nearly', nights: [5],
    when: (f) => f.hour >= 4 && f.hour < 4.25,
    text: 'One more hour. Soon I will make a noise at the far end of the house. Let them go to it. When I say so, cross to the foyer.',
  },
  {
    id: 'cross', nights: [5],
    when: (f) => f.hour >= 4.5 && f.hour < 5,
    text: 'Now. They are looking for me instead. Go to the foyer and stay near the gate.',
  },
];

// Once this has been said, the line is dead for the rest of the night.
export const LAST_WORDS = 'silence';

// Keeps track of what has been said. next(night, f) returns the lesson to say
// now, or null; the caller says it at once.
export class Teacher {
  constructor(lessons = LESSONS) { this.lessons = lessons; this.reset(); }

  // a new run: teach everything again
  reset() { this.said = new Map(); this.cut = false; }   // id -> the f.t it was last said at

  // a night begins, or begins again
  beginNight() {
    this.cut = false;
    for (const l of this.lessons) if (!l.once) this.said.delete(l.id);
  }

  next(night, f) {
    if (this.cut) return null;
    for (const l of this.lessons) {
      if (!l.nights.includes(night) || !l.when(f)) continue;
      if (this.said.has(l.id) && !(l.again && f.t - this.said.get(l.id) >= l.again)) continue;
      this.said.set(l.id, f.t);
      if (l.id === LAST_WORDS) this.cut = true;
      return l;
    }
    return null;
  }
}
