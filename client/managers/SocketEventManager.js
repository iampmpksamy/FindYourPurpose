// ─────────────────────────────────────────────────────────────────────────────
// client/managers/SocketEventManager.js
// Bridges Socket.io server events to UIManager, AtmosphereSystem,
// and WorldEffectSystem. Also handles all client → server emits.
// ─────────────────────────────────────────────────────────────────────────────

import { CLIENT_EVENTS, SERVER_EVENTS } from '../constants.js';
import { getSetting, onSettingChange } from '../settings.js';
import { t } from '../i18n.js';
import { ConnectionNotice } from '../ui/ConnectionNotice.js';
import { PurposeCard } from '../ui/PurposeCard.js';

// The token lets the server recognise a returning player. It is a secret, like
// a password: never log it or show it. Storage can be blocked by the browser;
// the game then still works, but progress is lost when the page closes.
const TOKEN_KEY = 'fyp.playerToken';

function readToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

function writeToken(token) {
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* storage blocked */ }
}

export class SocketEventManager {
  /**
   * @param {UIManager}          uiManager
   * @param {AtmosphereSystem}   atmosphereSystem
   * @param {WorldEffectSystem}  worldEffectSystem
   */
  constructor(uiManager, atmosphereSystem, worldEffectSystem) {
    this._ui          = uiManager;
    this._atm         = atmosphereSystem;
    this._effects     = worldEffectSystem;
    this._socket      = null;
    this._playerName  = 'Stranger';
    this._token       = readToken();
    this._notice      = new ConnectionNotice();
    this._card        = new PurposeCard();

    /** True once the server confirms this player has not lived through Pip's fall yet */
    this.pipCanFall   = false;

    // Movement throttle
    this._lastMoveAt  = 0;
    this._MOVE_RATE   = 50; // ms between move emits
  }

  // ── Connection ────────────────────────────────────────────────────────────

  connect(playerName) {
    this._playerName = playerName || 'Stranger';

    // Socket.io global loaded via <script src="socket.io/socket.io.js">.
    // Connect to whichever host served this page. A path prefix (e.g. a reverse
    // proxy at /proxy/4000/) belongs in `path`; in the URL, Socket.io would
    // treat it as a namespace and the server would reject it.
    this._socket = io({
      path: new URL('socket.io', document.baseURI).pathname,
      transports: ['websocket', 'polling'],
      // A function, so reconnects send the token received since the first connect
      auth: (send) => send({ token: this._token }),
    });

    this._socket.on('connect', () => {
      console.log('[Socket] Connected:', this._socket.id);
      this._notice.restored();
      // Send name on first connect (server stores via session)
      this._socket.emit(CLIENT_EVENTS.PLAYER_SET_NAME, { name: this._playerName, language: getSetting('language') });
    });

    this._socket.on('disconnect', (reason) => {
      window.__game?.clearRemotePlayers?.(); // the server re-sends everyone on reconnect
      if (reason === 'io server disconnect') {
        window.__game?.addNotification?.(t('note.replaced'));
      } else {
        this._notice.lost();
      }
    });

    onSettingChange((key, value) => {
      if (key !== 'language') return;
      this._socket.emit(CLIENT_EVENTS.SET_LANGUAGE, { language: value });
      if (this._purpose) this._showBadge();
    });

    // Listen for dialogue dismiss events from DialogueUI
    document.addEventListener('game:dialogueDismissed', (e) => {
      if (e.detail?.npcId) this.emitDialogueDismiss(e.detail.npcId);
    });

    this._socket.on('connect_error', (err) => {
      console.warn('[Socket] Connection error:', err.message);
      this._notice.lost();
    });

    this._bindServerEvents();
  }

  // ── Server → Client bindings ─────────────────────────────────────────────

