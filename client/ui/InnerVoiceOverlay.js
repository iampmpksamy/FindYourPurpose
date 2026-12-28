// ─────────────────────────────────────────────────────────────────────────────
// client/ui/InnerVoiceOverlay.js
// The philosophical inner voice system. When it fires, the world dims
// and text appears slowly in the centre of the screen.
//
// Design intent:
//  · This is NOT a popup. It IS the world speaking directly to you.
//  · The player cannot skip it — they must witness it.
//  · Text fades in as a whole after the world dims (a thought crystallising,
//    not someone speaking — intentionally different from dialogue typewriter).
//  · Auto-dismisses after reading time (character count × base rate).
//  · The overlay dims to ~90% — the world is still barely visible underneath,
//    a reminder that it is still waiting.
// ─────────────────────────────────────────────────────────────────────────────

import { voice } from '../audio/Voice.js';

const MS_PER_CHAR     = 48;    // reading-time ms per character
const MIN_DISPLAY_MS  = 7000;  // always show for at least 7 s
const DIM_DURATION_MS = 1400;  // time for background to reach full dimness
const TEXT_FADE_IN_MS = 1200;  // CSS color transition duration on #inner-voice-text

export class InnerVoiceOverlay {
  constructor() {
    this._overlay   = document.getElementById('inner-voice-overlay');
    this._textEl    = document.getElementById('inner-voice-text');
    this._active    = false;
    this._cancelled = false;
    this._onDone    = null;

    // All four timers tracked so cancel() can stop any point in the sequence
    this._dimTimer   = null; // delay before text reveal
    this._readTimer  = null; // auto-dismiss after reading time
    this._outTimer   = null; // delay before un-dimming
    this._undimTimer = null; // delay before removing overlay (nested in _dismiss)
  }

  // ── Show ─────────────────────────────────────────────────────────────────

  /**
   * @param {string}   text   — philosophical message from inner_voice.json
   * @param {function} onDone — called when overlay fully dismisses
   */
  show(text, onDone) {
    if (this._active) return;
    this._active    = true;
    this._cancelled = false;
    this._onDone    = onDone;

    this._textEl.textContent = text;
    this._textEl.classList.remove('revealed');

    // Step 1: make overlay visible but still transparent (opacity: 0 → 1 via CSS)
    this._overlay.classList.remove('dimming');
    this._overlay.classList.add('visible');

    // Double rAF — let the browser paint the visible (transparent) state first,
    // then add dimming so the background CSS transition fires from 0 → 0.9.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        // Step 2: dim the world — CSS transition: background 1.4s ease
        this._overlay.classList.add('dimming');

        // Step 3: reveal text after the world has dimmed
        this._dimTimer = setTimeout(() => {
          if (this._cancelled) return;
          this._textEl.classList.add('revealed');
          voice.speak(text, 'inner');

          // Step 4: auto-dismiss after reading time
          const readMs = Math.max(MIN_DISPLAY_MS, text.length * MS_PER_CHAR);
          const finish = () => {
            if (this._cancelled) return;
            if (voice.speaking) this._readTimer = setTimeout(finish, 400); // let the voice finish
            else this._dismiss();
          };
          this._readTimer = setTimeout(finish, readMs);
        }, DIM_DURATION_MS);
      });
    });
  }

  // ── Cancel (PurposeReveal takes absolute priority) ───────────────────────

  cancel() {
    if (!this._active) return;
    voice.stop();
    this._clearTimers();
    this._cancelled = true;
    this._active    = false;
    this._textEl.classList.remove('revealed');
    this._overlay.classList.remove('dimming', 'visible');
    this._onDone = null;
  }

  // ── Internal dismiss sequence ─────────────────────────────────────────────

  _dismiss() {
    // 1. Fade text out (CSS color 1.2s transition fires when class removed)
    this._textEl.classList.remove('revealed');

    // 2. After text has faded, start un-dimming the world
    this._outTimer = setTimeout(() => {
      this._overlay.classList.remove('dimming'); // background 1.4s ease fires

      // 3. After world has returned, hide the overlay itself
      this._undimTimer = setTimeout(() => {
        this._overlay.classList.remove('visible');
        this._active = false;
        const cb = this._onDone;
        this._onDone = null;
        cb?.(); // notify UIManager — plays queued voice if any
      }, DIM_DURATION_MS);
    }, TEXT_FADE_IN_MS + 200);
  }

  _clearTimers() {
    clearTimeout(this._dimTimer);
    clearTimeout(this._readTimer);
    clearTimeout(this._outTimer);
    clearTimeout(this._undimTimer);
  }
}
