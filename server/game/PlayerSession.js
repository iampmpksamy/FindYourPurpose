// ─────────────────────────────────────────────────────────────────────────────
// server/game/PlayerSession.js
// Per-player state object. One instance per connected socket.
// ─────────────────────────────────────────────────────────────────────────────

const { NPC_IDS, NPC_STATES, AXES, THRESHOLDS, AXIS_MAX } = require('../../shared/constants');

// How each logged event reads inside "You always ___ before you do anything else."
const BEHAVIOR_PHRASES = {
  'player:interact':       'seek someone out',
  'dialogue:choice':       'weigh your answer',
  'player:still':          'stop and stand still',
  'player:path':           'choose a path',
  'player:reach_location': 'go and see what is there',
  'player:dismiss_dialogue': 'walk away',
  'player:near_player':    'stay close to someone',
  'note:create':           'leave something behind',
  'note:read':             'read what others left',
};

class PlayerSession {
  constructor(playerId, socketId) {
    this.playerId     = playerId;
    this.socketId     = socketId;
    this.playerName   = 'Stranger';    // Set by 'player:setName' event
    this.displayName  = 'New Arrival';
    this.role         = null;
    this.roleLocked   = false;
    this.roleLockedAt = null;

    // ── Behavioral axes ───────────────────────────────────────────────────────
    // Raw scores (uncapped). Normalized to 0–100 only when computing role.
    this.axes = {
      [AXES.CONNECTION]:  0,
      [AXES.REFLECTION]:  0,
      [AXES.EXPANSION]:   0,
      [AXES.INTEGRATION]: 0,
    };

    // Tracks the highest axis and when it first crossed the threshold
    this.axisThresholdMeta = {
      leadingAxis:     null,
      thresholdSince:  null,
    };

    // ── NPC relations ─────────────────────────────────────────────────────────
    this.npcRelations = Object.values(NPC_IDS).reduce((acc, id) => {
      acc[id] = {
        state:            NPC_STATES.CLOSED,
        interactionCount: 0,
        dismissCount:     0,
        trust:            0,
        flags:            new Set(),
        lastInteractAt:   null,
      };
      return acc;
    }, {});

    // Sable starts OPEN
    this.npcRelations[NPC_IDS.SABLE].state  = NPC_STATES.OPEN;
    this.npcRelations[NPC_IDS.HERALD].state = NPC_STATES.OPEN;

    // ── Behavior log ──────────────────────────────────────────────────────────
    // Kept lightweight: only store event_type + metadata for pattern analysis
    this.behaviorLog = []; // { event, timestamp, meta }

    // ── Inner voice ───────────────────────────────────────────────────────────
    this.innerVoiceFired  = new Set();
    this.lastVoiceFiredAt = 0;

    // ── Triggers + dialogue ───────────────────────────────────────────────────
    this.triggerFiredAt   = new Map(); // triggerId → timestamp (fires_once, cooldown_ms)
    this.openDialogue     = null;      // { npcId, dialogueId } awaiting an answer

    // ── Session timing ────────────────────────────────────────────────────────
    this.sessionStartAt     = Date.now();
    this.totalPlaytimeMs    = 0;       // cumulative across sessions (load from DB)
    this.lastActiveAt       = Date.now();
    this.depthLevel         = 1;       // 1 | 2 | 3

    // ── World state ───────────────────────────────────────────────────────────
    this.position           = { x: 0, y: 0, z: 0 };
    this.auraColor          = null;    // set once purpose is revealed
    this.pathsTaken         = [];      // ['forest', 'village', 'tower']
    this.locationsVisited   = new Set();
    this.playerInteractions = 0;       // count of proximity events with other players
    this.mirrorMomentDone   = false;
    this.purposeRevealed    = false;
    this.roleLockWindowOpen = false;
  }

  // ── Axis helpers ─────────────────────────────────────────────────────────────

