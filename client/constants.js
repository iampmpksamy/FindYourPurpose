// ─────────────────────────────────────────────────────────────────────────────
// client/constants.js
// ES Module mirror of shared/constants.js — keep in sync with server.
// Used by all frontend modules so they share the same event strings.
// ─────────────────────────────────────────────────────────────────────────────

export const NPC_IDS = {
  MIRA:   'mira',
  DORIAN: 'dorian',
  SABLE:  'sable',
  HERALD: 'herald',
  KAEL:   'kael',
  PIP:    'pip',
  NILA:   'nila',
};

export const NPC_STATES = {
  CLOSED:     'CLOSED',
  OPEN:       'OPEN',
  VULNERABLE: 'VULNERABLE',
  FRACTURED:  'FRACTURED',
};

export const AXES = {
  CONNECTION:  'Connection',
  REFLECTION:  'Reflection',
  EXPANSION:   'Expansion',
  INTEGRATION: 'Integration',
};

export const ROLES = {
  GUIDE:     'GUIDE',
  BUILDER:   'BUILDER',
  SEEKER:    'SEEKER',
  CONNECTOR: 'CONNECTOR',
};

export const PATHS = {
  FOREST:  'forest',
  VILLAGE: 'village',
  TOWER:   'tower',
};

// ── Client → Server events ────────────────────────────────────────────────────
export const CLIENT_EVENTS = {
  PLAYER_SET_NAME:  'player:setName',
  SET_LANGUAGE:      'player:setLanguage',
  PLAYER_MOVE:      'player:move',
  PLAYER_INTERACT:  'player:interact',
  PLAYER_STILL:     'player:still',
  PLAYER_PATH:      'player:path',
  DIALOGUE_CHOICE:  'dialogue:choice',
  DIALOGUE_DISMISS: 'dialogue:dismiss',
  NOTE_CREATE:      'note:create',
  NOTE_READ:        'note:read',
  PROXIMITY_EMOTE:  'player:emote',
  NOTE_REPORT:       'note:report',
  REACH_LOCATION:   'player:reach_location',
  PIP_FALL:         'pip:fall',
  ATONE_STEP:        'atone:step',
  PURPOSE_SEEN:     'purpose:seen',
};

// ── Server → Client events ────────────────────────────────────────────────────
export const SERVER_EVENTS = {
  NPC_STATE_CHANGE:  'npc:stateChange',
  NPC_DIALOGUE:      'npc:dialogue',
  NPC_SEEK:          'npc:seek',
  INNER_VOICE_FIRE:  'innerVoice:fire',
  ATMOSPHERE_UPDATE: 'atmosphere:update',
  PURPOSE_REVEAL:    'purpose:reveal',
  WORLD_EFFECT:      'world:effect',
  PLAYER_JOINED:     'player:joined',
  PLAYER_LEFT:       'player:left',
  PLAYER_MOVED:      'player:moved',
  PLAYER_ROLE_SET:   'player:roleSet',
  NOTE_PLACED:       'note:placed',
  EMOTE_RECEIVED:    'player:emote_received',
  NOTES_LIST:        'note:list',
  NOTE_RESULT:       'note:result',
  NOTE_REMOVED:      'note:removed',
  SESSION_READY:     'session:ready',
  PIP_RESOLVED:      'pip:resolved',
  ATONE_LIST:        'atone:list',
};

// ── World effects ─────────────────────────────────────────────────────────────
export const WORLD_EFFECTS = {
  GATE_LAMP_BRIGHTENS:  'gate_lamp_brightens',
  SKY_DIMS:             'sky_dims',
  WARMTH_FILTER:        'warmth_filter',
  WIND_PICKS_UP:        'wind_picks_up',
  FLOWERS_BLOOM:        'flowers_bloom',
  MIRA_TILTS_HEAD:      'mira_tilts_head',
  FOREST_CRYING_LOUDER: 'forest_crying_louder',
  PANORAMIC_VIEW:       'panoramic_view_unlock',
  SHARED_WARMTH:        'shared_warmth_effect',
};

// ── Emote types ───────────────────────────────────────────────────────────────
export const EMOTES = ['nod', 'pause', 'point', 'sit', 'wave'];

// ── Thresholds (client-side reference only) ───────────────────────────────────
export const THRESHOLDS = {
  PROXIMITY_DISTANCE:    5,   // units — show interaction indicator
  PROXIMITY_BOND_MS:     60_000,
  STILL_TRIGGER_MS:      30_000,
  NOTE_MAX_CHARS:        80,
};

// ── NPC visual configs (aura colors + archetype names) ────────────────────────
export const NPC_VISUALS = {
  mira:   { color: '#C97B84', archetype: 'Keeper of the Village',    lightIntensity: 0.7 },
  dorian: { color: '#4a6fa5', archetype: 'Builder at the Edge',      lightIntensity: 0.5 },
  sable:  { color: '#5A8C6E', archetype: 'Wandering Connector',      lightIntensity: 0.6 },
  herald: { color: '#2D7D7D', archetype: 'Scholar Without a Name',   lightIntensity: 0.5 },
  kael:   { color: '#8090a0', archetype: 'Exile on the Tower Steps', lightIntensity: 0.4 },
  pip:    { color: '#F0DFA0', archetype: 'Eternal Child',            lightIntensity: 0.8 },
  nila:   { color: '#A9A4C8', archetype: 'Someone Outside the Wall', lightIntensity: 0.35 },
};

// ── NPC world positions (mirrors npcs.json — source of truth is server) ───────
export const NPC_POSITIONS = {
  mira:   { x: 0,   y: 0, z: -12 },
  dorian: { x: 22,  y: 0, z: 5   },
  sable:  null,                         // wandering — see SABLE_ROUTE in world/layout.js
  herald: { x: 23.5, y: 0, z: 66 },
  kael:   { x: 6.4, y: 0, z: 84.5 },
  pip:    { x: 3,   y: 0, z: -8  },
  nila:   { x: -6.6, y: 0, z: -11.2 }, // until invited in; then see NILA_WAY_IN in world/layout.js
};

// ── Role display labels ───────────────────────────────────────────────────────
export const ROLE_DISPLAY = {
  GUIDE:     'The Guide',
  BUILDER:   'The Builder',
  SEEKER:    'The Seeker',
  CONNECTOR: 'The Connector',
};
