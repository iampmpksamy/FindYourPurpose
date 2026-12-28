const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const PlayerCount = require('../server/game/PlayerCount');

const at = (text) => Date.parse(text);

test('people are counted once a day and once in total, also after a restart', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, `${'a'.repeat(64)}.json`), '{}'); // played before counting began
  fs.writeFileSync(path.join(dir, 'notes.json'), '[]');

  let count = new PlayerCount(dir);
  const morning = at('2026-12-30T09:00:00+05:30');
  assert.deepEqual(count.get(morning), { today: 0, total: 1 });
  count.add('a'.repeat(64), morning);
  count.add('bob', morning);
  count.add('bob', morning + 1000);
  assert.deepEqual(count.get(morning), { today: 2, total: 2 });

  count = new PlayerCount(dir);
  assert.deepEqual(count.get(at('2026-12-30T23:59:00+05:30')), { today: 2, total: 2 });
  const nextDay = at('2026-12-31T00:01:00+05:30'); // midnight in India, not in London
  assert.deepEqual(count.get(nextDay), { today: 0, total: 2 });
  count.add('bob', nextDay);
  assert.deepEqual(count.get(nextDay), { today: 1, total: 2 });
  assert.deepEqual(count.history, { '2026-12-30': 2, '2026-12-31': 1 });
});
