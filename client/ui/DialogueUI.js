// ─────────────────────────────────────────────────────────────────────────────
// client/ui/DialogueUI.js
// NPC dialogue box — speaker name, typewriter text, and fading choice buttons.
//
// Design intent:
//  · No box, no border. Text floats up from the bottom edge.
//  · Speaker name is tiny, all-caps, colored with the NPC's aura.
//  · Text types in at a speed that feels like someone is speaking.
//  · Choices appear staggered after text finishes — like they're offered slowly.
//  · Pressing Escape walks away (emits dialogue:dismiss to server).
//  · Pressing 1, 2, 3 selects choices once they've finished appearing.
// ─────────────────────────────────────────────────────────────────────────────

import { t, letters } from '../i18n.js';
import { voice } from '../audio/Voice.js';

// Aura colors — match npcs.json aura_color values. Names come from i18n.js.
const NPC_LABEL = {
  mira:   { color: '#C97B84' },
  dorian: { color: '#4a6fa5' },
  sable:  { color: '#5A8C6E' },
  herald: { color: '#2D7D7D' },
  kael:   { color: '#8090a0' },
  pip:    { color: '#F0DFA0' },
  nila:   { color: '#A9A4C8' },
};

const TYPE_SPEED_PREAMBLE = 22; // ms/char — preamble (italic context)
const TYPE_SPEED_PROMPT   = 26; // ms/char — main NPC speech

// Inject choice number hint styles once into the document head
(function injectStyles() {
  if (document.getElementById('_dialogue-num-styles')) return;
  const s = document.createElement('style');
  s.id = '_dialogue-num-styles';
  s.textContent = `
    .choice-num {
      margin-left: auto;
      padding-left: 16px;
      flex-shrink: 0;
      font-family: 'Inter', sans-serif;
      font-size: 0.58rem;
      font-weight: 300;
      letter-spacing: 0.08em;
      color: rgba(200, 185, 158, 0.18);
      transition: color 0.25s ease;
    }
    .dialogue-choice:hover .choice-num {
      color: rgba(200, 185, 158, 0.42);
    }
  `;
  document.head.appendChild(s);
}());

export class DialogueUI {
  constructor() {
    this._container  = document.getElementById('dialogue-container');
    this._speakerEl  = document.getElementById('dialogue-speaker');
    this._preambleEl = document.getElementById('dialogue-preamble');
    this._textEl     = document.getElementById('dialogue-text');
    this._choicesEl  = document.getElementById('dialogue-choices');
    this._dismissEl  = document.getElementById('dialogue-dismiss-hint');

    this._visible        = false;
    this._timers         = [];    // All scheduled setTimeout IDs
    this._currentNPC     = null;
    this._onChoice       = null;
    this._currentChoices = [];    // Stored for 1/2/3 keyboard selection
    this._choicesReady   = false; // True after all stagger animations complete

    /** Set by UIManager — called when dialogue fully closes (choice OR walk away) */
    this.onClose = null;

    // Bound once so addEventListener / removeEventListener are the same reference
    this._keyHandler = this._onKeyDown.bind(this);

    // Escape → walk away
    document.addEventListener('game:dismiss', () => {
      if (this._visible) this._dismiss();
    });
    this._dismissEl.addEventListener('click', () => {
      this._dismissEl.blur();
      if (this._visible) this._dismiss();
    });
  }

  isVisible() { return this._visible; }

  // ── Show ──────────────────────────────────────────────────────────────────

  /**
   * @param {object}   data     — { npcId, dialogueId, preamble, prompt, choices }
   * @param {function} onChoice — called with choiceId when player selects
   */
  show(data, onChoice) {
    const { npcId, preamble, prompt, choices } = data;

    // Cancel everything from any previous dialogue (timers + keyboard listener)
    this._clearAllTimers();
    window.removeEventListener('keydown', this._keyHandler);

    this._choicesEl.innerHTML    = '';
    this._preambleEl.textContent = '';
    this._textEl.textContent     = '';
    this._currentNPC     = npcId;
    this._onChoice       = onChoice;
    this._currentChoices = choices || [];
    this._choicesReady   = false;
    this._visible        = true;
    this._dismissEl.dataset.i18n = this._currentChoices.length ? 'hint.dismiss' : 'hint.close';
    this._dismissEl.textContent  = t(this._dismissEl.dataset.i18n);
    this._dismissEl.style.color  = '';
    this._container.scrollTop    = 0;

    // Speaker name + aura tint
    const meta = NPC_LABEL[npcId] || { color: '#aaaaaa' };
    this._speakerEl.textContent = t(`npc.${npcId}`).toUpperCase();
    this._speakerEl.style.color = `color-mix(in srgb, ${meta.color} 60%, white)`;

    // ── Slide-up entrance ────────────────────────────────────────────────────
    // Commit the "hidden" position (translateY 16px, opacity 0) via a forced
    // layout, then animate to "visible" in the next paint. This ensures the
    // CSS transition fires for both opacity AND transform simultaneously.
    this._container.classList.remove('visible');
    this._container.classList.add('hidden');
    this._container.getBoundingClientRect(); // force layout so hidden state is committed
    requestAnimationFrame(() => {
      this._container.classList.remove('hidden');
      this._container.classList.add('visible');
    });

    // Register keyboard listener
    window.addEventListener('keydown', this._keyHandler);

    // Type text — preamble first (if present), then main prompt
    if (preamble && preamble.trim()) {
      this._typewrite(this._preambleEl, preamble, TYPE_SPEED_PREAMBLE, () => {
        this._scheduleTimer(() => {
          voice.speak(prompt, npcId);
          this._typewrite(this._textEl, prompt || '', TYPE_SPEED_PROMPT, () => {
            this._showChoices(choices || []);
          });
        }, 300);
      });
    } else {
      voice.speak(prompt, npcId);
      this._typewrite(this._textEl, prompt || '', TYPE_SPEED_PROMPT, () => {
        this._showChoices(choices || []);
      });
    }
  }

