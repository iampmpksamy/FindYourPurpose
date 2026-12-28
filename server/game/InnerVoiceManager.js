// ─────────────────────────────────────────────────────────────────────────────
// server/game/InnerVoiceManager.js
// Manages Inner Voice trigger eligibility, cooldowns, and depth gating.
// ─────────────────────────────────────────────────────────────────────────────

const { THRESHOLDS } = require('../../shared/constants');
const catalogue      = require('../data/inner_voice.json').inner_voice_catalogue;

class InnerVoiceManager {
  /**
   * @param {PlayerSession} session - The player session to manage voices for
   */
  constructor(session) {
    this.session = session;
  }

  // ─── Main check ─────────────────────────────────────────────────────────────

  /**
   * Attempt to fire a voice by its trigger ID.
   * Returns the voice object if it should fire, or null if blocked.
   * @param {string} triggerId - matches inner_voice.json trigger or id field
   */
  check(triggerId) {
    const voice = this._findEligible(triggerId);
    if (!voice) return null;

    this.session.innerVoiceFired.add(voice.id);
    this.session.lastVoiceFiredAt = Date.now();

    return voice;
  }

  /**
   * Fire by exact voice ID (used for guaranteed triggers like purpose reveal).
   */
  checkById(voiceId) {
    if (this.session.innerVoiceFired.has(voiceId)) return null;

    const voice = catalogue.find(v => v.id === voiceId);
    if (!voice) return null;

    // Depth gate still applies, but cooldown is bypassed for exact-id fires
    if (voice.depth_level > this.session.depthLevel) return null;

    this.session.innerVoiceFired.add(voice.id);
    this.session.lastVoiceFiredAt = Date.now();
    return voice;
  }

  // ─── Eligibility ────────────────────────────────────────────────────────────

  _findEligible(triggerId) {
    const now = Date.now();

    // Global cooldown (unless this voice has an override of 0)
    const candidates = catalogue.filter(v => v.trigger === triggerId || v.id === triggerId);
    if (!candidates.length) return null;

    for (const voice of candidates) {
      if (this.session.innerVoiceFired.has(voice.id)) continue;
      if (voice.depth_level > this.session.depthLevel) continue;

      const cooldown = voice.cooldown_override_ms !== null
        ? voice.cooldown_override_ms
        : THRESHOLDS.INNER_VOICE_COOLDOWN_MS;

      if (cooldown > 0 && (now - this.session.lastVoiceFiredAt) < cooldown) continue;

      return voice;
    }

    return null;
  }

  // ─── Utility ────────────────────────────────────────────────────────────────

  hasBeenFired(voiceId) {
    return this.session.innerVoiceFired.has(voiceId);
  }

  getRemainingCooldownMs() {
    const elapsed = Date.now() - this.session.lastVoiceFiredAt;
    return Math.max(0, THRESHOLDS.INNER_VOICE_COOLDOWN_MS - elapsed);
  }
}

module.exports = InnerVoiceManager;
