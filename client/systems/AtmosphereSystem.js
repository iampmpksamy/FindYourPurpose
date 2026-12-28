// ─────────────────────────────────────────────────────────────────────────────
// client/systems/AtmosphereSystem.js
// Translates server atmosphere:update payloads into Three.js world changes.
// All transitions are smoothly interpolated each frame via lerp.
//
// Server values → Three.js mapping:
//
//   skyBrightness  (0.30–1.00) → hemiLight + ambientLight intensity
//   windIntensity  (0.00–1.00) → camera micro-shake magnitude
//   fogDensity     (0.05–0.90) → FogExp2.density
//   warmthFilter   (0.00–1.00) → sunLight color (warm amber ↔ cool blue)
//   flowerBloom    (bool)      → bloom pass strength spike
//   stormWarning   (bool)      → CSS atmosphere overlay + increased fog + blue tint
//
// All lerp speeds use LERP_BASE — roughly "reaches target in ~4 seconds at 60fps"
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';

const LERP_BASE  = 0.018; // Per-frame factor; slower for more cinematic transitions
const FOG_MIN    = 0.005; // Three.js FogExp2 density minimum
const FOG_MAX    = 0.065; // Three.js FogExp2 density maximum

export class AtmosphereSystem {
  /**
   * @param {THREE.Scene}            scene
   * @param {THREE.HemisphereLight}  hemiLight
   * @param {THREE.DirectionalLight} sunLight
   * @param {THREE.AmbientLight}     ambientLight
   * @param {UnrealBloomPass}        bloomPass
   */
  constructor(scene, hemiLight, sunLight, ambientLight, bloomPass) {
    this._scene        = scene;
    this._hemi         = hemiLight;
    this._sun          = sunLight;
    this._ambient      = ambientLight;
    this._bloom        = bloomPass;
    this._overlay      = document.getElementById('atmosphere-overlay');

    // Current interpolated values
    this._cur = {
      fogDensity:    0.022,
      skyBrightness: 0.55,
      warmthFilter:  0.35,
      bloomStrength: 0.45,
    };

    // Target values (set by apply())
    this._tgt = { ...this._cur };

    // Special states
    this._flowerBlooming = false;
    this._stormActive    = false;

    // Wind shake state
    this._windMagnitude    = 0;
    this._windShakeOffset  = new THREE.Vector2(0, 0);
    this._windShakeTarget  = new THREE.Vector2(0, 0);
    this._windUpdateTimer  = 0;
  }

  // ── Apply server update ───────────────────────────────────────────────────

  /**
   * Called once per atmosphere:update event from server.
   * Sets lerp targets — actual visual change happens over many frames.
   *
   * @param {object} data — atmosphere:update payload from AtmosphereEngine
   */
  apply(data) {
    // Map server 0–1 fog range into Three.js FogExp2 density range
    this._tgt.fogDensity    = this._remapFog(data.fogDensity ?? 0.55);
    this._tgt.skyBrightness = Math.max(0, Math.min(1.2, data.skyBrightness ?? 0.55));
    this._tgt.warmthFilter  = Math.max(0, Math.min(1,   data.warmthFilter  ?? 0.35));

    // Wind intensity → camera shake magnitude
    this._windMagnitude = (data.windIntensity ?? 0.4) * 0.6;

    // ── Collective states ─────────────────────────────────────────────────────

    if (data.flowerBloom && !this._flowerBlooming) {
      this._flowerBlooming = true;
      this._tgt.bloomStrength = 1.4;
    } else if (!data.flowerBloom && this._flowerBlooming) {
      this._flowerBlooming = false;
      this._tgt.bloomStrength = 0.45;
    }

    if (data.stormWarning && !this._stormActive) {
      this._stormActive = true;
      this._overlay.style.background = 'rgba(20, 5, 30, 0.18)';
      this._tgt.fogDensity = Math.max(this._tgt.fogDensity, 0.045);
    } else if (!data.stormWarning && this._stormActive) {
      this._stormActive = false;
      this._overlay.style.background = 'transparent';
    }
  }