  /** Apply a delta object like { Connection: 1, Reflection: -1 } */
  applyAxesDelta(delta) {
    for (const [axis, value] of Object.entries(delta)) {
      if (this.axes[axis] !== undefined) {
        this.axes[axis] = Math.max(0, this.axes[axis] + value);
      }
    }
  }

  /** Returns axes normalized to 0–100 based on a rolling max reference */
  getNormalizedAxes() {
    const total = Object.values(this.axes).reduce((s, v) => s + v, 0) || 1;
    const norm  = {};
    for (const [axis, val] of Object.entries(this.axes)) {
      norm[axis] = Math.round((val / total) * 100);
    }
    return norm;
  }

  /** Returns the axis with the highest normalized score */
  getLeadingAxis() {
    const norm = this.getNormalizedAxes();
    return Object.entries(norm).reduce((a, b) => b[1] > a[1] ? b : a)[0];
  }

  // ── NPC helpers ───────────────────────────────────────────────────────────────

  getNPCRelation(npcId) {
    return this.npcRelations[npcId] || null;
  }

  setNPCFlag(npcId, flag) {
    if (this.npcRelations[npcId]) {
      this.npcRelations[npcId].flags.add(flag);
    }
  }

  hasNPCFlag(npcId, flag) {
    return this.npcRelations[npcId]?.flags.has(flag) ?? false;
  }

  incrementNPCInteraction(npcId) {
    if (this.npcRelations[npcId]) {
      this.npcRelations[npcId].interactionCount++;
      this.npcRelations[npcId].lastInteractAt = Date.now();
    }
  }

  adjustNPCTrust(npcId, delta) {
    if (this.npcRelations[npcId]) {
      this.npcRelations[npcId].trust = Math.max(-10, this.npcRelations[npcId].trust + delta);
    }
  }

  setNPCState(npcId, newState) {
    if (this.npcRelations[npcId]) {
      this.npcRelations[npcId].state = newState;
    }
  }

  // ── Session timing helpers ────────────────────────────────────────────────────

  getActiveSessionMs() {
    return Date.now() - this.sessionStartAt;
  }

  getTotalPlaytimeMs() {
    return this.totalPlaytimeMs + this.getActiveSessionMs();
  }

  updateDepthLevel() {
    const active = this.getActiveSessionMs();
    if (active >= THRESHOLDS.DEPTH_LEVEL_3_MS) this.depthLevel = 3;
    else if (active >= THRESHOLDS.DEPTH_LEVEL_2_MS) this.depthLevel = 2;
    else this.depthLevel = 1;
  }

  // ── Behavior log ──────────────────────────────────────────────────────────────

  logEvent(event, meta = {}) {
    this.behaviorLog.push({ event, timestamp: Date.now(), meta });
    // Keep log bounded — last 500 events only
    if (this.behaviorLog.length > 500) this.behaviorLog.shift();
  }

  /** Returns the most common behavior as a readable phrase (for Herald mirror moment) */
  getTopBehaviorPattern() {
    const counts = {};
    for (const entry of this.behaviorLog) {
      if (!BEHAVIOR_PHRASES[entry.event]) continue; // skip internal events
      counts[entry.event] = (counts[entry.event] || 0) + 1;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return BEHAVIOR_PHRASES[sorted[0]?.[0]] ?? 'explore without explanation';
  }

  // ── Serialization (for DB persistence) ───────────────────────────────────────

  toJSON() {
    return {
      playerId:        this.playerId,
      displayName:     this.displayName,
      role:            this.role,
      roleLocked:      this.roleLocked,
      axes:            this.axes,
      npcRelations:    Object.fromEntries(
        Object.entries(this.npcRelations).map(([id, rel]) => [
          id,
          { ...rel, flags: [...rel.flags] },
        ])
      ),
      pathsTaken:      this.pathsTaken,
      depthLevel:      this.depthLevel,
      totalPlaytimeMs: this.getTotalPlaytimeMs(),
      purposeRevealed: this.purposeRevealed,
    };
  }
}

module.exports = PlayerSession;