  _bindServerEvents() {
    const s = this._socket;

    // ── Session ──────────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.SESSION_READY, (data) => {
      this._token = data.token;
      writeToken(data.token);
      this.pipCanFall = !data.pipFall;
      if (data.pipFall) window.__game?.resolvePip?.();
      if (data.nilaInside) window.__game?.bringNilaInside?.(true);
      if (data.purpose) this._applyPurpose(data.purpose); // already revealed on an earlier visit
    });

    s.on(SERVER_EVENTS.PIP_RESOLVED, () => {
      this.pipCanFall = false;
      window.__game?.resolvePip?.();
    });

    // ── Dialogue ─────────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.NPC_DIALOGUE, (data) => {
      if (data.arrives) window.__game?.bringNPC?.(data.npcId);
      this._ui.showDialogue(data, (choiceId) => {
        this.emitDialogueChoice(data.npcId, data.dialogueId, choiceId);
      });
    });

    // ── Inner Voice ───────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.INNER_VOICE_FIRE, (data) => {
      this._ui.showInnerVoice(data.text);
    });

    // ── Atmosphere ────────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.ATMOSPHERE_UPDATE, (data) => {
      this._atm.apply(data);
    });

    // ── World Effect ──────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.WORLD_EFFECT, (data) => {
      this._effects.apply(data.effectId, data.position);
    });

    // ── Purpose Reveal ────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.PURPOSE_REVEAL, (data) => {
      this._ui.showPurposeReveal(data, () => {
        this._applyPurpose(data);
        s.emit(CLIENT_EVENTS.PURPOSE_SEEN);
      });
    });

    // ── NPC state change ─────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.NPC_STATE_CHANGE, (data) => {
      if (data.npcId === 'nila' && data.newState === 'VULNERABLE') window.__game?.bringNilaInside?.(false);
      this._ui.onNPCStateChange(data.npcId, data.newState, data.forgave);
      // Pulse glow on the NPC mesh
      if (!data.forgave) this._effects.pulseNPCGlow(data.npcId, data.newState);
    });

    s.on(SERVER_EVENTS.ATONE_LIST, (steps) => window.__game?.setKeepsakes?.(steps));

    // ── Remote players ────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.PLAYER_JOINED, (data) => {
      window.__game?.spawnRemotePlayer?.(data.playerId, data.position || { x: 0, y: 0, z: 0 }, data.existing);
    });

    s.on(SERVER_EVENTS.PLAYER_LEFT, (data) => {
      window.__game?.despawnRemotePlayer?.(data.playerId);
    });

    s.on(SERVER_EVENTS.PLAYER_MOVED, (data) => {
      window.__game?.moveRemotePlayer?.(data.playerId, data.position);
    });

    s.on(SERVER_EVENTS.PLAYER_ROLE_SET, (data) => {
      window.__game?.setRemotePlayerRole?.(data.playerId, data.auraColor);
    });

    // ── World notes ───────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.NOTES_LIST, (notes) => {
      window.__game?.clearNotes?.(); // the full list, also after a reconnect
      for (const note of notes) window.__game?.placeWorldNote?.(note);
    });
    s.on(SERVER_EVENTS.NOTE_PLACED,  (note) => window.__game?.placeWorldNote?.(note));
    s.on(SERVER_EVENTS.NOTE_REMOVED, (data) => window.__game?.removeWorldNote?.(data.noteId));
    s.on(SERVER_EVENTS.NOTE_RESULT,  (data) => window.__game?.noteResult?.(data.error));

    // ── Emotes ────────────────────────────────────────────────────────────────
    s.on(SERVER_EVENTS.EMOTE_RECEIVED, (data) => {
      window.__game?.playRemoteGesture?.(data.fromPlayerId, data.emote);
    });

    // ── NPC seek (NPC walks toward player) ────────────────────────────────────
    s.on(SERVER_EVENTS.NPC_SEEK, (data) => {
      this._effects.animateNPCSeek(data.npcId);
    });
  }

  /** Aura and identity badge — on reveal, and again when a player returns */
  _applyPurpose(purpose) {
    window.__game?.revealPlayerAura?.(purpose.auraColor);
    this._purpose = purpose;
    this._card.setPurpose(purpose);
    this._showBadge();
  }

  _showBadge() {
    const badge = document.getElementById('player-role-badge');
    if (!badge) return;
    badge.textContent = t(`role.${this._purpose.role}`).toUpperCase();
    badge.classList.add('revealed');
  }

  // ── Client → Server emits ─────────────────────────────────────────────────

  emitMove(position) {
    const now = Date.now();
    // Not while disconnected: every step would be kept and sent at once later
    if (!this._socket?.connected || now - this._lastMoveAt < this._MOVE_RATE) return;
    this._lastMoveAt = now;
    this._socket.emit(CLIENT_EVENTS.PLAYER_MOVE, position);
  }

  emitInteract(npcId) {
    this._socket?.emit(CLIENT_EVENTS.PLAYER_INTERACT, { npcId });
  }

  emitPipFall() {
    this._socket?.emit(CLIENT_EVENTS.PIP_FALL);
  }

  emitAtoneStep(npcId, index) {
    this._socket?.emit(CLIENT_EVENTS.ATONE_STEP, { npcId, index });
  }

  emitStill() {
    this._socket?.emit(CLIENT_EVENTS.PLAYER_STILL, { durationMs: 30000 });
  }

  emitPath(pathName) {
    this._socket?.emit(CLIENT_EVENTS.PLAYER_PATH, { pathName });
  }

  emitReachLocation(locationId) {
    this._socket?.emit(CLIENT_EVENTS.REACH_LOCATION, { location_id: locationId });
  }

  emitDialogueChoice(npcId, dialogueId, choiceId) {
    this._socket?.emit(CLIENT_EVENTS.DIALOGUE_CHOICE, { npcId, dialogueId, choiceId });
  }

  emitDialogueDismiss(npcId) {
    this._socket?.emit(CLIENT_EVENTS.DIALOGUE_DISMISS, { npcId });
  }

  emitEmote(emote) {
    this._socket?.emit(CLIENT_EVENTS.PROXIMITY_EMOTE, { emote });
  }

  emitNote(text) {
    this._socket?.emit(CLIENT_EVENTS.NOTE_CREATE, { text });
  }

  emitNoteRead(noteId, durationMs) {
    this._socket?.emit(CLIENT_EVENTS.NOTE_READ, { noteId, durationMs });
  }

  emitNoteReport(noteId) {
    this._socket?.emit(CLIENT_EVENTS.NOTE_REPORT, { noteId });
  }
}
