// ─────────────────────────────────────────────────────────────────────────────
// client/ui/PurposeReveal.js
// The climactic Purpose Reveal ceremony.
//
// Design intent:
//  · This is the most significant moment in the game. Treat it as sacred.
//  · Screen fades to near-black first. The world disappears.
//  · Text appears in a precise sequence with long pauses between each element.
//  · The aura color blooms behind the role name — player-specific, never the same.
//  · The statement is the last thing revealed. It should feel earned.
//  · Player must press any key to return. This forces them to sit with it.
//
// Reveal sequence (timings approximate):
//   0.0s — Blackout begins
//   2.0s — Archetype label fades in
//   3.8s — Role name appears
//   5.0s — Aura color blooms
//   6.5s — Purpose statement fades in
//   9.0s — "Press any key" hint appears
//   ∞    — Waits for keypress, then fades back to world
// ─────────────────────────────────────────────────────────────────────────────

import { voice } from '../audio/Voice.js';

/** Convert 6-digit hex color to {r, g, b} integers */
function hexToRGB(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

export class PurposeReveal {
  constructor() {
    this._container   = document.getElementById('purpose-reveal');
    this._archetypeEl = document.getElementById('purpose-archetype-label');
    this._roleNameEl  = document.getElementById('purpose-role-name');
    this._auraEl      = document.getElementById('purpose-aura-bloom');
    this._statementEl = document.getElementById('purpose-statement');
    this._hintEl      = document.getElementById('purpose-continue-hint');

    this._active     = false;
    this._onDone     = null;
    this._timers     = [];

    // Keypress dismiss — registered during reveal
    this._keyHandler = null;
  }

  // ── Show ─────────────────────────────────────────────────────────────────

  /**
   * @param {object}   data   — { display, archetype, statement, auraColor, role }
   * @param {function} onDone — called when player acknowledges and world returns
   */
  show(data, onDone) {
    if (this._active) return;
    this._active = true;
    this._onDone = onDone;

    const { display, archetype, statement, auraColor } = data;

    // Reset all elements to transparent
    this._reset();

    // Populate text
    this._archetypeEl.textContent = archetype  || '';
    this._roleNameEl.textContent  = display    || '';
    this._statementEl.textContent = statement  || '';

    // Show container
    this._container.classList.add('visible');

    // Reveal sequence
    this._after(0,    () => this._container.classList.add('blackout'));
    this._after(2000, () => this._archetypeEl.classList.add('shown'));
    this._after(3800, () => this._roleNameEl.classList.add('shown'));
    this._after(5000, () => this._bloomAura(auraColor));
    this._after(6500, () => {
      this._statementEl.classList.add('shown');
      voice.speak(statement, 'inner');
    });
    this._after(9000, () => {
      this._hintEl.classList.add('shown');
      this._listenForDismiss();
    });
  }

  // ── Aura bloom ────────────────────────────────────────────────────────────

  _bloomAura(hexColor) {
    if (!hexColor) return;
    const { r, g, b } = hexToRGB(hexColor);
    this._auraEl.style.background  = `rgba(${r}, ${g}, ${b}, 0.10)`;
    this._auraEl.style.boxShadow   = `0 0 120px 60px rgba(${r}, ${g}, ${b}, 0.22)`;
    this._auraEl.style.transition  = 'background 3.5s ease, box-shadow 3.5s ease';
  }

  // ── Dismiss (keypress) ────────────────────────────────────────────────────

  _listenForDismiss() {
    this._keyHandler = () => this._dismiss();
    window.addEventListener('keydown', this._keyHandler, { once: true });
    // Also allow click
    this._container.addEventListener('click', this._keyHandler, { once: true });
  }

  _dismiss() {
    voice.stop();
    if (this._keyHandler) {
      window.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }

    // Fade everything out
    this._archetypeEl.classList.remove('shown');
    this._roleNameEl.classList.remove('shown');
    this._statementEl.classList.remove('shown');
    this._hintEl.classList.remove('shown');
    this._auraEl.style.boxShadow  = 'none';
    this._auraEl.style.background = 'transparent';

    // Un-blackout
    setTimeout(() => {
      this._container.classList.remove('blackout');
      setTimeout(() => {
        this._container.classList.remove('visible');
        this._active = false;
        const cb = this._onDone;
        this._onDone = null;
        cb?.();
      }, 2200);
    }, 800);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  _reset() {
    this._archetypeEl.classList.remove('shown');
    this._roleNameEl.classList.remove('shown');
    this._statementEl.classList.remove('shown');
    this._hintEl.classList.remove('shown');
    this._container.classList.remove('blackout');
    this._auraEl.style.boxShadow  = 'none';
    this._auraEl.style.background = 'transparent';
    this._clearTimers();
  }

  _after(ms, fn) {
    this._timers.push(setTimeout(fn, ms));
  }

  _clearTimers() {
    this._timers.forEach(clearTimeout);
    this._timers = [];
  }
}
