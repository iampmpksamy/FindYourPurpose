// ─────────────────────────────────────────────────────────────────────────────
// server/index.js
// Express + Socket.io entry point. Wires all game systems together.
// ─────────────────────────────────────────────────────────────────────────────

const express         = require('express');
const http            = require('http');
const { Server }      = require('socket.io');
const path            = require('path');

const { CLIENT_EVENTS, SERVER_EVENTS, NPC_IDS, THRESHOLDS } = require('../shared/constants');
const PlayerSession   = require('./game/PlayerSession');
const BehaviorEngine  = require('./game/BehaviorEngine');
const NPCStateMachine = require('./game/NPCStateMachine');
const InnerVoiceManager = require('./game/InnerVoiceManager');
const AtmosphereEngine  = require('./game/AtmosphereEngine');

// ─── Setup ────────────────────────────────────────────────────────────────────

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

app.use(express.static(path.join(__dirname, '../client')));

// ─── Game state ───────────────────────────────────────────────────────────────

/** @type {Map<string, PlayerSession>} socketId → session */
const sessions = new Map();

const behaviorEngine  = new BehaviorEngine(io);
const npcMachine      = new NPCStateMachine();
const atmosphereEngine = new AtmosphereEngine(io, sessions);

atmosphereEngine.start();

// ─── Session timers ───────────────────────────────────────────────────────────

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
    if (activeMs >= 1800000 && !session.hasNPCFlag('herald', 'herald_seek_fired')) {
      session.setNPCFlag('herald', 'herald_seek_fired');
      milestoneEvents.push({ event: 'session:milestone', meta: { active_ms: activeMs } });
    }
    if (totalMs >= 3600000 && !session.roleLockWindowOpen) {
      milestoneEvents.push({ event: 'session:cumulative_milestone', meta: { total_play_ms: totalMs } });
    }
    if (activeMs >= 1200000 && session.playerInteractions === 0 && !session.innerVoiceFired.has('iv_08_no_player_contact')) {
      milestoneEvents.push({ event: 'session:milestone', meta: { active_ms: activeMs, player_interactions: 0 } });
    }

    for (const { event, meta } of milestoneEvents) {
      const result = behaviorEngine.process(session, event, meta);
      handleEngineResult(socket, session, result);
    }
  }, 30_000);

  return timer;
}

// ─── Socket events ────────────────────────────────────────────────────────────

