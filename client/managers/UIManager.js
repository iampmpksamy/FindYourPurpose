// ─────────────────────────────────────────────────────────────────────────────
// client/managers/UIManager.js
// Central UI coordinator with emotional pacing and transition safety.
//
// Priority (highest → lowest):
//   1. PurposeReveal — sacred, full-screen, never interrupted; waits its turn
//   2. InnerVoice    — near-sacred, dims world, auto-dismisses
//   3. Dialogue      — conversational, dismissible
//   4. Indicator     — passive, world-anchored
//
// Transition rules (enforced here):
//   • Nothing snaps. Every show/hide uses fade transitions.
//   • If a lower-priority element is currently showing and a higher one fires,
//     the lower element fades out first, then the higher fades in.
//   • InnerVoice has a queue — it never discards messages unless PurposeReveal
//     takes over.
//   • InnerVoice waits for an open dialogue to close, and a dialogue that arrives
//     during InnerVoice is shown right after it, so neither is ever lost.
//   • Choice feedback fires after a 60ms delay so the hide animation has begun
//     and the physical response doesn't feel simultaneous with the UI vanishing.
// ─────────────────────────────────────────────────────────────────────────────

import { DialogueUI }           from '../ui/DialogueUI.js';
import { InnerVoiceOverlay }    from '../ui/InnerVoiceOverlay.js';
import { InteractionIndicator } from '../ui/InteractionIndicator.js';
import { PurposeReveal }        from '../ui/PurposeReveal.js';
import { t }                    from '../i18n.js';
import { TIMING }               from '../utils/Transitions.js';

// ── Transition timing ─────────────────────────────────────────────────────────
// How long to wait after hiding a major element before showing the next.
// This prevents two elements being visible simultaneously (= jarring).
const CROSSFADE_GAP_MS = 120;

// Delay before player feedback visual fires after a dialogue choice
const CHOICE_FEEDBACK_DELAY_MS = 60;

// After a dialogue closes, how long to wait for the NPC's reply before a
// waiting inner voice may play
const REPLY_GRACE_MS = 1000;

export class UIManager {
  constructor() {
    this._dialogue    = new DialogueUI();
    this._innerVoice  = new InnerVoiceOverlay();
    this._indicator   = new InteractionIndicator();
    this._purpose     = new PurposeReveal();

    // 'none' | 'dialogue' | 'innerVoice' | 'purposeReveal'
    this._activeMajor = 'none';

    // True while an element is mid-transition (hide in progress).
    // Prevents new show() calls from firing during a fade-out.
    this._transitioning = false;

    // Queue for inner voice texts that arrive while one is playing
    this._innerVoiceQueue = [];

    // Dialogue that arrived while an inner voice was playing: { data, onChoice }
    this._pendingDialogue = null;
    this._drainTimer      = null;

    // Purpose waiting for the conversation to end: { data, onShown }
    this._pendingPurpose  = null;
    this._purposeTimer    = null;

    // Reference to NPCReactionSystem — injected after construction
    // so there's no circular dependency.
    this._npcReactions = null;
  }

  /**
   * Wire in NPCReactionSystem after all systems are constructed.
   * Called from main.js after both are instantiated.
   * @param {NPCReactionSystem} system
   */
  setNPCReactionSystem(system) {
    this._npcReactions = system;
  }

  // ── Dialogue ──────────────────────────────────────────────────────────────

  /**
   * Show NPC dialogue. Held until an active inner voice ends; rejected during PurposeReveal.
   * If another dialogue is already showing, fades it out before showing new one.
   *
   * @param {object}   data     — { npcId, dialogueId, preamble, prompt, choices }
   * @param {function} onChoice — called with choiceId when player picks
   */
  showDialogue(data, onChoice) {
    if (this._activeMajor === 'purposeReveal') return;
    if (this._activeMajor === 'innerVoice') {
      this._pendingDialogue = { data, onChoice };
      return;
    }
    if (this._transitioning) return;

    const show = () => {
      this._activeMajor   = 'dialogue';
      this._transitioning = false;
      this._indicator.hide();

      this._dialogue.show(data, (choiceId) => {
        // Fire NPC physical reaction after a short delay
        setTimeout(() => {
          this._fireChoiceFeedback(data.npcId, choiceId, data.choices || []);
        }, CHOICE_FEEDBACK_DELAY_MS);

        onChoice?.(choiceId);
      });

      this._dialogue.onClose = () => {
        if (this._activeMajor === 'dialogue') this._activeMajor = 'none';
        this._scheduleDrain();
      };
    };

    // If a dialogue is already showing, fade it out first
    if (this._activeMajor === 'dialogue') {
      this._transitioning = true;
      this._dialogue.hide();
      setTimeout(show, TIMING.NORMAL + CROSSFADE_GAP_MS);
    } else {
      show();
    }
  }

  // ── Inner Voice ───────────────────────────────────────────────────────────

  /**
   * Show the Inner Voice overlay.
   * Queues if one is already playing or a dialogue is open.
   * Discards only if PurposeReveal is active.
   *
   * @param {string} text
   */
  showInnerVoice(text) {
    if (this._activeMajor === 'purposeReveal') return;

    if (this._activeMajor !== 'none' || this._drainTimer) {
      this._innerVoiceQueue.push(text);
      return;
    }

    this._activeMajor = 'innerVoice';
    this._innerVoice.show(text, () => {
      this._activeMajor = 'none';
      this._drain();
    });
  }

