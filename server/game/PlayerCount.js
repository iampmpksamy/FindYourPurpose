// ─────────────────────────────────────────────────────────────────────────────
// server/game/PlayerCount.js
// How many people have played: today and in total. A person is counted once,
// by the same hash their save file is named after. No names, no addresses.
// ─────────────────────────────────────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');

/** The date where the game lives, as 2026-12-31 */
const dayOf = (time) => new Date(time).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

class PlayerCount {
  /** @param {string} dir - Folder for visitors.json, shared with the save files */
  constructor(dir) {
    this.file = path.join(dir, 'visitors.json');
    this.players = new Set();
    this.day = null;
    this.today = new Set();
    this.history = {}; // day → number of players
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.players = new Set(saved.players);
      this.day     = saved.day;
      this.today   = new Set(saved.today);
      this.history = saved.history;
    } catch (err) {
      if (err.code !== 'ENOENT') { console.error('[Count] Could not read the player count:', err.message); return; }
      // First run: everyone with a save file has played before
      try {
        for (const name of fs.readdirSync(dir)) if (/^[0-9a-f]{64}\.json$/.test(name)) this.players.add(name.slice(0, 64));
      } catch { /* the folder is missing; ProgressStore has already said so */ }
    }
  }

  /** Someone has entered the world */
  add(id, now = Date.now()) {
    this._turnPage(now);
    if (this.today.has(id)) return;
    this.today.add(id);
    this.players.add(id);
    this.history[this.day] = this.today.size;
    try {
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify({
        players: [...this.players], day: this.day, today: [...this.today], history: this.history,
      }), { mode: 0o600 });
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.error('[Count] Could not save the player count:', err.message);
    }
  }

  get(now = Date.now()) {
    this._turnPage(now);
    return { today: this.today.size, total: this.players.size };
  }

  _turnPage(now) {
    const day = dayOf(now);
    if (day === this.day) return;
    this.day = day;
    this.today = new Set();
  }
}

module.exports = PlayerCount;
