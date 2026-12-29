// ─────────────────────────────────────────────────────────────────────────────
// server/index.js
// Express + Socket.io entry point. Wires all game systems together.
// ─────────────────────────────────────────────────────────────────────────────

const express         = require('express');
const http            = require('http');
const { Server }      = require('socket.io');
const path            = require('path');

const { CLIENT_EVENTS, SERVER_EVENTS, NPC_IDS, PATHS, EMOTES, THRESHOLDS } = require('../shared/constants');
const PlayerSession   = require('./game/PlayerSession');
const BehaviorEngine  = require('./game/BehaviorEngine');
const NPCStateMachine = require('./game/NPCStateMachine');
const InnerVoiceManager = require('./game/InnerVoiceManager');
const AtmosphereEngine  = require('./game/AtmosphereEngine');
const ProgressStore     = require('./game/ProgressStore');
const Localizer         = require('./game/Localizer');
const NoteStore         = require('./game/NoteStore');
const PlayerCount       = require('./game/PlayerCount');
const Atonement         = require('./game/Atonement');

// ─── Setup ────────────────────────────────────────────────────────────────────

const app    = express();
const server = http.createServer(app);

// Extra sites that may connect, e.g. ALLOWED_ORIGINS=https://a.example,https://b.example
const ALLOWED_ORIGINS = new Set((process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean));

/**
 * Only pages served by this game may connect. Browsers do not apply CORS to
 * WebSockets, so the server has to compare the page's address itself.
 * Requests without an Origin do not come from another website's page.
 */
function isOwnPage({ origin, host }) {
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

const io     = new Server(server, {
  allowRequest: (req, done) => {
    const allowed = isOwnPage(req.headers);
    if (!allowed) console.warn(`[Socket] Refused a page from ${String(req.headers.origin).slice(0, 100)} (this host is ${req.headers.host})`);
    done(null, allowed);
  },
  maxHttpBufferSize: 10_000, // bytes; the largest real message is a short note
});

app.use(express.static(path.join(__dirname, '../client'), {
  // Always ask whether a file changed. Otherwise a proxy or browser may mix
  // files from before and after an update.
  // Library folders carry their version in the name, so those never change.
  setHeaders: (res, file) => res.setHeader('Cache-Control',
    file.includes(`${path.sep}vendor${path.sep}`) ? 'public, max-age=31536000, immutable' : 'private, no-cache'),
}));

// ─── Game state ───────────────────────────────────────────────────────────────

/** @type {Map<string, PlayerSession>} socketId → session */
const sessions = new Map();

/** @type {Map<string, string>} player token → socketId currently playing as them */
const activeTokens = new Map();

const DATA_DIR        = process.env.DATA_DIR || path.join(__dirname, '../data/players');
const progressStore   = new ProgressStore(DATA_DIR);
const noteStore       = new NoteStore(DATA_DIR);
const playerCount     = new PlayerCount(DATA_DIR);
const behaviorEngine  = new BehaviorEngine(io);
const npcMachine      = new NPCStateMachine();
const atmosphereEngine = new AtmosphereEngine(io, sessions);

atmosphereEngine.start();

/** How many people are playing now, played today, and have ever played */
app.get('/stats', (req, res) => {
  const online = [...sessions.values()].filter((s) => s.entered).length;
  res.set('Cache-Control', 'private, no-cache').json({ online, ...playerCount.get() });
});

// ─── Payload validation ───────────────────────────────────────────────────────
// Everything a client sends is untrusted. An exception inside a socket handler
// would otherwise take the whole server down for every player.

const VALID_NPCS  = new Set(Object.values(NPC_IDS));
const VALID_PATHS = new Set(Object.values(PATHS));

/** Returns a clean { x, y, z } or null if the position is unusable */
function parsePosition(p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  return { x: p.x, y: Number.isFinite(p.y) ? p.y : 0, z: p.z };
}

/** Registers a handler that always receives an object and can never crash the server */
function onEvent(socket, event, handler) {
  socket.on(event, (data) => {
    try {
      handler(data && typeof data === 'object' ? data : {});
    } catch (err) {
      console.error(`[Socket] Error handling "${event}" from ${socket.id}:`, err);
    }
  });
}

// ─── Players near each other ──────────────────────────────────────────────────

const distanceBetween = (a, b) => Math.hypot(
  a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z,
);

/** Two players who stay close for a minute share a moment, no words needed */
function checkCompany() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    const near = new Map();
    for (const other of sessions.values()) {
      if (other === session || distanceBetween(session, other) > THRESHOLDS.PROXIMITY_DISTANCE) continue;
      near.set(other.playerId, session.nearSince.get(other.playerId) ?? now);
    }
    session.nearSince = near;
    const longest = Math.max(0, ...[...near.values()].map((since) => now - since));
    if (longest < THRESHOLDS.PROXIMITY_BOND_MS) continue;

    session.playerInteractions++;
    const result = behaviorEngine.process(session, 'player:near_player', { duration_ms: longest });
    const socket = io.sockets.sockets.get(id);
    if (socket) handleEngineResult(socket, session, result);
    session.nearSince.clear();
  }
}
setInterval(checkCompany, 5000);

