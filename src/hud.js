// hud.js - everything drawn over the picture: the HUD (night and clock, the
// objective and where it is, the readouts, toasts, subtitles, the interact
// prompt, the phone pip), the one card every full-screen moment uses, and the
// title, pause, loading and "click to play" screens. It holds no game rules:
// flow.js and night.js tell it what to show.
//
// What other systems call:
//   hud.setObjective({ text, target, room })   target: { x, z } in the world, or null
//   hud.setClock(label)                        '2 AM'; '' hides it
//   hud.showCard({ kind, over, title, sub, lines, stats, buttons, duration })
//   hud.showDeathCard({ creature, how, title, tip, also, stats })
//   hud.setCover(alpha, color) / setBlood(k)   what a catch scene draws over the picture
//   hud.toast(text, seconds)                   a short notice, top centre
//   hud.message(text, seconds, { voice, urgent, answer })  a subtitle, bottom centre; one at a time, the rest wait
//   hud.speaking()                             a subtitle is up
//   hud.phonePip(on)                           Cumbert has sent a line not yet seen
//   hud.cardUp() / hud.nightCardUp()           a card is on screen: the night waits

const FADE = 1;              // seconds a timed card takes to fade out
const NIGHT_CARD = 2.5;      // seconds a night card stays before it fades
const TOAST_SECS = 4.5;
const NEAR = 2.2;            // meters: this close, the interact prompt takes over from the marker

// What caught you, and how to beat it next time. flow.js passes the creature's
// type; a catch scene can pass its own title and tip instead.
const CAUGHT_BY = {
  cumshas: {
    title: 'Cumshas found you',
    tip: 'It hunts what it sees and hears. When your heart pounds and you hear it breathe, turn the light off, crouch, and get into a wardrobe or under the bed before it reaches the room.',
  },
  jeyan: {
    title: 'Jeyan ran you down',
    tip: 'When it stomps it has chosen its line. Step sideways and it charges past you.',
  },
  jeyanSwing: {
    title: 'Jeyan beat you down',
    tip: 'Up close it swings. When it grunts and winds up, get out of its reach before the arm comes round.',
  },
  peal: {
    title: 'Peal reached you',
    tip: 'Your eyes find it only when it is almost on you. The phone shows it long before that: when the bell is close, raise it and ward with the left mouse.',
  },
  shambler: {
    title: 'A shambler caught you',
    tip: 'They are slow, and they groan before they swing. Back away, or put them down with the pistol or the axe.',
  },
  screamer: {
    title: 'A screamer caught you',
    tip: 'It sprints, but it is frail: one shot or one swing of the axe stops it. It waits in the wardrobe beside the clock in the parlor: leave that one alone.',
  },
  stalker: {
    title: 'The tall one took you',
    tip: 'It closes in while you look away. Turn and face it, or put the light on it, and it is gone.',
  },
  sickle: {
    title: 'Sickle got through',
    tip: 'It lives in the phone and makes the radar lie. When the static climbs, raise the phone and press R: three blind seconds, then a clean signal.',
  },
  unknown: {
    title: 'The house took you',
    tip: 'Stay low, keep the light off when you can, and read what Cumbert sends to the phone.',
  },
};

