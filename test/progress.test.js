const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');

const ProgressStore  = require('../server/game/ProgressStore');
const PlayerSession  = require('../server/game/PlayerSession');
const BehaviorEngine = require('../server/game/BehaviorEngine');

const MIN = 60_000;
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
const roundTrip = (session, edit = () => {}) => {
  const saved = JSON.parse(JSON.stringify(session));
  edit(saved);
  const restored = new PlayerSession('b', 'b');
  assert.equal(restored.restore(saved), true);
  return restored;
};

test('a session survives saving and restoring', () => {
  const s = new PlayerSession('a', 'a');
  const engine = new BehaviorEngine(null);
  engine.process(s, 'player:path', { pathName: 'forest' });
  s.playerName = 'Ana Maria';
  s.pathsTaken.push('forest');
  s.innerVoiceFired.add('iv_04_forest_path');
  s.setNPCState('mira', 'OPEN');
  s.setNPCFlag('mira', 'mira_empathetic_answer');
  s.adjustNPCTrust('mira', 5);

  const r = roundTrip(s);
  for (const key of ['playerName', 'axes', 'npcRelations', 'behaviorLog', 'innerVoiceFired', 'triggerFiredAt', 'pathsTaken']) {
    assert.deepEqual(r[key], s[key], key);
  }
  // one-time triggers stay used up
  assert.equal(engine.process(r, 'player:path', { pathName: 'forest' }).worldEffects.length, 0);
});

test('toJSON covers every session field', () => {
  const notSaved = ['playerId', 'socketId', 'sessionStartAt', 'lastActiveAt', 'depthLevel', 'position', 'openDialogue', 'axisThresholdMeta', 'pipFellAt', 'pipTimer', 'notesRead', 'nearSince', 'lastEmoteAt'];
  const s = new PlayerSession('a', 'a');
  const saved = s.toJSON();
  assert.deepEqual(Object.keys(s).filter(k => !(k in saved) && !notSaved.includes(k)), []);
});

test('a quick return continues the session; a late one starts a new session', () => {
  const s = new PlayerSession('a', 'a');
  s.sessionStartAt -= 25 * MIN;
  s.totalPlaytimeMs = 10 * MIN;
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1000, `${actual} vs ${expected}`);

  const quick = roundTrip(s);
  near(quick.getActiveSessionMs(), 25 * MIN);
  near(quick.getTotalPlaytimeMs(), 35 * MIN);
  assert.equal(quick.depthLevel, 3);

  const late = roundTrip(s, (d) => { d.savedAt -= 60 * MIN; });
  near(late.getActiveSessionMs(), 0);
  near(late.getTotalPlaytimeMs(), 35 * MIN);
});

test('offline time does not count toward the role', () => {
  const s = new PlayerSession('a', 'a');
  s.axisThresholdMeta = { leadingAxis: 'Connection', thresholdSince: Date.now() - 5 * MIN };
  const r = roundTrip(s, (d) => { d.savedAt -= 24 * 60 * MIN; });
  const sustained = Date.now() - r.axisThresholdMeta.thresholdSince;
  assert.ok(Math.abs(sustained - 5 * MIN) < 1000);
});

test('an unknown save version is refused', () => {
  assert.equal(new PlayerSession('a', 'a').restore({ version: 999 }), false);
});

test('the store keeps tokens off disk and survives damaged files', () => {
  const dir = tempDir();
  const store = new ProgressStore(dir);
  const token = ProgressStore.createToken();
  assert.ok(ProgressStore.isValidToken(token));
  for (const bad of [null, {}, '', '../../etc/passwd', token + 'x']) assert.equal(ProgressStore.isValidToken(bad), false);

  assert.equal(store.load(token), null);
  assert.equal(store.save(token, { version: 1 }), true);
  assert.deepEqual(store.load(token), { version: 1 });

  const [file] = fs.readdirSync(dir);
  assert.ok(!file.includes(token));
  assert.equal(fs.statSync(path.join(dir, file)).mode & 0o777, 0o600);

  fs.writeFileSync(path.join(dir, file), '{"half":');
  assert.equal(store.load(token), null);
  assert.ok(fs.readdirSync(dir)[0].includes('.corrupt-'));
  fs.rmSync(dir, { recursive: true });
});
