// ─────────────────────────────────────────────────────────────────────────────
// client/ui/EmoteBar.js
// Five wordless gestures: the only way players speak to each other directly.
// Keys 1–5, or the buttons in the corner. Also holds the "leave a note" button.
// ─────────────────────────────────────────────────────────────────────────────

import { t } from '../i18n.js';

export const GESTURES = ['wave', 'nod', 'point', 'pause', 'sit']; // in key order

export class EmoteBar {
  /** @param {{ canAct(): boolean, onEmote(name), onNote() }} actions */
  constructor({ canAct, onEmote, onNote }) {
    this._el = document.getElementById('emote-bar');
    GESTURES.forEach((name, i) => {
      const button = document.createElement('button');
      const key = document.createElement('kbd'), label = document.createElement('span');
      button.type = 'button';
      key.textContent = String(i + 1);
      label.dataset.i18n = `emote.${name}`;
      label.textContent = t(`emote.${name}`);
      button.append(key, label);
      button.addEventListener('click', () => { button.blur(); if (canAct()) onEmote(name); });
      this._el.insertBefore(button, this._el.lastElementChild);
    });
    const note = document.getElementById('note-button');
    note.addEventListener('click', () => { note.blur(); if (canAct()) onNote(); });

    // On a phone the buttons fold away behind one
    const toggle = document.getElementById('emote-toggle');
    toggle.addEventListener('click', (e) => { e.stopPropagation(); toggle.blur(); this._el.classList.toggle('open'); });
    this._el.addEventListener('click', () => this._el.classList.remove('open'));

    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement || !canAct()) return;
      const gesture = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
      if (gesture) onEmote(GESTURES[gesture[1] - 1]);
      if (e.code === 'KeyN') { e.preventDefault(); onNote(); }
    });
  }

  show() { this._el.classList.add('visible'); }
}
