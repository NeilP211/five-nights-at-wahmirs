// dev.js - the developer overlay, only built with ?dev=1 in the URL.
// Self-contained so it can be removed later: delete this file and the DEV_MODE
// lines in main.js.
//
// A live state panel plus test shortcuts. Both start off: the backtick key ( ` )
// turns them on and off together, and the shortcuts only act while the game is
// being played (not paused, not behind a note or a card).

import * as THREE from 'three';

export class DevMode {
  constructor(refs) {
    Object.assign(this, refs); // scene, camera, state, player, world, enemies, weapons, audio, hud
    this.enabled = false;        // backtick turns the panel and the test keys on
    this.canAct = null;          // main.js: () => true while the game is being played
    this.lightsOn = false;
    this._ri = -1;
    this._v = new THREE.Vector3();

    const p = document.createElement('div');
    p.id = 'devPanel';
    p.style.cssText = [
      'position:fixed', 'top:10px', 'right:10px', 'z-index:45',
      'font:11px/1.45 "Courier New",monospace', 'color:#9fd8a0',
      'background:rgba(4,8,6,0.78)', 'border:1px solid #244', 'padding:10px 12px',
      'width:300px', 'white-space:pre-wrap', 'pointer-events:none',
      'text-shadow:0 0 4px #000', 'border-radius:3px', 'display:none',
    ].join(';');
    document.body.appendChild(p);
    this.panel = p;

    window.addEventListener('keydown', (e) => this._onKey(e));
  }

  _onKey(e) {
    if (e.code === 'Backquote') { this.enabled = !this.enabled; this.panel.style.display = this.enabled ? 'block' : 'none'; return; }
    if (!this.enabled || (this.canAct && !this.canAct())) return;
    switch (e.code) {
      case 'KeyG': this.god(); break;
      case 'KeyH': this.heal(); break;
      case 'KeyB': this.state.spareBatteries += 3; this.state.battery = 100; this._msg('+3 batteries, light recharged'); break;
      case 'KeyK': this.giveAll(); break;
      case 'KeyM': this.spawn('shambler'); break;
      case 'KeyJ': this.spawn('screamer'); break;
      case 'KeyN': this.spawn('stalker'); break;
      case 'KeyV': this.spawn('cumshas'); break;
      case 'KeyO': this.spawn('jeyan'); break;
      case 'KeyP': this.spawnPeal(); break;
      case 'KeyY': this.sabotage(); break;
      case 'KeyX': this.clear(); break;
      case 'KeyT': this.teleport(); break;
      case 'KeyL': this.toggleLights(); break;
      default: break;
    }
  }

  _msg(t) { this.hud && this.hud.message('DEV: ' + t, 3); }

  god() { this.player.godMode = !this.player.godMode; this._msg('god mode ' + (this.player.godMode ? 'ON' : 'off')); }
  heal() { this.state.health = this.state.maxHealth; this.state.battery = 100; this.state.stamina = 100; this._msg('healed + recharged'); }

  giveAll() {
    const s = this.state;
    s.weapons.melee = true; s.weapons.shotgun = true;
    s.reserve.pistol = 60; s.ammo.pistol = s.magSize.pistol;
    s.reserve.shotgun = 30; s.ammo.shotgun = s.magSize.shotgun;
    s.items.studyKey = true; s.items.cellarKey = true;
    s.pills += 5; s.spareBatteries += 5; s.battery = 100;
    this.weapons.select(s.currentWeapon);
    this._msg('gave all weapons / ammo / keys / supplies');
  }

  _ahead(dist) {
    this.camera.getWorldDirection(this._v); this._v.y = 0; this._v.normalize();
    return { x: this.camera.position.x + this._v.x * dist, z: this.camera.position.z + this._v.z * dist };
  }

  spawn(type) {
    const p = this._ahead(5);
    const e = this.enemies.spawnType(type, p.x, p.z);
    if (!e) return;
    if (type === 'screamer' && e.trigger) e.trigger({});
    if ((type === 'entity' || type === 'cumshas') && e.activate) e.activate();
    this._msg('spawned ' + type + ' ahead');
  }

