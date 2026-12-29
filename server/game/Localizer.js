// ─────────────────────────────────────────────────────────────────────────────
// server/game/Localizer.js
// Puts story text into the player's language just before it is sent.
// English lives in the data files; other languages in data/i18n/<language>.json,
// keyed by the same ids. Anything untranslated falls back to English.
// ─────────────────────────────────────────────────────────────────────────────

const translations = {
  ta: require('../data/i18n/ta.json'),
};

const { roles } = require('../data/purpose_templates.json');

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

  /** In the player's language, plus every language in `texts` for the picture card */
  purpose(statement, lang) {
    const texts = Object.fromEntries(LANGUAGES.map((l) => {
      const { display, archetype, statement: words } = this._purposeIn(statement, l);
      return [l, { display, archetype, statement: words }];
    }));
    return { ...this._purposeIn(statement, lang), texts };
  },

  _purposeIn(statement, lang) {
    const t = translations[lang]?.purposes[statement.role];
    if (!t) return statement;
    // Statements saved before translations existed have no index: find it by the English text
    const index = statement.statementIndex
      ?? roles.find((r) => r.id === statement.role).statements.indexOf(statement.statement);
    return {
      ...statement,
      display:   t.display,
      archetype: t.archetype,
      statement: t.statements[index] ?? statement.statement,
    };
  },
};