// ─── Progress ─────────────────────────────────────────────────────────────────

function saveProgress(session) {
  if (session.token && session.hasProgress()) progressStore.save(session.token, session.toJSON());
}

/**
 * Creates the session for a new connection, restoring saved progress if the
 * browser sent a known token. A player can only be connected once: a newer
 * connection takes over from the older one.
 */
function openSession(socket) {
  const session = new PlayerSession(socket.id, socket.id);
  const sent    = socket.handshake.auth?.token;
  const token   = ProgressStore.isValidToken(sent) ? sent : ProgressStore.createToken();

  const previousId = activeTokens.get(token);
  const previous   = sessions.get(previousId);
  if (previous) {
    saveProgress(previous);
    previous.token = null; // it must not overwrite the newer connection's save
    io.sockets.sockets.get(previousId)?.disconnect(true);
  }

  const saved = progressStore.load(token);
  if (saved) {
    try {
      if (session.restore(saved)) console.log(`[Progress] Restored progress for ${socket.id}`);
      else console.error('[Progress] Save has an unknown version, starting fresh without saving');
      session.token = saved.version === session.toJSON().version ? token : null;
    } catch (err) {
      console.error('[Progress] Could not restore a save, starting fresh without saving:', err);
      return { session: new PlayerSession(socket.id, socket.id), token };
    }
  } else {
    session.token = token;
  }

  activeTokens.set(token, socket.id);
  return { session, token };
}

// ─── Session timers ───────────────────────────────────────────────────────────

const TIMER_MS = 30_000;
const INTRO_MS = 15_000; // the opening sequence, with some room

/** Fires session milestone checks every 30 seconds per player */
function startSessionTimer(session, socket) {
  const timer = setInterval(() => {
    const activeMs = session.getActiveSessionMs();
    const totalMs  = session.getTotalPlaytimeMs();

    // Depth level update
    const prevDepth = session.depthLevel;
    session.updateDepthLevel();
    if (session.depthLevel !== prevDepth) {
      console.log(`[Session] Player ${session.playerId} → depth level ${session.depthLevel}`);
    }

    // Session milestones
    const milestoneEvents = [];
    if (activeMs >= THRESHOLDS.HERALD_SEEK_MS && !session.hasNPCFlag('herald', 'herald_seek_fired')) {
      session.setNPCFlag('herald', 'herald_seek_fired');
      milestoneEvents.push({ event: 'session:milestone', meta: { active_ms: activeMs } });
    }
    if (totalMs >= THRESHOLDS.SABLE_SEEK_MS && !session.triggerFiredAt.has('trg_session_sable')) {
      milestoneEvents.push({ event: 'session:cumulative_milestone', meta: { total_play_ms: totalMs } });
    }
    // Wait out the voice cooldown: this trigger fires once, so its voice must not be blocked
    if (activeMs >= THRESHOLDS.ALONE_MS && session.playerInteractions === 0
        && !session.triggerFiredAt.has('trg_no_player_contact')
        && new InnerVoiceManager(session).getRemainingCooldownMs() === 0) {
      milestoneEvents.push({ event: 'session:milestone', meta: { active_ms: activeMs, player_interactions: 0 } });
    }

    for (const { event, meta } of milestoneEvents) {
      const result = behaviorEngine.process(session, event, meta);
      handleEngineResult(socket, session, result);
    }

    const stage = behaviorEngine.purposeStage(session);
    if (stage === 'ask')    askPurposeQuestion(socket, session);
    if (stage === 'reveal') handleRoleLock(socket, session, behaviorEngine.lockRole(session));

    saveProgress(session);
  }, TIMER_MS);

  return timer;
}

