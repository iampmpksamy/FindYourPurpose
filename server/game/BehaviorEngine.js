// ─────────────────────────────────────────────────────────────────────────────
// server/game/BehaviorEngine.js
// Processes player events, updates axes, checks role lock threshold.
// ─────────────────────────────────────────────────────────────────────────────

const { AXES, ROLES, THRESHOLDS } = require('../../shared/constants');
const purposeTemplates = require('../data/purpose_templates.json');
const triggers         = require('../data/triggers.json').triggers;

class BehaviorEngine {
  constructor(io) {
    this.io = io; // Socket.io server instance
  }

  // ─── Main event processor ───────────────────────────────────────────────────

  /**
   * Call this whenever a trackable event occurs.
   * @param {PlayerSession} session - The player's session object
   * @param {string} eventType      - e.g. "player:still", "player:path", "pip_helped"
   * @param {object} meta           - Event-specific metadata
   * @returns {object} result       - { worldEffects, npcEffects, innerVoiceTrigger }
   */
  process(session, eventType, meta = {}) {
    session.logEvent(eventType, meta);
    session.updateDepthLevel();

    const result = { worldEffects: [], npcEffects: [], innerVoiceTrigger: null };

    const matched = this._matchTriggers(eventType, meta, session);

    for (const trigger of matched) {
      session.triggerFiredAt.set(trigger.id, Date.now());

      // Apply axis deltas
      if (trigger.axes_delta) {
        session.applyAxesDelta(trigger.axes_delta);
      }

      // Collect world effects
      if (trigger.world_effect) {
        result.worldEffects.push(trigger.world_effect);
      }

      // Collect NPC effects
      if (trigger.npc_effect) {
        result.npcEffects.push(trigger.npc_effect);
      }

      // First inner voice wins per process() call
      if (!result.innerVoiceTrigger && trigger.inner_voice_trigger) {
        result.innerVoiceTrigger = trigger.inner_voice_trigger;
      }

      // Handle player_effect flags
      if (trigger.player_effect) {
        this._applyPlayerEffect(session, trigger.player_effect);
      }

      // trigger.post_check (village path + excluded NPC) is deliberately not run:
      // no excluded NPC exists in the world yet, so every player would be
      // penalised for ignoring someone who isn't there.
    }

    return result;
  }

  // ─── Trigger matching ───────────────────────────────────────────────────────

  _matchTriggers(eventType, meta, session) {
    return triggers.filter(t => {
      if (t.event !== eventType) return false;
      const firedAt = session.triggerFiredAt.get(t.id);
      if (firedAt !== undefined) {
        if (t.fires_once) return false;
        if (t.cooldown_ms && Date.now() - firedAt < t.cooldown_ms) return false;
      }
      return this._evaluateCondition(t.condition, meta, session);
    });
  }

  _evaluateCondition(condition, meta, session) {
    if (!condition) return true;

    const getValue = (field) => {
      // Check meta first, then session
      if (meta[field] !== undefined) return meta[field];
      if (field === 'npc_interaction_count' && meta.npcId) {
        return session.getNPCRelation(meta.npcId)?.interactionCount ?? 0;
      }
      if (field === 'dismiss_count' && meta.npcId) {
        return session.getNPCRelation(meta.npcId)?.dismissCount ?? 0;
      }
      if (field === 'active_ms') return session.getActiveSessionMs();
      if (field === 'total_play_ms') return session.getTotalPlaytimeMs();
      if (field === 'player_interactions') return session.playerInteractions;
      return undefined;
    };

    const check = (cond) => {
      const actual = getValue(cond.field);
      if (actual === undefined) return false;
      switch (cond.operator) {
        case '>=': return actual >= cond.value;
        case '<=': return actual <= cond.value;
        case '==': return actual == cond.value;
        case '!=': return actual != cond.value;
        default: return false;
      }
    };

    let passes = check(condition);
    if (condition.AND) passes = passes && check(condition.AND);
    return passes;
  }

  // ─── Purpose ────────────────────────────────────────────────────────────────

  /**
   * Where a player stands on the way to their purpose.
   * @returns {null | 'ask' | 'reveal'}  ask: Kael should come with his question
   */
  purposeStage(session) {
    if (session.roleLocked) return null;
    const choices = Object.values(session.npcRelations).reduce((n, r) => n + r.interactionCount, 0);
    if (choices < THRESHOLDS.PURPOSE_MIN_CHOICES) return null;

    const played = session.getTotalPlaytimeMs();
    if (session.openDialogue) { // never talk over a conversation, but do not wait forever
      const waiting = session.purposeAskedAt && Date.now() - session.purposeAskedAt > THRESHOLDS.PURPOSE_ANSWER_WAIT_MS;
      return waiting && played >= THRESHOLDS.PURPOSE_LATEST_MS ? 'reveal' : null;
    }
    if (!session.purposeAsked && played >= THRESHOLDS.PURPOSE_QUESTION_MS) return 'ask';
    if (played >= THRESHOLDS.PURPOSE_LATEST_MS) return 'reveal';
    return null;
  }

  /**
   * Settles the role for good.
   * @param {string|null} answeredRole  the role Kael named in his reply, if he named one;
   *                                    otherwise the player's behavior decides
   */
  lockRole(session, answeredRole = null) {
    session.role         = answeredRole ?? this._axisToRole(session.getNormalizedAxes());
    session.roleLocked   = true;
    session.roleLockedAt = Date.now();
    return { role: session.role };
  }

  _axisToRole(norm) {
    // Score each role by weighted axes
    const scores = purposeTemplates.roles.map(r => {
      const score = Object.entries(r.axis_weights).reduce((sum, [axis, weight]) => {
        return sum + (norm[axis] || 0) * weight;
      }, 0);
      return { id: r.id, score };
    });
    scores.sort((a, b) => b.score - a.score);
    return scores[0].id;
  }

  // ─── Purpose statement generator ───────────────────────────────────────────

  generatePurposeStatement(session) {
    const roleData = purposeTemplates.roles.find(r => r.id === session.role);
    if (!roleData) return null;

    const idx       = session.npcRelations
      ? Object.values(session.npcRelations)
          .reduce((sum, r) => sum + r.interactionCount, 0) % 3
      : 0;

    const template  = roleData.statements[idx];
    const pattern   = session.getTopBehaviorPattern();

    return {
      role:      roleData.id,
      statementIndex: idx, // lets the text be shown in another language later
      display:   roleData.display_name,
      archetype: roleData.archetype,
      statement: template.replace('DYNAMIC_BEHAVIOR_PATTERN', pattern),
      auraColor: roleData.aura_color,
    };
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  _applyPlayerEffect(session, effect) {
    if (effect.type === 'depth_level_set')    session.depthLevel = Math.max(session.depthLevel, effect.value);
  }

}

module.exports = BehaviorEngine;
