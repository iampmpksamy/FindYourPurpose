const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const NoteStore = require('../server/game/NoteStore');

const DAY = 24 * 60 * 60 * 1000;
const here = { x: 1, y: 0, z: 2 };
const store = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, notes: new NoteStore(dir) };
};

test('notes are saved, private about their author, and expire', (t) => {
  const { dir, notes } = store(t);
  const now = Date.now();
  const { note } = notes.add('ann', '  வணக்கம்,\n பயணி 🙂 ', here, now);
  assert.equal(note.text, 'வணக்கம், பயணி 🙂');
  const again = new NoteStore(dir);
  assert.deepEqual(Object.keys(again.listFor('bob')[0]).sort(), ['expiresAt', 'mine', 'noteId', 'text', 'worldPos']);
  assert.equal(again.listFor('bob')[0].mine, false);
  assert.equal(again.listFor('ann')[0].mine, true);
  assert.equal(again.listFor('bob', now + DAY + 1).length, 0);
});

test('links, addresses and phone numbers are refused; ordinary words are not', (t) => {
  const { notes } = store(t);
  let now = Date.now();
  const add = (text) => notes.add(`a${now}`, text, here, (now += 60_000));
  for (const bad of ['see https://x.y', 'go to example.com', 'www.foo', 'me@home.in', 'find me @someone', '98765 43210', '+91 (987) 654-3210']) assert.equal(add(bad).error, 'contact', bad);
  for (const good of ['It took 3 tries.', 'Look up. Breathe.', 'நீ தனியாக இல்லை', 'I stayed 100 days', 'left at 10:30, back by 12']) assert.equal(add(good).error, undefined, good);
  for (const empty of ['', '   ', '...', '\u202E\u0000', null, 5, ['x']]) assert.equal(add(empty).error, 'empty');
  assert.equal(add('x'.repeat(81)).error, 'long');
});

test('one player cannot flood the world', (t) => {
  const { notes } = store(t);
  let now = Date.now();
  assert.ok(notes.add('ann', 'one', here, now).note);
  assert.equal(notes.add('ann', 'two', here, now + 1000).error, 'soon');
  for (let i = 0; i < 4; i++) assert.ok(notes.add('ann', 'more', here, (now += 20_000)).note);
  assert.equal(notes.add('ann', 'six', here, (now += 20_000)).error, 'many');
  let removed = 0;
  for (let i = 0; i < 300; i++) removed += notes.add(`p${i}`, 'hi', here, now).removed.length;
  assert.equal(notes.notes.size, 300);
  assert.equal(removed, 5);
});

test('reports hide a note, three remove it, and authors can take theirs back', (t) => {
  const { notes } = store(t);
  const { note } = notes.add('ann', 'hello', here);
  assert.equal(notes.report(note.id, 'bob'), false);
  assert.equal(notes.report(note.id, 'bob'), false); // the same person twice
  assert.equal(notes.listFor('bob').length, 0);
  assert.equal(notes.listFor('cat').length, 1);
  assert.equal(notes.report(note.id, 'cat'), false);
  assert.equal(notes.report(note.id, 'dan'), true);
  const mine = notes.add('eve', 'mine', here).note;
  assert.equal(notes.report(mine.id, 'eve'), true);
  assert.equal(notes.get({}), undefined);
});
