// ─────────────────────────────────────────────────────────────────────────────
// client/utils/Transitions.js
// All animation and timing utilities for the UI layer.
//
// Design rule: nothing in this game ever snaps.
// Every visual state change must travel through time — slowly, deliberately.
// These helpers are the shared language for that.
//
// Usage:
//   import { fadeTo, timeline, TIMING } from '../utils/Transitions.js';
//   fadeTo(el, 0, TIMING.SLOW, () => el.remove());
//   timeline([ { at: 0, fn: show }, { at: 800, fn: reveal } ]);
// ─────────────────────────────────────────────────────────────────────────────

// ── Timing presets ────────────────────────────────────────────────────────────
// Reference these rather than hardcoding ms values, so the game's emotional
// pacing can be adjusted globally from one place.
export const TIMING = {
  SNAP:       0,     // Reserved for genuine instant transitions only
  FLICKER:    80,    // Light effects (gate lamp pulse)
  FAST:       220,   // Cursor / indicator / notification
  NORMAL:     550,   // Standard UI transitions (dialogue show/hide)
  EMOTIONAL:  900,   // Choices fade, speaker name
  SLOW:      1350,   // InnerVoice dim, atmosphere shift
  DELIBERATE: 1800,  // Purpose Reveal elements
  CEREMONY:  2400,   // Blackout → role name → aura bloom
};

// ── Easing ────────────────────────────────────────────────────────────────────

/** Smooth hermite — feels unhurried, like breath */
export function easeInOut(t) {
  return t * t * (3 - 2 * t);
}

/** Fast start, slow settle — used for camera rise and blooms */
export function easeOut(t) {
  return 1 - Math.pow(1 - t, 3);
}

/** Slow start, fast finish — used for text reveals */
export function easeIn(t) {
  return t * t * t;
}

/** Sine-wave oscillation — used for pulsing, breathing */
export function easePulse(t) {
  return Math.sin(t * Math.PI);
}

// ── Core animation engine ─────────────────────────────────────────────────────

/**
 * Animate any numeric value from `from` to `to` over `durationMs`.
 * Calls `onUpdate(value, progress)` each frame.
 * Returns a cancel function — call it to stop mid-animation.
 *
 * @param {number}   from
 * @param {number}   to
 * @param {number}   durationMs
 * @param {function} onUpdate    (value: number, progress: number) => void
 * @param {function} [onComplete]
 * @param {function} [easingFn]   defaults to easeInOut
 * @returns {function}  cancel
 */
export function animateValue(from, to, durationMs, onUpdate, onComplete, easingFn = easeInOut) {
  if (durationMs <= 0) {
    onUpdate(to, 1);
    onComplete?.();
    return () => {};
  }

  const startTime = performance.now();
  let   rafId     = null;
  let   cancelled = false;

  const tick = (now) => {
    if (cancelled) return;

    const elapsed  = now - startTime;
    const raw      = Math.min(1, elapsed / durationMs);
    const eased    = easingFn(raw);
    const value    = from + (to - from) * eased;

    onUpdate(value, raw);

    if (raw < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      onComplete?.();
    }
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
  };
}

// ── Opacity helpers ───────────────────────────────────────────────────────────

/**
 * Fade an element to a target opacity over durationMs.
 * Reads current opacity from style so it can interrupt mid-fade.
 *
 * @param {HTMLElement} el
 * @param {number}      targetOpacity  0–1
 * @param {number}      durationMs
 * @param {function}    [onComplete]
 * @returns {function}  cancel
 */
export function fadeTo(el, targetOpacity, durationMs, onComplete) {
  if (!el) return () => {};

  const startOpacity = parseFloat(el.style.opacity ?? '1');

  return animateValue(startOpacity, targetOpacity, durationMs, (v) => {
    el.style.opacity = v;
  }, onComplete);
}

/**
 * Fade an element IN (opacity 0 → 1).
 * If element is display:none, sets to '' first so it's visible to animate.
 */
