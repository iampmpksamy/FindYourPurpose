// ─────────────────────────────────────────────────────────────────────────────
// server/game/NPCStateMachine.js
// Manages NPC state transitions and dialogue selection per-player.
// ─────────────────────────────────────────────────────────────────────────────

const { NPC_STATES } = require('../../shared/constants');
const npcData        = require('../data/npcs.json');
const dialogueFiles  = {
  mira:   require('../data/dialogues/mira.json'),
  dorian: require('../data/dialogues/dorian.json'),
  sable:  require('../data/dialogues/sable.json'),
  herald: require('../data/dialogues/herald.json'),
  kael:   require('../data/dialogues/kael.json'),
  pip:    require('../data/dialogues/pip.json'),
};

/** npcs.json keys transitions as "to_OPEN"; the state itself is "OPEN" */
const toState = (transitionKey) => transitionKey.replace(/^to_/, '');

class NPCStateMachine {
  constructor() {
    // Build an NPC lookup by id
    this.npcs = npcData.npcs.reduce((acc, npc) => {
      acc[npc.id] = npc;
      return acc;
    }, {});
  }

  // ─── Dialogue selection ─────────────────────────────────────────────────────

  /**
   * Returns the best dialogue entry for this NPC + player state.
   * Returns null if no dialogue matches.
   */
  getDialogue(npcId, session, trigger = null) {
    const file = dialogueFiles[npcId];
    if (!file) return null;

    const relation = session.getNPCRelation(npcId);
    if (!relation) return null;

    const available = file.dialogues.filter(d => {
      // Match trigger (if provided)
      if (trigger && d.trigger !== trigger) return false;

      // Kael brings this one to the player himself, see getPurposeQuestion()
      if (d.trigger === 'purpose_threshold_met') return false;

      // Match state
      return Array.isArray(d.required_state)
        ? d.required_state.includes(relation.state)
        : (!d.required_state || d.required_state === relation.state);
    });

    const candidates = available.filter(d => {
      // Match visit count
      if (d.required_visit_count !== undefined && relation.interactionCount < d.required_visit_count) return false;

      // Match required flags
      if (d.required_flags) {
        const allFlagsPresent = d.required_flags.every(f => session.hasNPCFlag(npcId, f));
        if (!allFlagsPresent) return false;
      }

      return true;
    });

    // Pick most specific (deepest required state + most flags required)
    candidates.sort((a, b) => {
      const aFlags = (a.required_flags?.length ?? 0);
      const bFlags = (b.required_flags?.length ?? 0);
      return bFlags - aFlags;
    });

    // An NPC can reach a state without the flags or visits its dialogues ask for
    // (e.g. Kael opens after any first answer). Fall back to that state's first
    // dialogue so they never go silent on the player.
    return candidates[0] ?? available[0] ?? null;
  }

  getPurposeQuestion() {
    return { npcId: 'kael', dialogue: dialogueFiles.kael.dialogues.find((d) => d.trigger === 'purpose_threshold_met') };
  }

  // ─── Choice resolution ──────────────────────────────────────────────────────

  /**
   * Process a player's dialogue choice.
   * Applies trust, flags, returns the NPC response text.
   * @returns { npcResponse, axesDelta, trustDelta, worldEffect, innerVoiceTrigger, stateChanged }
   */
  resolveChoice(npcId, dialogueId, choiceId, session) {
    const file = dialogueFiles[npcId];
    if (!file) return null;

    const dialogue = file.dialogues.find(d => d.id === dialogueId);
    if (!dialogue) return null;

    const choice = dialogue.choices.find(c => c.id === choiceId);
    if (!choice) return null;

    // Apply flags
    if (choice.flags_set?.length) {
      choice.flags_set.forEach(f => session.setNPCFlag(npcId, f));
    }

    // Apply trust
    if (choice.trust_delta) {
      session.adjustNPCTrust(npcId, choice.trust_delta);
    }

    // Answers that count toward a condition (e.g. Pip's questions)
    if (choice.log_event) session.logEvent(choice.log_event, { npcId, dialogueId });

    // Increment interaction count
    session.incrementNPCInteraction(npcId);

    // Check for state transition after choice
    const stateChanged = this.evaluateTransitions(npcId, session);

    return {
      npcResponse:        choice.npc_response,
      axesDelta:          choice.axes_delta || {},
      trustDelta:         choice.trust_delta || 0,
      worldEffect:        choice.world_effect || null,
      innerVoiceTrigger:  choice.inner_voice_trigger || null,
      asksPurpose:        dialogue.trigger === 'purpose_threshold_met',
      purposeRole:        choice.purpose_role || null,
      stateChanged,
    };
  }