// ─── Socket events ────────────────────────────────────────────────────────────

io.on('connection', (socket) => {
  console.log(`[Socket] Connected: ${socket.id}`);

  const { session, token } = openSession(socket);
  sessions.set(socket.id, session);

  socket.emit(SERVER_EVENTS.SESSION_READY, {
    token,
    purpose: session.purposeSeen ? Localizer.purpose(session.purposeStatement, session.language) : null,
    pipFall: session.pipFall,
    nilaInside: session.hasNPCFlag(NPC_IDS.NILA, 'nila_invited'),
  });

  const sessionTimer = startSessionTimer(session, socket);

  // Send current atmosphere to new player
  atmosphereEngine.syncToSocket(socket.id);

  // Tell the new player about everyone who is already here
  for (const other of sessions.values()) {
    if (other === session) continue;
    socket.emit(SERVER_EVENTS.PLAYER_JOINED, {
      playerId: other.playerId,
      position: other.position,
      existing: true,
    });
    if (other.auraColor) {
      socket.emit(SERVER_EVENTS.PLAYER_ROLE_SET, {
        playerId: other.playerId, role: other.role, auraColor: other.auraColor,
      });
    }
  }

  // Notify others
  socket.broadcast.emit(SERVER_EVENTS.PLAYER_JOINED, {
    playerId: session.playerId,
    position: session.position,
  });
  if (session.auraColor) {
    socket.broadcast.emit(SERVER_EVENTS.PLAYER_ROLE_SET, {
      playerId: session.playerId, role: session.role, auraColor: session.auraColor,
    });
  }

  // Something from last time they had not heard about yet. Wait out the intro.
  for (const triggerId of session.pendingChecks) lookBack(socket, session, triggerId, INTRO_MS);

  // They left between earning their purpose and seeing it. Wait out the intro.
  if (session.purposeRevealed && !session.purposeSeen) {
    schedulePurposeReveal(socket, session, INTRO_MS);
  }

  // ── Player name ────────────────────────────────────────────────────────────
  // Client emits this once immediately after connect.
  // Without this handler the player's chosen name is silently dropped
  // and session.playerName remains as socket.id forever.
  onEvent(socket, CLIENT_EVENTS.PLAYER_SET_NAME, (data) => {
    if (Localizer.isLanguage(data.language)) session.language = data.language;
    if (!data.name) return;
    if (!session.entered) { // past the start screen: this is a player, not just an open page
      session.entered = true;
      playerCount.add(ProgressStore.idOf(token));
    }
    const name = String(data.name).trim().slice(0, 24) || 'Stranger';
    session.playerName = name;
    console.log(`[Session] ${socket.id} → name: "${name}"`);
  });

  onEvent(socket, CLIENT_EVENTS.SET_LANGUAGE, (data) => {
    if (Localizer.isLanguage(data.language)) session.language = data.language;
  });

  // ── Movement ───────────────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.PLAYER_MOVE, (data) => {
    const position = parsePosition(data);
    if (!position) return;
    session.position = position;
    clearTimeout(session.sitTimer); // got up
    socket.broadcast.emit(SERVER_EVENTS.PLAYER_MOVED, {
      playerId: session.playerId,
      position,
    });
    session.lastActiveAt = Date.now();
  });

  // ── Stillness ──────────────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.PLAYER_STILL, (data) => {
    const result = behaviorEngine.process(session, 'player:still', { durationMs: Number(data.durationMs) });
    handleEngineResult(socket, session, result);
  });

  // ── Path choice ────────────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.PLAYER_PATH, (data) => {
    const { pathName } = data;
    if (!VALID_PATHS.has(pathName)) return;
    if (!session.pathsTaken.includes(pathName)) {
      session.pathsTaken.push(pathName);
    }
    const result = behaviorEngine.process(session, 'player:path', { pathName });
    handleEngineResult(socket, session, result);
  });

  // ── Dialogue choice ────────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.DIALOGUE_CHOICE, (data) => {
    const { npcId, dialogueId, choiceId } = data;

    // Only the dialogue the server actually opened can be answered, and only once
    const open = session.openDialogue;
    if (!open || open.npcId !== npcId || open.dialogueId !== dialogueId) return;

    const choiceResult = npcMachine.resolveChoice(npcId, dialogueId, choiceId, session);
    if (!choiceResult) return;
    session.openDialogue = null;

    const { npcResponse, axesDelta, worldEffect, innerVoiceTrigger, stateChanged, asksPurpose, purposeRole } = choiceResult;

    // Apply axes
    session.applyAxesDelta(axesDelta);
    session.logEvent('dialogue:choice', { npcId, choiceId });

    // Send NPC response back to client
    if (npcResponse) {
      socket.emit(SERVER_EVENTS.NPC_DIALOGUE, { npcId, prompt: Localizer.reply(dialogueId, choiceId, npcResponse, session.language), choices: [] });
    }

    // State change notification
    if (stateChanged) {
      socket.emit(SERVER_EVENTS.NPC_STATE_CHANGE, { npcId, newState: stateChanged });
    }

    // World effect
    if (worldEffect) {
      atmosphereEngine.applyEffect(worldEffect, null, socket.id);
    }

    // Inner voice
    if (innerVoiceTrigger) {
      fireInnerVoice(socket, session, innerVoiceTrigger);
    }

    // The answer to Kael's question settles it
    if (asksPurpose && !session.roleLocked) {
      handleRoleLock(socket, session, behaviorEngine.lockRole(session, purposeRole));
    }
  });

  // ── NPC interaction (approach / trigger dialogue) ──────────────────────────
  onEvent(socket, CLIENT_EVENTS.PLAYER_INTERACT, (data) => {
    const { npcId } = data;
    if (!VALID_NPCS.has(npcId)) return;

    if (npcId === NPC_IDS.NILA) session.setNPCFlag(npcId, 'nila_acknowledged');

    // Process base event
    const meta = { npcId };
    if (npcId === NPC_IDS.PIP && session.pipFellAt) {
      meta.npc_id = npcId;
      meta.within_ms_of_fall = Date.now() - session.pipFellAt;
      session.setNPCFlag(NPC_IDS.PIP, 'pip_helped');
      resolvePipFall(socket, session, 'helped');
      const opened = npcMachine.evaluateTransitions(npcId, session);
      if (opened) socket.emit(SERVER_EVENTS.NPC_STATE_CHANGE, { npcId, newState: opened });
    }
    const result = behaviorEngine.process(session, 'player:interact', meta);

    // Get appropriate dialogue
    const dialogue = npcMachine.getDialogue(npcId, session);
    if (!dialogue) {
      handleEngineResult(socket, session, result);
      return;
    }
    session.openDialogue = { npcId, dialogueId: dialogue.id };

    // Only what the player may see, in their language
    const pattern = Localizer.behavior(session.getTopBehavior(), session.getTopBehaviorPattern(), session.language);
    socket.emit(SERVER_EVENTS.NPC_DIALOGUE, {
      npcId,
      dialogueId: dialogue.id,
      ...Localizer.dialogue(dialogue, session.language, pattern),
    });

    // After the dialogue, so an inner voice waits its turn instead of pre-empting it
    handleEngineResult(socket, session, result);

    // Check state transitions after interaction
    npcMachine.evaluateTransitions(npcId, session);
  });

  // ── Pip's fall ─────────────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.PIP_FALL, () => {
    if (session.pipFall || session.pipFellAt) return;
    session.pipFellAt = Date.now();
    session.pipTimer = setTimeout(() => {
      if (!session.pipFellAt || !socket.connected) return; // left mid-fall: it happens again next time
      resolvePipFall(socket, session, 'ignored');
      const result = behaviorEngine.process(session, 'pip_fall_timeout', { player_responded: false });
      handleEngineResult(socket, session, result);
    }, THRESHOLDS.PIP_HELP_WINDOW_MS);
  });

  // ── Purpose ────────────────────────────────────────────────────────────────
  // Until the ceremony is really on screen, it will be offered again next visit
  onEvent(socket, CLIENT_EVENTS.PURPOSE_SEEN, () => {
    if (!session.purposeRevealed || session.purposeSeen) return;
    session.purposeSeen = true;
    saveProgress(session);
  });

  // ── Dialogue dismiss ───────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.DIALOGUE_DISMISS, (data) => {
    const { npcId } = data;
    // Closing an NPC's final reply is not walking away from a conversation
    if (!session.openDialogue || session.openDialogue.npcId !== npcId) return;
    session.openDialogue = null;
    const dismissResult = npcMachine.recordDismiss(npcId, session);
    if (dismissResult?.shouldFracture) {
      session.setNPCState(npcId, 'FRACTURED');
      socket.emit(SERVER_EVENTS.NPC_STATE_CHANGE, { npcId, newState: 'FRACTURED' });
      socket.emit(SERVER_EVENTS.ATONE_LIST, Atonement.openSteps(session));
    }
    const result = behaviorEngine.process(session, 'player:dismiss_dialogue', { npcId,
      dismiss_count: session.getNPCRelation(npcId)?.dismissCount });
    handleEngineResult(socket, session, result);
  });

  // ── Making amends ──────────────────────────────────────────────────────────
  socket.emit(SERVER_EVENTS.ATONE_LIST, Atonement.openSteps(session));

  onEvent(socket, CLIENT_EVENTS.ATONE_STEP, ({ npcId, index }) => {
    const outcome = Atonement.doStep(session, npcId, index);
    if (outcome === 'complete') forgive(socket, session, npcId);
    socket.emit(SERVER_EVENTS.ATONE_LIST, Atonement.openSteps(session));
  });

  // ── Notes ──────────────────────────────────────────────────────────────────
  const author = NoteStore.authorOf(token);
  socket.emit(SERVER_EVENTS.NOTES_LIST, noteStore.listFor(author));

  onEvent(socket, CLIENT_EVENTS.NOTE_CREATE, (data) => {
    // Placed where the server knows the player to be, not where the client says
    const { note, removed, error } = noteStore.add(author, data.text, { ...session.position });
    socket.emit(SERVER_EVENTS.NOTE_RESULT, { error: error ?? null });
    if (error) return;

    socket.emit(SERVER_EVENTS.NOTE_PLACED, NoteStore.view(note, author));
    socket.broadcast.emit(SERVER_EVENTS.NOTE_PLACED, NoteStore.view(note, null));
    for (const noteId of removed) io.emit(SERVER_EVENTS.NOTE_REMOVED, { noteId });
    const result = behaviorEngine.process(session, 'note:create', { text_length: note.text.length });
    handleEngineResult(socket, session, result);
  });

  onEvent(socket, CLIENT_EVENTS.NOTE_READ, (data) => {
    const note = noteStore.get(data.noteId);
    if (!note || note.author === author || session.notesRead.has(note.id)) return; // someone else's, once each
    const durationMs = Number(data.durationMs);
    if (durationMs >= 10_000) session.notesRead.add(note.id);
    const result = behaviorEngine.process(session, 'note:read', { durationMs });
    handleEngineResult(socket, session, result);
  });

  onEvent(socket, CLIENT_EVENTS.NOTE_REPORT, (data) => {
    if (!noteStore.get(data.noteId)) return;
    const gone = noteStore.report(data.noteId, author);
    (gone ? io : socket).emit(SERVER_EVENTS.NOTE_REMOVED, { noteId: data.noteId }); // hidden for the reporter at once
  });

  // ── Gestures ───────────────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.PROXIMITY_EMOTE, (data) => {
    const now = Date.now();
    if (!EMOTES.includes(data.emote) || now - session.lastEmoteAt < THRESHOLDS.EMOTE_GAP_MS) return;
    session.lastEmoteAt = now;
    clearTimeout(session.sitTimer);
    if (data.emote === 'sit') keepCompany(socket, session);

    // A wave or a nod is enough for Nila to have been seen
    const nila = Atonement.whereIs(session, NPC_IDS.NILA);
    if (Math.hypot(session.position.x - nila.x, session.position.z - nila.z) <= 10) {
      session.setNPCFlag(NPC_IDS.NILA, 'nila_acknowledged');
    }

    for (const [id, other] of sessions) {
      if (other === session) continue;
      const distance = distanceBetween(session, other);
      if (distance > THRESHOLDS.EMOTE_VISIBLE_DISTANCE) continue;
      io.to(id).emit(SERVER_EVENTS.EMOTE_RECEIVED, { fromPlayerId: session.playerId, emote: data.emote });
      if (distance <= THRESHOLDS.PROXIMITY_DISTANCE) session.playerInteractions++;
    }
  });

  // ── Location reached ───────────────────────────────────────────────────────
  onEvent(socket, CLIENT_EVENTS.REACH_LOCATION, (data) => {
    const { location_id } = data;
    if (typeof location_id !== 'string' || location_id.length > 64) return;
    session.locationsVisited.add(location_id);
    const result = behaviorEngine.process(session, 'player:reach_location', { location_id });
    handleEngineResult(socket, session, result);
  });

  // ── Disconnect ─────────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    clearInterval(sessionTimer);
    clearTimeout(session.pipTimer);
    clearTimeout(session.sitTimer);
    saveProgress(session);
    if (activeTokens.get(token) === socket.id) activeTokens.delete(token);
    sessions.delete(socket.id);
    io.emit(SERVER_EVENTS.PLAYER_LEFT, { playerId: session.playerId });
    console.log(`[Socket] Disconnected: ${socket.id}`);
  });
});

