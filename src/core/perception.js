// core/perception.js - what a creature can know about the player: the noises it
// hears, what it sees and for how long, the flashlight's beam, and the small
// state machine a hunter runs on. No three.js, no DOM.
//
// Everything a creature learns goes through here, so nothing in it may hand over
// a position that was not seen or heard. Points are { x, z }. los(ax, az, bx, bz, low)
// says whether nothing stands between two points, low when the second is crouched. A creature faces
// (sin facing, cos facing).

// how far each noise carries in the open, in meters; half as far through a wall
export const NOISE = { crouch: 1.5, walk: 5, sprint: 12, door: 8, gunshot: 30, phone: 2 };

const CLOSE = 5;            // a noise this near, with nothing between, is as good as a sighting
const FEEL = 2;             // it notices anyone this near in the open, even behind it
const NEAR = 6;             // from here in it makes the player out faster, up to 3 times at arm's length
const LIT = 2;              // and this many times faster when they hold a lit flashlight
const CROUCHED = 0.6;       // and slower when they crouch with it off
const LOST = 3;             // seconds out of sight before seeing the player again is a new sighting
const STALE = 30;           // seconds it follows one lead without a new one
const SAME_SPOT = 1.5;      // a lead this near the spot it is already searching is no news

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Does a listener at (x, z) hear this noise { x, z, radius }? blocked: is there
// a wall between them, as a flag or as a los function.
export function hears(noise, x, z, blocked = false) {
  const wall = typeof blocked === 'function' ? !blocked(noise.x, noise.z, x, z) : blocked;
  return Math.hypot(noise.x - x, noise.z - z) <= noise.radius * (wall ? 0.5 : 1);
}

// Is the point inside the cone of an eye { x, z, facing }? coneDeg is the full angle.
export function inCone(eye, point, range, coneDeg) {
  const dx = point.x - eye.x, dz = point.z - eye.z, d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d < 1e-6) return true;
  return (dx * Math.sin(eye.facing) + dz * Math.cos(eye.facing)) / d >= Math.cos(coneDeg * Math.PI / 360);
}

// Can the eye see the player { x, z, hidden, crouched } this instant?
export function inSight(eye, player, { range, coneDeg }, los) {
  if (player.hidden) return false;
  if (distance(eye, player) > FEEL && !inCone(eye, player, range, coneDeg)) return false;
  return los(eye.x, eye.z, player.x, player.z, !!player.crouched);
}

// Is the point in the flashlight's beam? A light is { x, z, dx, dz, range, cos }:
// where it is held, which way it points, how far it reaches, and the cosine of
// half its angle. low: whoever holds it is crouched.
export function inBeam(light, point, los, low = false) {
  const dx = point.x - light.x, dz = point.z - light.z, d = Math.hypot(dx, dz);
  if (d > light.range || dx * light.dx + dz * light.dz < light.cos * d) return false;
  return los(light.x, light.z, point.x, point.z, low);
}

// Where the light leads a creature: to whoever holds it when it stands in the
// beam, to light.spot (the lit patch of wall) when it can see that, else null.
// low: the holder is crouched, and furniture that hides them hides the lamp too.
export function lightLead(light, eye, { range, coneDeg }, los, low = false) {
  if (!light) return null;
  if (inBeam(light, eye, los, low)) return { x: light.x, z: light.z };
  const spot = light.spot;
  return spot && inCone(eye, spot, range, coneDeg) && los(eye.x, eye.z, spot.x, spot.z) ? spot : null;
}

// The hunting creature's mind: patrol, investigate (go to a noise or a light),
// hunt (go where the player was last seen), search (look around there), then give
// up and go back to patrol. Each frame call sense(), walk toward goal, and call
// arrive() once there. It never moves anything itself.
export class Hunter {
  constructor(opts = {}) {
    Object.assign(this, { range: 16, coneDeg: 110, confirmSecs: 0.6, searchPatience: 6 }, opts);
    this.reset();
  }

  // forget everything
  reset() {
    this.mode = 'patrol';
    this.goal = { x: 0, z: 0 };
    this.sees = false;          // it knows where the player is right now
    this.meter = 0;             // 0 to 1: how sure it is of what it sees
    this.searchT = 0;
    this._leadT = 0;            // since the last lead
    this._unseenT = Infinity;   // since it last saw the player
  }

  // One frame. eye is { x, z, facing }, player { x, z, hidden, lit, crouched }. Returns
  // 'spotted' on a new sighting of the player, 'gaveUp' when it loses interest,
  // else null.
  sense(dt, eye, { player, noises = [], light = null, los }) {
    this._unseenT += dt; this._leadT += dt;
    this.sees = false;
    if (inSight(eye, player, this, los)) {
      const near = 1 + 2 * Math.max(0, 1 - distance(eye, player) / NEAR);
      this.meter = Math.min(1, this.meter + dt / this.confirmSecs * near * (player.lit ? LIT : player.crouched ? CROUCHED : 1));
      if (this.meter >= 1 || this.mode === 'hunt') return this.sighted(player.x, player.z);
    } else this.meter = Math.max(0, this.meter - dt / this.confirmSecs);

    for (const n of noises) {
      const clear = los(n.x, n.z, eye.x, eye.z);
      if (!hears(n, eye.x, eye.z, !clear)) continue;
      if (clear && distance(n, eye) <= CLOSE) this._follow('hunt', n);
      else this._investigate(n);
    }
    const lead = lightLead(light, eye, this, los, !!player.crouched);
    if (lead) this._investigate(lead);

    if (this.mode === 'search') {
      this.searchT -= dt;
      if (this.searchT <= 0) { this.reset(); return 'gaveUp'; }
    } else if (this.mode !== 'patrol' && this._leadT > STALE) this.arrive();
    return null;
  }

  // the player is in plain view at (x, z)
  sighted(x, z) {
    const fresh = this._unseenT > LOST;
    this._unseenT = 0; this.meter = 1; this.sees = true;
    this._follow('hunt', { x, z });
    return fresh ? 'spotted' : null;
  }

  // it reached the goal and nobody is in view: look around from here
  arrive() {
    this.mode = 'search'; this.searchT = this.searchPatience;
  }

  _investigate(lead) {
    if (this.mode === 'hunt' || (this.mode === 'search' && distance(lead, this.goal) < SAME_SPOT)) return;
    this._follow('investigate', lead);
  }

  _follow(mode, { x, z }) {
    this.mode = mode; this._leadT = 0;
    this.goal.x = x; this.goal.z = z;
  }
}