const CARD_DEFAULTS = {
  dawn: { title: 'Dawn', sub: '6 AM. You lived.', duration: 3 },
  replay: { title: 'The house keeps you', sub: '6 AM came and the errand was not done. The night begins again.', duration: 4 },
  escape: { title: 'You got out', sub: 'The cold air outside does not feel like relief. Somewhere behind you, a warm light goes out for good.' },
};

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.startScreen = $('startScreen');
    this.touchScreen = $('touchScreen');
    this.pauseScreen = $('pauseScreen');
    this.loading = $('loading');
    this.gate = $('lockGate');
    this.card = $('card');
    this.hudRoot = $('hud');
    this.reticle = $('reticle');
    this.prompt = $('interactPrompt');
    this.promptText = $('promptText');
    this.subtitle = $('subtitle');
    this.objective = $('objective');
    this.objectiveText = $('objectiveText');
    this.pointer = $('objPointer');
    this.pointerText = $('objPointerText');
    this.pointerArrow = $('objArrow');
    this.marker = $('objMarker');
    this.markerText = $('objMarkerText');
    this.toasts = $('toasts');
    this.pip = $('phonePip');
    this.nightText = $('nightText');
    this.clockText = $('clockText');
    this.ammoText = $('ammoText');
    this.ammoLabel = $('ammoLabel');
    this.spareText = $('spareText');
    this.pillsText = $('pillsText');
    this.weaponSlots = Array.from(document.querySelectorAll('#weaponBar .wslot'));
    this.batBar = document.querySelector('#batBar > i');
    this.stamBar = document.querySelector('#stamBar > i');
    this.healthBar = document.querySelector('#healthBar > i');
    this.phoneBar = document.querySelector('#phoneBar > i');
    this.rows = { phone: document.querySelectorAll('[data-row="phone"]'), ammo: document.querySelectorAll('[data-row="ammo"]') };
    this.blood = $('bloodVignette');

    this._shown = {};            // last value written to each readout, so the DOM is only touched on a change
    this._line = null;           // the subtitle on screen: { text, dur, voice, urgent, answer }
    this._lines = [];            // the ones waiting for it to be read
    this._msgTimer = 0;
    this._toasts = [];           // { el, text, t }
    this._objText = '';
    this._objTarget = null;
    this._objRoom = '';
    this._cardT = 0;             // seconds a timed card has left, then it fades
    this._fadeT = 0;
    this._cardKind = null;
    this._cardButtons = false;
    this._pendingCard = null;    // a card asked for while a note was open
    this._mode = 'title';

    // what flow.js listens for
    this.onNewGame = null;
    this.onContinue = null;
    this.onResume = null;
    this.onRestart = null;
    this.onRetry = null;
    this.onQuit = null;
    this.onPlayAgain = null;
    this.onSetting = null;       // (key, value)
    this.onFullscreen = null;
    this.onGate = null;
    this.onDeathCard = null;     // (info) => stats; called as the death card goes up

    this.cover = el('div');      // the flash and the blackout of a catch scene, under the cards
    this.cover.id = 'catchCover';
    document.body.append(this.cover);

    this._wireTitle($);
    this._wirePause($);
    this.gate.addEventListener('click', () => this.onGate && this.onGate());
  }

  // ------------------------------------------------------------------ title
  _wireTitle($) {
    this.btnContinue = $('btnContinue');
    this.btnNew = $('btnNew');
    this.titleButtons = $('titleButtons');
    this.newConfirm = $('newConfirm');
    this._continueNight = 0;
    this.btnContinue.addEventListener('click', () => this.onContinue && this.onContinue());
    this.btnNew.addEventListener('click', () => {
      if (!this._continueNight) { if (this.onNewGame) this.onNewGame(); return; }
      // a save exists: ask once before it is wiped
      $('newConfirmText').textContent = `Start over from Night 1? Your save at Night ${this._continueNight} will be erased.`;
      this.titleButtons.hidden = true;
      this.newConfirm.hidden = false;
    });
    $('btnNewYes').addEventListener('click', () => this.onNewGame && this.onNewGame());
    $('btnNewNo').addEventListener('click', () => { this.newConfirm.hidden = true; this.titleButtons.hidden = false; });
  }

  // the title's buttons: CONTINUE NIGHT n when there is a save to continue;
  // escaped: the last run was won, and the line under the name says so
  setTitle({ continueNight = 0, escaped = false } = {}) {
    if (escaped) this.startScreen.querySelector('.tagline').textContent = 'you got out, once';
    this._continueNight = continueNight;
    this.btnContinue.hidden = !continueNight;
    this.btnContinue.textContent = 'Continue Night ' + continueNight;
    this.btnNew.classList.toggle('primary', !continueNight);
    this.newConfirm.hidden = true;
    this.titleButtons.hidden = false;
  }

  hideStart() {
    this.startScreen.classList.add('hidden');
    this.hudRoot.classList.add('show');
    this.reticle.classList.add('show');
  }

  // a phone, a tablet or a tiny window: say what the game needs instead of a broken title
  setTouchNotice(on, line) {
    this.touchScreen.classList.toggle('hidden', !on);
    if (line) document.getElementById('touchLine').textContent = line;
  }

  // ---------------------------------------------------------------- loading
  setLoading(frac) {
    const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
    document.getElementById('loadFill').style.width = pct + '%';
    document.getElementById('loadPct').textContent = pct + '%';
  }

  hideLoading() {
    this.setLoading(1);
    this.startScreen.inert = false;   // until now neither Tab nor a click could reach its buttons
    this.loading.classList.add('done');
    setTimeout(() => this.loading.classList.add('hidden'), 750);
  }

  // ------------------------------------------------------------------ cards
  // One card at a time. A card with a duration fades after it and holds the
  // night meanwhile; a card with buttons stays until one is clicked.
  //   kind      'night', 'dawn', 'replay', 'death', 'escape' (sets the look)
  //   over      a small line above the title
  //   lines     paragraphs under the sub; { label, text } gives one a small heading
  //   stats     { Label: value, ... }
  //   buttons   [{ label, action, primary }]
  showCard(opts = {}) {
    const timed = !(opts.buttons && opts.buttons.length);
    if (timed && this._mode === 'reading') { this._pendingCard = opts; return; }   // never behind a note
    const o = { ...(CARD_DEFAULTS[opts.kind] || {}), ...opts };
    const c = this.card, $ = (id) => document.getElementById(id);
    c.dataset.kind = o.kind || 'night';
    $('cardOver').textContent = o.over || '';
    $('cardTitle').textContent = o.title || '';
    $('cardSub').textContent = o.sub || '';

    const lines = $('cardLines');
    lines.replaceChildren();
    for (const line of o.lines || []) {
      const p = el('p');
      if (line && typeof line === 'object') { p.append(el('b', null, line.label), line.text); } else p.textContent = line;
      lines.append(p);
    }

    const stats = $('cardStats');
    stats.replaceChildren();
    for (const [label, value] of Object.entries(o.stats || {})) {
      const d = el('div');
      d.append(el('dt', null, label), el('dd', null, String(value)));
      stats.append(d);
    }

    const buttons = $('cardButtons');
    buttons.replaceChildren();
    for (const b of o.buttons || []) {
      const btn = el('button', 'btn' + (b.primary ? ' primary' : ''), b.label);
      btn.addEventListener('click', () => b.action && b.action());
      buttons.append(btn);
    }
    this._cardButtons = !!(o.buttons && o.buttons.length);
    // a card with buttons needs the cursor back
    if (this._cardButtons && document.pointerLockElement) document.exitPointerLock();

    c.classList.remove('hidden', 'fading');
    this._cardKind = c.dataset.kind;
    this._cardT = this._cardButtons ? 0 : (o.duration > 0 ? o.duration : NIGHT_CARD);
    this._fadeT = 0;
  }

  hideCard() {
    this.card.classList.add('hidden');
    this.card.classList.remove('fading');
    this._cardKind = null; this._cardButtons = false;
    this._cardT = 0; this._fadeT = 0;
    this._pendingCard = null;
  }

  cardUp() { return this._cardKind !== null; }
  cardKind() { return this._cardKind; }
  cardInteractive() { return this._cardButtons; }

  // the night card and the names older callers use for it
  showNightCard(title, sub, dur = NIGHT_CARD) { this.showCard({ kind: 'night', title, sub: sub || '', duration: dur }); }
  nightCardUp() { return this.cardUp(); }
  hideNightCard() { this.hideCard(); }

  // The death card names what caught you and how to beat it next time. Anything
  // left out is filled in from the creature's type, or from how it did it (a key of
  // CAUGHT_BY); also is a line under the tip.
  showDeathCard({ creature = 'unknown', how = '', title, tip, also, stats } = {}) {
    const known = CAUGHT_BY[how] || CAUGHT_BY[creature] || CAUGHT_BY.unknown;
    const info = { creature, title: title || known.title, tip: tip || known.tip, stats };
    const counted = this.onDeathCard ? this.onDeathCard(info) : null;
    this._pendingCard = null;
    this.showCard({
      kind: 'death',
      title: info.title,
      lines: [{ label: 'Next time', text: info.tip }, ...(also ? [also] : [])],
      stats: stats || counted || {},
      buttons: [
        { label: 'Retry Night', primary: true, action: () => this.onRetry && this.onRetry() },
        { label: 'Quit to Title', action: () => this.onQuit && this.onQuit() },
      ],
    });
  }

  // the sheet a catch scene draws over the picture: a css color and how much of
  // it, 0 for none
  setCover(alpha, color = '#000') {
    this._set('coverColor', color, (v) => { this.cover.style.background = v; });
    this._set('cover', +alpha.toFixed(3), (v) => { this.cover.style.opacity = v; this.cover.style.display = v > 0 ? 'block' : 'none'; });
  }

  // how much of the red edge of a hurt player shows, 0 to 1 (a catch scene turns it down)
  setBlood(k) { this._set('bloodAlpha', k, (v) => { this.blood.style.opacity = v; }); }

  showEscapeCard({ title, sub, stats } = {}) {
    this._pendingCard = null;
    this.showCard({
      kind: 'escape', ...(title ? { title } : {}), ...(sub ? { sub } : {}), stats: stats || {},
      buttons: [
        { label: 'Play Again', primary: true, action: () => this.onPlayAgain && this.onPlayAgain() },
        { label: 'Quit to Title', action: () => this.onQuit && this.onQuit() },
      ],
    });
  }

  // older names, still used by tools/shots.mjs
  showDeath() { this.showDeathCard(); }
  hideDeath() { this.hideCard(); }
  showEscape(title, sub) { this.showEscapeCard({ title, sub }); }

  // ------------------------------------------------------------------ pause
  _wirePause($) {
    const range = (id, key, out, show) => {
      const input = $(id);
      const paint = () => { $(out).textContent = show(parseFloat(input.value)); };
      input.addEventListener('input', () => { paint(); if (this.onSetting) this.onSetting(key, parseFloat(input.value)); });
      return { input, paint };
    };
    const pct = (v) => Math.round(v * 100) + '%';
    this._ranges = {
      sensitivity: range('sensRange', 'sensitivity', 'sensOut', (v) => v.toFixed(2)),
      volume: range('volRange', 'volume', 'volOut', pct),
      brightness: range('brightRange', 'brightness', 'brightOut', pct),
      fov: range('fovRange', 'fov', 'fovOut', (v) => String(Math.round(v))),
    };
    this._crouchButtons = Array.from(document.querySelectorAll('#crouchSeg [data-crouch]'));
    for (const b of this._crouchButtons) {
      b.addEventListener('click', () => { this._paintCrouch(b.dataset.crouch); if (this.onSetting) this.onSetting('crouchKey', b.dataset.crouch); });
    }
    this._invertButtons = Array.from(document.querySelectorAll('#invertSeg [data-invert]'));
    for (const b of this._invertButtons) {
      b.addEventListener('click', () => { const on = b.dataset.invert === 'true'; this._paintInvert(on); if (this.onSetting) this.onSetting('invertY', on); });
    }
    // only the buttons act: the backdrop and the labels do nothing
    $('btnResume').addEventListener('click', () => this.onResume && this.onResume());
    this._confirming($('btnRestart'), () => (this._nextNight ? 'Start Night ' + this._nextNight : 'Restart Night'), () => 'Click again to ' + (this._nextNight ? 'start' : 'restart'), () => this.onRestart && this.onRestart());
    this._confirming($('btnQuit'), () => 'Quit to Title', () => 'Click again to quit', () => this.onQuit && this.onQuit());
    this.btnFullscreen = $('btnFullscreen');
    this.btnFullscreen.addEventListener('click', () => this.onFullscreen && this.onFullscreen());
    document.addEventListener('fullscreenchange', () => {
      this.btnFullscreen.textContent = document.fullscreenElement ? 'Leave fullscreen' : 'Enter fullscreen';
    });
  }

  // a button that asks for a second click before it throws the night away
  _confirming(btn, label, ask, action) {
    let timer = 0;
    const reset = () => { clearTimeout(timer); btn.textContent = label(); btn.classList.remove('armed'); };
    btn.addEventListener('click', () => {
      if (btn.classList.contains('armed')) { reset(); action(); return; }
      btn.textContent = ask(); btn.classList.add('armed');
      timer = setTimeout(reset, 3500);
    });
    (this._resets = this._resets || []).push(reset);
  }

  _paintCrouch(key) {
    for (const b of this._crouchButtons) b.setAttribute('aria-pressed', String(b.dataset.crouch === key));
    document.getElementById('ctrlWarn').hidden = key !== 'ctrl';
  }

  _paintInvert(on) {
    for (const b of this._invertButtons) b.setAttribute('aria-pressed', String((b.dataset.invert === 'true') === on));
  }

  // show the saved settings on the pause menu's controls
  setSettings(s) {
    for (const key in this._ranges) {
      if (s[key] == null) continue;
      this._ranges[key].input.value = s[key];
      this._ranges[key].paint();
    }
    this._paintCrouch(s.crouchKey || 'c');
    this._paintInvert(!!s.invertY);
  }

  // nextNight: the restart button starts that night instead (the dawn card is up)
  showPause({ nextNight = 0 } = {}) {
    this._nextNight = nextNight;
    for (const reset of this._resets || []) reset();
    document.getElementById('pauseObjective').textContent = nextNight ? 'The night is over. You lived.' : this._objText || 'Survive the night';
    this.pauseScreen.classList.remove('hidden');
  }
  hidePause() { this.pauseScreen.classList.add('hidden'); }

  // "Click to play" / "Click to resume": the browser would not give us the mouse
  showGate(text) {
    document.getElementById('lockGateText').textContent = text;
    this.gate.classList.remove('hidden');
  }
  hideGate() { this.gate.classList.add('hidden'); }
  gateUp() { return !this.gate.classList.contains('hidden'); }

  // -------------------------------------------------------------------- HUD
  // The line at the top and what it points at. target is a world point
  // { x, z } (y optional) or null; room is the name printed by the arrow.
  setObjective({ text = '', target = null, room = '' } = {}) {
    if (text !== this._objText) {
      this._objText = text;
      this.objectiveText.textContent = text;
      this.objective.style.display = text ? '' : 'none';
      this.objective.classList.remove('flash');
      void this.objective.offsetWidth;        // restart the flash
      if (text) this.objective.classList.add('flash');
    }
    this._objTarget = target ? { x: target.x, y: target.y != null ? target.y : 1.2, z: target.z } : null;
    this._objRoom = room || '';
  }

  setClock(label) { this._set('clock', label || '', (v) => { this.clockText.textContent = v; }); }

  setPrompt(text, show) {
    if (show && text) {
      this._set('prompt', text, (v) => { this.promptText.textContent = v; });
      this.prompt.classList.add('show');
    } else {
      this.prompt.classList.remove('show');
    }
  }

  // a subtitle low on the screen (pickup lines, Cumbert with the phone down).
  // With the phone up it becomes a toast, clear of the phone. Lines wait for one
  // another, but an urgent one goes up at once, and so does something that happened
  // while Cumbert (voice) is talking. The line they push aside comes back after them.
  // An answer to a key (answer) is true only at that moment, so it never waits, never
  // comes back and never holds a line back: it is a subtitle when there is room and
  // a toast when there is not, and it goes as soon as anything newer happens.
  message(text, dur = 4.2, { voice = false, urgent = false, answer = false } = {}) {
    if (!text) return;
    if (!voice) this._dropAnswers(text);
    const line = { text, dur, voice, urgent, answer }, on = this._msgTimer > 0 ? this._line : null;
    const wait = (at = this._lines.length) => { if (!this._lines.some((l) => l.text === text)) this._lines.splice(at, 0, line); };
    if (this._mode === 'phone') {
      // Cumbert only asks when the phone cannot show it. A warning of his does not wait for room
      // beside the phone; his other lines do, and the update of this same frame looks for it.
      if (answer || (voice && urgent)) this.toast(text, dur, answer ? 'answer' : 'line', line);
      else { wait(); if (!voice) this._nextLine(); }
      return;
    }
    if (on && on.text === text) { if (!this._lines.length) this._msgTimer = dur; return; }
    if (on && answer) {
      const room = on.answer ? !this._lines.length : on.voice && !on.urgent && !on.back;
      if (!room) {
        if (on.answer) { this._msgTimer = 0; this._nextLine(); }   // the older answer goes, and the line it held back is up again
        this.toast(text, dur, 'answer');
        return;
      }
    } else if (on && on.answer && !(voice && urgent)) {
      const his = voice ? -1 : this._lines.findIndex((l) => l.voice);
      wait(his < 0 ? undefined : his);
      if (voice && this._msgTimer > 1) this.toast(on.text, this._msgTimer, 'answer');   // what he says does not unsay it
      this._msgTimer = 0;
      this._nextLine();
      return;
    } else if (on && !urgent && (voice || !on.voice || on.urgent)) { wait(); return; }
    if (on && !on.answer && this._msgTimer > 1) this._lines.unshift({ ...on, dur: Math.max(2.5, this._msgTimer), back: true });
    if (on && on.answer && voice && this._msgTimer > 1) this.toast(on.text, this._msgTimer, 'answer');   // a warning does not unsay the answer either
    if (answer) this._dropAnswers();   // not as a toast as well
    this._showLine(line);
  }

  // a line that is not true any more: off the screen, and out of those that wait
  withdraw(text) {
    this._lines = this._lines.filter((l) => l.text !== text);
    this._toasts = this._toasts.filter((t) => t.text !== text || t.el.remove());
    if (this._msgTimer > 0 && this._line.text === text) { this._msgTimer = 0; this._nextLine(); }
  }

  // the toasts that answered an earlier key
  _dropAnswers(but) {
    this._toasts = this._toasts.filter((t) => t.kind !== 'answer' || t.text === but || t.el.remove());
  }

  _showLine(line) {
    this._line = line;
    this._msgTimer = line.dur;
    this.subtitle.textContent = line.text;
    this.subtitle.classList.add('show');
  }

  // Once a frame: the next line, when the one on screen has been up long enough.
  // With the phone up the lines go beside it as there is room, but not Cumbert's:
  // those are on the phone already, if it has power.
  _nextLine() {
    if (this._mode === 'phone') {
      const beside = (l) => !l.voice || this._phoneDead;
      const room = () => { const up = this._toasts.filter((t) => !t.el.hidden); return up.length < 3 && up.filter((t) => t.kind === 'line').length < 2; };
      if (this._msgTimer > 0 && beside(this._line)) {
        const on = this._line, dur = Math.max(2.5, this._msgTimer);
        if (on.answer || (on.voice && on.urgent) || room()) this.toast(on.text, dur, on.answer ? 'answer' : 'line', on);
        else this._lines.unshift({ ...on, dur });   // no room yet: it is the next one beside the phone
        this._msgTimer = 0;
      }
      this._lines = this._lines.filter(beside);
      while (this._lines.length && room()) {
        const line = this._lines.shift();
        this.toast(line.text, line.dur, 'line', line);
      }
    } else if (!(this._msgTimer > 0) && this._lines.length) this._showLine(this._lines.shift());
    if (!(this._msgTimer > 0)) this.subtitle.classList.remove('show');
  }

  // a line somebody should be left to read is up (an answer to a key is not one)
  speaking() { return this._msgTimer > 0 && !this._line.answer; }

  // a short notice under the objective. kind: 'line' (a subtitle beside the phone,
  // never pushed out by a newer notice) or 'answer' (see message). A warning
  // (voice and urgent) stands there on top of the three there is room for, so it pushes
  // nothing out either. Nor does a line that is hidden because the phone shows it.
  toast(text, dur = TOAST_SECS, kind = '', { voice = false, urgent = false } = {}) {
    if (!text) return;
    const same = this._toasts.find((t) => t.text === text);
    if (same) { same.t = dur; same.el.classList.remove('out'); return; }
    const node = el('div', 'toast plate', text);
    this.toasts.append(node);
    this._toasts.push({ el: node, text, t: dur, kind, voice, warning: voice && urgent });
    while (this._toasts.filter((t) => !t.warning && !t.el.hidden).length > 3) {
      const old = this._toasts.findIndex((t) => t.kind !== 'line');
      if (old < 0 || old === this._toasts.length - 1) break;
      this._toasts.splice(old, 1)[0].el.remove();
    }
  }

  // take down every toast and the subtitle (a night is starting over)
  clearNotices() {
    for (const t of this._toasts.splice(0)) t.el.remove();
    this.subtitle.classList.remove('show');
    this._lines.length = 0;
    this._msgTimer = 0;
  }

  phonePip(on) { this.pip.classList.toggle('show', !!on); }

  _set(key, value, write) {
    if (this._shown[key] === value) return;
    this._shown[key] = value;
    write(value);
  }

  // dt in game seconds; camera is the player's (for the objective pointer)
  update(dt, state, camera) {
    const mode = state.mode || 'title';
    if (mode !== this._mode) { this._mode = mode; document.body.dataset.mode = mode; }
    if (this._pendingCard && mode !== 'reading') { const c = this._pendingCard; this._pendingCard = null; this.showCard(c); }

    // readouts
    const w = state.currentWeapon, gun = w === 'pistol' || w === 'shotgun';
    this._set('night', 'NIGHT ' + (state.night || 1), (v) => { this.nightText.textContent = v; });
    this._set('ammoRow', gun, (v) => { for (const e of this.rows.ammo) e.classList.toggle('row-off', !v); });
    if (gun) {
      this._set('ammoLabel', w.toUpperCase(), (v) => { this.ammoLabel.textContent = v; });
      this._set('ammo', `${state.ammo[w] || 0} / ${state.reserve[w] || 0}`, (v) => { this.ammoText.textContent = v; });
    }
    const spares = state.spareBatteries || 0;
    this._set('spares', spares === 0 ? 'no spare' : spares === 1 ? '1 spare' : spares + ' spares', (v) => { this.spareText.textContent = v; });
    this._set('pills', state.pills || 0, (v) => { this.pillsText.firstChild.textContent = v + ' '; });
    this._set('bat', Math.round(state.battery), (v) => { this.batBar.style.width = v + '%'; });
    this._set('stam', Math.round(state.stamina), (v) => { this.stamBar.style.width = v + '%'; });
    this._set('health', Math.round(state.healthFrac() * 100), (v) => { this.healthBar.style.width = v + '%'; });
    this._set('phoneRow', mode === 'phone', (v) => { for (const e of this.rows.phone) e.classList.toggle('row-off', !v); });
    if (mode === 'phone') this._set('phone', Math.round(state.phoneBattery), (v) => { this.phoneBar.style.width = v + '%'; });
    for (const slot of this.weaponSlots) {
      const sw = slot.dataset.w, owned = !!state.weapons[sw];
      this._set('own-' + sw, owned, (v) => slot.classList.toggle('owned', v));
      this._set('cur-' + sw, owned && w === sw, (v) => slot.classList.toggle('current', v));
    }

    this._updatePointer(mode === 'playing' ? camera : null);

    // blood vignette from low health and recent damage
    const dmg = state.damageFlash || 0;
    const lowHealth = 1 - state.healthFrac();
    const blur = 40 + lowHealth * 80 + dmg * 120;
    const alpha = Math.min(0.92, lowHealth * 0.55 + dmg * 0.8);
    this._set('blood', `inset 0 0 ${blur.toFixed(0)}px ${(20 + dmg * 60).toFixed(0)}px rgba(90,8,6,${alpha.toFixed(2)})`, (v) => { this.blood.style.boxShadow = v; });

    // timers: nothing runs out behind the pause menu or a note
    if (mode === 'paused' || mode === 'reading') return;
    if (state.dead || state.caught) this._lines.length = 0;
    if (this._msgTimer > 0) this._msgTimer -= dt;
    for (const t of this._toasts) { t.t -= dt; if (t.t <= 0.4) t.el.classList.add('out'); }
    this._toasts = this._toasts.filter((t) => t.t > 0 || t.el.remove());
    this._phoneDead = state.phoneBattery <= 0;
    // what Cumbert said is on the phone, once that can show it: not beside it as well
    for (const t of this._toasts) t.el.hidden = t.voice && mode === 'phone' && !state.phoneDark;
    this._nextLine();
    if (this._cardKind && !this._cardButtons) {
      if (this._cardT > 0) {
        this._cardT -= dt;
        if (this._cardT <= 0) { this._fadeT = FADE; this.card.classList.add('fading'); }
      } else if (this._fadeT > 0) {
        this._fadeT -= dt;
        if (this._fadeT <= 0) this.hideCard();
      }
    }
  }

  // one rem in pixels (the HUD is sized in rem), measured again after a resize
  _rem() {
    if (!this._remPx) {
      this._remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      window.addEventListener('resize', () => { this._remPx = 0; this._shown.pointerText = this._shown.markerText = null; }, { once: true });
    }
    return this._remPx;
  }

  // An arrow on the screen edge when the objective is out of view, a small mark
  // over it when it is in view, nothing when the player is standing at it.
  _updatePointer(camera) {
    const t = this._objTarget;
    const hide = () => { this._set('ptr', 'none', () => { this.pointer.classList.remove('show'); this.marker.classList.remove('show'); }); };
    if (!t || !camera) { hide(); return; }
    const dist = Math.hypot(t.x - camera.position.x, t.z - camera.position.z);
    if (dist < NEAR) { hide(); return; }

    camera.updateMatrixWorld();
    const e = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
    const x = e[0] * t.x + e[4] * t.y + e[8] * t.z + e[12];
    const y = e[1] * t.x + e[5] * t.y + e[9] * t.z + e[13];
    const z = e[2] * t.x + e[6] * t.y + e[10] * t.z + e[14];
    const W = window.innerWidth, H = window.innerHeight;
    const rem = this._rem();
    const meters = Math.max(1, Math.round(dist)) + ' m';
    const front = z < -0.1;
    const nx = front ? (x * p[0]) / -z : 0, ny = front ? (y * p[5]) / -z : 0;

    if (front && Math.abs(nx) < 0.9 && Math.abs(ny) < 0.8) {
      this._set('ptr', 'marker', () => { this.pointer.classList.remove('show'); this.marker.classList.add('show'); });
      this._set('markerText', meters, (v) => { this.markerText.textContent = v; this._markerW = this.marker.offsetWidth; });
      const sx = (nx * 0.5 + 0.5) * W, sy = (-ny * 0.5 + 0.5) * H;
      this.marker.style.transform = `translate(${(sx - (this._markerW || 0) / 2).toFixed(1)}px, ${(sy - 3.4 * rem).toFixed(1)}px)`;
      return;
    }

    // out of view: the direction to turn. Behind the player it is left or right.
    let dx = front ? nx : (x < 0 ? -1 : 1), dy = front ? ny : 0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) { dx = 1; dy = 0; } else { dx /= len; dy /= len; }
    this._set('ptr', 'pointer', () => { this.marker.classList.remove('show'); this.pointer.classList.add('show'); });
    this._set('pointerText', this._objRoom ? `${this._objRoom}, ${meters}` : meters, (v) => {
      this.pointerText.textContent = v;
      this._ptrW = this.pointer.offsetWidth; this._ptrH = this.pointer.offsetHeight;
    });
    const pw = this._ptrW || 0, ph = this._ptrH || 0;
    // the box the plate's centre may sit in, clear of the HUD's corners
    const left = Math.min(W / 2, 1.4 * rem + pw / 2), right = W - left;
    const top = Math.min(H / 2, 5.4 * rem + ph / 2), bottom = Math.max(top, H - 11.5 * rem - ph / 2);
    const cx = W / 2, cy = (top + bottom) / 2;
    const hw = (right - left) / 2, hh = (bottom - top) / 2;
    // out from the centre of that box to its edge (a box with no height or width only has the other pair of edges)
    const k = Math.min(hw > 1 && Math.abs(dx) > 1e-3 ? hw / Math.abs(dx) : Infinity, hh > 1 && Math.abs(dy) > 1e-3 ? hh / Math.abs(dy) : Infinity);
    const px = Number.isFinite(k) ? cx + dx * k : cx, py = Number.isFinite(k) ? cy - dy * k : cy;
    this.pointer.style.transform = `translate(${(px - pw / 2).toFixed(1)}px, ${(py - ph / 2).toFixed(1)}px)`;
    this.pointerArrow.style.transform = `rotate(${(-Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1)}deg)`;
  }
}
