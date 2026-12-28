// ─────────────────────────────────────────────────────────────────────────────
// server/game/NoteStore.js
// Notes players leave in the world. They are anonymous, last 24 hours, and
// survive a restart. Everyone can read them, so what may be written is limited.
// ─────────────────────────────────────────────────────────────────────────────

const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');
const { THRESHOLDS } = require('../../shared/constants');
const isRude = require('./WordFilter');

const MAX_TOTAL   = 300; // the oldest makes room
const MAX_PER_AUTHOR = 5;
const MIN_GAP_MS  = 15_000;
const REPORTS_TO_REMOVE = 3;

// Links, email addresses and phone numbers: ways to lead strangers elsewhere
const CONTACT = /https?:|www\.|\b[\w-]+\.(com|net|org|in|io|me|gg|ly|co|xyz|app|dev|info)\b|\S+@\S+|@\w{3,}|(\d[\s().-]*){7,}/iu;

class NoteStore {
  /** @param {string} dir - Folder for notes.json */
  constructor(dir) {
    this.file = path.join(dir, 'notes.json');
    /** @type {Map<string, { id, text, position, expiresAt, author, reports: string[] }>} */
    this.notes = new Map();
    this._lastWrittenAt = new Map(); // author → timestamp
    try {
      for (const note of JSON.parse(fs.readFileSync(this.file, 'utf8'))) this.notes.set(note.id, note);
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[Notes] Could not read saved notes:', err.message);
    }
    this.removeExpired();
  }

  /** Players are remembered by a hash, never by their secret token */
  static authorOf(token) {
    return crypto.createHash('sha256').update(`note:${token}`).digest('hex').slice(0, 24);
  }

  /** @returns {{ note } | { error: 'empty'|'long'|'contact'|'rude'|'soon'|'many' }} */
  add(author, rawText, position, now = Date.now()) {
    if (typeof rawText !== 'string' || rawText.length > 1000) return { error: 'empty' };
    // One line, without control or direction-changing characters
    const text = rawText.normalize('NFC').replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(text)) return { error: 'empty' };
    if (text.length > THRESHOLDS.NOTE_MAX_CHARS) return { error: 'long' };
    if (CONTACT.test(text)) return { error: 'contact' };
    if (isRude(text)) return { error: 'rude' };
    if (now - (this._lastWrittenAt.get(author) ?? 0) < MIN_GAP_MS) return { error: 'soon' };
    this.removeExpired(now);
    if ([...this.notes.values()].filter((n) => n.author === author).length >= MAX_PER_AUTHOR) return { error: 'many' };

    const note = { id: crypto.randomUUID(), text, position, expiresAt: now + THRESHOLDS.NOTE_TTL_MS, author, reports: [] };
    this.notes.set(note.id, note);
    this._lastWrittenAt.set(author, now);
    const removed = this.notes.size > MAX_TOTAL ? [this.notes.keys().next().value] : [];
    removed.forEach((id) => this.notes.delete(id));
    this._save();
    return { note, removed };
  }

  get(id) { return typeof id === 'string' ? this.notes.get(id) : undefined; }

  /** Authors can take their note back; others report it. @returns {boolean} true if the note is gone */
  report(id, reporter) {
    const note = this.get(id);
    if (!note) return false;
    if (note.author !== reporter && !note.reports.includes(reporter)) note.reports.push(reporter);
    const remove = note.author === reporter || note.reports.length >= REPORTS_TO_REMOVE;
    if (remove) {
      this.notes.delete(id);
      console.log(`[Notes] Removed ${note.author === reporter ? 'by its author' : 'after reports'}: ${JSON.stringify(note.text)}`);
    }
    this._save();
    return remove;
  }

  /** What this player should see: nothing they have reported */
  listFor(reader, now = Date.now()) {
    return [...this.notes.values()]
      .filter((n) => n.expiresAt > now && !n.reports.includes(reader))
      .map((n) => NoteStore.view(n, reader));
  }

  /** The public part of a note */
  static view(note, reader) {
    return { noteId: note.id, worldPos: note.position, text: note.text, expiresAt: note.expiresAt, mine: note.author === reader };
  }

  removeExpired(now = Date.now()) {
    for (const [id, note] of this.notes) if (note.expiresAt <= now) this.notes.delete(id);
    for (const [author, at] of this._lastWrittenAt) if (now - at > MIN_GAP_MS) this._lastWrittenAt.delete(author);
  }

  _save() {
    try {
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify([...this.notes.values()]), { mode: 0o600 });
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.error('[Notes] Could not save notes:', err.message);
    }
  }
}

module.exports = NoteStore;
