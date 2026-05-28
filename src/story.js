// story.js - the fractured account of what happened in Ashgrove manor, told
// through notes the player reads (E to pick up, shown in an overlay), plus the
// readable overlay logic. Restraint: what is withheld scares more than what is
// stated. By the end of the floor the player knows one concrete thing (the
// father's "cure" is what makes the dead rise) and has a reason to go down.

const NOTES = {
  intro: {
    title: 'Folded note, foyer floor',
    body: `We were told the house had stood empty since the winter.

The chain on the front door is fastened from the inside.

If you are reading this and you are not one of us: go back up while the stair still answers.`,
  },
  dining: {
    title: 'Diary page, dining room',
    body: `Mother laid the table for six again tonight.

There have been five of us since the spring. She will not be told otherwise, and Father has stopped correcting her.

The meat had turned. We ate it anyway. We are always so hungry now.`,
  },
  kitchen: {
    title: 'Note pinned above the basin',
    body: `He keeps the cellar locked. He says the cold down there slows it, that the others are only sleeping.

I heard one of them sleeping last night. It was scratching to be let further down, not up.

Do not open the pantry. Whatever the doctor brought back from below is not finished with it.`,
  },
  parlor: {
    title: 'Letter, never sent',
    body: `Dearest Anne,

Eleanor will not wake. Her skin has gone the grey of the wallpaper and her breath smells of the cellar.

Edward swears he can mend her. He has been a physician thirty years. I have never once seen his hands shake until now.`,
  },
  bath: {
    title: "Clinician's record, water-stained",
    body: `SUBJECT 3. Day 9.

Tissue necrotic to the second knuckle. No pulse. Responsive.

It turns toward my voice. It opens its mouth when I say its name.

The reagent does not cure the rot. The reagent teaches the rot to keep the body walking. God help me, I have written that sentence and it is true.`,
  },
  master: {
    title: 'Confession, master bedroom',
    body: `I brought her back.

God forgive me, the thing that sat up on the table was wearing my daughter's face and none of her warmth, and when it reached for me I was glad, I was so glad, because it moved.

The others followed. They always follow the first one down. I have taken the study key from the lock so that no one finishes what I started.

It is in my coat. It is too late for the rest of us.`,
  },
  study: {
    title: 'Last page, study desk',
    body: `If the key is in your hand then I am already among them.

Everything began in the cellar and everything ends there. The first patient is still down there. So is the source. So is the cold.

Take the shotgun. Take the cellar key from the drawer. Go down and put it out, all of it, before it learns the way upstairs.

Do not let it hear you on the steps.`,
  },
  backhall: {
    title: 'Photograph, back hall',
    body: `A family portrait. Six faces. Someone has scratched the eyes from every one of them but the smallest child, who is smiling.

On the back, in a child's hand: WE ARE ALL HOME NOW.`,
  },
  nursery: {
    title: 'Words gouged beside the sealed door',
    body: `We nailed this door shut from the hall side.

Thomas stopped answering on the fourth day. Something answers now when we knock.

It uses his voice. It is getting better at it.`,
  },
};

export class Story {
  constructor() {
    this.overlay = document.getElementById('noteOverlay');
    this.titleEl = document.getElementById('noteTitle');
    this.bodyEl = document.getElementById('noteBody');
    this.open = false;
    this._onClose = null;
    this._keyHandler = (e) => {
      if (!this.open) return;
      if (e.code === 'KeyE' || e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); this.hide(); }
    };
    window.addEventListener('keydown', this._keyHandler, true);
  }

  isOpen() { return this.open; }

  hasNote(id) { return !!NOTES[id]; }

  showNote(id) {
    const n = NOTES[id];
    if (!n) return;
    this.titleEl.textContent = n.title;
    this.bodyEl.innerHTML = n.body.split('\n\n').map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
    this.overlay.classList.add('show');
    this.open = true;
    if (this._onOpen) this._onOpen(id);
  }

  hide() {
    this.overlay.classList.remove('show');
    this.open = false;
    if (this._onClose) this._onClose();
  }

  set onOpen(fn) { this._onOpen = fn; }
  set onClose(fn) { this._onClose = fn; }
}

export const NOTE_COUNT = Object.keys(NOTES).length;