// ─── Engine result handler ────────────────────────────────────────────────────

function handleEngineResult(socket, session, result) {
  if (!result) return;

  for (const effect of result.worldEffects || []) {
    atmosphereEngine.applyEffect(
      typeof effect === 'string' ? effect : effect.type,
      effect.position || null,
      socket.id
    );
  }

  for (const npcEffect of result.npcEffects || []) {
    handleNPCEffect(socket, session, npcEffect);
  }

  if (result.innerVoiceTrigger) {
    fireInnerVoice(socket, session, result.innerVoiceTrigger);
  }

  for (const triggerId of result.postChecks || []) lookBack(socket, session, triggerId);
}

/** Sitting quietly beside Kael or Pip is how they come back */
function keepCompany(socket, session) {
  const npcId = Atonement.companyFor(session);
  if (!npcId) return;
  session.sitTimer = setTimeout(() => {
    if (socket.connected && Atonement.companyFor(session) === npcId) forgive(socket, session, npcId);
  }, Atonement.SIT_MS);
}

function forgive(socket, session, npcId) {
  Atonement.forgive(session, npcId);
  npcMachine.recordNews(session, 'made_amends');
  socket.emit(SERVER_EVENTS.NPC_STATE_CHANGE, { npcId, newState: 'OPEN', forgave: true });
  atmosphereEngine.applyEffect('warmth_filter', null, socket.id);
  saveProgress(session);
}

