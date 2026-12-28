// ─────────────────────────────────────────────────────────────────────────────
// shared/constants.js
// Single source of truth for all game identifiers.
// Import this in both client and server code.
// ─────────────────────────────────────────────────────────────────────────────

const NPC_IDS = {
  MIRA:   "mira",
  DORIAN: "dorian",
  SABLE:  "sable",
  HERALD: "herald",
  KAEL:   "kael",
  PIP:    "pip",
  NILA:   "nila",
};

const NPC_STATES = {
  CLOSED:     "CLOSED",
  OPEN:       "OPEN",
  VULNERABLE: "VULNERABLE",
  FRACTURED:  "FRACTURED",
};

const AXES = {
  CONNECTION:  "Connection",
  REFLECTION:  "Reflection",
  EXPANSION:   "Expansion",
  INTEGRATION: "Integration",
};

const ROLES = {
  GUIDE:     "GUIDE",
  BUILDER:   "BUILDER",
  SEEKER:    "SEEKER",
  CONNECTOR: "CONNECTOR",
};

const PATHS = {
  FOREST:  "forest",
  VILLAGE: "village",
  TOWER:   "tower",
};

// ─── Client → Server events ───────────────────────────────────────────────────
const CLIENT_EVENTS = {
  PLAYER_SET_NAME:   "player:setName",     // sent once after connect
  SET_LANGUAGE:      "player:setLanguage",
  PLAYER_MOVE:       "player:move",
  PLAYER_INTERACT:   "player:interact",
  PLAYER_STILL:      "player:still",
  PLAYER_PATH:       "player:path",
  DIALOGUE_CHOICE:   "dialogue:choice",
  DIALOGUE_DISMISS:  "dialogue:dismiss",
  NOTE_CREATE:       "note:create",
  NOTE_READ:         "note:read",
  PROXIMITY_EMOTE:   "player:emote",
  NOTE_REPORT:       "note:report",
  REACH_LOCATION:    "player:reach_location",
  PIP_FALL:         "pip:fall",
  ATONE_STEP:        "atone:step",
  PURPOSE_SEEN:      "purpose:seen",       // the ceremony is on screen
};

// ─── Server → Client events ───────────────────────────────────────────────────
const SERVER_EVENTS = {
  NPC_STATE_CHANGE:  "npc:stateChange",
  NPC_DIALOGUE:      "npc:dialogue",
  NPC_SEEK:          "npc:seek",
  INNER_VOICE_FIRE:  "innerVoice:fire",
  ATMOSPHERE_UPDATE: "atmosphere:update",
  PURPOSE_REVEAL:    "purpose:reveal",
  WORLD_EFFECT:      "world:effect",
  PLAYER_JOINED:     "player:joined",
  PLAYER_LEFT:       "player:left",
  PLAYER_MOVED:      "player:moved",
  PLAYER_ROLE_SET:   "player:roleSet",
  EMOTE_RECEIVED:    "player:emote_received",
  NOTE_PLACED:       "note:placed",
  NOTES_LIST:        "note:list",
  NOTE_RESULT:       "note:result",
  NOTE_REMOVED:      "note:removed",
  SESSION_READY:     "session:ready",      // private: player token + restored purpose
  PIP_RESOLVED:      "pip:resolved",
  ATONE_LIST:        "atone:list",
};

// ─── World effects ────────────────────────────────────────────────────────────
const WORLD_EFFECTS = {
  GATE_LAMP_BRIGHTENS:  "gate_lamp_brightens",
  SKY_DIMS:             "sky_dims",
  WARMTH_FILTER:        "warmth_filter",
  WIND_PICKS_UP:        "wind_picks_up",
  FLOWERS_BLOOM:        "flowers_bloom",
  MIRA_TILTS_HEAD:      "mira_tilts_head",
  FOREST_CRYING_LOUDER: "forest_crying_louder",
  PANORAMIC_VIEW:       "panoramic_view_unlock",
  SHARED_WARMTH:        "shared_warmth_effect",
};

// ─── Emote types (player-to-player) ──────────────────────────────────────────
const EMOTES = ["nod", "pause", "point", "sit", "wave"];

// ─── Thresholds ───────────────────────────────────────────────────────────────
const THRESHOLDS = {
  // The whole story fits in about 20 minutes. All of these count total playtime
  // across visits, except the two marked "this visit".
  DEPTH_LEVEL_2_MS:          6 * 60 * 1000,  // deeper inner voices
  ALONE_MS:                 10 * 60 * 1000,  // this visit, without meeting another player
  HERALD_SEEK_MS:           12 * 60 * 1000,  // this visit
  DEPTH_LEVEL_3_MS:         14 * 60 * 1000,  // deepest inner voices
  SABLE_SEEK_MS:            16 * 60 * 1000,
  PURPOSE_QUESTION_MS:      19 * 60 * 1000,  // Kael comes with his question
  PURPOSE_LATEST_MS:        21 * 60 * 1000,  // revealed even if he got no answer
  PURPOSE_MIN_CHOICES:      3,               // but only to someone who talked to people
  PURPOSE_ANSWER_WAIT_MS:   3 * 60 * 1000,   // how long the question may stay open
  INNER_VOICE_COOLDOWN_MS:  3 * 60 * 1000,   // 3 min between voices
  STILL_TRIGGER_MS:         30 * 1000,        // 30s still = trigger
  PROXIMITY_DISTANCE:       5,                // units
  PROXIMITY_BOND_MS:        60 * 1000,        // 60s near same player = effect
  EMOTE_VISIBLE_DISTANCE:   30,               // units
  EMOTE_GAP_MS:             900,              // between gestures
  NOTE_MAX_CHARS:           80,
  NOTE_TTL_MS:              24 * 60 * 60 * 1000, // 24 hours
  NPC_DISMISS_COUNT:        3,    // clicks away before FRACTURED
  NEWS_TRAVEL_MS:           90 * 1000,        // before others know what the player did
  PIP_HELP_WINDOW_MS:       8 * 1000,         // time to stop for Pip after the fall
  NPC_RETURN_TRUST_BONUS:   2,    // trust on 2nd visit
  SESSION_RESUME_MS:        10 * 60 * 1000,  // back within 10 min = same session
};

// ─── Axis max (for normalization) ─────────────────────────────────────────────
const AXIS_MAX = 100;

module.exports = {
  NPC_IDS, NPC_STATES, AXES, ROLES, PATHS,
  CLIENT_EVENTS, SERVER_EVENTS, WORLD_EFFECTS,
  EMOTES, THRESHOLDS, AXIS_MAX,
};