  /** Give the NPC's reply a moment to arrive before playing a waiting voice */
  _scheduleDrain() {
    clearTimeout(this._drainTimer);
    this._drainTimer = setTimeout(() => {
      this._drainTimer = null;
      this._drain();
    }, REPLY_GRACE_MS);
  }

  /** Show whatever has been waiting: a held dialogue first, then inner voices */
  _drain() {
    if (this._activeMajor !== 'none') return;
    if (this._pendingDialogue) {
      const { data, onChoice } = this._pendingDialogue;
      this._pendingDialogue = null;
      this.showDialogue(data, onChoice);
    } else if (this._innerVoiceQueue.length > 0) {
      this.showInnerVoice(this._innerVoiceQueue.shift());
    } else if (this._pendingPurpose) {
      const { data, onShown } = this._pendingPurpose;
      this._revealPurpose(data, onShown);
    }
  }

  // ── Purpose Reveal ────────────────────────────────────────────────────────

  /**
   * Show the Purpose Reveal ceremony once Kael's last words and the inner
   * voice are over. After 90 seconds it no longer waits.
   *
   * @param {object}   data — { display, archetype, statement, auraColor, role }
   * @param {function} onShown — called when the ceremony begins
   */
  showPurposeReveal(data, onShown) {
    if (this._activeMajor === 'none' && !this._drainTimer) {
      this._revealPurpose(data, onShown);
      return;
    }
    this._pendingPurpose = { data, onShown };
    clearTimeout(this._purposeTimer);
    this._purposeTimer = setTimeout(() => this._revealPurpose(data, onShown), 90_000);
  }

  _revealPurpose(data, onShown) {
    clearTimeout(this._purposeTimer);
    this._pendingPurpose = null;
    // Cancel anything in progress — purpose waits for no one
    this._dialogue.hide();
    this._innerVoice.cancel();
    this._innerVoiceQueue = [];
    this._pendingDialogue = null;
    clearTimeout(this._drainTimer);
    this._drainTimer      = null;
    this._transitioning   = false;
    this._activeMajor     = 'purposeReveal';

    // Brief pause after hiding previous UI before the ceremony begins
    setTimeout(() => {
      onShown?.();
      this._purpose.show(data, () => {
        this._activeMajor = 'none';
      });
    }, CROSSFADE_GAP_MS);
  }

  // ── Interaction indicator ─────────────────────────────────────────────────

  showInteractionIndicator(screenX, screenY, hint) {
    if (this._activeMajor !== 'none') return;
    this._indicator.show(screenX, screenY, hint);
  }

  hideInteractionIndicator() {
    this._indicator.hide();
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  /** True while any major UI has focus — player movement/interact blocked */
  isLocked() {
    return this._activeMajor !== 'none';
  }

  isDialogueVisible() {
    return this._activeMajor === 'dialogue';
  }

  // ── NPC state change hint ─────────────────────────────────────────────────

  /**
   * Called when server signals npc:stateChange.
   * Visible feedback is handled by WorldEffectSystem (glow pulse).
   * UIManager only shows the notification and resets glow if needed.
   */
  onNPCStateChange(npcId, newState, forgave) {
    if (forgave) {
      window.__game?.addNotification?.(t('note.forgave', { name: t(`npc.${npcId}`) }));
      this._npcReactions?.restoreGlow(npcId);
    }
    if (newState === 'FRACTURED') {
      window.__game?.addNotification?.(t('note.withdrawn', { name: t(`npc.${npcId}`) }));
      this._npcReactions?.resetGlow(npcId);
    }
  }

  // ── Choice feedback ───────────────────────────────────────────────────────

  /**
   * Fires after a dialogue choice is made.
   * Looks at the choice text to determine the sentiment, then
   * routes to NPCReactionSystem for the physical NPC response.
   *
   * sentiment detection is intentionally simple — the choice ID suffix
   * carries the hint (e.g. "c1_connect", "c2_reflect", "c3_dismiss").
   * Falls back to 'reflect' if no suffix matches.
   *
   * @param {string}  npcId
   * @param {string}  choiceId
   * @param {Array}   choices    Full choices array from dialogue data
   */
  _fireChoiceFeedback(npcId, choiceId, choices) {
    if (!this._npcReactions) return;

    let sentiment = 'reflect'; // safe default

    const id = (choiceId || '').toLowerCase();
    if (id.includes('connect') || id.includes('help') || id.includes('listen') || id.includes('stay')) {
      sentiment = 'connect';
    } else if (id.includes('push') || id.includes('challenge') || id.includes('argue')) {
      sentiment = 'push';
    } else if (id.includes('dismiss') || id.includes('leave') || id.includes('ignore') || id.includes('no')) {
      sentiment = 'dismiss';
    }

    this._npcReactions.onChoiceMade(npcId, sentiment);
  }

  // ── Player feedback (called externally) ───────────────────────────────────

  /**
   * Direct choice feedback trigger for use when the game has explicit
   * sentiment data (from server choice response).
   *
   * @param {string} npcId
   * @param {'connect'|'reflect'|'push'|'dismiss'} sentiment
   */
  flashChoiceFeedback(npcId, sentiment) {
    if (!this._npcReactions) return;
    this._npcReactions.onChoiceMade(npcId, sentiment);
  }
}
