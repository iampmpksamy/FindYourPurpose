// ─────────────────────────────────────────────────────────────────────────────
// client/ui/ConnectionNotice.js
// Tells the player when the world stops answering, and when it is back.
// ─────────────────────────────────────────────────────────────────────────────

const SHOW_AFTER_MS = 1500; // a short drop heals by itself; don't alarm anyone

export class ConnectionNotice {
  constructor() {
    this._el    = document.getElementById('connection-notice');
    this._timer = null;
  }

  lost() {
    this._timer ??= setTimeout(() => this._el.classList.add('visible'), SHOW_AFTER_MS);
  }

  restored() {
    clearTimeout(this._timer);
    this._timer = null;
    this._el.classList.remove('visible');
  }
}
