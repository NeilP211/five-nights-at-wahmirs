// phone.js - the WAHMIR-LINK phone. Second core pillar alongside the flashlight.
// A diegetic device the player raises (TAB / right mouse): while up, the view is
// dominated by the screen and the player moves slowly (the whole point - you are
// vulnerable to room threats while you read it). It shows a radar/tracker of
// nearby threats (the only way to see Peal), a battery, a ward action against
// Peal, and Cumbert's messages. Sickle corrupts it (phase 4).

import * as THREE from 'three';
import { WARD_RANGE } from './enemies/peal.js';

const RADAR_RANGE = 17;   // meters shown on the tracker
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
    this.message = null;        // {text, corrupt} latest Cumbert message (phase 5)
    this._msgT = 0;
    this.pealAlert = 0;         // 0..1 how close Peal is (phase 3 sets this)
    this.rebooting = false;     // clearing Sickle's sabotage (phase 4)
    this.rebootT = 0;
    this._fakeBlips = [];       // jittered fake radar contacts while sabotaged

    // canvas screen
    this.cv = document.createElement('canvas');
    this.cv.width = 256; this.cv.height = 420;
    this.ctx = this.cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter;

    // diegetic device, parented to the camera
    this.group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.6, metalness: 0.4 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.385, 0.02), bodyMat);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.205, 0.335), new THREE.MeshBasicMaterial({ map: this.tex, transparent: false }));
    screen.position.z = 0.012;
    this.screen = screen;
    this.group.add(body, screen);
    // a soft sickly-green glow from the screen onto the player's hands/face
    this.glow = new THREE.PointLight(0x6fae5a, 0.0, 1.2, 2);
    this.glow.position.set(0, 0, 0.1);
    this.group.add(this.glow);
    camera.add(this.group);

    this._down = { pos: new THREE.Vector3(0.34, -0.66, -0.52), rot: new THREE.Euler(0.8, -0.45, 0.35) };
    this._up = { pos: new THREE.Vector3(0.0, -0.05, -0.31), rot: new THREE.Euler(-0.18, 0.02, 0) };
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

  // a Cumbert message (phase 5); corrupt=true means Sickle spoofed it
  setMessage(text, corrupt = false) {
    this.message = { text, corrupt };
    this._msgT = 14;
    if (this.up) this.audio && this.audio.phonePing && this.audio.phonePing();
  }

  // start a reboot to clear Sickle's sabotage. The phone is dead for ~3 tense
  // seconds while it runs (no radar, no ward) - a real cost when threats close in.
  startReboot() {
    if (!this.up || this.rebooting) return;
    if ((this.state.phoneSabotage || 0) < 0.05) return;
    this.rebooting = true; this.rebootT = 3.0;
    this.audio && this.audio.phoneReboot && this.audio.phoneReboot();
  }

  // Ward off Peal. It arms once the phone has been up for a moment, so the slow
  // walk is always paid, and the charge is spent whether or not anything is in
  // reach (onWard says if it was). Returns true if the ward went off.
  ward() {
    if (!this.up || this.rebooting) return false;
    if (this.upT < WARD_ARM || this.state.wardCharge < 25) { this.audio && this.audio.dryFire && this.audio.dryFire(); return false; }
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
    if (this._msgT > 0) this._msgT -= dt;

    // reboot countdown clears Sickle's sabotage
    if (this.rebooting) {
      this.rebootT -= dt;
      if (this.rebootT <= 0) { this.rebooting = false; st.phoneSabotage = 0; this._fakeBlips.length = 0; this.audio && this.audio.phoneRebootDone && this.audio.phoneRebootDone(); }
    }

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
    const ctx = this.ctx, W = this.cv.width, H = this.cv.height, st = this.state;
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

    // header bar
    ctx.fillStyle = 'rgba(20,30,16,0.9)'; ctx.fillRect(0, 0, W, 30);
    ctx.fillStyle = green; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left';
    ctx.fillText('WAHMIR-LINK', 8, 20);
    // signal bars
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < 3 ? green : 'rgba(90,120,55,0.25)';
      ctx.fillRect(W - 64 + i * 8, 20 - i * 3 - 4, 5, i * 3 + 6);
    }
    // battery icon
    const bp = st.phoneBattery / 100;
    ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.strokeRect(W - 26, 9, 18, 11);
    ctx.fillStyle = dim; ctx.fillRect(W - 8, 12, 2, 5);
    ctx.fillStyle = bp < 0.2 ? '#b23a2a' : green; ctx.fillRect(W - 25, 10, 16 * bp, 9);

    // radar
    const cx = W / 2, cy = 175, R = 112;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(10,20,10,0.85)'; ctx.fillRect(0, 40, W, 290);
    // grid rings
    ctx.strokeStyle = 'rgba(90,140,60,0.18)'; ctx.lineWidth = 1;
    for (let r = R / 3; r <= R; r += R / 3) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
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
    const wy = 312;
    ctx.fillStyle = dim; ctx.font = '10px monospace';
    ctx.fillText(this.upT < WARD_ARM ? 'WARD  ARMING' : 'WARD  [ LMB ]', 8, wy);
    ctx.strokeStyle = dim; ctx.strokeRect(8, wy + 6, W - 16, 12);
    const wc = st.wardCharge / 100;
    ctx.fillStyle = (this._wardFlash > 0) ? '#dfe9c0' : (this.pealAlert > 0.5 ? '#d6b23a' : green);
    ctx.fillRect(9, wy + 7, (W - 18) * wc, 10);
    if (this.pealAlert > 0.5) {
      ctx.fillStyle = `rgba(214,60,40,${(0.5 + Math.sin(performance.now() * 0.02) * 0.4).toFixed(2)})`;
      ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center';
      ctx.fillText('! SIGNAL CLOSE !', W / 2, wy - 4); ctx.textAlign = 'left';
    }

    // messages strip (Cumbert, phase 5)
    ctx.fillStyle = 'rgba(16,24,14,0.9)'; ctx.fillRect(0, 350, W, 70);
    ctx.strokeStyle = 'rgba(90,140,60,0.3)'; ctx.beginPath(); ctx.moveTo(0, 350); ctx.lineTo(W, 350); ctx.stroke();
    if (this.message && this._msgT > 0) {
      const c = this.message.corrupt;
      ctx.fillStyle = c ? '#b23a2a' : '#c8b56a';
      ctx.font = '9px monospace';
      ctx.fillText(c ? '> ??????' : '> CUMBERT', 8, 366);
      ctx.fillStyle = c ? 'rgba(178,58,42,0.9)' : 'rgba(200,181,106,0.92)';
      this._wrap(this.message.text, 8, 380, W - 16, 12);
    } else {
      ctx.fillStyle = 'rgba(90,120,55,0.4)'; ctx.font = '10px monospace';
      ctx.fillText('> no new messages', 8, 372);
    }

    if (sab > 0.25) {
      ctx.fillStyle = `rgba(178,58,42,${(0.6 + Math.sin(performance.now() * 0.02) * 0.4).toFixed(2)})`;
      ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
      ctx.fillText('[ R ] REBOOT', W / 2, 410); ctx.textAlign = 'left';
      this._glitch(sab);
    }

    this._scanlines();
  }

  _drawReboot() {
    const ctx = this.ctx, W = this.cv.width, H = this.cv.height;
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
    const ctx = this.ctx, W = this.cv.width, H = this.cv.height;
    // displaced horizontal slices (copied from the canvas itself)
    const n = Math.floor(sab * 7);
    for (let i = 0; i < n; i++) {
      const y = Math.random() * H, h = 3 + Math.random() * 22;
      const dx = (Math.random() - 0.5) * 36 * sab;
      try { ctx.drawImage(this.cv, 0, y, W, h, dx, y, W, h); } catch (e) {}
    }
    // static specks
    for (let i = 0; i < sab * 45; i++) {
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(126,163,63,0.45)' : 'rgba(0,0,0,0.5)';
      ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 22, 1 + Math.random() * 3);
    }
    if (Math.random() < 0.7) {
      ctx.fillStyle = '#b23a2a'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
      ctx.fillText('SIGNAL CORRUPTED', W / 2, 60); ctx.textAlign = 'left';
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
    const ctx = this.ctx, W = this.cv.width, H = this.cv.height;
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    // edge vignette
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  _wrap(text, x, y, maxW, lh) {
    const ctx = this.ctx, words = text.split(' ');
    let line = '', yy = y;
    for (const w of words) {
      const test = line + w + ' ';
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = w + ' '; yy += lh; }
      else line = test;
    }
    ctx.fillText(line, x, yy);
  }
}