function resolvePipFall(socket, session, outcome) {
  clearTimeout(session.pipTimer);
  session.pipFall   = outcome;
  session.pipFellAt = null;
  npcMachine.recordNews(session, `pip_${outcome}`);
  socket.emit(SERVER_EVENTS.PIP_RESOLVED, { outcome });
}

/**
 * Runs a trigger's post_check: consequences, unless the player did the thing in
 * time. If they leave before it runs, it waits in their save for the next visit.
 */
function lookBack(socket, session, triggerId, delayMs) {
  const check = behaviorEngine.getPostCheck(triggerId);
  setTimeout(() => {
    if (!socket.connected) return;
    session.pendingChecks = session.pendingChecks.filter((id) => id !== triggerId);
    if (!check || session.hasNPCFlag(check.unless_flag.npc_id, check.unless_flag.flag)) return;
    session.applyAxesDelta(check.then.axes_delta || {});
    if (check.then.inner_voice_trigger) fireInnerVoice(socket, session, check.then.inner_voice_trigger);
  }, delayMs ?? check?.delay_ms);
}

function handleNPCEffect(socket, session, effect) {
  switch (effect.type) {
    case 'npc_state_transition':
      // Handled via NPCStateMachine
      break;
    case 'npc_seek_player':
      // Signal client to animate NPC walking toward player
      socket.emit('npc:seek', { npcId: effect.npc_id });
      break;
    case 'npc_flag_set':
      session.setNPCFlag(effect.npc_id, effect.flag);
      break;
    case 'npc_awareness_set':
      session.setNPCFlag(effect.npc_id, effect.awareness);
      break;
    default:
      break;
  }
}

