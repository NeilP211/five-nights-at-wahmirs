// state.js - central game state, health, inventory, weapons, progression flags.
// Kept as a single shared instance so every system reads/writes the same truth.

export class GameState {
  constructor() {
    this.reset();
  }

  reset() {
    // life
    this.maxHealth = 100;
    this.health = 100;
    this.dead = false;
    this.won = false;
    this.started = false;
    this.paused = false;
    this.caught = false;        // a catch scene is playing: no input, the death card follows
    this.mode = 'title';        // the input mode (core/input.js), set by flow.js every tick
    this.night = 1;

    // flashlight battery, expressed 0..100
    this.maxBattery = 100;
    this.battery = 100;
    this.spareBatteries = 1;
    this.flashlightOn = true;

    // phone (second core pillar): its own battery, raised state, ward resource
    this.maxPhoneBattery = 100;
    this.phoneBattery = 100;
    this.phoneUp = false;       // set by phone each frame; player reads it to slow down
    this.phoneDark = false;     // set by phone each frame: no power or a reboot, so it shows no messages
    this.wardCharge = 100;      // resource for warding Peal (0..100)
    this.phoneSabotage = 0;     // 0..1 Sickle corruption (phase 4)

    // stamina 0..100, noise 0..1, fear 0..1 (derived each frame)
    this.maxStamina = 100;
    this.stamina = 100;
    this.noise = 0;
    this.fear = 0;
    this.crouching = false;
    this.sprinting = false;

    // proximity of the unkillable entity, 0..1, drives heartbeat / chromatic aberration
    this.entityNear = 0;
    // generic "threat near" used for ambient chromatic aberration creep
    this.threatNear = 0;
    // recent damage flash 0..1 (mirrored from player each frame for HUD/postfx)
    this.damageFlash = 0;
    // true while a note overlay is open (enemies must not deal damage then)
    this.reading = false;

    // weapons available + current. You start UNARMED and must find a pistol.
    this.weapons = { pistol: false, melee: false, shotgun: false };
    this.currentWeapon = 'none';
    this.magSize = { pistol: 9, shotgun: 6 };
    this.ammo = { pistol: 0, shotgun: 0 };       // in current magazine
    this.reserve = { pistol: 0, shotgun: 0 };     // spare rounds

    // consumables + key items
    this.pills = 1;
    this.items = { studyKey: false, cellarKey: false };

    // progression event flags (string -> true)
    this.flags = Object.create(null);
    this.notesRead = new Set();
    this.notesFound = 0;
    this.killCount = 0;
    // what a night-start snapshot remembers of the house (core/nights2.js)
    this.doorsUnlocked = new Set();   // door ids
    this.pickupsTaken = new Set();    // pickup ids (worldstate.js)

    // the objective line the HUD is showing (night.js sets it)
    this.objective = '';
  }

  setFlag(name) { this.flags[name] = true; }
  hasFlag(name) { return !!this.flags[name]; }

  damage(amount) {
    if (this.dead || this.won) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) this.dead = true;
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  healthFrac() { return this.health / this.maxHealth; }

  // weapon helpers
  hasWeapon(w) { return !!this.weapons[w]; }

  giveWeapon(w) {
    this.weapons[w] = true;
  }

  canFire() {
    const w = this.currentWeapon;
    if (w === 'melee') return true;
    return (this.ammo[w] || 0) > 0;
  }
}

export const state = new GameState();
export default state;
