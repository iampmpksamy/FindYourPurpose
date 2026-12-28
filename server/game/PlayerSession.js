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

// Bump when the save format changes in a way restore() cannot read
const SAVE_VERSION = 1;

// Triggers that were renamed: old saves must not live through them again
const RENAMED_TRIGGERS = {
  trg_session_30m:            'trg_session_herald',
  trg_session_60m_cumulative: 'trg_session_sable',
  trg_no_player_contact_20m:  'trg_no_player_contact',
};

class PlayerSession {
  constructor(playerId, socketId) {
    this.playerId     = playerId;
    this.socketId     = socketId;
    this.playerName   = 'Stranger';    // Set by 'player:setName' event
    this.displayName  = 'New Arrival';
    this.language     = 'en';          // Set by 'player:setName' and 'player:setLanguage'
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
    this.pendingChecks    = [];        // triggers whose post_check has yet to run
    this.triggerFiredAt   = new Map(); // triggerId → timestamp (fires_once, cooldown_ms)
    this.entered          = false;      // has gone past the start screen on this visit
    this.notesRead        = new Set();  // note ids, so each counts once
    this.nearSince        = new Map();  // playerId → when they came close
    this.lastEmoteAt      = 0;
    this.openDialogue     = null;      // { npcId, dialogueId } awaiting an answer

    // ── Session timing ────────────────────────────────────────────────────────
    this.sessionStartAt     = Date.now();
    this.totalPlaytimeMs    = 0;       // from earlier sessions (see restore)
    this.lastActiveAt       = Date.now();
    this.depthLevel         = 1;       // 1 | 2 | 3

    // ── World state ───────────────────────────────────────────────────────────
    this.position           = { x: 0, y: 0, z: 0 };
    this.auraColor          = null;    // set once purpose is revealed
    this.pathsTaken         = [];      // ['forest', 'village', 'tower']
    this.locationsVisited   = new Set();
    this.playerInteractions = 0;       // count of proximity events with other players
    this.pipFall            = null;    // null (not yet) | 'helped' | 'ignored'
    this.news               = {};      // what Sable is telling others → playtime it happened
    this.atonement          = {};      // npcId → steps done to win them back
    this.sitTimer           = null;    // sitting beside someone who withdrew
    this.pipFellAt          = null;    // while Pip is on the ground
    this.pipTimer           = null;
    this.mirrorMomentDone   = false;
    this.purposeRevealed    = false;   // role locked in, statement generated
    this.purposeStatement   = null;    // the generated reveal, kept so it is never lost
    this.purposeSeen        = false;   // the reveal reached the player
    this.purposeAsked       = false;   // Kael has come with his question
    this.purposeAskedAt     = null;    // during this visit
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

  /** Based on total playtime, so returning players keep the depth they earned */
  updateDepthLevel() {
    const played = this.getTotalPlaytimeMs();
    if (played >= THRESHOLDS.DEPTH_LEVEL_3_MS) this.depthLevel = 3;
    else if (played >= THRESHOLDS.DEPTH_LEVEL_2_MS) this.depthLevel = 2;
    else this.depthLevel = 1;
  }

  // ── Behavior log ──────────────────────────────────────────────────────────────

  logEvent(event, meta = {}) {
    this.behaviorLog.push({ event, timestamp: Date.now(), meta });
    // Keep log bounded — last 500 events only
    if (this.behaviorLog.length > 500) this.behaviorLog.shift();
  }

  /** The event the player causes most often, if any */
  getTopBehavior() {
    const counts = {};
    for (const entry of this.behaviorLog) {
      if (!BEHAVIOR_PHRASES[entry.event]) continue; // skip internal events
      counts[entry.event] = (counts[entry.event] || 0) + 1;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return sorted[0]?.[0];
  }

  /** Returns the most common behavior as a readable phrase (for Herald mirror moment) */
  getTopBehaviorPattern() {
    return BEHAVIOR_PHRASES[this.getTopBehavior()] ?? 'explore without explanation';
  }

  // ── Saving and restoring ─────────────────────────────────────────────────────

  /** False until the player does something worth keeping */
  hasProgress() {
    return this.behaviorLog.length > 0 || this.purposeRevealed;
  }

  /** Everything needed to continue later. Must stay in step with restore(). */
  toJSON() {
    const now = Date.now();
    return {
      version:            SAVE_VERSION,
      savedAt:            now,
      playerName:         this.playerName,
      displayName:        this.displayName,
      language:           this.language,
      role:               this.role,
      roleLocked:         this.roleLocked,
      roleLockedAt:       this.roleLockedAt,
      purposeAsked:       this.purposeAsked,
      axes:               this.axes,
      npcRelations:       Object.fromEntries(
        Object.entries(this.npcRelations).map(([id, rel]) => [
          id,
          { ...rel, flags: [...rel.flags] },
        ])
      ),
      behaviorLog:        this.behaviorLog,
      innerVoiceFired:    [...this.innerVoiceFired],
      lastVoiceFiredAt:   this.lastVoiceFiredAt,
      triggerFiredAt:     [...this.triggerFiredAt],
      pendingChecks:      this.pendingChecks,
      pathsTaken:         this.pathsTaken,
      locationsVisited:   [...this.locationsVisited],
      playerInteractions: this.playerInteractions,
      pipFall:            this.pipFall,
      atonement:          this.atonement,
      news:               this.news,
      mirrorMomentDone:   this.mirrorMomentDone,
      activeSessionMs:    this.getActiveSessionMs(),
      totalPlaytimeMs:    this.getTotalPlaytimeMs(),
      auraColor:          this.auraColor,
      purposeRevealed:    this.purposeRevealed,
      purposeStatement:   this.purposeStatement,
      purposeSeen:        this.purposeSeen,
    };
  }

  /**
   * Continue from data produced by toJSON().
   * @returns {boolean} false if the save has an unknown version (nothing is changed)
   */
  restore(saved) {
    if (saved.version !== SAVE_VERSION) return false;
    const now = Date.now();

    for (const key of [
      'playerName', 'displayName', 'language', 'role', 'roleLocked', 'roleLockedAt', 'purposeAsked',
      'behaviorLog', 'lastVoiceFiredAt', 'pathsTaken', 'playerInteractions', 'pipFall', 'atonement', 'news', 'pendingChecks', 'mirrorMomentDone',
      'auraColor', 'purposeRevealed', 'purposeStatement', 'purposeSeen',
    ]) {
      if (saved[key] !== undefined) this[key] = saved[key];
    }

    Object.assign(this.axes, saved.axes);
    this.innerVoiceFired  = new Set(saved.innerVoiceFired);
    this.triggerFiredAt   = new Map((saved.triggerFiredAt || []).map(([id, at]) => [RENAMED_TRIGGERS[id] ?? id, at]));
    this.locationsVisited = new Set(saved.locationsVisited);

    // Merge over the defaults, so characters added since the save still work
    for (const [id, rel] of Object.entries(saved.npcRelations || {})) {
      if (this.npcRelations[id]) {
        this.npcRelations[id] = { ...this.npcRelations[id], ...rel, flags: new Set(rel.flags) };
      }
    }

    // Before the errand was a real one, Sable gave thanks without it. Do not send them again.
    if (this.hasNPCFlag('sable', 'sable_delivery_completed')) this.setNPCFlag('sable', 'sable_message_delivered');

    // A quick return (dropped connection, page reload) continues the same session
    const total    = saved.totalPlaytimeMs || 0;
    const resumed  = now - saved.savedAt < THRESHOLDS.SESSION_RESUME_MS ? saved.activeSessionMs || 0 : 0;
    this.sessionStartAt  = now - resumed;
    this.totalPlaytimeMs = total - resumed;
    this.updateDepthLevel();
    return true;
  }
}

module.exports = PlayerSession;
