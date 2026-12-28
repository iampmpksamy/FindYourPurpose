// ─────────────────────────────────────────────────────────────────────────────
// client/ui/NoteUI.js
// A slip of paper: for writing a note, and for reading someone else's.
// ─────────────────────────────────────────────────────────────────────────────

import { t, letters } from '../i18n.js';
import { voice } from '../audio/Voice.js';

const MAX = 80; // THRESHOLDS.NOTE_MAX_CHARS

export class NoteUI {
  /** @param {{ onWrite(text), onRead(noteId, durationMs), onReport(noteId) }} actions */
  constructor(actions) {
    this._actions = actions;
    this._el      = document.getElementById('note-panel');
    this._read    = document.getElementById('note-read');
    this._write   = document.getElementById('note-write');
    this._text    = document.getElementById('note-text');
    this._input   = document.getElementById('note-input');
    this._count   = document.getElementById('note-count');
    this._error   = document.getElementById('note-error');
    this._remove  = document.getElementById('note-report');
    this._note    = null;

    this._write.addEventListener('submit', (e) => { e.preventDefault(); this._submit(); });
    this._input.addEventListener('input', () => this._updateCount());
    this._remove.addEventListener('click', () => { this._actions.onReport(this._note.noteId); this.close(); });
    for (const b of this._el.querySelectorAll('[data-note-close]')) b.addEventListener('click', () => this.close());

    window.addEventListener('keydown', (e) => { // capture: before the game sees the key
      if (!this.isOpen()) return;
      e.stopImmediatePropagation();
      if (e.code === 'Escape' || (this._note && e.code === 'KeyE' && !e.repeat)) { e.preventDefault(); this.close(); }
      if (e.key === 'Enter' && e.target === this._input && !e.isComposing) { e.preventDefault(); this._submit(); }
    }, true);
  }

  isOpen() { return this._el.classList.contains('open'); }

  openRead(note) {
    this._note = note;
    this._openedAt = Date.now();
    this._text.textContent = note.text;
    this._remove.textContent = t(note.mine ? 'note.remove' : 'note.report');
    this._show(true);
    voice.speak(note.text, 'inner');
    this._read.querySelector('[data-note-close]').focus();
  }

  openWrite() {
    this._note = null;
    this._error.textContent = '';
    this._show(false);
    this._updateCount();
    this._input.focus();
  }

  close() {
    if (this._note) {
      voice.stop();
      this._actions.onRead(this._note.noteId, Date.now() - this._openedAt);
    }
    this._note = null;
    this._el.classList.remove('open');
    document.body.classList.remove('menu-open');
    document.activeElement?.blur();
  }

  /** The server accepted or refused what was written */
  onResult(error) {
    if (!error) {
      this._input.value = '';
      if (this.isOpen() && !this._note) this.close();
    } else {
      this._error.textContent = t(`note.error.${error}`);
    }
  }

  _submit() {
    const text = this._input.value.trim();
    if (!text) { this.onResult('empty'); return; }
    this._error.textContent = '';
    this._actions.onWrite(text);
  }

  _show(reading) {
    this._read.hidden = !reading;
    this._write.hidden = reading;
    this._el.classList.add('open');
    document.body.classList.add('menu-open');
  }

  _updateCount() {
    // The limit is in characters as the server counts them; never cut a letter in half
    if (this._input.value.length > MAX) {
      let kept = '';
      for (const letter of letters(this._input.value)) {
        if (kept.length + letter.length > MAX) break;
        kept += letter;
      }
      this._input.value = kept;
    }
    this._count.textContent = `${this._input.value.length} / ${MAX}`;
  }
}
