// ─────────────────────────────────────────────────────────────────────────────
// client/systems/NPCReactionSystem.js
// Manages how NPCs respond to player proximity — before the player presses E.
//
// The gap between "I see you" and "Press E to talk" is where emotional
// connection begins. This system fills that gap.
//
// Proximity bands:
//   > 18 units  — NPC unaware. Idle bob, slow rotation.
//   8–18 units  — NPC "senses" player. Head begins turning. Glow lifts slightly.
//   < 5 units   — NPC "sees" player. Full awareness: brighter glow, faster
//                 head-turn, subtle bob change. Interaction indicator appears.
//   (entering range) — One-shot micro-bloom spike, NPC alert animation.
//   (leaving range)  — Glow returns to baseline over 2s.
//
// Called from main.js game loop: npcReactionSystem.update(delta, playerPos)
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { animateValue, pulse, easeOut, easeInOut, TIMING } from '../utils/Transitions.js';

// Proximity thresholds (in Three.js world units)
const DIST_SENSE    = 14;   // NPC senses player, begins slow response
const DIST_AWARE    = 5;    // Full awareness (= THRESHOLDS.PROXIMITY_DISTANCE)
const DIST_LABEL    = 18;   // Label visibility range

// Glow multipliers
const GLOW_SENSE_MULT  = 1.25;   // At sense range
const GLOW_AWARE_MULT  = 1.85;   // At interaction range
const GLOW_BLOOM_SPIKE = 0.70;   // One-shot bloom on entering aware range

// Bob animation
const BOB_NORMAL_AMP  = 0.04;
const BOB_AWARE_AMP   = 0.065;   // Slightly more alive when player is close

// Head turn speeds (lerp factor per frame)
const TURN_IDLE   = 0.001;  // Almost no rotation — barely alive
const TURN_SENSE  = 0.018;  // Beginning to notice
const TURN_AWARE  = 0.055;  // Actively facing player

export class NPCReactionSystem {
  /**
   * @param {Map<string, object>} npcObjects  — from main.js npcObjects Map
   */
  constructor(npcObjects) {
    this._npcObjects = npcObjects;

    // Per-NPC state tracking
    // Map<npcId, { inSenseRange: bool, inAwareRange: bool, baseGlow: number, cancelGlowAnim: fn }>
    this._state = new Map();

    // Initialize state for each NPC
    for (const [id, obj] of npcObjects) {
      this._state.set(id, {
        inSenseRange:   false,
        inAwareRange:   false,
        baseGlow:       obj.glowLight?.intensity ?? 0.6,
        cancelGlowAnim: null,
        bobAmplitude:   BOB_NORMAL_AMP,
        // Track per-NPC body rotation separately from main.js
        // (main.js does +0.001/frame idle; we override when aware)
        facingAngle:    obj.mesh?.rotation.y ?? 0,
      });
    }
  }

  // ── Per-frame update ──────────────────────────────────────────────────────

