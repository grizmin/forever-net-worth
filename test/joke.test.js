// /api/joke: server.js against a local stand-in for the Claude API (no network, no real key).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

let mock, seen = [], reply = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Test joke about a class.' }] });
const servers = [];

const listen = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
async function startApp(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { PATH: process.env.PATH, PORT: String(port), ...env }, stdio: 'pipe' });
  servers.push(p);
  await new Promise((res, rej) => { p.stdout.on('data', d => /on :/.test(d) && res()); p.on('exit', c => rej(new Error('server exited ' + c))); });
  return `http://127.0.0.1:${port}`;
}
const get = async (base, q) => { const r = await fetch(base + '/api/joke?' + q); return { status: r.status, body: await r.json() }; };

let withKey, noKey;
before(async () => {
  mock = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c);
    req.on('end', () => { seen.push({ headers: req.headers, body: JSON.parse(b) }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(reply())); });
  });
  const mp = await listen(mock);
  withKey = await startApp({ ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_API_URL: `http://127.0.0.1:${mp}/v1/messages` });
  noKey = await startApp({ ANTHROPIC_API_URL: `http://127.0.0.1:${mp}/v1/messages` });
});
after(() => { servers.forEach(p => p.kill()); mock.close(); });

test('joke: asks Claude Haiku and returns its text', async () => {
  const r = await get(withKey, 'class=Warlock&spec=Affliction');
  assert.equal(r.status, 200);
  assert.equal(r.body.joke, 'Test joke about a class.');
  const s = seen.at(-1);
  assert.equal(s.headers['x-api-key'], 'test-key');
  assert.equal(s.headers['anthropic-version'], '2026-10-21');
  assert.equal(s.body.model, 'claude-haiku-5-5');
  assert.ok(!('temperature' in s.body), 'no temperature on 2026-10-21');
  assert.match(s.body.messages[0].content, /Warlock.*Affliction/);
});

test('joke: tanks and healers are valid, unknown class or spec is refused', async () => {
  assert.equal((await get(withKey, 'class=Paladin&spec=tank')).status, 200);
  assert.equal((await get(withKey, 'class=Gnome&spec=Arms')).status, 400);
  assert.equal((await get(withKey, 'class=Warrior&spec=Frost')).status, 400);
  assert.equal((await get(withKey, 'class=constructor&spec=x')).status, 400);
});

test('joke: no key or a refusal gives 503, so the page uses its own list', async () => {
  assert.equal((await get(noKey, 'class=Mage&spec=Fire')).status, 503);
  reply = () => ({ stop_reason: 'refusal', content: [] });
  assert.equal((await get(withKey, 'class=Hunter&spec=Survival')).status, 503);
  reply = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Test joke about a class.' }] });
});

test('joke: the owner\'s jokes from index.html go to Claude as style examples', async () => {
  const page = require('fs').readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const own = JSON.parse(page.match(/const JOKES=(\{[\s\S]*?\});/)[1]);
  await get(withKey, 'class=Rogue&spec=Combat');
  const c = seen.at(-1).body.messages[0].content;
  assert.match(c, /match their style/);
  assert.ok(own.Rogue.some(j => c.includes(j)), 'a Rogue joke from the list is shown');
});

test('joke: thumbs down drops an AI joke from reuse', async () => {
  const vote = (q) => fetch(withKey + '/api/joke-vote?' + q, { method: 'POST' }).then(r => r.status);
  assert.equal(await vote('class=Gnome&spec=x&v=up&joke=a'), 400);
  assert.equal(await vote('class=Rogue&spec=Combat&v=down&joke=' + encodeURIComponent('Test joke about a class.')), 204);
  reply = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Another test joke.' }] });
  for (let i = 0; i < 5; i++) assert.notEqual((await get(withKey, 'class=Rogue&spec=Combat')).body.joke, 'Test joke about a class.');
  reply = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Test joke about a class.' }] });
});
