const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const path   = require('path');

const Localizer = require('../server/game/Localizer');
const data = (f) => require(`../server/data/${f}`);
const ta   = data('i18n/ta.json');
const TAMIL = /[\u0B80-\u0BFF]/;

test('every line of the story has a Tamil version', () => {
  const dir = path.join(__dirname, '../server/data/dialogues');
  const seen = new Set();
  for (const file of fs.readdirSync(dir)) {
    for (const d of data(`dialogues/${file}`).dialogues) {
      seen.add(d.id);
      const out = Localizer.dialogue(d, 'ta', 'X');
      assert.match(out.preamble, TAMIL, d.id);
      if (/\p{L}/u.test(d.prompt)) assert.match(out.prompt, TAMIL, d.id);
      assert.equal(d.prompt.includes('[DYNAMIC'), out.prompt.includes('X'), d.id);
      assert.deepEqual(out.choices.map(c => c.id), d.choices.map(c => c.id), d.id);
      for (const c of d.choices) {
        assert.match(out.choices.find(x => x.id === c.id).text, TAMIL, `${d.id} ${c.id}`);
        const reply = Localizer.reply(d.id, c.id, c.npc_response, 'ta');
        if (c.npc_response) assert.match(reply, TAMIL, `${d.id} ${c.id}`); else assert.equal(reply, null);
      }
    }
  }
  assert.deepEqual(Object.keys(ta.dialogues).filter(id => !seen.has(id)), []); // nothing left over
  for (const v of data('inner_voice.json').inner_voice_catalogue) assert.match(Localizer.voice(v, 'ta'), TAMIL, v.id);
  for (const r of data('purpose_templates.json').roles) {
    r.statements.forEach((statement, statementIndex) => {
      const p = Localizer.purpose({ role: r.id, statementIndex, statement, display: r.display_name, archetype: r.archetype }, 'ta');
      for (const key of ['display', 'archetype', 'statement']) assert.match(p[key], TAMIL, r.id);
      // saved before translations existed: no statementIndex
      assert.equal(Localizer.purpose({ role: r.id, statement }, 'ta').statement, p.statement);
    });
  }
});

test('English is unchanged, and unknown languages fall back to it', () => {
  const [d] = data('dialogues/mira.json').dialogues;
  for (const lang of ['en', 'xx', undefined]) assert.equal(Localizer.dialogue(d, lang).prompt, d.prompt);
  assert.equal(Localizer.isLanguage('constructor'), false);
});

test('interface text exists in both languages', () => {
  const source = fs.readFileSync(path.join(__dirname, '../client/i18n.js'), 'utf8');
  const [en, tamil] = source.split(/\n  ta: \{/).map(part => new Set([...part.matchAll(/'([\w.]+)':/g)].map(m => m[1])));
  assert.deepEqual([...en].sort(), [...tamil].sort());
  const html = fs.readFileSync(path.join(__dirname, '../client/index.html'), 'utf8');
  for (const [, key] of html.matchAll(/data-i18n(?:-\w+)?="([\w.]+)"/g)) assert.ok(en.has(key), key);
});
