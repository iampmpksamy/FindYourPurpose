const test   = require('node:test');
const assert = require('node:assert');
const Atonement       = require('../server/game/Atonement');
const PlayerSession   = require('../server/game/PlayerSession');
const NPCStateMachine = require('../server/game/NPCStateMachine');
const plans = require('../server/data/atonement.json');

const npcs = new NPCStateMachine();
const EVERYONE = ['mira', 'dorian', 'sable', 'herald', 'kael', 'pip', 'nila'];
const hurt = (npcId) => {
  const s = new PlayerSession('a', 'a');
  for (let i = 0; i < 3; i++) if (npcs.recordDismiss(npcId, s).shouldFracture) s.setNPCState(npcId, 'FRACTURED');
  assert.equal(Atonement.isHurt(s, npcId), true);
  return s;
};

test('everyone who can be hurt says so, gives a hint, and can be won back', () => {
  for (const id of EVERYONE) {
    const s = hurt(id);
    const d = npcs.getDialogue(id, s);
    assert.equal(d.id, `${id}_fractured`);
    assert.ok(npcs.resolveChoice(id, d.id, 'A', s).npcResponse.length > 40, `${id} gives a hint`);
    assert.equal(Atonement.isHurt(s, id), true, 'words alone are not enough');

    if (plans[id].sit) {
      s.position = { x: 100, y: 0, z: 0 };
      assert.equal(Atonement.companyFor(s), null);
      s.position = { x: require('../server/data/npcs.json').npcs.find(n => n.id === id).location.world_pos.x + 2, y: 0, z: require('../server/data/npcs.json').npcs.find(n => n.id === id).location.world_pos.z };
      assert.equal(Atonement.companyFor(s), id);
    } else {
      let outcome, turns = 0;
      while (Atonement.openSteps(s).length) {
        const step = Atonement.openSteps(s)[0];
        s.position = { x: step.x + 20, y: 0, z: step.z };
        assert.equal(Atonement.doStep(s, id, step.index), null, 'not from far away');
        s.position = { x: step.x, y: 0, z: step.z };
        outcome = Atonement.doStep(s, id, step.index);
        assert.equal(Atonement.doStep(s, id, step.index), null, 'not twice');
        assert.ok(++turns < 10);
      }
      assert.equal(outcome, 'complete');
    }

    Atonement.forgive(s, id);
    assert.equal(npcs.getDialogue(id, s).id, `${id}_forgiven`);
    npcs.resolveChoice(id, `${id}_forgiven`, 'A', s);
    const next = npcs.getDialogue(id, s);
    assert.ok(next && !/_(forgiven|fractured)$/.test(next.id), `${id} goes on with their story`);
    assert.equal(npcs.recordDismiss(id, s).shouldFracture, false, 'a clean slate');
  }
});

test("Sable's letter has to be found before it can be delivered", () => {
  const s = hurt('sable');
  assert.deepEqual(Atonement.openSteps(s).map(x => x.kind), ['letter']);
  s.position = { x: plans.sable.steps[1].x, y: 0, z: plans.sable.steps[1].z };
  assert.equal(Atonement.doStep(s, 'sable', 1), null);
});

test('nothing to do while nobody is hurt, and progress is saved', () => {
  assert.deepEqual(Atonement.openSteps(new PlayerSession('a', 'a')), []);
  for (const bad of [undefined, '__proto__', 'about', {}]) assert.equal(Atonement.doStep(new PlayerSession('a', 'a'), bad, 0), null);
  const s = hurt('mira');
  s.position = { ...plans.mira.steps[0], y: 0 };
  Atonement.doStep(s, 'mira', 0);
  const again = new PlayerSession('b', 'b');
  again.restore(JSON.parse(JSON.stringify(s)));
  assert.equal(Atonement.openSteps(again).length, 2);
});