  /**
   * Called every frame from main.js game loop.
   *
   * @param {number}       delta      Frame delta in seconds
   * @param {THREE.Vector3} playerPos Current player world position
   * @param {number}        elapsed   Clock elapsed time (for bob)
   */
  update(delta, playerPos, elapsed) {
    for (const [id, obj] of this._npcObjects) {
      if (!obj.mesh) continue;

      const state  = this._state.get(id);
      if (!state) continue;

      const { mesh, headMesh, glowLight, labelEl, bobOffset } = obj;

      // ── Distance calculation ─────────────────────────────────────────────────
      const dx   = playerPos.x - mesh.position.x;
      const dz   = playerPos.z - mesh.position.z;
      const dist = Math.sqrt(dx * dx + dz * dz);

      // ── Sense range (14 units) ───────────────────────────────────────────────
      const nowInSense = dist < DIST_SENSE;
      if (nowInSense && !state.inSenseRange) {
        this._onEnterSenseRange(id, state, obj);
      } else if (!nowInSense && state.inSenseRange) {
        this._onLeaveSenseRange(id, state, obj);
      }
      state.inSenseRange = nowInSense;

      // ── Aware range (5 units) ────────────────────────────────────────────────
      const nowInAware = dist < DIST_AWARE;
      if (nowInAware && !state.inAwareRange) {
        this._onEnterAwareRange(id, state, obj);
      } else if (!nowInAware && state.inAwareRange) {
        this._onLeaveAwareRange(id, state, obj);
      }
      state.inAwareRange = nowInAware;

      // ── NPC body rotation ────────────────────────────────────────────────────
      if (dist < (obj.noticesAt ?? DIST_SENSE)) {
        // Face toward player
        const targetAngle = Math.atan2(dx, dz);
        const lerpFactor  = dist < DIST_AWARE ? TURN_AWARE : TURN_SENSE;
        const turn        = targetAngle - mesh.rotation.y; // the shorter way round
        mesh.rotation.y  += Math.atan2(Math.sin(turn), Math.cos(turn)) * lerpFactor;
      } else if (id !== 'sable' && !obj.noticesAt) { // Sable faces where they walk; Nila looks away
        // Imperceptibly slow idle rotation — NPC is alive, not a statue
        mesh.rotation.y += TURN_IDLE;
      }

      // ── Head bob ─────────────────────────────────────────────────────────────
      // Smoothly transition bob amplitude based on proximity
      const targetAmp = dist < DIST_AWARE ? BOB_AWARE_AMP : BOB_NORMAL_AMP;
      state.bobAmplitude = THREE.MathUtils.lerp(state.bobAmplitude, targetAmp, 0.03);

      if (headMesh) {
        headMesh.position.y = (obj.headBaseY ?? 0.82) + Math.sin(elapsed * 1.2 + bobOffset) * state.bobAmplitude * 0.4;
      }

      // ── World-space label ────────────────────────────────────────────────────
      // Updated here rather than main.js so proximity logic is co-located.
      if (labelEl) {
        const screenPos = this._projectToScreen(
          mesh.position.clone().add(new THREE.Vector3(0, 2.2, 0))
        );
        if (screenPos && screenPos.inFront && dist < DIST_LABEL) {
          labelEl.style.left = `${screenPos.x}px`;
          labelEl.style.top  = `${screenPos.y}px`;
          labelEl.classList.remove('hidden');
          labelEl.classList.toggle('nearby', dist < DIST_AWARE);
        } else {
          labelEl.classList.add('hidden');
        }
      }
    }
  }

  // ── Sense range events ─────────────────────────────────────────────────────

  _onEnterSenseRange(id, state, obj) {
    const { glowLight } = obj;
    if (!glowLight) return;

    // Glow gently intensifies — NPC becoming aware
    state.cancelGlowAnim?.();
    state.cancelGlowAnim = animateValue(
      glowLight.intensity,
      state.baseGlow * GLOW_SENSE_MULT,
      1800,
      (v) => { glowLight.intensity = v; },
      null,
      easeOut
    );
  }

  _onLeaveSenseRange(id, state, obj) {
    const { glowLight } = obj;
    if (!glowLight) return;

    // Return to baseline — NPC loses interest
    state.cancelGlowAnim?.();
    state.cancelGlowAnim = animateValue(
      glowLight.intensity,
      state.baseGlow,
      2200,
      (v) => { glowLight.intensity = v; },
      null,
      easeInOut
    );
  }

  // ── Aware range events ─────────────────────────────────────────────────────

  _onEnterAwareRange(id, state, obj) {
    const { glowLight } = obj;

    // Glow fully brightens
    if (glowLight) {
      state.cancelGlowAnim?.();
      state.cancelGlowAnim = animateValue(
        glowLight.intensity,
        state.baseGlow * GLOW_AWARE_MULT,
        1200,
        (v) => { glowLight.intensity = v; },
        null,
        easeOut
      );
    }

    // One-shot bloom spike — subtle flash as NPC "notices" you
    window.__game?.atm?.spikeBloom?.(GLOW_BLOOM_SPIKE, 1600);
  }