  // ── Per-frame update ──────────────────────────────────────────────────────

  /**
   * Called every frame from the game loop.
   * @param {number} delta — frame delta in seconds
   */
  update(delta) {
    const t = LERP_BASE;

    // ── Fog ─────────────────────────────────────────────────────────────────
    this._cur.fogDensity = THREE.MathUtils.lerp(this._cur.fogDensity, this._tgt.fogDensity, t);
    this._scene.fog.density = this._cur.fogDensity;

    // ── Sky brightness → HemisphereLight + Ambient ─────────────────────────
    this._cur.skyBrightness = THREE.MathUtils.lerp(this._cur.skyBrightness, this._tgt.skyBrightness, t);
    this._hemi.intensity    = this._cur.skyBrightness * 0.55;
    this._ambient.intensity = this._cur.skyBrightness * 0.5;

    // ── Warmth → Directional light color ───────────────────────────────────
    this._cur.warmthFilter = THREE.MathUtils.lerp(this._cur.warmthFilter, this._tgt.warmthFilter, t);
    const w = this._cur.warmthFilter;
    this._sun.color.setRGB(
      Math.min(1.0, 0.75 + w * 0.50),   // Red channel: warm = more red
      Math.min(1.0, 0.70 + w * 0.25),   // Green channel: slight warmth boost
      Math.max(0.0, 0.90 - w * 0.40)    // Blue channel: warm = less blue
    );
    this._sun.intensity = 0.7 + w * 0.3;

    // ── Bloom ───────────────────────────────────────────────────────────────
    this._cur.bloomStrength = THREE.MathUtils.lerp(this._cur.bloomStrength, this._tgt.bloomStrength, t * 0.5);
    this._bloom.strength    = this._cur.bloomStrength;

    // ── Wind shake (micro-camera jitter) ────────────────────────────────────
    if (this._windMagnitude > 0.05) {
      this._windUpdateTimer -= delta;
      if (this._windUpdateTimer <= 0) {
        // New random shake target
        const m = this._windMagnitude;
        this._windShakeTarget.set(
          (Math.random() - 0.5) * m * 0.8,
          (Math.random() - 0.5) * m * 0.4
        );
        this._windUpdateTimer = 0.08 + Math.random() * 0.12;
      }
      this._windShakeOffset.lerp(this._windShakeTarget, 0.1);

      // Apply as canvas transform (cheap, no Three.js camera mutation)
      const canvas = document.getElementById('game-canvas');
      if (canvas && this._windMagnitude > 0.15) {
        canvas.style.transform = `translate(${this._windShakeOffset.x.toFixed(2)}px, ${this._windShakeOffset.y.toFixed(2)}px)`;
      }
    } else {
      const canvas = document.getElementById('game-canvas');
      if (canvas) canvas.style.transform = 'none';
    }
  }

  // ── One-shot effects (called by WorldEffectSystem) ────────────────────────

  /** Spike bloom for 2s then return to current target */
  spikeBloom(strength = 2.0, durationMs = 2000) {
    const original = this._tgt.bloomStrength;
    this._tgt.bloomStrength = strength;
    setTimeout(() => {
      this._tgt.bloomStrength = original;
    }, durationMs);
  }

  /** Briefly increase fog — used for 'forest_crying_louder' */
  fogPulse(addedDensity = 0.02, durationMs = 4000) {
    const original = this._tgt.fogDensity;
    this._tgt.fogDensity = Math.min(FOG_MAX, original + addedDensity);
    setTimeout(() => {
      this._tgt.fogDensity = original;
    }, durationMs);
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  /** Map server fog density (0.05–0.90) → FogExp2 density range */
  _remapFog(serverFog) {
    const normalized = (serverFog - 0.05) / (0.90 - 0.05); // 0–1
    return FOG_MIN + normalized * (FOG_MAX - FOG_MIN);
  }
}
