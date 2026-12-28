// ─────────────────────────────────────────────────────────────────────────────
// client/ui/TouchControls.js
// Playing with two thumbs. Left side: a stick that appears where the thumb
// lands. Right side: drag to look, pinch to zoom. One button does what E does.
// ─────────────────────────────────────────────────────────────────────────────

import { translatePage } from '../i18n.js';

const RADIUS   = 52;   // px the thumb travels for full speed
const RUN_AT   = 1.35; // pushed this far past full speed, the player runs
const DEADZONE = 0.16;

/** True once the player has a touch screen in use; styles hang on body.touch */
export const isTouch = () => document.body.classList.contains('touch');

export class TouchControls {
  /** @param {InputManager} input */
  constructor(input) {
    this._input = input;
    this._stick = null;          // { id, x, y } where the left thumb went down
    this._looks = new Map();     // pointerId → last { x, y } on the right side
    this._base = document.getElementById('touch-stick');
    this._knob = this._base.firstElementChild;
    this._canvas = document.getElementById('game-canvas');

    if (window.matchMedia('(pointer: coarse)').matches) this._enable();
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this._enable(); }, true);

    this._canvas.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove',   (e) => this._move(e));
    window.addEventListener('pointerup',     (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e));
    window.addEventListener('blur', () => this.release());
    this._canvas.addEventListener('contextmenu', (e) => { if (isTouch()) e.preventDefault(); });

    this._action = document.getElementById('touch-action');
    this._action.addEventListener('click', () => { this._action.blur(); input.pressInteract(); });
  }

  /** Lets go of everything, e.g. when a dialogue opens under the thumb */
  release() {
    this._stick = null;
    this._looks.clear();
    this._base.classList.remove('visible');
    this._input.setStick(0, 0, false);
  }

  _enable() {
    if (isTouch()) return;
    document.body.classList.add('touch');
    translatePage(); // hints that mention keys change
  }

  _down(e) {
    if (e.pointerType !== 'touch') return;
    if (!this._stick && e.clientX < window.innerWidth * 0.45) {
      this._stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this._base.style.left = `${e.clientX}px`;
      this._base.style.top  = `${e.clientY}px`;
      this._knob.style.transform = 'none';
      this._base.classList.add('visible');
    } else {
      this._looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
  }

  _move(e) {
    if (this._stick?.id === e.pointerId) {
      const dx = (e.clientX - this._stick.x) / RADIUS, dy = (e.clientY - this._stick.y) / RADIUS;
      const push = Math.hypot(dx, dy), scale = push > 1 ? 1 / push : 1;
      this._knob.style.transform = `translate(${dx * scale * RADIUS}px, ${dy * scale * RADIUS}px)`;
      this._base.classList.toggle('running', push > RUN_AT);
      if (push < DEADZONE) this._input.setStick(0, 0, false);
      else this._input.setStick(dx * scale, dy * scale, push > RUN_AT);
      return;
    }

    const last = this._looks.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    if (this._looks.size === 1) {
      this._input.addLook(now.x - last.x, now.y - last.y, 0);
    } else { // pinch
      const other = [...this._looks].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(last.x - other.x, last.y - other.y), after = Math.hypot(now.x - other.x, now.y - other.y);
      this._input.addLook(0, 0, (before - after) * 3);
    }
    this._looks.set(e.pointerId, now);
  }

  _up(e) {
    this._looks.delete(e.pointerId);
    if (this._stick?.id !== e.pointerId) return;
    this._stick = null;
    this._base.classList.remove('visible', 'running');
    this._input.setStick(0, 0, false);
  }
}
