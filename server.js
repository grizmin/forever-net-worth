// Class net worth: static page + a small proxy to the Warcraft Logs API, so visitors can check their own logs.
// Needs WCL_CLIENT_ID and WCL_CLIENT_SECRET (create an API client in your Warcraft Logs account). No npm packages.
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

const PORT = +process.env.PORT || 80;
const API = process.env.WCL_API || 'https://forever.warcraftlogs.com/api/v2/client';
const clean = v => (v || '').trim().replace(/^["']|["']$/g, '').trim();
const TOKEN_URLS = [...new Set([clean(process.env.WCL_TOKEN_URL), 'https://forever.warcraftlogs.com/oauth/token', 'https://www.warcraftlogs.com/oauth/token'].filter(Boolean))];
const ID = clean(process.env.WCL_CLIENT_ID), SECRET = clean(process.env.WCL_CLIENT_SECRET);
const PUBLIC = path.join(__dirname, 'public');
const CACHE_MAX = (+process.env.CACHE_MB || 100) * 1048576; // bytes of API results kept in memory
const API_TIMEOUT = 20e3; // ms for one Warcraft Logs request
const VERSION = (() => { try { return fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').trim(); } catch { return 'dev'; } })();
// Class jokes (optional): Claude Haiku writes a short joke about a class; without a key the page uses its own list.
// Raw HTTPS on purpose: the server has no npm packages.
const AI_KEY = clean(process.env.ANTHROPIC_API_KEY);
const AI_URL = process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com/v1/messages';
const AI_MODEL = clean(process.env.JOKE_MODEL) || 'claude-haiku-5-5';
const JOKE_DAILY_MAX = +process.env.JOKE_DAILY_MAX || 1000; // new jokes per day, all visitors together
console.log('WCL key: id ' + (ID ? ID.length + ' chars' : 'MISSING') + ', secret ' + (SECRET ? SECRET.length + ' chars' : 'MISSING'));

// ---- Warcraft Logs API ----
let token = null, tokenExp = 0;
async function getToken() {
  if (token && Date.now() < tokenExp - 60000) return token;
  if (!ID || !SECRET) throw new Error('Server has no Warcraft Logs API key (WCL_CLIENT_ID / WCL_CLIENT_SECRET).');
  const fails = [];
  for (const url of TOKEN_URLS) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(ID + ':' + SECRET).toString('base64') },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(API_TIMEOUT),
    });
    if (r.ok) {
      const j = await r.json();
      token = j.access_token; tokenExp = Date.now() + (j.expires_in || 3600) * 1000;
      return token;
    }
    const host = new URL(url).host;
    fails.push(host + ' ' + r.status);
    console.error('Token request to ' + host + ' failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  }
  throw new Error('Warcraft Logs sign-in failed (' + fails.join(', ') + '). Check WCL_CLIENT_ID / WCL_CLIENT_SECRET in .env, then recreate the container.');
}
async function gql(query, variables) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await getToken() },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(API_TIMEOUT),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error('Warcraft Logs API: ' + (j.errors?.[0]?.message || r.status));
  return j.data;
}
async function allEvents(code, fid, start, end, dataType, hostilityType) {
  const q = `query($code:String!,$fid:[Int],$s:Float,$e:Float){reportData{report(code:$code){
    events(fightIDs:$fid,startTime:$s,endTime:$e,dataType:${dataType},hostilityType:${hostilityType},limit:10000){data nextPageTimestamp}}}}`;
  let s = start, out = [];
  for (let i = 0; i < 50; i++) {
    const ev = (await gql(q, { code, fid: [fid], s, e: end })).reportData.report.events;
    out = out.concat(ev.data || []);
    if (!ev.nextPageTimestamp) break;
    s = ev.nextPageTimestamp;
  }
  return out;
}

// ---- endpoints ----
// API results as JSON text, kept for an hour, at most CACHE_MAX bytes in all (oldest dropped first).
// Requests for the same key while one is running share it.
const cache = new Map(), pending = new Map();
let cacheBytes = 0;
const uncache = key => { const c = cache.get(key); if (c) { cacheBytes -= c.v.length; cache.delete(key); } };
const cached = async (key, fn) => {
  const c = cache.get(key);
  if (c && Date.now() - c.t < 3600e3) return c.v;
  uncache(key);
  if (pending.has(key)) return pending.get(key);
  const p = (async () => {
    const v = JSON.stringify(await fn());
    if (v.length <= CACHE_MAX) {
      cache.set(key, { t: Date.now(), v }); cacheBytes += v.length;
      while (cacheBytes > CACHE_MAX) uncache(cache.keys().next().value);
    }
    return v;
  })();
  pending.set(key, p);
  try { return await p; } finally { pending.delete(key); }
};
const CODE = /^[A-Za-z0-9]{16}$/;

async function fights(code) {
  const d = await gql(`query($code:String!){reportData{report(code:$code){title zone{name}
    fights(killType:Kills){id name startTime endTime encounterID size}}}}`, { code });
  const r = d.reportData.report;
  if (!r) throw new Error('Report not found');
  return { title: r.title, zone: r.zone?.name, fights: (r.fights || []).filter(f => f.encounterID > 0) };
}

async function fight(code, fid) {
  const d = await gql(`query($code:String!,$fid:[Int]){reportData{report(code:$code){
    fights(fightIDs:$fid){id name startTime endTime}
    masterData{actors{id name type subType petOwner} abilities{gameID name type}}
    playerDetails(fightIDs:$fid)}}}`, { code, fid: [fid] });
  const r = d.reportData.report, f = r.fights?.[0];
  if (!f) throw new Error('Fight not found');
  const pd = r.playerDetails?.data?.playerDetails || r.playerDetails?.playerDetails || {};
  const players = [];
  for (const [group, role] of [['tanks', 'tank'], ['healers', 'healer'], ['dps', 'dps']])
    for (const p of pd[group] || []) {
      const [cls, spec] = String(p.icon || p.type || '').split('-');
      players.push({ id: p.id, name: p.name, cls: p.type || cls, spec: spec || p.specs?.[0]?.spec || null, role });
    }
  const petOwner = {};
  for (const a of r.masterData.actors) if (a.petOwner) petOwner[a.id] = a.petOwner;
  const abilities = {};
  for (const a of r.masterData.abilities) abilities[a.gameID] = { name: a.name, school: +a.type };
  const [dmg, deb] = await Promise.all([
    allEvents(code, fid, f.startTime, f.endTime, 'DamageDone', 'Friendlies'),
    allEvents(code, fid, f.startTime, f.endTime, 'Debuffs', 'Enemies'),
  ]);
  return {
    fight: { name: f.name, start: f.startTime, end: f.endTime },
    players, petOwner, abilities,
    damage: dmg.filter(e => e.type === 'damage').map(e => ({ t: e.timestamp, src: e.sourceID, tgt: e.targetID, ab: e.abilityGameID,
      amt: (e.amount || 0) + (e.absorbed || 0), unmit: e.unmitigatedAmount, buffs: e.buffs })),
    debuffs: deb.filter(e => /debuff/.test(e.type)).map(e => ({ t: e.timestamp, type: e.type, src: e.sourceID, tgt: e.targetID,
      name: abilities[e.abilityGameID]?.name, stack: e.stack })),
  };
}

// ---- class jokes ----
const ROLES = ['tank', 'healer'];
const SPECS = { Warrior: ['Arms', 'Fury', ...ROLES], Rogue: ['Assassination', 'Combat', 'Subtlety'], Hunter: ['Beast Mastery', 'Marksmanship', 'Survival'],
  Mage: ['Arcane', 'Fire', 'Frost'], Warlock: ['Affliction', 'Demonology', 'Destruction'], Priest: ['Shadow', ...ROLES], Druid: ['Balance', 'Feral', ...ROLES],
  Shaman: ['Elemental', 'Enhancement', ...ROLES], Paladin: ['Retribution', ...ROLES] };
const JOKE_SYSTEM = 'You write one short, good-natured joke about a World of Warcraft class and spec, for players of WoW Forever, ' +
  'a classic-era WoW (level 60, raids like Onyxia and Hyjal). Play on well-known class habits and mechanics: Warlocks and soul shards, ' +
  'Hunters and pets, Warriors and rage, Paladins and blessings, Rogues and stealth, Mages and conjured water, Shamans and totems, ' +
  'Druids and shapeshifting, Priests and healing. Keep it friendly and safe for a public site: no slurs, no real people, no adult content. ' +
  'At most two sentences. Reply with the joke only: no preamble, quotes, hashtags or emoji.';
// The owner's jokes live in public/index.html (const JOKES={...}; as JSON); the AI sees some as examples of the humor wanted.
const OWN_JOKES = (() => { try { return JSON.parse(fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').match(/const JOKES=(\{[\s\S]*?\});/)[1]); } catch (e) { console.error('JOKES not read: ' + e.message); return {}; } })();
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const examples = cls => {
  const own = shuffle(OWN_JOKES[cls] || []).slice(0, 6);
  const other = shuffle(Object.entries(OWN_JOKES).filter(([c]) => c !== cls).flatMap(([c, l]) => l.map(t => c + ': ' + t))).slice(0, 6);
  return [...own.map(t => cls + ': ' + t), ...other];
};
const jokes = new Map(); // "Class|Spec" -> recent AI jokes
let jokeDay = '', jokeCount = 0;
async function newJoke(cls, spec) {
  const res = await fetch(AI_URL, {
    method: 'POST', signal: AbortSignal.timeout(API_TIMEOUT),
    headers: { 'content-type': 'application/json', 'x-api-key': AI_KEY, 'anthropic-version': '2026-10-21' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 300, thinking: { type: 'disabled' }, output_config: { effort: 'low' },
      system: JOKE_SYSTEM, messages: [{ role: 'user', content: (() => { const ex = examples(cls);
        return (ex.length ? 'Jokes the site owner likes; match their style and humor, but write a new one (do not repeat or rephrase these):\n' +
          ex.map(t => '- ' + t).join('\n') + '\n\n' : '') + `Class: ${cls}. Spec or role: ${spec}.`; })() }] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('joke API ' + res.status + ': ' + (j.error?.message || ''));
  if (j.stop_reason !== 'end_turn') throw new Error('joke API stopped: ' + j.stop_reason);
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join(' ').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 400) throw new Error('joke API: no usable text');
  return text;
}
// Recent jokes are reused: a fresh one only when the list is short or by chance, so popular classes cost little.
async function joke(cls, spec, ip) {
  const k = cls + '|' + spec, list = jokes.get(k) || [];
  const day = new Date().toISOString().slice(0, 10);
  if (day !== jokeDay) { jokeDay = day; jokeCount = 0; }
  const reuse = list.length && (list.length >= 8 && Math.random() < 0.6 || jokeCount >= JOKE_DAILY_MAX || jokeLimited(ip));
  if (reuse) return { joke: list[Math.floor(Math.random() * list.length)], fresh: false };
  if (!AI_KEY || jokeCount >= JOKE_DAILY_MAX) return null;
  if (!list.length && jokeLimited(ip)) return null;
  jokeCount++;
  const text = await newJoke(cls, spec);
  list.push(text); if (list.length > 12) list.shift(); jokes.set(k, list);
  return { joke: text, fresh: true };
}
// Thumbs down drops an AI joke from reuse; both votes go to the server log, so good ones can be added to JOKES by hand.
function vote(cls, spec, text, up) {
  console.log('JOKE ' + (up ? 'UP' : 'DOWN') + ' [' + cls + ' ' + spec + '] ' + JSON.stringify(text));
  if (!up) { const k = cls + '|' + spec, list = jokes.get(k); if (list) jokes.set(k, list.filter(t => t !== text)); }
}
const jokeHits = new Map();
const jokeLimited = ip => { // at most 6 new jokes per visitor per minute
  const now = Date.now(), h = (jokeHits.get(ip) || []).filter(t => now - t < 60e3);
  if (h.length >= 6) return true;
  h.push(now); jokeHits.set(ip, h); return false;
};

// small per-visitor limit, so one person can't use up the API quota
const hits = new Map();
const limited = ip => {
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60e3);
  h.push(now); hits.set(ip, h);
  return h.length > 20;
};
setInterval(() => { // forget visitors with no request in the last minute
  const now = Date.now();
  for (const m of [hits, jokeHits]) for (const [ip, h] of m) if (!h.some(t => now - t < 60e3)) m.delete(ip);
}, 60e3).unref();

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  // Report-only for now: the browser console lists what it would block, nothing is blocked.
  'Content-Security-Policy-Report-Only': "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; " +
    "img-src 'self' data: https://*.google-analytics.com https://www.googletagmanager.com; " +
    "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com; " +
    "frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  // text is gzipped when the browser accepts it; images may be cached for a day, everything else is revalidated
  const send = (code, body, type = 'application/json') => {
    const h = { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': type.startsWith('image/') ? 'public, max-age=86400' : 'no-cache', Vary: 'Accept-Encoding' };
    if (/^(text\/|application\/(json|xml|javascript))/.test(type) && body.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { body = zlib.gzipSync(body); h['Content-Encoding'] = 'gzip'; }
    res.writeHead(code, h); res.end(body);
  };
  let u;
  try { u = new URL(req.url, 'http://x'); } catch { return send(400, 'Bad request', 'text/plain'); }
  try {
    if (u.pathname.startsWith('/api/')) {
      if (limited(req.socket.remoteAddress)) return send(429, JSON.stringify({ error: 'Too many requests, wait a minute.' }));
      if (u.pathname === '/api/joke' || u.pathname === '/api/joke-vote') {
        const cls = u.searchParams.get('class') || '', spec = u.searchParams.get('spec') || '';
        if (!Object.hasOwn(SPECS, cls) || !SPECS[cls].includes(spec)) return send(400, JSON.stringify({ error: 'Unknown class or spec.' }));
        if (u.pathname === '/api/joke-vote') {
          const text = (u.searchParams.get('joke') || '').slice(0, 400), up = u.searchParams.get('v') === 'up';
          if (!text || jokeLimited(req.socket.remoteAddress)) return send(204, '');
          vote(cls, spec, text, up); return send(204, '');
        }
        try {
          const j = await joke(cls, spec, req.socket.remoteAddress);
          return j ? send(200, JSON.stringify(j)) : send(503, JSON.stringify({ error: 'No jokes from the AI right now.' }));
        } catch (e) { console.error(e.message); return send(503, JSON.stringify({ error: 'No jokes from the AI right now.' })); }
      }
      const code = u.searchParams.get('report') || '';
      if (!CODE.test(code)) return send(400, JSON.stringify({ error: 'That is not a Warcraft Logs report code.' }));
      if (u.pathname === '/api/fights') return send(200, await cached('f:' + code, () => fights(code)));
      if (u.pathname === '/api/fight') {
        const fid = parseInt(u.searchParams.get('fight'), 10);
        if (!(fid > 0)) return send(400, JSON.stringify({ error: 'Pick a fight.' }));
        return send(200, await cached('d:' + code + ':' + fid, () => fight(code, fid)));
      }
      return send(404, JSON.stringify({ error: 'Unknown endpoint' }));
    }
    let file = path.normalize(path.join(PUBLIC, u.pathname === '/' ? 'index.html' : u.pathname));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, 'Not found', 'text/plain');
    const ext = path.extname(file);
    send(200, ext === '.html' ? fs.readFileSync(file, 'utf8').replaceAll('APP_VERSION', VERSION) : fs.readFileSync(file), TYPES[ext] || 'application/octet-stream');
  } catch (e) {
    const timeout = e.name === 'TimeoutError' || e.name === 'AbortError';
    send(timeout ? 504 : 502, JSON.stringify({ error: timeout ? 'Warcraft Logs did not answer in time. Try again in a minute.' : e.message }));
  }
}).listen(PORT, () => console.log('Class net worth on :' + PORT + (ID ? '' : ' (no Warcraft Logs API key set: log checks are off)') + (AI_KEY ? '' : ' (no ANTHROPIC_API_KEY: the page uses its own jokes)')));
