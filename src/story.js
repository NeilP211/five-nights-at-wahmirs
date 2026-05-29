// story.js - the fractured account of what happened in Ashgrove manor, told
// through notes the player reads (E to pick up, shown in an overlay), plus the
// readable overlay logic. Restraint: what is withheld scares more than what is
// stated. By the end of the floor the player knows one concrete thing (the
// father's "cure" is what makes the dead rise) and has a reason to go down.

const NOTES = {
  intro: {
    title: 'Folded note, foyer floor',
    body: `If you have come in off the road looking for a place to sleep: do not.

This was a Wahmir house. Five of them. You will not have heard of us. We keep to ourselves, or we did.

The chain on the door is fastened from the inside. Not to keep you out. To keep them in. - C`,
  },
  dining: {
    title: 'Torn page, under the table',
    body: `Five of us at this table, every night, for longer than your kind has had names for the months.

Then someone brought the gummies home. Sweet. Bright as wet candy. We did not ask where they came from.

We should have asked.`,
  },
  kitchen: {
    title: 'Note pinned above the basin',
    body: `One each, they said. A treat. A little brightness in a long dark house.

I would not take mine. Something in the smell. The others laughed at me, Cumbert the careful, Cumbert the dull.

By the time the laughing changed I had hidden the rest of the jar. It was already too late.`,
  },
  parlor: {
    title: 'Scrawl across the wallpaper',
    body: `Jeyan was the one who kept us safe. Biggest of us, gentlest of us. Would stand in a doorway all night so the little ones could sleep.

Now it still stands in doorways. Now it comes through them.

If it rears back, it has chosen its line. Do not be standing on it.`,
  },
  bath: {
    title: 'Tinkerer\'s log, water-stained',
    body: `Sickle ran the lines in this house. Every wire, every signal, every voice carried room to room. It loved a clean channel.

The gummies took its mind out through the wires. It lives in the signal now. It hates a clean channel.

If your phone lies to you, that is Sickle. Do not trust the map. Clear it and start again.`,
  },
  master: {
    title: 'Confession, master bedroom',
    body: `Cumshas was the eldest. The one we all came home to.

Cumshas ate first. And then, smiling, fed the rest of us from its own hand, one by one, because it loved us and wanted us to feel what it felt.

We follow the eldest. We always have. We followed it down into this.`,
  },
  study: {
    title: 'The last thing Cumbert wrote',
    body: `If you are reading this you have the cellar key, which means you are close to out, which means I have a choice to make.

I could not save them. I have had a long time to learn that. But I can hold the door for you.

When you go down, do not look back at the warm light. It will be me, and I would rather you did not see what it costs.`,
  },
  backhall: {
    title: 'Photograph, back hall',
    body: `Five Wahmirs in the frame, posed stiff and proud. Someone has scratched the eyes from four of them.

The fifth, smallest, off to the side, still has its eyes. Under it, in careful hand: PEAL ALWAYS LISTENING.

Peal was the one who heard you coming up the road. It is still listening. It is on the line.`,
  },
  nursery: {
    title: 'Words gouged beside the sealed door',
    body: `We sealed this room from the hall side, the five of us, on the last clear night any of us had.

Whatever we left in here was small and it was ours and we could not do what needed doing.

Do not open it. Some doors are kindnesses.`,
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
