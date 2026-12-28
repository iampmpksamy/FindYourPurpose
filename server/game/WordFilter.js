// ─────────────────────────────────────────────────────────────────────────────
// server/game/WordFilter.js
// Catches rude and cruel words in English, Tamil, and Tamil in English letters,
// including common disguises (sh1t, f u c k, fuuuck). No list is complete:
// players can still report what gets through.
// ─────────────────────────────────────────────────────────────────────────────

const list = require('../data/blocked_words.json');

const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const WORD = /[\p{L}\p{M}]+/gu;

/** fuuuck → fuck. Latin only: doubled letters carry meaning in Tamil. */
const squeeze = (text) => text.replace(/([a-z])\1+/g, '$1');

// Short words are compared exactly, so "as" is never mistaken for something else
const words   = new Set(list.words);
const stems   = list.stems.map((s) => ({ plain: s, squeezed: squeeze(s) }));
const phrases = list.phrases.map((p) => new RegExp(`(?<![\\p{L}\\p{M}])${p.replace(/ /g, '\\s*')}(?![\\p{L}\\p{M}])`, 'u'));

function hasBlockedWord(text) {
  for (const word of text.match(WORD) ?? []) {
    const short = word.replace(/([a-z])\1{2,}/g, '$1'); // shiiit → shit
    if (words.has(word) || words.has(short)) return true;
    const squeezed = squeeze(word);
    if (stems.some((s) => word.startsWith(s.plain) || (s.squeezed.length > 3 && squeezed.startsWith(s.squeezed)))) return true;
  }
  return phrases.some((p) => p.test(text));
}

/** @returns {boolean} true if the text should not be shown to others */
module.exports = function isRude(text) {
  const plain = text.normalize('NFKC').toLowerCase().replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '');
  const revealed = plain.replace(/[013457@$!]/g, (c) => LOOKALIKES[c]);
  // Letters set apart: "f u c k", "f.u.c.k", "f*u*c*k"
  const joined = revealed.replace(/(?<![a-z])[a-z](?:[\s._*-]+[a-z](?![a-z])){2,}/g, (run) => run.replace(/[^a-z]/g, ''));
  return [plain, revealed, joined].some(hasBlockedWord);
};
