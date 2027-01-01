// core/lessons.js - what Cumbert teaches and when. One thing at a time, and
// only once the player needs it. No three.js, no DOM.
//
// A lesson: { id, nights, when(f), text, again, once, danger, clear }. It is said the first
// time when(f) holds on one of its nights, in table order. `again`: said once
// more every that many seconds for as long as it still holds, for the few things
// a night cannot go on without. `once`: said once in a run, not after a retry.
// `danger`: said at once, over anything else. `clear`: Sickle never garbles it.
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
//   power        percent left in the phone
//   sabotage     0 to 1, Sickle in the phone
//   staticFor    seconds it has been in there without a break
//   errandDone   tonight's errand is finished
//   key          the key tonight is about is in the player's hand
//   hidden       the player is in a hiding spot
//   hiddenFor    seconds the player has been in there

const ON_MAP = 17;           // meters the phone's map shows (RADAR_RANGE in phone.js)
const PEAL_CLOSE = 7;        // about to come into the ward's reach
const JEYAN_CLOSE = 13;

// the small hours of a night whose errand is done, with nothing at the player's heels
const quietAt = (hour) => (f) => f.errandDone && !f.hunted && f.hour >= hour && f.hour < hour + 0.8;

export const LESSONS = [
  // ---- before anything else: the way out is open
  {
    id: 'five', nights: [5],
    when: (f) => f.hour >= 5,
    text: 'Five. The gate will give. Open it and go down. I am holding the hall. Do not look back at me.',
  },

  // ---- Night 1: the phone, Peal, the pointer, doors, the light, hiding
  {
    id: 'hunted', nights: [1], danger: true,
    when: (f) => f.hunted && !f.hidden,
    text: 'Something has seen you. Do not stand and look at it. Run with Shift, shut a door between you, and get out of its sight.',
  },
  {
    id: 'phone', nights: [1], again: 16,
    when: (f) => f.t > 2 && !f.phoneRaised,
    text: 'Raise your phone: Tab, or the right mouse. You walk slowly while it is up.',
  },
  {
    id: 'map', nights: [1], once: true,
    when: (f) => f.phoneRaised,
    text: 'Good. That map shows what moves near you. You are the mark in the middle. Keep an eye on it, and listen for a bell.',
  },
  {
    id: 'peal', nights: [1], once: true,
    when: (f) => f.phoneRaised && f.peal < ON_MAP,
    text: 'The pale ringed dot on your map is Peal. It walks through walls. Your eyes find it only when it is almost on you, so listen for its bell.',
  },
  {
    id: 'ward', nights: [1], again: 12,
    when: (f) => f.phoneRaised && !f.wards && f.peal < PEAL_CLOSE,
    text: 'The bell is close. Phone up, wait one breath, then the left mouse. That is a ward. It throws Peal back.',
  },
  {
    id: 'comeOut', nights: [1], again: 60,
    when: (f) => f.phoneRaised && !f.wards && f.hiddenFor > 20,
    text: 'Peal will not come to you in there. Step out with E, let the bell come close, and ward it. Then you can hide.',
  },
  {
    id: 'pointer', nights: [1],
    when: (f) => f.wards > 0 && !f.errandDone,
    text: 'It will be back. Ward it again when the bell quickens. Now find my note: Tab puts the phone away, and the arrow at the edge of your screen points to it.',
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
    id: 'power', nights: [1], once: true,
    when: (f) => f.phoneRaised && f.power < 60,
    text: 'The phone runs down while it is up. Look, then put it away with Tab. It charges in your pocket.',
  },
  {
    id: 'hide', nights: [1],
    when: (f) => f.errandDone,
    text: 'That is all I needed. Now last until six. Most rooms have a wardrobe you can get into with E. Do it before anything sees you.',
  },

  // ---- the small hours of the first three nights: not advice, only company
  {
    id: 'bedtime', nights: [1], when: quietAt(3),
    text: 'Three. This was the hour the five of us went to bed. I still count the doors closing.',
  },
  {
    id: 'doorway', nights: [1], when: quietAt(4.6),
    text: 'Jeyan used to stand in a doorway all night so the little ones could sleep. You will meet it. Remember that it was kind.',
  },
  {
    id: 'channel', nights: [2], when: quietAt(3),
    text: 'Sickle ran every wire in this house. It carried my voice from room to room, clean as water. Now it only interrupts.',
  },
  {
    id: 'table', nights: [2], when: quietAt(4.6),
    text: 'I was at the table when the sweets went round. I said no. I did not tell the others to. That is the part I keep.',
  },
  {
    id: 'looking', nights: [3], when: quietAt(3),
    text: 'I do not think they hunt because they are hungry. I think they are looking for each other, and they find you.',
  },
  {
    id: 'company', nights: [3], when: quietAt(4.6),
    text: 'It has been a long time since anyone was on this line with me. You need not say anything. It is nearly light.',
  },

  // ---- the later nights: each new creature, when it is there
  {
    id: 'sickle', nights: [2, 3, 4, 5], once: true, clear: true,
    when: (f) => f.sabotage > 0.5,
    text: 'That static is Sickle. The map lies while it is in there. Phone up, then R. It takes three seconds.',
  },
  {
    id: 'static', nights: [2, 3, 4, 5], again: 60, clear: true,
    when: (f) => f.staticFor > 25,
    text: 'Sickle is still in your phone. Raise it and press R when you have three quiet seconds.',
  },
  {
    id: 'tallOne', nights: [2], once: true,
    when: (f) => f.t > 2,
    text: 'There is a tall one in here tonight. It only comes while you look away. If you hear whispering, turn and face it, and it is gone.',
  },
  {
    id: 'tall', nights: [2], once: true, danger: true,
    when: (f) => f.tall < Infinity && !f.hidden,
    text: 'It is behind you. Turn round and look at it.',
  },
  {
    id: 'taken', nights: [3], once: true,
    when: (f) => f.t > 2,
    text: 'Not the wardrobe beside the clock in the parlor. Something got in there before you. If E does not offer to hide you, keep away from it.',
  },
  {
    id: 'kitchen', nights: [2],
    when: (f) => f.key,
    text: 'You have it. I felt the kitchen wake when you picked it up. Keep away from there. The bed and the wardrobe in the master bedroom will both hide you.',
  },
  {
    id: 'cover', nights: [2], once: true,
    when: (f) => f.key && !f.hunted,
    text: 'No time to hide? Put your light out and crouch, with C, behind an armchair or the piano. They will not see you over it. A table is too low.',
  },
  {
    id: 'jeyan', nights: [3, 4, 5], once: true, danger: true,
    when: (f) => f.jeyan < JEYAN_CLOSE && !f.hidden,
    text: 'That is Jeyan. When it roars and stomps it has chosen its line: step to the side, not back. It sees all round it. You cannot creep past.',
  },
  {
    id: 'changed', nights: [3],
    when: (f) => f.errandDone,
    text: 'The house knows what you took. It is moving things. Do not trust the way you came. Hide, but never long in one place.',
  },
  {
    id: 'cumshas', nights: [4],
    when: (f) => f.hour >= 1,
    text: 'One in the morning. Cumshas is awake. It follows light and sound. When your heart starts to pound, put the light out and hide.',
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
    id: 'listening', nights: [5],
    when: (f) => f.hour >= 1.3 && f.hour < 2,
    text: 'I can hear all four of them from here. I know each one by its step. I always did.',
  },
  {
    id: 'sixth', nights: [5],
    when: (f) => f.hour >= 2.6 && f.hour < 3.4,
    text: 'There were five chairs at our table. Tonight I set out a sixth. It is foolish. I wanted you to know.',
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

  // dangerOnly: he is speaking already, and only danger may cut in.
  next(night, f, dangerOnly = false) {
    if (this.cut) return null;
    for (const l of this.lessons) {
      if ((dangerOnly && !l.danger) || !l.nights.includes(night) || !l.when(f)) continue;
      if (this.said.has(l.id) && !(l.again && f.t - this.said.get(l.id) >= l.again)) continue;
      this.said.set(l.id, f.t);
      if (l.id === LAST_WORDS) this.cut = true;
      return l;
    }
    return null;
  }
}
