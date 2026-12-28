// ─────────────────────────────────────────────────────────────────────────────
// client/audio/Voice.js
// Reads the story aloud with the browser's own voices. Which voices exist, and
// whether there is a Tamil one, depends on the player's browser and device.
// ─────────────────────────────────────────────────────────────────────────────

import { getSetting, onSettingChange } from '../settings.js';

const synth = window.speechSynthesis ?? null;

// How each character sounds, relative to the browser's normal voice
const MANNER = {
  mira:   { pitch: 1.1,  rate: 0.92, gender: 'f' },
  dorian: { pitch: 0.8,  rate: 0.94, gender: 'm' },
  sable:  { pitch: 1.0,  rate: 0.9,  gender: 'f' },
  herald: { pitch: 1.05, rate: 1.12, gender: 'm' },
  kael:   { pitch: 0.65, rate: 0.86, gender: 'm' },
  pip:    { pitch: 1.65, rate: 1.03, gender: 'f' },
  nila:   { pitch: 1.2,  rate: 0.88, gender: 'f' },
  inner:  { pitch: 0.85, rate: 0.82, gender: 'f' },
};

const FEMALE = /female|woman|zira|samantha|heera|neerja|aria|jenny|sonia|pallavi|vani|google (uk english female|us english)/i;
const MALE   = /\bmale|\bman\b|david|mark|daniel|ravi|guy|ryan|prabhat|valluvar|google uk english male/i;

export class Voice {
  constructor() {
    this._voices = [];
    this._speaking = false;
    this._current = null; // also keeps the utterance from being garbage collected mid-sentence
    /** Called with true/false so the music can step back */
    this.onSpeaking = null;

    if (!synth) return;
    const load = () => { this._voices = synth.getVoices(); };
    load();
    synth.addEventListener?.('voiceschanged', load);
    onSettingChange((key) => { if (key === 'language' || key === 'voice') this.stop(); });
  }

  /** Voices for the current language, best first */
  _candidates(gender) {
    const lang = getSetting('language');
    const score = (v) => (/natural|neural|online|google/i.test(v.name) ? 2 : 0)
      + (v.lang.toLowerCase().endsWith('-in') ? 1 : 0)
      + ((gender === 'f' ? FEMALE : MALE).test(v.name) ? 3 : 0)
      - ((gender === 'f' ? MALE : FEMALE).test(v.name) ? 3 : 0);
    return this._voices.filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === lang).sort((a, b) => score(b) - score(a));
  }

  isAvailable() { return this._candidates('f').length > 0; }

  get speaking() { return this._speaking; }

  /**
   * @param {string} text
   * @param {string} who  an NPC id, or 'inner'
   */
  speak(text, who) {
    this.stop();
    if (!synth || !getSetting('voice')) return;
    const spoken = (text || '').replace(/\[[^\]]*\]/g, ' ').trim(); // stage directions are not spoken
    if (!/\p{L}/u.test(spoken)) return;

    const manner = MANNER[who] ?? MANNER.inner;
    const voice = this._candidates(manner.gender)[0];
    if (!voice) return;

    const u = new SpeechSynthesisUtterance(spoken);
    Object.assign(u, { voice, lang: voice.lang, pitch: manner.pitch, rate: manner.rate, volume: 1 });
    const done = () => { if (this._current === u) this._setSpeaking(false); };
    u.onend = u.onerror = done;
    this._current = u;
    this._setSpeaking(true);
    synth.speak(u);
    // Some browsers never report the end. Do not wait for them forever.
    setTimeout(done, 4000 + spoken.length * 160);
  }

  /** Phones only let a page speak after it has spoken once during a tap */
  unlock() {
    if (!synth || !getSetting('voice')) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
  }

  stop() {
    if (!synth || !this._current) return;
    this._current = null;
    synth.cancel();
    this._setSpeaking(false);
  }

  _setSpeaking(on) {
    if (!on) this._current = null;
    if (this._speaking === on) return;
    this._speaking = on;
    this.onSpeaking?.(on);
  }
}

export const voice = new Voice();
