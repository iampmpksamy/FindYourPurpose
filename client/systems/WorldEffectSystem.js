// ─────────────────────────────────────────────────────────────────────────────
// client/systems/WorldEffectSystem.js
// Handles one-shot WORLD_EFFECTS events from the server.
// Each effect maps to a specific visual response — all transient, reversible.
//
// Effects and their visual translations:
//
//   gate_lamp_brightens   → Lamp emissive pulse + PointLight spike
//   sky_dims              → AtmosphereSystem fog/brightness drop
//   warmth_filter         → CSS tint flash + sun color shift
//   wind_picks_up         → Canvas jitter + AtmosphereSystem wind
//   flowers_bloom         → Particle burst at position + bloom spike
//   mira_tilts_head       → NPC head rotation tween
//   forest_crying_louder  → Fog pulse in forest zone + volume hint
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { WORLD_EFFECTS } from '../constants.js';

export class WorldEffectSystem {
  /**
   * @param {THREE.Scene} scene
   */
  constructor(scene) {
    this._scene = scene;
  }

  // ── Dispatch ─────────────────────────────────────────────────────────────

  /**
   * Called by SocketEventManager when world:effect is received.
   * @param {string} effectId  — from WORLD_EFFECTS constants
   * @param {object} position  — { x, y, z } or null
   */
  apply(effectId, position = null) {
    switch (effectId) {
      case WORLD_EFFECTS.GATE_LAMP_BRIGHTENS:  this._gateLampBrightens();         break;
      case WORLD_EFFECTS.SKY_DIMS:             this._skyDims();                   break;
      case WORLD_EFFECTS.WARMTH_FILTER:        this._warmthFlash();               break;
      case WORLD_EFFECTS.WIND_PICKS_UP:        this._windPicksUp();               break;
      case WORLD_EFFECTS.FLOWERS_BLOOM:        this._flowersBloom(position);      break;
      case WORLD_EFFECTS.MIRA_TILTS_HEAD:      this._miraTiltsHead();             break;
      case WORLD_EFFECTS.FOREST_CRYING_LOUDER: this._forestCryingLouder();        break;
      case WORLD_EFFECTS.SHARED_WARMTH:        this._warmthFlash();               break;
      case WORLD_EFFECTS.PANORAMIC_VIEW:       this._getAtmosphereSystem()?.clearFog(20000); break;
      default: break;
    }
  }

  // ── NPC state visual responses ────────────────────────────────────────────

  /**
   * Called by UIManager.onNPCStateChange — pulses the NPC's glow light
   * @param {string} npcId
   * @param {string} newState — NPC_STATES value
   */
  pulseNPCGlow(npcId, newState) {
    const npcData = window.__game?.npcObjects?.get(npcId);
    if (!npcData) return;

    const { glowLight } = npcData;
    if (!glowLight) return;

    const originalIntensity = glowLight.intensity;

    if (newState === 'VULNERABLE') {
      // Warm pulse — NPC opening up
      this._pulseLightIntensity(glowLight, originalIntensity * 3.5, 2200, originalIntensity * 1.3);
    } else if (newState === 'FRACTURED') {
      // Cold flicker — NPC withdrawing
      this._flickerLight(glowLight, 3, () => {
        glowLight.intensity = originalIntensity * 0.2;
      });
    } else if (newState === 'OPEN') {
      // Gentle brightening
      this._pulseLightIntensity(glowLight, originalIntensity * 2.0, 1500, originalIntensity * 1.1);
    }
  }

  /**
   * Animate NPC seeking player (Sable behavior after 60min).
   * Slowly increases NPC glow and turns label to full opacity.
   */
  animateNPCSeek(npcId) {
    const npcData = window.__game?.npcObjects?.get(npcId);
    if (!npcData) return;
    const { glowLight, labelEl } = npcData;
    if (labelEl) labelEl.style.color = 'rgba(255, 248, 235, 0.8)';
    if (glowLight) {
      this._pulseLightIntensity(glowLight, glowLight.intensity * 2.5, 3000, glowLight.intensity * 1.4);
    }
  }

  // ── Individual effect implementations ─────────────────────────────────────

  _gateLampBrightens() {
    const lamp  = this._scene.userData.gateLamp;
    const mat   = this._scene.userData.gateLampMat;
    const light = this._scene.userData.gateLampLight;
    if (!lamp || !mat || !light) return;

    const baseEmissive = 2.2;
    const baseIntensity = 2.0;

    // Spike
    mat.emissiveIntensity = 6.5;
    light.intensity = 8.0;

    // Pulsing glow for 3s
    let t = 0;
    const interval = setInterval(() => {
      t += 0.08;
      mat.emissiveIntensity = 5.5 + Math.sin(t * 4) * 1.5;
      light.intensity       = 7.0 + Math.sin(t * 4) * 2.0;
      if (t > 3.0) {
        clearInterval(interval);
        // Settle at a brighter-than-normal value — the lamp stays slightly lit
        mat.emissiveIntensity = baseEmissive * 1.5;
        light.intensity       = baseIntensity * 1.3;
      }
    }, 50);
  }

  _skyDims() {
    // Trigger via AtmosphereSystem
    const atm = this._getAtmosphereSystem();
    if (atm) atm.spikeBloom(0.1, 5000); // dim bloom briefly
  }

