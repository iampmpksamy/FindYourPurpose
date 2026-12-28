// ─────────────────────────────────────────────────────────────────────────────
// server/game/ProgressStore.js
// Saves player progress to disk, one JSON file per player.
//
// A player is identified by a random token kept in their browser. The token is
// a secret: whoever holds it can continue as that player. It is never sent to
// other players, and files are named by its hash so the disk never holds it.
// ─────────────────────────────────────────────────────────────────────────────

const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');

const TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

class ProgressStore {
  /** @param {string} dir - Folder for the save files; created if missing */
  constructor(dir) {
    this.dir = dir;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.accessSync(dir, fs.constants.W_OK);
    } catch (err) {
      console.error(`[Progress] Cannot write to ${dir}. Progress will NOT be saved:`, err.message);
    }
  }

  static isValidToken(token) {
    return typeof token === 'string' && TOKEN_PATTERN.test(token);
  }

  static createToken() {
    return crypto.randomUUID();
  }

  /** Returns the saved data, or null if there is none or it is unreadable */
  load(token) {
    const file = this._file(token);
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a save file');
      return data;
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      console.error('[Progress] Could not read a save file:', err.message);
      // Keep the damaged file for inspection instead of overwriting it
      try { fs.renameSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* nothing more to do */ }
      return null;
    }
  }

  /** Writes to a temporary file first, so a crash can never leave half a save */
  save(token, data) {
    const file = this._file(token);
    const temp = `${file}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(temp, file);
      return true;
    } catch (err) {
      console.error('[Progress] Could not save progress:', err.message);
      return false;
    }
  }

  /** Names a player without giving away their token */
  static idOf(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  _file(token) {
    return path.join(this.dir, `${ProgressStore.idOf(token)}.json`);
  }
}

module.exports = ProgressStore;