  _onLeaveAwareRange(id, state, obj) {
    const { glowLight } = obj;
    if (!glowLight) return;

    // Drop from full awareness back to sense-range glow
    state.cancelGlowAnim?.();
    state.cancelGlowAnim = animateValue(
      glowLight.intensity,
      state.baseGlow * GLOW_SENSE_MULT,
      1400,
      (v) => { glowLight.intensity = v; },
      null,
      easeOut
    );
  }

  // ── Dialogue feedback reactions ─────────────────────────────────────────────

  /**
   * Called by UIManager.flashChoiceFeedback() when a dialogue choice is made.
   * Pulses the NPC's light to give physical confirmation of the player's choice.
   *
   * @param {string} npcId
   * @param {'connect'|'reflect'|'push'|'dismiss'} sentiment
   */
  onChoiceMade(npcId, sentiment) {
    const obj = this._npcObjects.get(npcId);
    if (!obj?.glowLight) return;

    const state = this._state.get(npcId);
    const base  = obj.glowLight.intensity;

    switch (sentiment) {
      case 'connect':
        // Warm pulse — connection made
        this._pulseGlow(obj.glowLight, base * 2.8, base * 1.2, 1400);
        window.__game?.atm?.spikeBloom?.(0.8, 1800);
        break;

      case 'reflect':
        // Slow, thoughtful bloom
        this._pulseGlow(obj.glowLight, base * 1.9, base * 1.1, 2400);
        break;

      case 'push':
        // Sharp spike then drop
        this._pulseGlow(obj.glowLight, base * 3.2, base * 0.9, 900);
        break;

      case 'dismiss':
        // NPC dims — they feel the rejection
        animateValue(base, base * 0.3, 2000, (v) => {
          obj.glowLight.intensity = v;
        }, () => {
          // Slowly recover
          animateValue(base * 0.3, state?.baseGlow ?? base, 3000, (v) => {
            obj.glowLight.intensity = v;
          });
        }, easeInOut);
        break;
    }
  }

  /**
   * Reset an NPC's glow to its baseline (called after FRACTURED state).
   */
  resetGlow(npcId) {
    const obj   = this._npcObjects.get(npcId);
    const state = this._state.get(npcId);
    if (!obj?.glowLight || !state) return;

    animateValue(obj.glowLight.intensity, state.baseGlow * 0.2, 3000, (v) => {
      obj.glowLight.intensity = v;
    }, null, easeInOut);
  }

  /** Back to full warmth after they have forgiven the player */
  restoreGlow(npcId) {
    const obj   = this._npcObjects.get(npcId);
    const state = this._state.get(npcId);
    if (!obj?.glowLight || !state) return;
    animateValue(obj.glowLight.intensity, state.baseGlow * GLOW_AWARE_MULT, 2500, (v) => {
      obj.glowLight.intensity = v;
    }, null, easeInOut);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Pulse a light to a peak intensity then settle at `finalIntensity`.
   */
  _pulseGlow(light, peak, finalIntensity, durationMs) {
    const start = light.intensity;
    const half  = durationMs * 0.4; // Reach peak at 40%, settle for remaining 60%

    const cancelRise = animateValue(start, peak, half, (v) => {
      light.intensity = v;
    }, () => {
      animateValue(peak, finalIntensity, durationMs * 0.6, (v) => {
        light.intensity = v;
      }, null, easeOut);
    }, easeOut);
  }

  /**
   * Project a world-space Vector3 to screen pixel coordinates.
   * Delegates to window.__game.camera (same logic as main.js).
   */
  _projectToScreen(worldPos) {
    const cam = window.__game?.camera;
    if (!cam) return null;

    const v = worldPos.clone().project(cam);
    return {
      x:        ( v.x *  0.5 + 0.5) * window.innerWidth,
      y:        (-v.y *  0.5 + 0.5) * window.innerHeight,
      inFront:  v.z < 1.0,
    };
  }
}
