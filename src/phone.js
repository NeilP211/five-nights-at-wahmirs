// phone.js - the WAHMIR-LINK phone. Second core pillar alongside the flashlight.
// A diegetic device the player raises (TAB / right mouse): while up, the view is
// dominated by the screen and the player moves slowly (the whole point - you are
// vulnerable to room threats while you read it). It shows a radar/tracker of
// nearby threats (the only way to see Peal), a battery, a ward action against
// Peal, and Cumbert's messages. Sickle corrupts it (phase 4).

import * as THREE from 'three';
import { mount } from './viewmodels.js';
import { WARD_RANGE } from './enemies/peal.js';

const RADAR_RANGE = 17;   // meters shown on the tracker
const W = 256, H = 420;   // the screen's own units; the canvas has twice as many pixels
const RES = 2;
const GLOW = 1.5;         // how far the display outshines white paint
const STRIP_ROWS = 9;     // rows of text kept free for messages
const ROW_H = 12;
const IN_REACH = 1 - WARD_RANGE / 9;   // pealAlert (1 at the player, 0 at 9 m) at the ward's edge
const BATTERY_DRAIN = 1;      // percent per second raised
const BATTERY_REFILL = 0.5;   // percent per second lowered
const WARD_ARM = 1;       // seconds the phone must be up before the ward works

