// ─────────────────────────────────────────────────────────────────────────────
// client/ui/InteractionIndicator.js
// World-anchored "Press E" indicator shown when player is near an NPC.
// Positioned each frame by main.js projecting the NPC's world position to screen.
//
// Design intent:
//  · Minimal. Just a softly pulsing key outline.
//  · Positioned above the NPC's head in screen-space.
//  · Disappears the moment dialogue opens (UIManager.isLocked() check).
//  · No text labels needed — the visual proximity is the message.
// ─────────────────────────────────────────────────────────────────────────────

import { t } from '../i18n.js';

export class InteractionIndicator {
  constructor() {
    this._el      = document.getElementById('interaction-indicator');
    this._hint    = document.getElementById('interact-hint');
    this._visible = false;
  }

  /**
   * Show the indicator at screen coordinates.
   * @param {number} screenX — pixels from left
   * @param {number} screenY — pixels from top
   */
  show(screenX, screenY, hint = 'hint.approach') {
    if (this._hint.dataset.i18n !== hint) {
      this._hint.dataset.i18n = hint;
      this._hint.textContent = t(hint);
    }
    this._el.style.left = `${screenX}px`;
    this._el.style.top  = `${screenY}px`;

    if (!this._visible) {
      this._visible = true;
      this._el.classList.add('visible');
    }
  }

  hide() {
    if (this._visible) {
      this._visible = false;
      this._el.classList.remove('visible');
    }
  }

  isVisible() { return this._visible; }
}
