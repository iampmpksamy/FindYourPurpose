const test   = require('node:test');
const assert = require('node:assert');
const PlayerSession   = require('../server/game/PlayerSession');
const NPCStateMachine = require('../server/game/NPCStateMachine');

const npcs = new NPCStateMachine();
const talk = (s, id, choice) => {
  const d = npcs.getDialogue(id, s);
  if (choice) assert.ok(npcs.resolveChoice(id, d.id, choice, s), `${d.id} ${choice}`);
  return d.id;
};

test("Sable's errand: accept, carry, deliver, report back", () => {
  const s = new PlayerSession('a', 'a');
  assert.equal(talk(s, 'mira'), 'mira_gate_first'); // nothing to deliver yet
  assert.equal(talk(s, 'sable', 'A'), 'sable_first_meet');
  assert.equal(talk(s, 'sable', 'C'), 'sable_first_meet');
  assert.equal(talk(s, 'sable', 'A'), 'sable_note_waiting'); // no thanks before it is done
  assert.equal(talk(s, 'mira'), 'mira_receives_note');
  assert.equal(talk(s, 'mira'), 'mira_receives_note');       // walked away: still in hand
  assert.equal(talk(s, 'mira', 'A'), 'mira_receives_note');
  assert.notEqual(talk(s, 'mira'), 'mira_receives_note');
  assert.equal(talk(s, 'sable', 'A'), 'sable_message_delivery');
  assert.equal(talk(s, 'sable', 'A'), 'sable_about_self');
});

test('a withdrawn Mira does not take the note, but will later', () => {
  const s = new PlayerSession('a', 'a');
  talk(s, 'sable', 'C');
  s.setNPCState('mira', 'FRACTURED');
  assert.equal(talk(s, 'mira'), 'mira_fractured');
  s.setNPCState('mira', 'OPEN');
  assert.equal(talk(s, 'mira'), 'mira_receives_note');
});

test('news reaches the right person, after a while, once, and only if they know you', () => {
  const cases = {
    pip_helped: ['kael', 'kael_heard_pip_helped'], pip_ignored: ['mira', 'mira_heard_pip_ignored'],
    dorian_vulnerable: ['kael', 'kael_heard_dorian'], mira_vulnerable: ['herald', 'herald_heard_mira'], made_amends: ['dorian', 'dorian_heard_amends'], nila_vulnerable: ['mira', 'mira_heard_nila'],
  };
  for (const [news, [npcId, id]] of Object.entries(cases)) {
    const s = new PlayerSession('a', 'a');
    npcs.recordNews(s, news);
    s.totalPlaytimeMs += 60_000;
    talk(s, npcId, 'A');
    assert.notEqual(talk(s, npcId), id, 'too soon');
    s.totalPlaytimeMs += 60_000;
    assert.equal(talk(s, npcId, 'B'), id);
    assert.notEqual(talk(s, npcId), id, 'only once');

    const stranger = new PlayerSession('b', 'b');
    npcs.recordNews(stranger, news);
    stranger.totalPlaytimeMs += 600_000;
    assert.notEqual(talk(stranger, npcId), id);
  }
});

test('opening up to the player becomes news, and it is saved', () => {
  const s = new PlayerSession('a', 'a');
  s.setNPCState('mira', 'OPEN');
  s.setNPCFlag('mira', 'mira_fear_acknowledged');
  s.adjustNPCTrust('mira', 9);
  assert.equal(npcs.evaluateTransitions('mira', s), 'VULNERABLE');
  const again = new PlayerSession('b', 'b');
  again.restore(JSON.parse(JSON.stringify(s)));
  assert.ok('mira_vulnerable' in again.news);
});

test('players thanked before the errand was real are not sent again', () => {
  const old = new PlayerSession('a', 'a');
  old.setNPCFlag('sable', 'sable_offered_help');
  old.setNPCFlag('sable', 'sable_delivery_completed');
  const s = new PlayerSession('b', 'b');
  s.restore(JSON.parse(JSON.stringify(old)));
  assert.equal(talk(s, 'mira'), 'mira_gate_first');
  assert.equal(talk(s, 'sable'), 'sable_about_self');
});
