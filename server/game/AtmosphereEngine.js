// ─────────────────────────────────────────────────────────────────────────────
// server/game/AtmosphereEngine.js
// Aggregates all active players' axis scores and emits world atmosphere updates.
// Runs on a 60-second server tick.
// ─────────────────────────────────────────────────────────────────────────────

const { SERVER_EVENTS, AXES } = require('../../shared/constants');

class AtmosphereEngine {
  /**
   * @param {SocketIO.Server} io
   * @param {Map<string, PlayerSession>} sessions - Map of playerId → PlayerSession
   */
  constructor(io, sessions) {
    this.io          = io;
    this.sessions    = sessions;
    this.tickMs      = 60_000;
    this.timer       = null;
    this.lastState   = null;
  }

  start() {
    this.timer = setInterval(() => this._tick(), this.tickMs);
    console.log('[AtmosphereEngine] Started (60s tick)');
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  _tick() {
    const state = this.calculate();

    // Only broadcast if state has meaningfully changed
    if (!this._stateChanged(state)) return;

    this.lastState = state;
    this.io.emit(SERVER_EVENTS.ATMOSPHERE_UPDATE, state);
  }

  // ─── Calculation ─────────────────────────────────────────────────────────────

  /**
   * Returns the current world atmosphere state based on active players.
   * Can be called on-demand (e.g., on player join) as well as on tick.
   */
  calculate() {
    const active = [...this.sessions.values()];
    const count  = active.length || 1;

    const totals = {
      [AXES.CONNECTION]:  0,
      [AXES.REFLECTION]:  0,
      [AXES.EXPANSION]:   0,
      [AXES.INTEGRATION]: 0,
    };

    for (const session of active) {
      const norm = session.getNormalizedAxes();
      for (const axis of Object.values(AXES)) {
        totals[axis] += norm[axis] || 0;
      }
    }

    const avg = {};
    for (const axis of Object.values(AXES)) {
      avg[axis] = totals[axis] / count;
    }

    return {
      skyBrightness:  this._clamp(0.55 + avg[AXES.CONNECTION]  * 0.005, 0.30, 1.00),
      windIntensity:  this._clamp(0.40 - avg[AXES.REFLECTION]  * 0.004, 0.00, 1.00),
      fogDensity:     this._clamp(0.55 - avg[AXES.EXPANSION]   * 0.005, 0.05, 0.90),
      warmthFilter:   this._clamp(0.35 + avg[AXES.INTEGRATION] * 0.006, 0.00, 1.00),
      // Collective effects
      flowerBloom:    avg[AXES.CONNECTION] > 60 && avg[AXES.INTEGRATION] > 60,
      stormWarning:   avg[AXES.CONNECTION] < 10 && avg[AXES.REFLECTION] < 10,
      playerCount:    active.length,
      timestamp:      Date.now(),
    };
  }

  // ─── Apply an immediate world effect ─────────────────────────────────────────

  /**
   * Fires a one-time world effect to all clients or a specific room.
   * @param {string} effectId  - From WORLD_EFFECTS constants
   * @param {object} position  - { x, y, z } or null for global
   * @param {string} roomId    - Socket.io room, or null for broadcast
   */
  applyEffect(effectId, position = null, roomId = null) {
    const payload = { effectId, position, timestamp: Date.now() };
    if (roomId) {
      this.io.to(roomId).emit(SERVER_EVENTS.WORLD_EFFECT, payload);
    } else {
      this.io.emit(SERVER_EVENTS.WORLD_EFFECT, payload);
    }
  }

  /**
   * Sends the current atmosphere to a single newly-joined socket.
   */
  syncToSocket(socketId) {
    const state = this.calculate();
    this.io.to(socketId).emit(SERVER_EVENTS.ATMOSPHERE_UPDATE, state);
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  _clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  _stateChanged(newState) {
    if (!this.lastState) return true;
    const keys = ['skyBrightness', 'windIntensity', 'fogDensity', 'warmthFilter', 'flowerBloom', 'stormWarning'];
    return keys.some(k => Math.abs((newState[k] - this.lastState[k])) > 0.02
      || newState[k] !== this.lastState[k]);
  }
}

module.exports = AtmosphereEngine;
