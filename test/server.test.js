// Runs the real server on a free port and talks to it like a browser would.
const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const net    = require('net');
const os     = require('os');
const path   = require('path');
const { spawn } = require('child_process');
// The browser client that ships inside the server package (not in its `exports`)
const { io } = require('../node_modules/socket.io/client-dist/socket.io.js');

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const once = (emitter, event) => new Promise((resolve) => emitter.once(event, resolve));

async function startServer(port, dir) {
  const child = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { env: { ...process.env, PORT: port, DATA_DIR: dir } });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => String(d).includes('running on port') && resolve());
    child.once('exit', (code) => reject(new Error(`server exited: ${code}`)));
  });
  return child;
}
async function stopServer(child) { child.kill('SIGTERM'); await once(child, 'exit'); }

async function join(port, token) {
  const socket = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { token } });
  const ready = await once(socket, 'session:ready');
  return { socket, ready };
}
async function talkToMira(socket) {
  const asked = once(socket, 'npc:dialogue');
  socket.emit('player:interact', { npcId: 'mira' });
  return asked;
}

test('progress across reconnects, takeovers and restarts', { timeout: 30_000 }, async (t) => {
  const dir  = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const port = await freePort();
  let server = await startServer(port, dir);
  const sockets = [];
  const enter = async (token) => { const p = await join(port, token); sockets.push(p.socket); return p; };
  t.after(() => { sockets.forEach(s => s.close()); server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });

  const { socket: first, ready: { token } } = await enter();
  assert.equal((await talkToMira(first)).dialogueId, 'mira_gate_first');
  const replied = once(first, 'npc:dialogue');
  first.emit('dialogue:choice', { npcId: 'mira', dialogueId: 'mira_gate_first', choiceId: 'A' });
  await replied;

  // A second connection takes over, with everything the first one did
  const dropped = once(first, 'disconnect');
  const { socket: second, ready } = await enter(token);
  assert.equal(await dropped, 'io server disconnect');
  assert.equal(ready.token, token);
  assert.equal((await talkToMira(second)).dialogueId, 'mira_second_visit');

  // The server stops without the player leaving first
  await stopServer(server);
  server = await startServer(port, dir);
  const { socket: third } = await enter(token);
  assert.equal((await talkToMira(third)).dialogueId, 'mira_second_visit');

  // Someone else gets their own identity, and never sees this player's token
  const seen = [];
  const other = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { token: 'nonsense' } });
  sockets.push(other);
  other.onAny((event, data) => seen.push([event, data]));
  await once(other, 'player:joined');
  const own = seen.find(([event]) => event === 'session:ready')[1].token;
  assert.notEqual(own, token);
  assert.ok(!JSON.stringify(seen).includes(token));
  assert.equal((await talkToMira(other)).dialogueId, 'mira_gate_first');
});

test('a purpose earned just before leaving is shown on return', { timeout: 30_000 }, async (t) => {
  const PlayerSession = require('../server/game/PlayerSession');
  const ProgressStore = require('../server/game/ProgressStore');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const withoutTexts = ({ texts, ...rest }) => { assert.equal(texts.en.statement, 'x'); return rest; };
  const purpose = { role: 'GUIDE', display: 'The Guide', auraColor: '#ffffff', statement: 'x' };
  const store = new ProgressStore(dir);
  const save = (seen) => {
    const s = new PlayerSession('a', 'a');
    Object.assign(s, { role: 'GUIDE', roleLocked: true, purposeRevealed: true, purposeStatement: purpose, purposeSeen: seen, auraColor: '#ffffff' });
    const token = ProgressStore.createToken();
    store.save(token, s.toJSON());
    return token;
  };
  const port = await freePort();
  const server = await startServer(port, dir);
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.close()); server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });

  const unseen = await join(port, save(false)); sockets.push(unseen.socket);
  const seen   = await join(port, save(true));  sockets.push(seen.socket);
  assert.equal(unseen.ready.purpose, null);
  assert.deepEqual(withoutTexts(seen.ready.purpose), purpose); // restored quietly, no second ceremony
  assert.deepEqual(withoutTexts(await once(unseen.socket, 'purpose:reveal')), purpose);

  // Only counts as seen once the browser says it is on screen
  const again = async () => { const p = await join(port, unseen.ready.token); sockets.push(p.socket); return p; };
  let back = await again();
  assert.equal(back.ready.purpose, null);
  back.socket.emit('purpose:seen');
  await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(withoutTexts((await again()).ready.purpose), purpose);
});

