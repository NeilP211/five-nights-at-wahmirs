// core/clock.js - the night clock, 12 AM to 6 AM. No three.js, no DOM.
//
//   const clock = new NightClock({ onHour: (h) => ... });
//   clock.start(3);              // 12 AM of night 3
//   clock.held = true;           // paused, a note open, a card up
//   clock.update(dt);            // once per frame, real seconds
//
// onHour(h) fires once for each hour from 1 to 6, in order, even when one long
// step crosses several. It may call start(): the rest of the old night's hours
// are then dropped.

import { NIGHTS } from './nights2.js';

export const LAST_HOUR = 6;

export class NightClock {
  constructor({ night = 1, timeScale = 1, onHour = null } = {}) {
    this.timeScale = timeScale;   // dev and smoke runs speed the night up
    this.onHour = onHour;
    this.start(night);
  }

  // back to 12 AM of night n (a new night, a retry or a replay)
  start(n) {
    this.night = n;
    this.hourSecs = NIGHTS[n].hourSecs;
    this.elapsed = 0;             // night seconds since 12 AM
    this.held = false;
    this._fired = 0;              // the last hour announced
  }

  update(dt) {
    if (this.held || !(dt > 0)) return;
    this.elapsed = Math.min(this.elapsed + dt * this.timeScale, this.hourSecs * LAST_HOUR);
    while (this._fired < Math.floor(this.hour)) {
      this._fired++;
      if (this.onHour) this.onHour(this._fired);
    }
  }

  // jump ahead to an hour (tools and scripted runs); the hours between are announced
  skipTo(hour) {
    const { held, timeScale } = this;
    this.held = false; this.timeScale = 1;
    this.update(hour * this.hourSecs - this.elapsed);
    this.held = held; this.timeScale = timeScale;
  }

  // 0 at 12 AM to 6 at 6 AM, with the fraction (the grandfather clock's hands)
  get hour() { return this.elapsed / this.hourSecs; }

  get label() { return hourLabel(this.hour); }

  get done() { return this.hour >= LAST_HOUR; }
}

// the same with its minutes: 0.9 is 12:54 AM
export function timeLabel(hour) {
  const m = Math.floor(hour * 60 + 1e-6);
  return `${Math.floor(m / 60) || 12}:${String(m % 60).padStart(2, '0')} AM`;
}

export function hourLabel(hour) {
  return (Math.floor(hour) || 12) + ' AM';
}
