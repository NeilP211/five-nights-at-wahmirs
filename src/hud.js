// hud.js - minimal, mostly diegetic HUD plus the start / death / pause screens
// and the interaction prompt + subtitle messages. Health is implied by screen
// state (desaturation, blood vignette, heartbeat) more than a number; only a
// small ammo / battery / stamina readout is shown.

export class HUD {
  constructor() {
    this.startScreen = document.getElementById('startScreen');
    this.deathScreen = document.getElementById('deathScreen');
    this.pauseScreen = document.getElementById('pauseScreen');
    this.hudRoot = document.getElementById('hud');
    this.reticle = document.getElementById('reticle');
    this.prompt = document.getElementById('interactPrompt');
    this.subtitle = document.getElementById('subtitle');
    this.objective = document.getElementById('objective');
    this.ammoText = document.getElementById('ammoText');
    this.nightText = document.getElementById('nightText');
    this.weaponSlots = Array.from(document.querySelectorAll('#weaponBar .wslot'));
    this.batBar = document.querySelector('#batBar > i');
    this.stamBar = document.querySelector('#stamBar > i');
    this.blood = document.getElementById('bloodVignette');
    this.deathLine = document.getElementById('deathLine');
    this.tagline = document.getElementById('tagline');
    this.nightCard = document.getElementById('nightCard');
    this.nightCardTitle = document.getElementById('nightCardTitle');
    this.nightCardSub = document.getElementById('nightCardSub');
    this.escapeScreen = document.getElementById('escapeScreen');
    this.escapeTitle = document.getElementById('escapeTitle');
    this.escapeLine = document.getElementById('escapeLine');

    this.sens = document.getElementById('sensRange');
    this.vol = document.getElementById('volRange');
    this._nightTimer = 0;

    this._msgTimer = 0;
    this._objTimer = 0;
    this._lastObjective = '';

    this.onStart = null;
    this.onRetry = null;
    this.onResume = null;
    this.onSens = null;
    this.onVol = null;

    this.startScreen.addEventListener('click', () => { if (this.onStart) this.onStart(); });
    this.deathScreen.addEventListener('click', () => { if (this.onRetry) this.onRetry(); });
    if (this.escapeScreen) this.escapeScreen.addEventListener('click', () => { if (this.onRetry) this.onRetry(); });
    this.pauseScreen.addEventListener('click', (e) => {
      if (e.target === this.sens || e.target === this.vol) return;
      if (this.onResume) this.onResume();
    });
    if (this.sens) this.sens.addEventListener('input', () => this.onSens && this.onSens(parseFloat(this.sens.value)));
    if (this.vol) this.vol.addEventListener('input', () => this.onVol && this.onVol(parseFloat(this.vol.value)));
  }

  hideStart() {
    this.startScreen.classList.add('hidden');
    this.hudRoot.classList.add('show');
    this.reticle.classList.add('show');
    if (this.tagline) this.tagline.style.display = 'block';
  }

  showNightCard(title, sub, dur = 3.8) {
    if (!this.nightCard) return;
    this.nightCardTitle.textContent = title;
    if (sub != null) this.nightCardSub.textContent = sub;
    this.nightCard.classList.remove('hidden');
    this._nightTimer = dur;
  }

  nightCardUp() { return !!this.nightCard && !this.nightCard.classList.contains('hidden'); }

  // hide the card now and zero its timer
  hideNightCard() {
    if (this.nightCard) this.nightCard.classList.add('hidden');
    this._nightTimer = 0;
  }

  showEscape(title, line) {
    if (title && this.escapeTitle) this.escapeTitle.textContent = title;
    if (line && this.escapeLine) this.escapeLine.textContent = line;
    if (this.escapeScreen) this.escapeScreen.classList.remove('hidden');
    if (this.nightCard) { this.nightCard.classList.add('hidden'); this._nightTimer = 0; }   // never behind the escape card
    this.reticle.classList.remove('show');
  }

  showDeath(line) {
    if (line && this.deathLine) this.deathLine.textContent = line;
    this.deathScreen.classList.remove('hidden');
    this.reticle.classList.remove('show');
  }
  hideDeath() { this.deathScreen.classList.add('hidden'); }

  showPause() { this.pauseScreen.classList.remove('hidden'); }
  hidePause() { this.pauseScreen.classList.add('hidden'); }

  setPrompt(text, show) {
    if (show && text) {
      if (this.prompt.dataset.t !== text) { this.prompt.textContent = '[ E ]  ' + text; this.prompt.dataset.t = text; }
      this.prompt.classList.add('show');
    } else {
      this.prompt.classList.remove('show');
      this.prompt.dataset.t = '';
    }
  }

  // transient line of text low on screen (pickup flavor, lore beats)
  message(text, dur = 4.2) {
    if (!text) return;
    this.subtitle.textContent = text;
    this.subtitle.classList.add('show');
    this._msgTimer = dur;
  }

  showObjective(text) {
    if (!text) return;
    this.objective.textContent = text;
    this.objective.classList.add('show');
    this._objTimer = 5;
    this._lastObjective = text;
  }

  update(dt, state) {
    // readouts
    const w = state.currentWeapon;
    if (w === 'none') this.ammoText.textContent = 'UNARMED';
    else if (w === 'melee') this.ammoText.textContent = 'AXE';
    else this.ammoText.textContent = `${state.ammo[w] || 0} / ${state.reserve[w] || 0}`;
    if (this.nightText) this.nightText.textContent = 'NIGHT ' + (state.night || 1) + '   ' + '♠'.repeat(Math.max(0, state.lives || 0));
    // weapon toolbar: light owned weapons, highlight the held one
    for (const slot of this.weaponSlots) {
      const sw = slot.dataset.w;
      const owned = !!state.weapons[sw];
      slot.classList.toggle('owned', owned);
      slot.classList.toggle('current', owned && w === sw);
    }
    if (this.batBar) this.batBar.style.width = (state.flashlightOn || state.battery > 0 ? state.battery : 0) + '%';
    if (this.stamBar) this.stamBar.style.width = state.stamina + '%';

    // objective changes surface briefly
    if (state.objective && state.objective !== this._lastObjective) this.showObjective(state.objective);

    // blood vignette from low health + recent damage
    const dmg = state.damageFlash || 0;
    const lowHealth = 1 - state.healthFrac();
    const blur = 40 + lowHealth * 80 + dmg * 120;
    const alpha = Math.min(0.92, lowHealth * 0.55 + dmg * 0.8);
    this.blood.style.boxShadow = `inset 0 0 ${blur}px ${20 + dmg * 60}px rgba(90,8,6,${alpha.toFixed(3)})`;

    // timers
    if (this._msgTimer > 0) { this._msgTimer -= dt; if (this._msgTimer <= 0) this.subtitle.classList.remove('show'); }
    if (this._objTimer > 0) { this._objTimer -= dt; if (this._objTimer <= 0) this.objective.classList.remove('show'); }
    if (this._nightTimer > 0 && !state.reading) { this._nightTimer -= dt; if (this._nightTimer <= 0 && this.nightCard) this.nightCard.classList.add('hidden'); }
  }
}