test("Pip's fall: helping, ignoring, and only once", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const port = await freePort();
  const server = await startServer(port, dir);
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.close()); server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const enter = async (token) => { const p = await join(port, token); sockets.push(p.socket); return p; };
  const talk = (socket) => { const asked = once(socket, 'npc:dialogue'); socket.emit('player:interact', { npcId: 'pip' }); return asked; };

  const helper = await enter(), ignorer = await enter();
  assert.equal(helper.ready.pipFall, null);

  const ignored = once(ignorer.socket, 'pip:resolved');
  const voice   = once(ignorer.socket, 'innerVoice:fire');
  ignorer.socket.emit('pip:fall');

  const helped = once(helper.socket, 'pip:resolved');
  const warmth = once(helper.socket, 'world:effect');
  helper.socket.emit('pip:fall');
  assert.equal((await talk(helper.socket)).dialogueId, 'pip_helped_up');
  assert.equal((await helped).outcome, 'helped');
  assert.equal((await warmth).effectId, 'warmth_filter');

  assert.equal((await ignored).outcome, 'ignored');
  assert.equal((await voice).voiceId, 'iv_02_pip_ignored');
  assert.equal((await talk(ignorer.socket)).dialogueId, 'pip_alone');

  helper.socket.close();
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await enter(helper.ready.token)).ready.pipFall, 'helped');
});

test('notes and gestures between players', { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const port = await freePort();
  const server = await startServer(port, dir);
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.close()); server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const enter = async (token) => { const p = await join(port, token); sockets.push(p.socket); return p.socket; };
  const quiet = (ms = 250) => new Promise(r => setTimeout(r, ms));

  const ann = await enter(), bob = await enter(), far = await enter();
  ann.emit('player:move', { x: 10, y: 0, z: 10 });
  bob.emit('player:move', { x: 12, y: 0, z: 10 });
  far.emit('player:move', { x: -90, y: 0, z: 10 });
  await quiet();

  const seenByFar = [];
  far.on('player:emote_received', (d) => seenByFar.push(d));
  const wave = once(bob, 'player:emote_received');
  ann.emit('player:emote', { emote: 'dance' }); // not a gesture
  ann.emit('player:emote', { emote: 'wave' });
  assert.equal((await wave).emote, 'wave');

  const placed = once(bob, 'note:placed'), own = once(ann, 'note:placed');
  ann.emit('note:create', { text: 'you are not alone', worldPos: { x: 999, y: 0, z: 999 } });
  const note = await placed;
  assert.deepEqual(note.worldPos, { x: 10, y: 0, z: 10 }); // where she stands, not where she claims
  assert.equal(note.mine, false);
  assert.equal((await own).mine, true);

  const refused = once(bob, 'note:result');
  bob.emit('note:create', { text: 'visit www.example.com' });
  assert.equal((await refused).error, 'contact');

  const hidden = once(bob, 'note:removed');
  let annLost = false;
  ann.on('note:removed', () => { annLost = true; });
  bob.emit('note:report', { noteId: note.noteId });
  assert.equal((await hidden).noteId, note.noteId);
  await quiet();
  assert.equal(annLost, false);
  assert.deepEqual(seenByFar, []);

  const late = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(late);
  assert.equal((await once(late, 'note:list'))[0].text, 'you are not alone');

  const res = await fetch(`http://127.0.0.1:${port}/main.js`);
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
});

