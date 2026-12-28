// ─────────────────────────────────────────────────────────────────────────────
// client/managers/InputManager.js
// Keyboard, mouse and thumb-stick input — queried each frame by the game loop.
// Uses a Set for keys so multiple simultaneous presses work cleanly.
// ─────────────────────────────────────────────────────────────────────────────

export class InputManager {
  constructor() {
    this._keys      = new Set();
    this._interact  = false; // Consumed once per E press
    this.mouseX     = window.innerWidth  / 2;
    this.mouseY     = window.innerHeight / 2;

    this._look      = { x: 0, y: 0, zoom: 0 };

    window.addEventListener('keydown',   e => this._onKeyDown(e));
    window.addEventListener('keyup',     e => this._keys.delete(e.code));
    this._stick     = { x: 0, y: 0, run: false }; // set by TouchControls

    window.addEventListener('pointerdown', e => { this._dragging = e.pointerType !== 'touch' && e.target.id === 'game-canvas'; });
    window.addEventListener('pointerup',   () => { this._dragging = false; });
    window.addEventListener('wheel',       e => { this._look.zoom += e.deltaY; }, { passive: true });
    window.addEventListener('blur',      () => this._keys.clear()); // no key stays stuck
    window.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return; // see TouchControls
      if (e.buttons && this._dragging) {
        this._look.x += e.movementX;
        this._look.y += e.movementY;
      }
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });
  }

  /** Mouse travel while dragging, and wheel travel, since the last call */
  consumeLook() {
    const look = this._look;
    this._look = { x: 0, y: 0, zoom: 0 };
    return look;
  }

  addLook(x, y, zoom) {
    this._look.x += x;
    this._look.y += y;
    this._look.zoom += zoom;
  }

  /** x and y from -1 to 1; a small push is a slow walk */
  setStick(x, y, run) { this._stick = { x, y, run }; }

  /** The same as pressing E */
  pressInteract() { this._interact = true; }

  isRunning() {
    return this._stick.run || this._keys.has('ShiftLeft') || this._keys.has('ShiftRight');
  }

  _onKeyDown(e) {
    // Typing in a text field (name entry) is not gameplay input
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    this._keys.add(e.code);

    if (e.code === 'KeyE') {
      this._interact = true;
    }

    if (e.code === 'Escape') {
      document.dispatchEvent(new CustomEvent('game:dismiss'));
    }

    if (e.code === 'Space' || e.code.startsWith('Arrow')) {
      e.preventDefault();
    }
  }

  /**
   * Returns a normalized {x, y} movement vector.
   * y: negative = forward (W / ↑), positive = backward (S / ↓)
   * x: negative = left (A / ←), positive = right (D / →)
   */
  getMovementDirection() {
    if (this._stick.x || this._stick.y) return { x: this._stick.x, y: this._stick.y };
    let x = 0, y = 0;
    if (this._keys.has('KeyW') || this._keys.has('ArrowUp'))    y -= 1;
    if (this._keys.has('KeyS') || this._keys.has('ArrowDown'))  y += 1;
    if (this._keys.has('KeyA') || this._keys.has('ArrowLeft'))  x -= 1;
    if (this._keys.has('KeyD') || this._keys.has('ArrowRight')) x += 1;
    // Normalize diagonal so player doesn't run faster on diagonals
    if (x !== 0 && y !== 0) { x *= 0.7071; y *= 0.7071; }
    return { x, y };
  }

  /**
   * Returns true if E was pressed since last call — consumes the press.
   */
  consumeInteract() {
    const v   = this._interact;
    this._interact = false;
    return v;
  }
}
