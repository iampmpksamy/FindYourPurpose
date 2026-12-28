// ─────────────────────────────────────────────────────────────────────────────
// server/game/Localizer.js
// Puts story text into the player's language just before it is sent.
// English lives in the data files; other languages in data/i18n/<language>.json,
// keyed by the same ids. Anything untranslated falls back to English.
// ─────────────────────────────────────────────────────────────────────────────

const translations = {
  ta: require('../data/i18n/ta.json'),
};

const LANGUAGES = ['en', ...Object.keys(translations)];

module.exports = {
  LANGUAGES,

  isLanguage: (lang) => LANGUAGES.includes(lang),

  /** @returns {{ preamble, prompt, choices: { id, text }[] }} safe to send to the client */
  dialogue(dialogue, lang, behaviorPattern) {
    const t = translations[lang]?.dialogues[dialogue.id];
    return {
      preamble: t?.preamble ?? dialogue.npc_preamble,
      prompt:   (t?.prompt ?? dialogue.prompt).replace('[DYNAMIC_BEHAVIOR_PATTERN]', behaviorPattern),
      choices:  dialogue.choices.map((c) => ({ id: c.id, text: t?.choices[c.id]?.[0] ?? c.text })),
    };
  },

  reply(dialogueId, choiceId, english, lang) {
    return english && (translations[lang]?.dialogues[dialogueId]?.choices[choiceId]?.[1] ?? english);
  },

  voice(voice, lang) {
    return translations[lang]?.voices[voice.id] ?? voice.text;
  },

  /** @param {string|undefined} event  most common behavior, or undefined if there is none yet */
  behavior(event, english, lang) {
    const t = translations[lang]?.behaviors;
    return t ? (t[event] ?? t.default) : english;
  },

  purpose(statement, lang) {
    const t = translations[lang]?.purposes[statement.role];
    if (!t) return statement;
    return {
      ...statement,
      display:   t.display,
      archetype: t.archetype,
      statement: t.statements[statement.statementIndex] ?? statement.statement,
    };
  },
};
