// ─────────────────────────────────────────────────────────────────────────────
// client/components/CinematicIntro.js
// The first thing every player experiences.
//
// This is not a loading screen. It is an arrival.
// The world does not give you a menu. It receives you — slowly, deliberately.
//
// Full timeline (all times from start() call):
//
//   0.0s  — Black veil covers everything. World renders behind it.
//   0.0s  — Camera is at ground level: (0, 1.5, 5). Looking straight ahead.
//           Player feels like they're emerging from beneath the ground.
//   0.8s  — Veil begins fading to transparent (takes 2.4s to clear fully).
//   1.4s  — Camera begins its slow rise (6.5s to reach normal height).
//           It does not rush. This world does not rush.
//   2.6s  — First whisper fades in: "You have arrived."
//           No box. No UI. Just text over the waking world.
//   5.4s  — First whisper fades out.
//   5.9s  — Second whisper: "The world does not yet know what to make of you."
//   9.2s  — Second whisper fades out.
//   9.6s  — Camera settles into normal position. Override released.
//   9.8s  — Gate lamp brightens (world's first acknowledgement of you).
//  10.2s  — Intro complete. Player has full control.
//
// Skip: After 4 seconds, any keypress accelerates to done in 1.2s.
//
// Camera override: sets window.__game.cameraOverride = true during the
// sequence. The game loop checks this flag before updating camera position.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { timeline, animateValue, fadeTo, fadeIn, fadeOut, easeOut, easeInOut, TIMING } from '../utils/Transitions.js';

// ── Whisper copy ──────────────────────────────────────────────────────────────
const WHISPER_1 = 'You have arrived.';
const WHISPER_2 = 'The world does not yet know what to make of you.';

// ── Camera positions ──────────────────────────────────────────────────────────
// Player spawns at (0, 0, 0). Camera normally follows at CAM_OFFSET (0, 5.5, 11).
// Cinematic starts much lower and closer — intimate, ground-level.
const CAM_START  = new THREE.Vector3(0, 1.5,  5);    // near-ground, close
const CAM_NORMAL = new THREE.Vector3(0, 5.5, 11);    // matches CAM_OFFSET in main.js

// Camera look-at target arc
const LOOK_START  = new THREE.Vector3(0, 0.6, 0);   // looking at ground level
const LOOK_NORMAL = new THREE.Vector3(0, 1.3, 0);   // normal player lookAt offset

// ── Timing ────────────────────────────────────────────────────────────────────
const SKIP_ELIGIBLE_MS = 4000;  // Player may skip after 4s
const SKIP_DURATION_MS = 1200;  // Skip transition takes 1.2s

export class CinematicIntro {
  /**
   * @param {function} onComplete — called when intro ends or is skipped
   */
  constructor(onComplete) {
    this._onComplete   = onComplete;
    this._active       = false;
    this._startTime    = 0;
    this._cancelTimeline = null;
    this._cancelCamRise  = null;
    this._cancelVeil     = null;

    // Build DOM elements
    this._veilEl   = null;
    this._line1El  = null;
    this._line2El  = null;
    this._skipEl   = null;
    this._buildDOM();

    // Skip handler — bound once so removeEventListener works
    this._skipHandler = (e) => {
      if (!this._active) return;
      if (e.type === 'keydown' && ['Escape', 'Space', 'Enter'].includes(e.code)) return; // ignore gameplay keys that might fire accidentally
      const elapsed = Date.now() - this._startTime;
      if (elapsed >= SKIP_ELIGIBLE_MS) this._skip();
    };
  }

  // ── DOM construction ──────────────────────────────────────────────────────

  _buildDOM() {
    // ── Styles (scoped to this component) ──────────────────────────────────────
    const style = document.createElement('style');
    style.textContent = `
      /* ── Black veil ─────────────────────────────────────────────────────────── */
      #ci-veil {
        position: fixed;
        inset: 0;
        background: #04030c;
        pointer-events: none;
        z-index: 210;
        opacity: 1;
      }

      /* ── Whisper lines ───────────────────────────────────────────────────────── */
      #ci-overlay {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 16px;
        pointer-events: none;
        z-index: 205;
      }

      .ci-line {
        font-family: 'EB Garamond', Georgia, serif;
        font-size: 1.08rem;
        font-style: italic;
        letter-spacing: 0.03em;
        line-height: 1.95;
        text-align: center;
        max-width: 540px;
        padding: 0 48px;
        opacity: 0;
      }

      /* ── Skip hint ───────────────────────────────────────────────────────────── */
      #ci-skip-hint {
        position: fixed;
        bottom: 32px;
        right: 36px;
        font-family: 'Inter', sans-serif;
        font-size: 0.52rem;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        color: rgba(255, 248, 235, 0);
        pointer-events: none;
        z-index: 215;
        transition: color 0.6s ease;
      }
      #ci-skip-hint.visible {
        color: rgba(255, 248, 235, 0.18);
      }
    `;
    document.head.appendChild(style);

    // ── Veil (black overlay that fades out as world appears) ────────────────────
    this._veilEl = document.createElement('div');
    this._veilEl.id = 'ci-veil';
    document.body.appendChild(this._veilEl);

    // ── Text overlay ────────────────────────────────────────────────────────────
    const overlay = document.createElement('div');
    overlay.id = 'ci-overlay';

    this._line1El = document.createElement('div');
    this._line1El.className = 'ci-line';
    this._line1El.style.color = 'rgba(255, 248, 235, 0.78)';

    this._line2El = document.createElement('div');
    this._line2El.className = 'ci-line';
    this._line2El.style.color = 'rgba(255, 248, 235, 0.62)';

    overlay.appendChild(this._line1El);
    overlay.appendChild(this._line2El);
    document.body.appendChild(overlay);
    this._overlayEl = overlay;

    // ── Skip hint ────────────────────────────────────────────────────────────────
    this._skipEl = document.createElement('div');
    this._skipEl.id = 'ci-skip-hint';
    this._skipEl.textContent = 'any key to continue';
    document.body.appendChild(this._skipEl);
  }