  // ── Hide ──────────────────────────────────────────────────────────────────

  hide() {
    if (!this._visible) return;
    this._visible      = false;
    this._choicesReady = false;

    voice.stop();
    this._clearAllTimers();
    window.removeEventListener('keydown', this._keyHandler);

    this._container.classList.remove('visible');
    this._container.classList.add('hidden');

    // Notify UIManager that dialogue has closed — resets _activeMajor.
    // Called here (not just in _dismiss) so choice selection also unlocks the UI.
    const onClose = this.onClose;
    this.onClose = null; // clear so a stale hide() can't double-fire
    onClose?.();

    // Clear DOM content after the CSS fade-out completes
    this._scheduleTimer(() => {
      this._preambleEl.textContent = '';
      this._textEl.textContent     = '';
      this._choicesEl.innerHTML    = '';
    }, 800); // matches the 0.7s CSS transition + a small buffer
  }

  // ── Keyboard handler (1 / 2 / 3 selection) ───────────────────────────────

  _onKeyDown(e) {
    if (!this._choicesReady)                return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const idx = parseInt(e.key, 10) - 1; // '1' → 0, '2' → 1, '3' → 2
    if (idx >= 0 && idx < this._currentChoices.length) {
      e.preventDefault();
      this._handleChoice(this._currentChoices[idx].id);
    }
  }

  // ── Typewriter ────────────────────────────────────────────────────────────

  _typewrite(el, text, speed, onComplete) {
    el.textContent = '';
    const parts = letters(text);
    let i = 0;

    const tick = () => {
      if (i < parts.length) {
        el.textContent += parts[i++];
        this._scheduleTimer(tick, speed);
      } else {
        onComplete?.();
      }
    };

    tick(); // first character appended synchronously
  }

  // ── Timer management ─────────────────────────────────────────────────────
  // All timers are registered here so _clearAllTimers() can cancel any of them,
  // including mid-typewriter chains and cleanup delays.

  _scheduleTimer(fn, delay) {
    const id = setTimeout(fn, delay);
    this._timers.push(id);
    return id;
  }

  _clearAllTimers() {
    this._timers.forEach(clearTimeout);
    this._timers = [];
  }

  // ── Choices ───────────────────────────────────────────────────────────────

  _showChoices(choices) {
    if (!choices.length) {
      // No choices → brighten the dismiss hint so it's the obvious action
      this._dismissEl.style.color = 'rgba(255,248,235,0.85)';
      return;
    }

    choices.forEach((choice, idx) => {
      const btn = document.createElement('button');
      btn.className = 'dialogue-choice';
      btn.appendChild(document.createTextNode(choice.text));

      // Subtle keyboard hint — right-aligned via margin-left:auto on flex parent
      const numSpan = document.createElement('span');
      numSpan.className   = 'choice-num';
      numSpan.textContent = String(idx + 1);
      numSpan.setAttribute('aria-hidden', 'true');
      btn.appendChild(numSpan);

      btn.addEventListener('click', () => this._handleChoice(choice.id));
      this._choicesEl.appendChild(btn);

      // Staggered reveal — each choice slides in 160ms after the previous
      this._scheduleTimer(() => btn.classList.add('ready'), idx * 160 + 120);
    });

    // Enable keyboard selection after the last choice has fully appeared
    const enableAt = (choices.length - 1) * 160 + 120 + 400;
    this._scheduleTimer(() => { this._choicesReady = true; }, enableAt);
  }

  _handleChoice(choiceId) {
    if (!this._visible) return; // guard against double-fire (click + key)
    this._onChoice?.(choiceId);
    this.hide();
  }

  // ── Dismiss (Escape / walk away) ─────────────────────────────────────────
  // Distinct from hide() — also emits the server-side walk-away event.

  _dismiss() {
    // An NPC's final reply has no choices — closing it is not walking away
    if (this._currentChoices.length) {
      document.dispatchEvent(new CustomEvent('game:dialogueDismissed', {
        detail: { npcId: this._currentNPC },
      }));
    }
    this.hide();
  }
}
