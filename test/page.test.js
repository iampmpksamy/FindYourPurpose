// The page must be complete without any other site, and look right when shared.
const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const path   = require('path');
const Localizer = require('../server/game/Localizer');
const { roles } = require('../server/data/purpose_templates.json');

const CLIENT = path.join(__dirname, '../client');
const html   = fs.readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);

function resolve(name, from) {
  if (name.startsWith('.')) return path.resolve(path.dirname(from), name);
  const key = Object.keys(imports).find((k) => name === k || (k.endsWith('/') && name.startsWith(k)));
  assert.ok(key, `${name} (in ${from}) is not in the import map`);
  return path.join(CLIENT, imports[key] + name.slice(key.length));
}

test('every module the game imports is on this server', () => {
  const seen = new Set(), queue = [path.join(CLIENT, 'main.js')];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(fs.existsSync(file), `missing: ${file}`);
    if (file.endsWith('.min.js')) continue;
    for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export|\})[^'"\n]*['"]([^'"]+)['"];/gm)) queue.push(resolve(name, file));
  }
  assert.ok([...seen].some((f) => f.endsWith('three.module.min.js')));
  assert.ok([...seen].some((f) => f.endsWith('CopyShader.js')), 'follows imports inside the library');
});

test('a shared link has a picture small enough for WhatsApp', () => {
  const image = html.match(/og:image" content="https:\/\/findyourpurpose\.pmpksamy\.com\/([^"]+)"/)[1];
  assert.ok(fs.statSync(path.join(CLIENT, image)).size < 300_000);
  for (const [, file] of html.matchAll(/rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(CLIENT, file)), file);
});

test('the purpose arrives in every language for the picture card', () => {
  const role = roles[0];
  const sent = Localizer.purpose({ role: role.id, statementIndex: 1, statement: role.statements[1], display: role.display_name, archetype: role.archetype, auraColor: role.aura_color }, 'ta');
  assert.equal(sent.texts.en.statement, role.statements[1]);
  assert.equal(sent.texts.ta.statement, sent.statement);
  assert.notEqual(sent.texts.ta.statement, sent.texts.en.statement);
});