  _warmthFlash() {
    const overlay = document.getElementById('atmosphere-overlay');
    overlay.style.transition = 'background 0.6s ease';
    overlay.style.background = 'rgba(100, 50, 0, 0.14)';
    setTimeout(() => {
      overlay.style.transition = 'background 4s ease';
      overlay.style.background = 'transparent';
    }, 2500);

    // Spike bloom warmth
    const atm = this._getAtmosphereSystem();
    if (atm) atm.spikeBloom(1.2, 3000);
  }

  _windPicksUp() {
    // Shake canvas directly for immediate physical feel
    const canvas = document.getElementById('game-canvas');
    if (!canvas) return;

    let t = 0;
    const interval = setInterval(() => {
      t += 0.15;
      const dx = Math.sin(t * 11) * 2.5 * (1 - t / 2.5);
      const dy = Math.cos(t * 7)  * 1.2 * (1 - t / 2.5);
      canvas.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
      if (t >= 2.5) {
        clearInterval(interval);
        canvas.style.transform = 'none';
      }
    }, 40);
  }

  _flowersBloom(position) {
    // Spike bloom pass
    const atm = this._getAtmosphereSystem();
    if (atm) atm.spikeBloom(2.0, 3500);

    // Particle burst at world position (if given)
    if (position) {
      this._spawnFlowerBurst(position);
    }
  }

  _miraTiltsHead() {
    const npcData = window.__game?.npcObjects?.get('mira');
    if (!npcData) return;

    const { headMesh } = npcData;
    if (!headMesh) return;

    // Tilt head (local Z rotation) and return
    const originalZ = headMesh.rotation.z;
    let tiltT = 0;
    const tiltInterval = setInterval(() => {
      tiltT += 0.06;
      headMesh.rotation.z = Math.sin(tiltT * 2) * 0.25 * (1 - Math.min(1, tiltT / 3));
      if (tiltT >= 3) {
        clearInterval(tiltInterval);
        headMesh.rotation.z = originalZ;
      }
    }, 30);
  }

  _forestCryingLouder() {
    // Pulse fog in forest direction
    const atm = this._getAtmosphereSystem();
    if (atm) atm.fogPulse(0.025, 5000);

    // Atmospheric overlay with slight blue-green tint near forest
    const overlay = document.getElementById('atmosphere-overlay');
    overlay.style.transition = 'background 1.5s ease';
    overlay.style.background = 'rgba(5, 15, 20, 0.12)';
    setTimeout(() => {
      overlay.style.transition = 'background 5s ease';
      overlay.style.background = 'transparent';
    }, 4000);
  }

  // ── Particle burst ────────────────────────────────────────────────────────

  _spawnFlowerBurst(position) {
    const PETAL_COLORS = [0xff88aa, 0xffaacc, 0xffddee, 0xfff0f8, 0xffccdd];
    const count = 24;
    const particles = [];

    for (let i = 0; i < count; i++) {
      const geo  = new THREE.SphereGeometry(0.04 + Math.random() * 0.06, 4, 4);
      const mat  = new THREE.MeshBasicMaterial({
        color: PETAL_COLORS[i % PETAL_COLORS.length],
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(position.x, position.y + 0.3, position.z);
      this._scene.add(mesh);

      // Random burst velocity
      const angle  = Math.random() * Math.PI * 2;
      const speed  = 1.5 + Math.random() * 3;
      const velY   = 2.5 + Math.random() * 3;
      particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * speed, velY, Math.sin(angle) * speed),
        life: 1.0 + Math.random() * 0.5,
        maxLife: 1.0 + Math.random() * 0.5,
      });
    }

    const animate = () => {
      let alive = 0;
      for (const p of particles) {
        if (p.life <= 0) continue;

        p.life -= 0.016;
        p.vel.y -= 0.12; // Gravity
        p.mesh.position.addScaledVector(p.vel, 0.016);

        const t = Math.max(0, p.life / p.maxLife);
        p.mesh.material.opacity = t * 0.85;

        if (p.life > 0) {
          alive++;
        } else {
          this._scene.remove(p.mesh);
          p.mesh.geometry.dispose();
          p.mesh.material.dispose();
        }
      }
      if (alive > 0) requestAnimationFrame(animate);
    };

    requestAnimationFrame(animate);
  }

  // ── Light animation helpers ───────────────────────────────────────────────

  /**
   * Pulse a light's intensity to a peak, then settle at finalIntensity.
   */
  _pulseLightIntensity(light, peakIntensity, durationMs, finalIntensity) {
    const startIntensity = light.intensity;
    const startTime = Date.now();

    const tick = () => {
      const elapsed  = Date.now() - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const ease     = Math.sin(progress * Math.PI); // arc: 0 → 1 → 0

      light.intensity = startIntensity + (peakIntensity - startIntensity) * ease;

      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        light.intensity = finalIntensity;
      }
    };

    requestAnimationFrame(tick);
  }

  /**
   * Flicker a light rapidly, then call onComplete.
   */
  _flickerLight(light, seconds, onComplete) {
    const startTime = Date.now();
    const baseIntensity = light.intensity;

    const tick = () => {
      const elapsed = (Date.now() - startTime) / 1000;
      if (elapsed >= seconds) {
        onComplete?.();
        return;
      }
      light.intensity = baseIntensity * (0.3 + Math.random() * 0.7);
      setTimeout(tick, 60 + Math.random() * 80);
    };

    tick();
  }

  // ── Atmosphere system reference ───────────────────────────────────────────

  _getAtmosphereSystem() {
    // AtmosphereSystem exposed via SocketEventManager's reference chain.
    // We use the __game global as the bridge rather than circular imports.
    return window.__game?.atm ?? null;
  }
}
