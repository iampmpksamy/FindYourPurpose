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

      // Post-checks (e.g., village path + exclusion)
      if (trigger.post_check) {
        this._schedulePostCheck(session, trigger.post_check, result);
      }
    }

    // Check role lock after every event
    const lockResult = this._checkRoleLock(session);
    if (lockResult) {
      result.roleLocked = lockResult;
    }

    return result;
  }

  // ─── Trigger matching ───────────────────────────────────────────────────────

  _matchTriggers(eventType, meta, session) {
    return triggers.filter(t => {
      if (t.event !== eventType) return false;
      if (t.fires_once && session.behaviorLog.filter(e => e.event === eventType).length > 1) return false;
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
      if (field === 'axis_percent') return this._getLeadingAxisPercent(session);
      if (field === 'sustained_ms') return this._getSustainedMs(session);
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

  // ─── Role lock ──────────────────────────────────────────────────────────────

  _checkRoleLock(session) {
    if (session.roleLocked || !session.roleLockWindowOpen) return null;

    const norm = session.getNormalizedAxes();
    const leading = Object.entries(norm).reduce((a, b) => b[1] > a[1] ? b : a);
    const [leadAxis, leadPercent] = leading;

    if (leadPercent < THRESHOLDS.ROLE_LOCK_AXIS_PERCENT) {
      session.axisThresholdMeta = { leadingAxis: null, thresholdSince: null };
      return null;
    }

    const now = Date.now();
    const meta = session.axisThresholdMeta;

    if (meta.leadingAxis !== leadAxis) {
      session.axisThresholdMeta = { leadingAxis: leadAxis, thresholdSince: now };
      return null;
    }

    const sustained = now - meta.thresholdSince;
    if (sustained < THRESHOLDS.ROLE_LOCK_DURATION_MS) return null;

    // Lock in role
    const role = this._axisToRole(leadAxis, norm);
    session.role       = role;
    session.roleLocked = true;
    session.roleLockedAt = now;

    return { role, leadAxis, leadPercent };
  }

  _axisToRole(leadAxis, norm) {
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
      display:   roleData.display_name,
      archetype: roleData.archetype,
      statement: template.replace('DYNAMIC_BEHAVIOR_PATTERN', pattern),
      auraColor: roleData.aura_color,
    };
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  _applyPlayerEffect(session, effect) {
    if (effect.type === 'depth_level_set')    session.depthLevel = effect.value;
    if (effect.type === 'role_lock_window_open') session.roleLockWindowOpen = true;
    if (effect.type === 'role_lock')          { /* handled by _checkRoleLock */ }
  }

  _schedulePostCheck(session, postCheck, result) {
    setTimeout(() => {
      const passes = session.behaviorLog.some(e => e.event === postCheck.check);
      if (!passes && postCheck.on_false) {
        if (postCheck.on_false.inner_voice_trigger) {
          result.innerVoiceTrigger = postCheck.on_false.inner_voice_trigger;
        }
        if (postCheck.on_false.axes_delta) {
          session.applyAxesDelta(postCheck.on_false.axes_delta);
        }
      }
    }, postCheck.delay_ms);
  }

  _getLeadingAxisPercent(session) {
    const norm = session.getNormalizedAxes();
    return Math.max(...Object.values(norm));
  }

  _getSustainedMs(session) {
    const meta = session.axisThresholdMeta;
    if (!meta.thresholdSince) return 0;
    return Date.now() - meta.thresholdSince;
  }
}

module.exports = BehaviorEngine;
