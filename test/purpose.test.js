const test   = require('node:test');
const assert = require('node:assert');
const BehaviorEngine  = require('../server/game/BehaviorEngine');
const PlayerSession   = require('../server/game/PlayerSession');
const NPCStateMachine = require('../server/game/NPCStateMachine');
const InnerVoiceManager = require('../server/game/InnerVoiceManager');

const engine = new BehaviorEngine(null), npcs = new NPCStateMachine();
const player = (minutes, choices = 3, axes = {}) => {
  const s = new PlayerSession('a', 'a');
  s.totalPlaytimeMs = minutes * 60_000;
  s.npcRelations.mira.interactionCount = choices;
  Object.assign(s.axes, axes);
  s.updateDepthLevel();
  return s;
};

test('Kael asks at 19 minutes; an unanswered question ends at 21', () => {
  assert.equal(engine.purposeStage(player(18.9)), null);
  const s = player(19.1);
  assert.equal(engine.purposeStage(s), 'ask');
  s.purposeAsked = true;
  assert.equal(engine.purposeStage(s), null);
  s.totalPlaytimeMs = 21.1 * 60_000;
  assert.equal(engine.purposeStage(s), 'reveal');
  engine.lockRole(s);
  assert.equal(engine.purposeStage(s), null);
});

test('it waits for people who have barely talked, and for open conversations', () => {
  assert.equal(engine.purposeStage(player(300, 2)), null);
  const s = player(25);
  s.openDialogue = { npcId: 'mira' };
  assert.equal(engine.purposeStage(s), null);
  s.purposeAsked = true;
  s.purposeAskedAt = Date.now() - 4 * 60_000; // question left on screen
  assert.equal(engine.purposeStage(s), 'reveal');
});

test('every kind of player gets a role and a statement, balanced ones too', () => {
  const kinds = [{}, { Connection: 5, Reflection: 5, Expansion: 5, Integration: 5 }, { Connection: 9, Expansion: 7 }, { Reflection: 9, Integration: 7 }, { Expansion: 9, Reflection: 8 }, { Connection: 8, Integration: 9 }];
  const roles = kinds.map((axes) => {
    const s = player(21, 3, axes);
    engine.lockRole(s);
    assert.ok(engine.generatePurposeStatement(s).statement.length > 50);
    return s.role;
  });
  assert.deepEqual(roles.slice(2), ['GUIDE', 'BUILDER', 'SEEKER', 'CONNECTOR']);
});

test('the role always matches what Kael says in his reply', () => {
  const { npcId, dialogue } = npcs.getPurposeQuestion();
  const named = { B: 'SEEKER', C: 'BUILDER', D: 'CONNECTOR' };
  for (const choice of dialogue.choices) {
    const s = player(19.5, 3, { Connection: 9, Expansion: 7 }); // behaves like a Guide
    const result = npcs.resolveChoice(npcId, dialogue.id, choice.id, s);
    assert.equal(result.asksPurpose, true);
    engine.lockRole(s, result.purposeRole);
    assert.equal(s.role, named[choice.id] ?? 'GUIDE');
    assert.ok(new InnerVoiceManager(s).check(result.innerVoiceTrigger), 'the final inner voice is not blocked by depth');
  }
});

test('Kael never asks it as ordinary conversation', () => {
  const s = player(60);
  for (const state of ['CLOSED', 'OPEN', 'VULNERABLE']) {
    s.setNPCState('kael', state);
    assert.notEqual(npcs.getDialogue('kael', s).id, 'kael_purpose_question');
  }
});

test('the Herald comes at 12 minutes, but the deepest voices wait until 14', () => {
  const s = player(0);
  s.sessionStartAt -= 12.5 * 60_000;
  const result = engine.process(s, 'session:milestone', {});
  assert.ok(result.npcEffects.some((e) => e.npc_id === 'herald'));
  assert.equal(s.depthLevel, 2);
  s.sessionStartAt -= 2 * 60_000;
  s.updateDepthLevel();
  assert.equal(s.depthLevel, 3);
});

test('milestones in older saves are not repeated', () => {
  const saved = player(70).toJSON();
  saved.triggerFiredAt = [['trg_session_60m_cumulative', 1], ['trg_path_forest', 2]];
  const s = new PlayerSession('b', 'b');
  s.restore(saved);
  assert.deepEqual([...s.triggerFiredAt.keys()], ['trg_session_sable', 'trg_path_forest']);
  assert.equal(engine.process(s, 'session:cumulative_milestone', {}).npcEffects.length, 0);
});