export class Phone {
  constructor(camera, deps = {}) {
    this.camera = camera;
    this.state = deps.state;
    this.audio = deps.audio;
    this.enemies = deps.enemies;
    this.world = deps.world;

    this.up = false;
    this.upT = 0;               // seconds since it was raised
    this.t = 0;                 // 0 down, 1 up
    this._redraw = 0;
    this._flicker = 1;
    this.messages = [];         // the last three from Cumbert, newest first: { text, corrupt }
    this.header = {};           // { clock, objective, room }, see setHeader
    this._static = 0;           // the static bed's level right now
    this.pealAlert = 0;         // 0..1 how close Peal is (phase 3 sets this)
    this.rebooting = false;     // clearing Sickle's sabotage (phase 4)
    this.rebootT = 0;
    this._fakeBlips = [];       // jittered fake radar contacts while sabotaged

    // canvas screen
    this.cv = document.createElement('canvas');
    this.cv.width = W * RES; this.cv.height = H * RES;
    this.ctx = this.cv.getContext('2d');
    this.ctx.scale(RES, RES);
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.tex.anisotropy = 4;

    // diegetic device, parented to the camera
    this.group = new THREE.Group();
    const body = mount('phone', { screen: new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color().setScalar(GLOW) }) });
    body.root.position.set(0, 0, 0);
    body.root.rotation.set(0, 0, 0);
    // the display's own middle is its origin
    const screen = this.screen = body.meshes.screen;
    screen.geometry.translate(0, -0.02, -0.021);
    screen.position.set(0, 0.02, 0.021);
    this.group.add(body.root);
    // a soft sickly-green glow from the screen onto the player's hands/face
    this.glow = new THREE.PointLight(0x6fae5a, 0.0, 1.2, 2);
    this.glow.position.set(0, 0, 0.1);
    this.group.add(this.glow);
    camera.add(this.group);

    this._down = { pos: new THREE.Vector3(0.34, -0.66, -0.52), rot: new THREE.Euler(0.8, -0.45, 0.35) };
    this._up = { pos: new THREE.Vector3(0, -0.018, -0.29), rot: new THREE.Euler(-0.06, 0.015, 0) };
    this.group.position.copy(this._down.pos);
    this.group.rotation.copy(this._down.rot);
    this.group.visible = false;

    this._tmp = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
  }

  toggle() { this.up ? this.lower() : this.raise(); }

  raise() {
    if (this.up) return;
    if (this.state.dead) return;
    this.up = true; this.upT = 0;
    this.group.visible = true;
    this.audio && this.audio.phoneRaise && this.audio.phoneRaise();
    if (!this.audio || !this.audio.phoneRaise) this.audio && this.audio.click();
  }

  lower() {
    if (!this.up) return;
    this.up = false;
    this.audio && this.audio.phoneLower && this.audio.phoneLower();
    if (!this.audio || !this.audio.phoneLower) this.audio && this.audio.click();
  }

  // a Cumbert message; corrupt=true means Sickle spoofed it (Cumbert rings the
  // chime, so nothing sounds here). A line said again moves to the top.
  setMessage(text, corrupt = false) {
    this.messages = [{ text, corrupt }, ...this.messages.filter((m) => m.text !== text)];
    this.messages.length = Math.min(3, this.messages.length);
  }

  // what the top of the screen shows; any field may be left out
  setHeader({ clock = '', objective = '', room = '' } = {}) { this.header = { clock, objective, room }; }

  // start a reboot to clear Sickle's sabotage. The phone is dead for ~3 tense
  // seconds while it runs (no radar, no ward) - a real cost when threats close in.
  startReboot() {
    if (!this.up || this.rebooting || this.state.phoneBattery <= 0) return;
    if ((this.state.phoneSabotage || 0) < 0.05) return;
    this.rebooting = true; this.rebootT = 3.0;
    this.audio && this.audio.phoneReboot && this.audio.phoneReboot();
  }

  // Ward off Peal. It arms once the phone has been up for a moment, so the slow
  // walk is always paid, and the charge is spent whether or not anything is in
  // reach (onWard says if it was). Returns true if the ward went off.
  ward() {
    if (!this.up || this.rebooting) return false;
    if (this.state.phoneBattery <= 0 || this.upT < WARD_ARM || this.state.wardCharge < 25) { this.audio && this.audio.dryFire && this.audio.dryFire(); return false; }
    this.state.wardCharge = Math.max(0, this.state.wardCharge - 35);
    if (this.onWard && this.onWard()) {
      this._wardFlash = 0.4;
      this.audio && this.audio.wardPulse && this.audio.wardPulse();
    } else this.audio && this.audio.dryFire && this.audio.dryFire();
    return true;
  }

  update(dt) {
    const st = this.state;
    // animate raise/lower
    const target = this.up ? 1 : 0;
    this.t += (target - this.t) * Math.min(1, dt * 12);
    if (this.t < 0.01 && !this.up) { this.group.visible = false; }
    else this.group.visible = true;

    // lerp transform between down and up poses
    this.group.position.lerpVectors(this._down.pos, this._up.pos, this.t);
    this.group.rotation.set(
      this._down.rot.x + (this._up.rot.x - this._down.rot.x) * this.t,
      this._down.rot.y + (this._up.rot.y - this._down.rot.y) * this.t,
      this._down.rot.z + (this._up.rot.z - this._down.rot.z) * this.t,
    );

    st.phoneUp = this.up && this.t > 0.5;

    // the phone keeps time only while the game runs: no charging behind a
    // pause, a note or an end screen
    const live = st.started && !st.paused && !st.reading && !st.dead && !st.won;
    if (live) {
      if (this.up) this.upT += dt;
      // the battery drains while up and refills at half that rate while down
      const power = st.phoneBattery + dt * (this.up ? -BATTERY_DRAIN : BATTERY_REFILL);
      st.phoneBattery = Math.max(0, Math.min(st.maxPhoneBattery, power));
      if (st.wardCharge < 100) st.wardCharge = Math.min(100, st.wardCharge + dt * 7);
    }
    if (this._wardFlash > 0) this._wardFlash -= dt;

    // reboot countdown clears Sickle's sabotage; without power it stops, and has cleared nothing
    if (this.rebooting && live && st.phoneBattery <= 0) {
      this.rebooting = false;
      this.onRebootCut && this.onRebootCut();
    } else if (this.rebooting && live) {
      this.rebootT -= dt;
      if (this.rebootT <= 0) { this.rebooting = false; st.phoneSabotage = 0; this._fakeBlips.length = 0; this.audio && this.audio.phoneRebootDone && this.audio.phoneRebootDone(); }
    }

    st.phoneDark = st.phoneBattery <= 0 || this.rebooting;

    // static hisses out of a corrupted phone, muffled while it is put away
    const hiss = this.rebooting ? 0 : (st.phoneSabotage || 0) * (this.up ? 1 : 0.3);
    if (hiss !== this._static) { this._static = hiss; this.audio && this.audio.setStatic(hiss); }

    // glow follows phone state
    this.glow.intensity = (this.up ? 0.8 : 0) * this.t * (st.phoneBattery > 0 ? 1 : 0.15);

    // redraw the screen ~20fps while visible
    if (this.group.visible) {
      this._redraw -= dt;
      if (this._redraw <= 0) { this._redraw = 0.05; this._draw(); this.tex.needsUpdate = true; }
    }
  }

  // ---------------------------------------------------------------- screen draw
  _draw() {
    const ctx = this.ctx, st = this.state;
    const dead = st.phoneBattery <= 0;
    // base
    ctx.fillStyle = '#04060a';
    ctx.fillRect(0, 0, W, H);

    if (dead) {
      ctx.fillStyle = '#0a0d0a';
      ctx.fillRect(0, 0, W, H);
      this._scanlines();
      ctx.fillStyle = '#3a4a32'; ctx.font = '13px monospace'; ctx.textAlign = 'center';
      ctx.fillText('-- NO POWER --', W / 2, H / 2);
      ctx.textAlign = 'left';
      return;
    }

    if (this.rebooting) { this._drawReboot(); return; }
    const sab = st.phoneSabotage || 0;

    // flicker
    this._flicker = 0.82 + Math.random() * 0.18;
    const green = `rgba(126,163,63,${(0.9 * this._flicker).toFixed(2)})`;
    const dim = 'rgba(90,120,55,0.55)';

    const headerH = this._drawHeader(green, dim);
    const stripH = this._drawMessages(headerH);

    // the radar fills what is left above the ward bar
    const wy = 378;
    const top = headerH + stripH + 7, bottom = wy - 15;
    const R = Math.min(112, (bottom - top) / 2);
    const cx = W / 2, cy = (top + bottom) / 2;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(10,20,10,0.85)'; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    // grid rings
    ctx.strokeStyle = 'rgba(90,140,60,0.18)'; ctx.lineWidth = 1;
    for (let r = R / 3; r <= R; r += R / 3) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
    // how far a ward reaches
    ctx.strokeStyle = 'rgba(207,232,255,0.35)'; ctx.setLineDash([3, 5]);
    ctx.beginPath(); ctx.arc(cx, cy, R * WARD_RANGE / RADAR_RANGE, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    // sweep line
    const sweep = (performance.now() * 0.0012) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(126,163,63,0.5)'; ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(sweep) * R, cy - Math.cos(sweep) * R); ctx.stroke();

    // blips
    this._drawBlips(cx, cy, R, sab);
    ctx.restore();

    // radar ring
    ctx.strokeStyle = green; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

    // player marker (always center, pointing up)
    ctx.fillStyle = '#cdd6b8';
    ctx.beginPath(); ctx.moveTo(cx, cy - 7); ctx.lineTo(cx - 5, cy + 5); ctx.lineTo(cx + 5, cy + 5); ctx.closePath(); ctx.fill();

    // ward bar
    const close = this.pealAlert > IN_REACH, armed = this.upT >= WARD_ARM;
    const pulse = 0.75 + Math.sin(performance.now() * 0.02) * 0.25;
    ctx.fillStyle = close ? `rgba(255,150,110,${pulse.toFixed(2)})` : green;
    ctx.font = close ? 'bold 11px monospace' : '10px monospace';
    ctx.fillText((close ? '! SIGNAL CLOSE !  ' : 'WARD  ') + (armed ? '[ LMB ]' : 'ARMING'), 8, wy);
    ctx.strokeStyle = dim; ctx.strokeRect(8, wy + 6, W - 16, 12);
    const wc = st.wardCharge / 100;
    ctx.fillStyle = (this._wardFlash > 0) ? '#dfe9c0' : (close ? '#d6b23a' : green);
    ctx.fillRect(9, wy + 7, (W - 18) * wc, 10);

    if (sab > 0.25) {
      this._glitch(sab);
      // the way out stays readable through the static
      ctx.fillStyle = 'rgba(4,6,10,0.85)'; ctx.fillRect(cx - 62, cy + 16, 124, 20);
      ctx.fillStyle = `rgba(255,150,110,${pulse.toFixed(2)})`;
      ctx.font = 'bold 13px monospace'; ctx.textAlign = 'center';
      ctx.fillText('[ R ] REBOOT', cx, cy + 30);
      if (Math.random() < 0.7) { ctx.font = 'bold 12px monospace'; ctx.fillText('SIGNAL CORRUPTED', cx, cy - 20); }
      ctx.textAlign = 'left';
    }

    this._scanlines();
  }

  // the bar at the top: the clock (or the maker's name), the room, signal and
  // battery, then the objective. Returns its height.
  _drawHeader(green, dim) {
    const ctx = this.ctx, { clock, objective, room } = this.header;
    ctx.font = '10px monospace';
    const goal = objective ? this._rows(objective, W - 16) : [];
    const h = 30 + (goal.length ? goal.length * ROW_H + 4 : 0);
    ctx.fillStyle = 'rgba(20,30,16,0.9)'; ctx.fillRect(0, 0, W, h);
    ctx.fillStyle = '#d3dcb4';
    goal.forEach((row, i) => ctx.fillText(row, 8, 36 + i * ROW_H));
    if (room) { ctx.fillStyle = green; ctx.textAlign = 'right'; ctx.fillText(room, W - 72, 20); ctx.textAlign = 'left'; }
    ctx.fillStyle = green; ctx.font = 'bold 12px monospace';
    ctx.fillText(clock || 'WAHMIR-LINK', 8, 20);
    // signal bars
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < 3 ? green : 'rgba(90,120,55,0.25)';
      ctx.fillRect(W - 64 + i * 8, 20 - i * 3 - 4, 5, i * 3 + 6);
    }
    // battery icon
    const bp = this.state.phoneBattery / 100;
    ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.strokeRect(W - 26, 9, 18, 11);
    ctx.fillStyle = dim; ctx.fillRect(W - 8, 12, 2, 5);
    ctx.fillStyle = bp < 0.2 ? '#b23a2a' : green; ctx.fillRect(W - 25, 10, 16 * bp, 9);
    return h;
  }

  // The message strip under the header. The newest line is always whole; the two
  // before it share the rows that are left. Returns the strip's height.
  _drawMessages(y0) {
    const ctx = this.ctx;
    ctx.font = '10px monospace';
    const rows = this.messages.map((m) => this._rows((m.corrupt ? '?????? ' : '> ') + m.text, W - 16));
    let free = Math.max(2, STRIP_ROWS - (rows[0] ? rows[0].length : 0));
    for (let i = 1; i < rows.length; i++) {
      const most = free - (rows.length - 1 - i);     // leave a row for each one after it
      if (rows[i].length > most) {
        rows[i].length = most;
        rows[i][most - 1] = rows[i][most - 1].slice(0, 36) + ' ...';
      }
      free -= rows[i].length;
    }
    const total = rows.reduce((n, r) => n + r.length, 0);
    const h = Math.max(STRIP_ROWS, total) * ROW_H + 12;
    ctx.fillStyle = 'rgba(16,24,14,0.9)'; ctx.fillRect(0, y0, W, h);
    ctx.strokeStyle = 'rgba(90,140,60,0.3)'; ctx.lineWidth = 1;
    for (const y of [y0, y0 + h]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    if (!rows.length) { ctx.fillStyle = 'rgba(90,120,55,0.6)'; ctx.fillText('> no new messages', 8, y0 + 15); }
    let y = y0 + 14;
    rows.forEach((lines, i) => {
      const a = i ? 0.55 : 1;
      ctx.fillStyle = this.messages[i].corrupt ? `rgba(214,74,52,${a})` : `rgba(226,204,124,${a})`;
      for (const line of lines) { ctx.fillText(line, 8, y); y += ROW_H; }
    });
    return h;
  }

  _drawReboot() {
    const ctx = this.ctx;
    ctx.fillStyle = '#04070a'; ctx.fillRect(0, 0, W, H);
    const prog = 1 - this.rebootT / 3;
    ctx.fillStyle = '#7ea33f'; ctx.font = '11px monospace'; ctx.textAlign = 'left';
    const lines = ['WAHMIR-LINK OS', '', 'signal compromised', 'purging intrusion ...', 'rebuilding map ...'];
    lines.forEach((l, i) => { if (prog > i / lines.length - 0.1) ctx.fillText(l, 14, 70 + i * 22); });
    ctx.fillText('> ' + Math.floor(prog * 100) + '%', 14, 70 + lines.length * 22 + 10);
    ctx.strokeStyle = 'rgba(90,140,60,0.6)'; ctx.strokeRect(14, 250, W - 28, 16);
    ctx.fillStyle = '#7ea33f'; ctx.fillRect(15, 251, (W - 30) * prog, 14);
    // occasional residual static during reboot
    for (let i = 0; i < (1 - prog) * 30; i++) { ctx.fillStyle = 'rgba(126,163,63,0.25)'; ctx.fillRect(Math.random() * W, Math.random() * H, 3 + Math.random() * 16, 1 + Math.random() * 2); }
    this._scanlines();
  }

  // datamosh / static glitch when Sickle is in the signal
  _glitch(sab) {
    const ctx = this.ctx;
    // displaced horizontal slices (copied from the canvas itself)
    const n = Math.floor(sab * 7);
    for (let i = 0; i < n; i++) {
      const y = Math.random() * H, h = 3 + Math.random() * 22;
      const dx = (Math.random() - 0.5) * 36 * sab;
      ctx.drawImage(this.cv, 0, y * RES, W * RES, h * RES, dx, y, W, h);
    }
    // static specks
    for (let i = 0; i < sab * 45; i++) {
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(126,163,63,0.45)' : 'rgba(0,0,0,0.5)';
      ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 22, 1 + Math.random() * 3);
    }
  }

  _drawBlips(cx, cy, R, sab = 0) {
    const ctx = this.ctx, cam = this.camera;
    if (!this.enemies) return;
    // fake contacts injected by Sickle - the map lies
    if (sab > 0.4) {
      for (let i = 0; i < sab * 4; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * R;
        ctx.fillStyle = Math.random() < 0.5 ? '#cfe8ff' : 'rgba(126,163,63,0.8)';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
    cam.getWorldDirection(this._fwd); this._fwd.y = 0; this._fwd.normalize();
    const fx = this._fwd.x, fz = this._fwd.z;
    const rx = -fz, rz = fx;                       // player right
    const px = cam.position.x, pz = cam.position.z;
    const list = this.enemies.enemies || [];
    for (const e of list) {
      if (!e.alive && !e.dying) continue;
      const dx = e.pos.x - px, dz = e.pos.z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist > RADAR_RANGE) continue;
      const fwdC = dx * fx + dz * fz;
      const rgtC = dx * rx + dz * rz;
      let sx = cx + (rgtC / RADAR_RANGE) * R;
      let sy = cy - (fwdC / RADAR_RANGE) * R;
      // sabotage: real contacts (even Peal) drop out or smear, so you cannot trust it
      if (sab > 0.4) {
        if (Math.random() < sab * 0.55) continue;
        sx += (Math.random() - 0.5) * 34 * sab; sy += (Math.random() - 0.5) * 34 * sab;
      }
      let col = 'rgba(126,163,63,0.9)', sz = 4;
      if (e.type === 'entity' || e.type === 'cumshas') { col = '#d63a28'; sz = 6; }
      else if (e.type === 'jeyan') { col = '#d98a30'; sz = 7; }
      else if (e.type === 'peal') { col = '#cfe8ff'; sz = 5 + Math.sin(performance.now() * 0.01) * 2; }
      else if (e.type === 'stalker') { col = 'rgba(160,180,180,0.7)'; }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(sx, sy, sz, 0, Math.PI * 2); ctx.fill();
      if (e.type === 'peal') { ctx.strokeStyle = 'rgba(207,232,255,0.5)'; ctx.beginPath(); ctx.arc(sx, sy, sz + 4, 0, Math.PI * 2); ctx.stroke(); }
    }
  }

  _scanlines() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    // edge vignette
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  // text broken into rows no wider than maxW in the current font
  _rows(text, maxW) {
    const rows = [];
    let line = '';
    for (const w of text.split(' ')) {
      const test = line ? line + ' ' + w : w;
      if (line && this.ctx.measureText(test).width > maxW) { rows.push(line); line = w; } else line = test;
    }
    rows.push(line);
    return rows;
  }
}