export function fadeIn(el, durationMs = TIMING.NORMAL, onComplete) {
  if (!el) return () => {};
  if (el.style.display === 'none') el.style.display = '';
  el.style.opacity = el.style.opacity || '0';
  return fadeTo(el, 1, durationMs, onComplete);
}

/**
 * Fade an element OUT (opacity 1 → 0).
 */
export function fadeOut(el, durationMs = TIMING.NORMAL, onComplete) {
  if (!el) return () => {};
  return fadeTo(el, 0, durationMs, onComplete);
}

/**
 * Cross-fade: fade `fromEl` out while fading `toEl` in simultaneously.
 */
export function crossFade(fromEl, toEl, durationMs = TIMING.NORMAL, onComplete) {
  let doneCount = 0;
  const check = () => { if (++doneCount === 2) onComplete?.(); };

  fadeOut(fromEl, durationMs, check);
  fadeIn(toEl, durationMs, check);
}

// ── Text reveal ───────────────────────────────────────────────────────────────

/**
 * Typewriter: appends characters to `el` one at a time.
 * Returns { cancel, skipToEnd }.
 *
 * @param {HTMLElement} el
 * @param {string}      text
 * @param {number}      msPerChar   milliseconds per character
 * @param {function}    [onComplete]
 */
export function typewrite(el, text, msPerChar = 26, onComplete) {
  el.textContent = '';
  let i         = 0;
  let timerId   = null;
  let cancelled = false;

  const tick = () => {
    if (cancelled) return;
    if (i < text.length) {
      el.textContent += text[i++];
      timerId = setTimeout(tick, msPerChar);
    } else {
      onComplete?.();
    }
  };

  tick();

  return {
    cancel: () => {
      cancelled = true;
      clearTimeout(timerId);
    },
    skipToEnd: () => {
      cancelled = true;
      clearTimeout(timerId);
      el.textContent = text;
      onComplete?.();
    },
  };
}

// ── Timeline ─────────────────────────────────────────────────────────────────

/**
 * Schedule a list of timed steps. All timers are tracked so the whole
 * sequence can be cancelled at once.
 *
 * @param {Array<{ at: number, fn: function }>} steps
 * @returns {function}  cancel — cancels all pending steps
 *
 * @example
 *   const cancel = timeline([
 *     { at: 0,    fn: () => fadeIn(overlay, TIMING.SLOW) },
 *     { at: 1400, fn: () => showText('You have arrived.') },
 *     { at: 5000, fn: () => hideText() },
 *   ]);
 */
export function timeline(steps) {
  const ids = steps.map(({ at, fn }) => setTimeout(fn, at));
  return () => ids.forEach(clearTimeout);
}

// ── Pulse helper ─────────────────────────────────────────────────────────────

/**
 * Animate a value to a peak then back to its original value.
 * Useful for light intensity spikes, scale pops, etc.
 *
 * @param {number}   base        Starting + ending value
 * @param {number}   peak        Maximum value at midpoint
 * @param {number}   durationMs  Total time for the arc
 * @param {function} onUpdate    (value: number) => void
 * @param {function} [onComplete]
 */
export function pulse(base, peak, durationMs, onUpdate, onComplete) {
  return animateValue(0, 1, durationMs, (t) => {
    const v = base + (peak - base) * easePulse(t);
    onUpdate(v);
  }, onComplete, (t) => t); // linear time, sine is in easePulse
}

// ── Shake helper ─────────────────────────────────────────────────────────────

/**
 * Apply a decaying shake to a CSS transform on `el`.
 * Used for canvas shake (wind, impact), dialogue container emphasis, etc.
 *
 * @param {HTMLElement} el
 * @param {number}      magnitudePx    Max px offset
 * @param {number}      durationMs
 * @param {function}    [onComplete]
 */
export function shake(el, magnitudePx = 6, durationMs = 600, onComplete) {
  return animateValue(0, 1, durationMs, (_, rawT) => {
    const decay = 1 - rawT;
    const dx = (Math.random() - 0.5) * 2 * magnitudePx * decay;
    const dy = (Math.random() - 0.5) * magnitudePx * decay;
    el.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
  }, () => {
    el.style.transform = 'none';
    onComplete?.();
  });
}