test('pages from other websites cannot connect', { timeout: 20_000 }, async (t) => {
  const { WebSocket } = require('../node_modules/ws');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const port = await freePort();
  const server = await startServer(port, dir);
  t.after(() => { server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const connects = (origin) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`, { origin });
    ws.on('open', () => { ws.close(); resolve(true); });
    ws.on('error', () => resolve(false));
  });
  assert.equal(await connects(`http://127.0.0.1:${port}`), true);
  assert.equal(await connects(undefined), true);
  for (const origin of ['https://evil.example', `http://127.0.0.1:${port}.evil.example`, 'null']) assert.equal(await connects(origin), false, origin);
});

test('Nila: passed by, greeted, and invited in', { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const port = await freePort();
  const server = await startServer(port, dir);
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.close()); server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const enter = async (token) => { const p = await join(port, token); sockets.push(p.socket); p.voices = []; p.socket.on('innerVoice:fire', (d) => p.voices.push(d.voiceId)); return p; };
  const talk = async (socket, choiceId) => {
    const asked = once(socket, 'npc:dialogue');
    socket.emit('player:interact', { npcId: 'nila' });
    const { dialogueId } = await asked;
    const replied = once(socket, 'npc:dialogue');
    socket.emit('dialogue:choice', { npcId: 'nila', dialogueId, choiceId });
    await replied;
    return dialogueId;
  };

  const passer = await enter(), greeter = await enter();
  greeter.socket.emit('player:move', { x: -3, y: 0, z: -8 });
  greeter.socket.emit('player:emote', { emote: 'wave' });
  for (const p of [passer, greeter]) p.socket.emit('player:path', { pathName: 'village' });
  await new Promise(r => setTimeout(r, 5600));
  assert.deepEqual(passer.voices, ['iv_06_village_path_exclusion']);
  assert.deepEqual(greeter.voices, []);

  // Leaving within those five seconds does not make it go away
  const hasty = await enter();
  hasty.socket.emit('player:path', { pathName: 'village' });
  await new Promise(r => setTimeout(r, 300));
  hasty.socket.close();
  await new Promise(r => setTimeout(r, 200));
  const again = await enter(hasty.ready.token);
  const later = once(again.socket, 'innerVoice:fire');

  assert.equal(greeter.ready.nilaInside, false);
  assert.equal(await talk(greeter.socket, 'A'), 'nila_first_meet');
  const joined = new Promise((resolve) => greeter.socket.on('npc:stateChange', (d) => d.newState === 'VULNERABLE' && resolve(d)));
  assert.equal(await talk(greeter.socket, 'A'), 'nila_outside');
  assert.deepEqual(await joined, { npcId: 'nila', newState: 'VULNERABLE' });
  greeter.socket.close();
  await new Promise(r => setTimeout(r, 200));
  const back = await enter(greeter.ready.token);
  assert.equal(back.ready.nilaInside, true);
  assert.equal(await talk(back.socket, 'B'), 'nila_inside');
  assert.equal((await later).voiceId, 'iv_06_village_path_exclusion');
});

test('the player count follows who is really in the world', { timeout: 20_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-'));
  const port = await freePort();
  const server = await startServer(port, dir);
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.close()); server.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const stats = async () => { await new Promise(r => setTimeout(r, 200)); return (await fetch(`http://127.0.0.1:${port}/stats`)).json(); };
  const enter = async (token) => { const p = await join(port, token); sockets.push(p.socket); return p; };

  const ann = await enter(), bob = await enter();
  assert.deepEqual(await stats(), { online: 0, today: 0, total: 0 }); // connected, but not in yet
  ann.socket.emit('player:setName', { name: 'Ann' });
  ann.socket.emit('player:setName', { name: 'Ann' });
  bob.socket.emit('player:setName', { name: 'Bob' });
  assert.deepEqual(await stats(), { online: 2, today: 2, total: 2 });
  const again = await enter(ann.ready.token); // a second tab takes over
  again.socket.emit('player:setName', { name: 'Ann' });
  bob.socket.close();
  assert.deepEqual(await stats(), { online: 1, today: 2, total: 2 });
});
