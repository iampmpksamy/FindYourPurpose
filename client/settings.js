// ─────────────────────────────────────────────────────────────────────────────
// client/settings.js
// The player's preferences, kept in this browser.
// ─────────────────────────────────────────────────────────────────────────────

const KEY = 'fyp.settings';

const settings = {
  language: (navigator.language || '').toLowerCase().startsWith('ta') ? 'ta' : 'en',
  music: 0.6,   // 0–1
  sound: 0.8,   // 0–1: nature, footsteps
  voice: true,  // read dialogue aloud
};

try {
  const saved = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const key of Object.keys(settings)) if (typeof saved[key] === typeof settings[key]) settings[key] = saved[key];
  if (!['en', 'ta'].includes(settings.language)) settings.language = 'en';
} catch { /* storage blocked or damaged: use the defaults */ }

const listeners = new Set();

export const getSetting = (key) => settings[key];

export function setSetting(key, value) {
  if (settings[key] === value) return;
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked */ }
  for (const fn of listeners) fn(key, value);
}

/** @param {(key: string, value: any) => void} fn */
export function onSettingChange(fn) { listeners.add(fn); }