  // ─── State transition evaluator ─────────────────────────────────────────────

  /**
   * Checks all transition rules for a given NPC + player.
   * Applies valid transitions. Returns the new state if changed, else null.
   */
  evaluateTransitions(npcId, session) {
    const npc      = this.npcs[npcId];
    const relation = session.getNPCRelation(npcId);
    if (!npc || !relation) return null;

    const currentState  = relation.state;
    const transitions   = npc.state_transitions?.[currentState];
    if (!transitions) return null;

    for (const [key, rule] of Object.entries(transitions)) {
      const targetState = toState(key);
      if (this._conditionsMet(rule.conditions, rule.condition_logic || 'AND', relation, session, npcId)) {
        session.setNPCState(npcId, targetState);
        this._triggerRelay(npcId, npc, targetState, session);
        return targetState;
      }
    }
    return null;
  }

  // ─── Relay system ───────────────────────────────────────────────────────────

  _triggerRelay(npcId, npc, newState, session) {
    if (!npc.relay_to?.length || !npc.relay_triggers?.length) return;

    const relayTrigger = `${npcId}_${newState.toLowerCase()}_reached`;
    if (!npc.relay_triggers.includes(relayTrigger)) return;

    // Mark relay flag on Sable's relation so it knows to deliver
    npc.relay_to.forEach(targetId => {
      session.setNPCFlag(targetId, `relay_from_${npcId}`);
    });
  }

  // ─── Dismiss tracking ───────────────────────────────────────────────────────

  recordDismiss(npcId, session) {
    const relation = session.getNPCRelation(npcId);
    if (!relation) return;

    relation.dismissCount = (relation.dismissCount || 0) + 1;

    if (relation.dismissCount >= 3) {
      // Let BehaviorEngine handle the FRACTURED transition via trigger
      return { shouldFracture: true };
    }
    return { shouldFracture: false };
  }

  // ─── Atonement check ─────────────────────────────────────────────────────────

  checkAtonement(npcId, action, session) {
    const npc      = this.npcs[npcId];
    const relation = session.getNPCRelation(npcId);
    if (!npc || !relation || relation.state !== NPC_STATES.FRACTURED) return false;

    const fracturedTransitions = npc.state_transitions?.FRACTURED;
    if (!fracturedTransitions) return false;

    for (const [key, rule] of Object.entries(fracturedTransitions)) {
      const targetState = toState(key);
      const atonementCondition = rule.conditions.find(c => c.type === 'atonement_action');
      if (atonementCondition?.action === action) {
        session.setNPCState(npcId, targetState);
        return true;
      }
    }
    return false;
  }

  // ─── Condition evaluator ─────────────────────────────────────────────────────

  _conditionsMet(conditions, logic, relation, session, npcId) {
    const results = conditions.map(cond => {
      switch (cond.type) {
        case 'interaction_count':
          return this._compare(relation.interactionCount, cond.operator, cond.value);
        case 'trust':
          return this._compare(relation.trust, cond.operator, cond.value);
        case 'dismiss_count':
          return this._compare(relation.dismissCount || 0, cond.operator, cond.value);
        case 'choice_flag':
          return session.hasNPCFlag(npcId, cond.flag);
        case 'atonement_action':
          return false; // handled separately in checkAtonement
        case 'player_shared_path_choice':
          return session.pathsTaken.length > 0;
        case 'pip_questions_answered': {
          const count = session.behaviorLog.filter(e => e.event === 'pip_question_answered').length;
          return this._compare(count, cond.operator, cond.value);
        }
        case 'player_helped_pip_fall':
          return session.hasNPCFlag('pip', 'pip_helped');
        default:
          return false;
      }
    });

    return logic === 'OR'
      ? results.some(Boolean)
      : results.every(Boolean);
  }

  _compare(actual, operator, expected) {
    switch (operator) {
      case '>=': return actual >= expected;
      case '<=': return actual <= expected;
      case '==': return actual == expected;
      case '!=': return actual != expected;
      default:   return false;
    }
  }
}

module.exports = NPCStateMachine;