  // Peal spawns far so you can watch it advance on the phone radar
  spawnPeal() {
    const p = this._ahead(16);
    this.enemies.spawnType('peal', p.x, p.z);
    this._msg('Peal is on the line. Raise the phone (Tab), ward with the left mouse');
  }

  // Sickle: corrupt the phone now so you can test the glitch + reboot (R)
  sabotage() {
    const s = this.enemies.spawnType('sickle', this.camera.position.x + 2, this.camera.position.z - 2);
    if (s && s.interfereNow) s.interfereNow();
    this.state.phoneSabotage = 0.85;
    this._msg('Sickle in the signal. Raise phone, press R to reboot');
  }

  clear() { for (const e of this.enemies.enemies) e.removeMe = true; this._msg('cleared all enemies'); }

  teleport() {
    const rooms = ['foyer', 'hall', 'dining', 'kitchen', 'master', 'parlor', 'bath', 'study', 'backhall', 'nursery', 'stair'];
    this._ri = (this._ri + 1) % rooms.length;
    const name = rooms[this._ri];
    const c = this.world.roomCenter(name);
    this.camera.position.set(c.x, 1.7, c.z);
    this.player.vel.set(0, 0, 0);
    this._msg('teleported to ' + name);
  }

  toggleLights() {
    this.lightsOn = !this.lightsOn;
    this.scene.traverse(o => {
      if (o.isAmbientLight) o.intensity = this.lightsOn ? 1.4 : 0.16;
      if (o.isHemisphereLight) o.intensity = this.lightsOn ? 0.8 : 0.08;
    });
    this._msg('full lights ' + (this.lightsOn ? 'ON (testing)' : 'off'));
  }

  update() {
    if (!this.enabled) return;
    const s = this.state, w = this.world, cam = this.camera;
    const room = w.roomAt(cam.position.x, cam.position.z) || '-';
    const wpn = s.currentWeapon;
    const ammo = wpn === 'melee' ? 'axe' : `${s.ammo[wpn] || 0}/${s.reserve[wpn] || 0}`;
    const flags = Object.keys(s.flags || {}).join(',') || '-';
    const dflags = this.enemies.flags ? Object.keys(this.enemies.flags).join(',') || '-' : '-';
    const es = this.enemies.enemies.map(e => `${e.type}:${e.dying ? 'dead' : (e.mode || (e.aggro ? 'aggro' : e.hunting ? 'hunt' : 'idle'))}`).slice(0, 8).join('  ') || '-';
    const near = this.player.nearInteract ? (this.player.nearInteract.type + (this.player.nearInteract.item ? ':' + this.player.nearInteract.item : '')) : '-';

    this.panel.textContent =
`WAHMIRS DEV  [ \` hide ]
god:${this.player.godMode ? ' ON' : ' off'}   lights:${this.lightsOn ? ' FULL' : ' atmos'}
room: ${room}   xz: ${cam.position.x.toFixed(1)}, ${cam.position.z.toFixed(1)}
hp ${Math.round(s.health)}  bat ${Math.round(s.battery)}  stam ${Math.round(s.stamina)}  fear ${s.fear.toFixed(2)}
weapon: ${wpn}  ammo ${ammo}  pills ${s.pills}  cells ${s.spareBatteries}
keys: ${s.items.studyKey ? 'study ' : ''}${s.items.cellarKey ? 'cellar' : ''}${(!s.items.studyKey && !s.items.cellarKey) ? '-' : ''}
story flags: ${flags}
director: ${dflags}   entityNear: ${s.entityNear.toFixed(2)}
enemies(${this.enemies.enemies.length}): ${es}
looking at: ${near}
------------- TEST KEYS -------------
G god   H heal   B +battery   K give all
M shambler J screamer N stalker  V cumshas O jeyan
P peal  Y sabotage(Sickle)  X clear  T teleport  L lights
------------- CONTROLS --------------
WASD move  mouse look  F light  E use/read/hide
TAB/RMB phone  LMB fire (or ward w/ phone up)
R reload  1/2/3 weapon  Q pills  Shift run  C crouch
objective: ${s.objective || '-'}`;
  }
}