  // ── Start ─────────────────────────────────────────────────────────────────

  /**
   * Begin the cinematic. Call after requestAnimationFrame(gameLoop) is running
   * so the world renders behind the veil as it fades.
   */
  start() {
    this._active    = true;
    this._startTime = Date.now();

    // Lock camera to cinematic control
    window.__game.cameraOverride = true;

    // Set initial camera to ground level
    const cam = window.__game?.camera;
    if (cam) {
      cam.position.copy(CAM_START);
      cam.lookAt(LOOK_START);
    }

    // Populate text content
    this._line1El.textContent = WHISPER_1;
    this._line2El.textContent = WHISPER_2;

    // ── Timeline ────────────────────────────────────────────────────────────────
    this._cancelTimeline = timeline([
      // Veil begins fading (world appears beneath)
      { at: 800,  fn: () => this._fadeVeilOut() },

      // Camera begins rising from ground level to normal height
      { at: 1400, fn: () => this._riseCamera() },

      // Skip hint appears
      { at: SKIP_ELIGIBLE_MS, fn: () => this._skipEl?.classList.add('visible') },

      // Whisper 1 fades in
      { at: 2600, fn: () => fadeIn(this._line1El, TIMING.DELIBERATE) },

      // Whisper 1 fades out
      { at: 5400, fn: () => fadeOut(this._line1El, TIMING.EMOTIONAL) },

      // Whisper 2 fades in
      { at: 5900, fn: () => fadeIn(this._line2El, TIMING.DELIBERATE) },

      // Whisper 2 fades out
      { at: 9200, fn: () => fadeOut(this._line2El, TIMING.EMOTIONAL) },

      // Gate lamp brightens — the world's invitation
      { at: 9800, fn: () => window.__game?.atm?.spikeBloom?.(0.9, 2200) },

      // Finish
      { at: 10200, fn: () => this._finish() },
    ]);

    // Skip listeners
    window.addEventListener('keydown',   this._skipHandler, { passive: true });
    window.addEventListener('pointerup', this._skipHandler, { passive: true });
  }

  // ── Camera rise ───────────────────────────────────────────────────────────

  /**
   * Animate camera from ground level (CAM_START) to normal position (CAM_NORMAL).
   * Duration: 6.5s — deliberate, not cinematic flash.
   * The world rises toward you, not the other way around.
   */
  _riseCamera() {
    const cam = window.__game?.camera;
    if (!cam) return;

    const pos  = new THREE.Vector3();
    const look = new THREE.Vector3();

    this._cancelCamRise = animateValue(0, 1, 6500, (t) => {
      pos.lerpVectors(CAM_START, CAM_NORMAL, t);
      look.lerpVectors(LOOK_START, LOOK_NORMAL, t);
      cam.position.copy(pos);
      cam.lookAt(look.x, look.y, look.z);
    }, () => {
      // Release camera — game loop takes over
      window.__game.cameraOverride = false;
    }, easeOut);
  }

  // ── Veil ─────────────────────────────────────────────────────────────────

  _fadeVeilOut() {
    this._cancelVeil = fadeTo(this._veilEl, 0, 2400, () => {
      this._veilEl?.remove();
      this._veilEl = null;
    });
  }

  // ── Skip ──────────────────────────────────────────────────────────────────

  /**
   * Soft-skip: accelerate all animations to done over SKIP_DURATION_MS.
   * The world doesn't blink — it still fades in, just faster.
   */
  _skip() {
    if (!this._active) return;

    // Cancel all pending sequence steps
    this._cancelTimeline?.();
    this._cancelCamRise?.();

    // Hide skip hint
    this._skipEl?.classList.remove('visible');

    // Snap camera to normal position and release
    const cam = window.__game?.camera;
    if (cam) {
      cam.position.copy(CAM_NORMAL);
      cam.lookAt(LOOK_NORMAL.x, LOOK_NORMAL.y, LOOK_NORMAL.z);
    }
    window.__game.cameraOverride = false;

    // Fade out all remaining text
    fadeOut(this._line1El, TIMING.FAST);
    fadeOut(this._line2El, TIMING.FAST);

    // Fade out veil quickly if still present
    if (this._veilEl) {
      this._cancelVeil?.();
      fadeTo(this._veilEl, 0, TIMING.NORMAL, () => {
        this._veilEl?.remove();
        this._veilEl = null;
      });
    }

    // Brief pause so the skip doesn't feel like a crash
    setTimeout(() => this._finish(), SKIP_DURATION_MS);
  }

  // ── Finish ────────────────────────────────────────────────────────────────

  _finish() {
    if (!this._active) return;
    this._active = false;

    // Remove listeners
    window.removeEventListener('keydown',   this._skipHandler);
    window.removeEventListener('pointerup', this._skipHandler);

    // Make sure camera is released
    window.__game.cameraOverride = false;

    // Clean up DOM after any remaining CSS transitions
    const cleanup = () => {
      this._overlayEl?.remove();
      this._skipEl?.remove();
      this._veilEl?.remove();
    };
    setTimeout(cleanup, TIMING.DELIBERATE);

    // Hand control to game
    this._onComplete?.();
  }
}
