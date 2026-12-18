// Class net worth: static page + a small proxy to the Warcraft Logs API, so visitors can check their own logs.
// Needs WCL_CLIENT_ID and WCL_CLIENT_SECRET (create an API client in your Warcraft Logs account). No npm packages.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +process.env.PORT || 80;
const API = process.env.WCL_API || 'https://forever.warcraftlogs.com/api/v2/client';
const clean = v => (v || '').trim().replace(/^["']|["']$/g, '').trim();
const TOKEN_URLS = [...new Set([clean(process.env.WCL_TOKEN_URL), 'https://forever.warcraftlogs.com/oauth/token', 'https://www.warcraftlogs.com/oauth/token'].filter(Boolean))];
const ID = clean(process.env.WCL_CLIENT_ID), SECRET = clean(process.env.WCL_CLIENT_SECRET);
const PUBLIC = path.join(__dirname, 'public');
// How many reverse proxies sit in front of this server. The visitor's IP is taken from X-Forwarded-For,
// counting that many entries from the right (each proxy appends one), so a visitor can't fake it.
// 0 = no proxy: use the connection's address.
const TRUST_PROXY = Math.max(0, parseInt(process.env.TRUST_PROXY ?? '0', 10) || 0);
const CACHE_MAX = (+process.env.CACHE_MB || 100) * 1048576; // bytes of API results kept in memory
const API_TIMEOUT = 20e3; // ms for one Warcraft Logs request
const VERSION = (() => { try { return fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').trim(); } catch { return 'dev'; } })();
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

// small per-visitor limit, so one person can't use up the API quota
const hits = new Map();
const limited = ip => {
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60e3);
  h.push(now); hits.set(ip, h);
  return h.length > 20;
};
setInterval(() => { // forget visitors with no request in the last minute
  const now = Date.now();
  for (const [ip, h] of hits) if (!h.some(t => now - t < 60e3)) hits.delete(ip);
}, 60e3).unref();
const clientIp = req => {
  const xff = TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return (xff && xff[Math.max(0, xff.length - TRUST_PROXY)]) || req.socket.remoteAddress;
};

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
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(body); };
  let u;
  try { u = new URL(req.url, 'http://x'); } catch { return send(400, 'Bad request', 'text/plain'); }
  try {
    if (u.pathname.startsWith('/api/')) {
      if (limited(clientIp(req))) return send(429, JSON.stringify({ error: 'Too many requests, wait a minute.' }));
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
}).listen(PORT, () => console.log('Class net worth on :' + PORT + (ID ? '' : ' (no Warcraft Logs API key set: log checks are off)')));