function fireInnerVoice(socket, session, triggerId) {
  const manager = new InnerVoiceManager(session);
  const voice   = manager.check(triggerId);
  if (voice) {
    socket.emit(SERVER_EVENTS.INNER_VOICE_FIRE, {
      voiceId: voice.id,
      text:    Localizer.voice(voice, session.language),
    });
  }
}

/** Kael finds the player wherever they are and asks his one question */
function askPurposeQuestion(socket, session) {
  const { npcId, dialogue } = npcMachine.getPurposeQuestion();
  session.purposeAsked   = true;
  session.purposeAskedAt = Date.now();
  session.openDialogue   = { npcId, dialogueId: dialogue.id };
  socket.emit(SERVER_EVENTS.NPC_DIALOGUE, {
    npcId,
    dialogueId: dialogue.id,
    arrives: true, // the client brings Kael to the player
    ...Localizer.dialogue(dialogue, session.language, ''),
  });
}

function handleRoleLock(socket, session, lockResult) {
  if (session.purposeRevealed) return;

  const statement = behaviorEngine.generatePurposeStatement(session);
  if (!statement) return;

  session.purposeRevealed  = true;
  session.purposeStatement = statement;
  session.auraColor = statement.auraColor; // so players who join later see it too

  // Emit role aura to all OTHER players
  socket.broadcast.emit(SERVER_EVENTS.PLAYER_ROLE_SET, {
    playerId:  session.playerId,
    role:      lockResult.role,
    auraColor: statement.auraColor,
  });

  // Inner voice → then purpose reveal
  const manager = new InnerVoiceManager(session);
  const voice   = manager.checkById('iv_10_purpose_threshold');
  if (voice) {
    socket.emit(SERVER_EVENTS.INNER_VOICE_FIRE, { voiceId: voice.id, text: Localizer.voice(voice, session.language) });
  }

  // The client shows it once Kael's reply and the inner voice are over
  schedulePurposeReveal(socket, session, 1500);
  saveProgress(session);
}

function schedulePurposeReveal(socket, session, delayMs) {
  setTimeout(() => {
    if (!socket.connected) return; // shown on their next visit instead
    socket.emit(SERVER_EVENTS.PURPOSE_REVEAL, Localizer.purpose(session.purposeStatement, session.language));
  }, delayMs);
}

// ─── Shutdown ─────────────────────────────────────────────────────────────────

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    for (const session of sessions.values()) saveProgress(session);
    console.log(`[Server] ${signal}: progress saved, shutting down`);
    process.exit(0);
  });
}

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`[Server] Find Your Purpose! running on port ${PORT}`);
});