io.on('connection', (socket) => {
  console.log(`[Socket] Connected: ${socket.id}`);

  const session = new PlayerSession(socket.id, socket.id);
  sessions.set(socket.id, session);

  const sessionTimer = startSessionTimer(session, socket);

  // Send current atmosphere to new player
  atmosphereEngine.syncToSocket(socket.id);

  // Notify others
  socket.broadcast.emit(SERVER_EVENTS.PLAYER_JOINED, {
    playerId: session.playerId,
    position: { x: 0, y: 0, z: 0 },
  });

  // ── Player name ────────────────────────────────────────────────────────────
  // Client emits this once immediately after connect.
  // Without this handler the player's chosen name is silently dropped
  // and session.playerName remains as socket.id forever.
  socket.on('player:setName', (data) => {
    if (!data?.name) return;
    const name = String(data.name).trim().slice(0, 24) || 'Stranger';
    session.playerName = name;
    console.log(`[Session] ${socket.id} → name: "${name}"`);
  });

  // ── Movement ───────────────────────────────────────────────────────────────
  socket.on(CLIENT_EVENTS.PLAYER_MOVE, (data) => {
    socket.broadcast.emit(SERVER_EVENTS.PLAYER_MOVED, {
      playerId: session.playerId,
      position: data,
    });
    session.lastActiveAt = Date.now();
  });

  // ── Stillness ──────────────────────────────────────────────────────────────
  socket.on(CLIENT_EVENTS.PLAYER_STILL, (data) => {
    const result = behaviorEngine.process(session, 'player:still', data);
    handleEngineResult(socket, session, result);
  });

  // ── Path choice ────────────────────────────────────────────────────────────
  socket.on(CLIENT_EVENTS.PLAYER_PATH, (data) => {
    if (!session.pathsTaken.includes(data.pathName)) {
      session.pathsTaken.push(data.pathName);
    }
    const result = behaviorEngine.process(session, 'player:path', data);
    handleEngineResult(socket, session, result);
  });

  // ── Dialogue choice ────────────────────────────────────────────────────────
  socket.on(CLIENT_EVENTS.DIALOGUE_CHOICE, (data) => {
    const { npcId, dialogueId, choiceId } = data;

    const choiceResult = npcMachine.resolveChoice(npcId, dialogueId, choiceId, session);
    if (!choiceResult) return;

    const { npcResponse, axesDelta, worldEffect, innerVoiceTrigger, stateChanged } = choiceResult;

    // Apply axes
    session.applyAxesDelta(axesDelta);
    session.logEvent('dialogue:choice', { npcId, choiceId });

    // Send NPC response back to client
    if (npcResponse) {
      socket.emit(SERVER_EVENTS.NPC_DIALOGUE, { npcId, text: npcResponse, choices: [] });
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

    // Check role lock
    const lockResult = behaviorEngine._checkRoleLock(session);
    if (lockResult) handleRoleLock(socket, session, lockResult);
  });

  // ── NPC interaction (approach / trigger dialogue) ──────────────────────────
  socket.on(CLIENT_EVENTS.PLAYER_INTERACT, (data) => {
    const { npcId, trigger } = data;

    // Process base event
    const result = behaviorEngine.process(session, 'player:interact', { npcId });
    handleEngineResult(socket, session, result);

    // Get appropriate dialogue
    const dialogue = npcMachine.getDialogue(npcId, session, trigger);
    if (!dialogue) return;

    // Sanitize choices for client (strip server-only fields)
    const clientChoices = dialogue.choices.map(c => ({
      id:   c.id,
      text: c.text,
    }));

    socket.emit(SERVER_EVENTS.NPC_DIALOGUE, {
      npcId,
      dialogueId: dialogue.id,
      preamble:   dialogue.npc_preamble,
      prompt:     dialogue.prompt,
      choices:    clientChoices,
    });

    // Check state transitions after interaction
    npcMachine.evaluateTransitions(npcId, session);
  });

  // ── Dialogue dismiss ───────────────────────────────────────────────────────
  socket.on('dialogue:dismiss', (data) => {
    const { npcId } = data;
    const dismissResult = npcMachine.recordDismiss(npcId, session);
    if (dismissResult?.shouldFracture) {
      session.setNPCState(npcId, 'FRACTURED');
      socket.emit(SERVER_EVENTS.NPC_STATE_CHANGE, { npcId, newState: 'FRACTURED' });
    }
    const result = behaviorEngine.process(session, 'player:dismiss_dialogue', { npcId,
      dismiss_count: session.getNPCRelation(npcId)?.dismissCount });
    handleEngineResult(socket, session, result);
  });

  // ── Notes ──────────────────────────────────────────────────────────────────
  socket.on(CLIENT_EVENTS.NOTE_CREATE, (data) => {
    if (!data.text || data.text.length > THRESHOLDS.NOTE_MAX_CHARS) return;
    const result = behaviorEngine.process(session, 'note:create', { text_length: data.text.length });
    handleEngineResult(socket, session, result);
    // Broadcast note to all players
    io.emit('note:placed', {
      noteId:   `${Date.now()}_${socket.id}`,
      worldPos: data.worldPos,
      text:     data.text,
      expiresAt: Date.now() + THRESHOLDS.NOTE_TTL_MS,
    });
  });

  socket.on(CLIENT_EVENTS.NOTE_READ, (data) => {
    const result = behaviorEngine.process(session, 'note:read', data);
    handleEngineResult(socket, session, result);
  });

  // ── Proximity ──────────────────────────────────────────────────────────────
  socket.on(CLIENT_EVENTS.PROXIMITY_EMOTE, (data) => {
    session.playerInteractions++;
    socket.to(data.targetSocketId).emit('player:emote_received', {
      fromPlayerId: session.playerId,
      emote: data.emote,
    });
  });

  // ── Player near player ─────────────────────────────────────────────────────
  socket.on('player:near_player', (data) => {
    session.playerInteractions++;
    const result = behaviorEngine.process(session, 'player:near_player', data);
    handleEngineResult(socket, session, result);
  });

  // ── Location reached ───────────────────────────────────────────────────────
  socket.on('player:reach_location', (data) => {
    session.locationsVisited.add(data.location_id);
    const result = behaviorEngine.process(session, 'player:reach_location', data);
    handleEngineResult(socket, session, result);
  });

  // ── Disconnect ─────────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    clearInterval(sessionTimer);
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

  if (result.roleLocked) {
    handleRoleLock(socket, session, result.roleLocked);
  }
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
      text:    voice.text,
    });
  }
}

function handleRoleLock(socket, session, lockResult) {
  if (session.purposeRevealed) return;

  const statement = behaviorEngine.generatePurposeStatement(session);
  if (!statement) return;

  session.purposeRevealed = true;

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
    socket.emit(SERVER_EVENTS.INNER_VOICE_FIRE, { voiceId: voice.id, text: voice.text });
  }

  // Delay reveal slightly so Inner Voice plays first
  setTimeout(() => {
    socket.emit(SERVER_EVENTS.PURPOSE_REVEAL, statement);
  }, 8000);
}

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`[Server] Find Your Purpose! running on port ${PORT}`);
});
