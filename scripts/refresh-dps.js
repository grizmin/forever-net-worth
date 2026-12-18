// Check of the calculator's spec DPS against a fresh sample of public WoW Forever Warcraft Logs reports (v2 API).
// It never changes the site: the numbers in public/index.html (PDZ, PDZB) stay as read by hand from the Warcraft Logs
// zone statistics page. This only reports how far a sample is from them.
//
// DPS is Warcraft Logs' own ranking amount for each player in each boss kill (report.rankings), the same parses the
// statistics page is built from: "dps" = all damage done during the fight ÷ fight duration, "bossdps" = damage to boss
// units only ÷ fight duration. Only kills, only players in the DPS role.
//
//   1. collect: list public reports of each raid, pick some at random, and save every DPS player's DPS per kill
//      in .dps-samples/YYYY-MM-DD.json (a local cache, not committed).
//   2. compare: pool the last WINDOW days, take each spec's 50th/75th/95th percentile, and print a table against
//      PDZ / PDZB with the sample size, flagging specs more than --flag percent off.
//
// Env: WCL_CLIENT_ID, WCL_CLIENT_SECRET (optional WCL_API, WCL_TOKEN_URL), NODE_USE_ENV_PROXY=1 behind a proxy.
// Usage: node scripts/refresh-dps.js [collect] [compare] [--budget 900] [--hours 1] [--days 14] [--window 14] [--flag 10] [--min 30]
//   --budget  API points to spend per hour (Warcraft Logs allows 1,000 per hour per client; one report costs about 32)
//   --hours   keep collecting for this many hourly budgets (waits for the limit to reset in between)
//   --days    how far back to look for reports
//   --min     specs with fewer parses than this are listed but not flagged
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.DPS_DATA_DIR || path.join(ROOT, '.dps-samples');
const INDEX = path.join(ROOT, 'public', 'index.html');
const API = process.env.WCL_API || 'https://forever.warcraftlogs.com/api/v2/client';
const TOKEN_URL = process.env.WCL_TOKEN_URL || 'https://forever.warcraftlogs.com/oauth/token';
const ZONES = { 3003: 10, 3002: 20, 3001: 40 }; // zone id -> raid size
const SPEC = { // Warcraft Logs class/spec -> calculator spec id
  'Rogue/Subtlety': 'rog', 'Rogue/Assassination': 'ass', 'Rogue/Combat': 'com',
  'Shaman/Enhancement': 'sha', 'Shaman/Elemental': 'ele',
  'Warlock/Affliction': 'wl', 'Warlock/Demonology': 'demo', 'Warlock/Destruction': 'dest',
  'Druid/Feral': 'fer', 'Druid/Balance': 'bal',
  'Warrior/Arms': 'war', 'Warrior/Fury': 'fury', 'Paladin/Retribution': 'pal',
  'Hunter/Marksmanship': 'hun', 'Hunter/Survival': 'surv', 'Hunter/BeastMastery': 'bm', 'Hunter/Beast Mastery': 'bm',
  'Mage/Arcane': 'mag', 'Mage/Fire': 'fire', 'Mage/Frost': 'frost', 'Priest/Shadow': 'pri',
};
const PCTS = [50, 75, 95];

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? +args[i + 1] : d; };
const BUDGET = opt('budget', 900), HOURS = opt('hours', 1), DAYS = opt('days', 14), WINDOW = opt('window', 14), MIN = opt('min', 30), FLAG = opt('flag', 10);
const DEADLINE = Date.now() + HOURS * 3600e3; // stop waiting for the rate limit after this
const day = t => new Date(t).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// ---- API ----
let token;
async function getToken() {
  const id = process.env.WCL_CLIENT_ID, secret = process.env.WCL_CLIENT_SECRET;
  if (!id || !secret) throw new Error('Set WCL_CLIENT_ID and WCL_CLIENT_SECRET.');
  const r = await fetch(TOKEN_URL, { method: 'POST', body: 'grant_type=client_credentials',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64') } });
  if (!r.ok) throw new Error('Warcraft Logs sign-in failed: ' + r.status);
  token = (await r.json()).access_token;
}
async function gql(query, variables) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(API, { method: 'POST', signal: AbortSignal.timeout(90e3),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ query, variables }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && !j.errors) return j.data;
    const msg = j.errors?.[0]?.message || '';
    if (/points remaining/i.test(msg) && Date.now() + 60e3 < DEADLINE) { // hourly limit: wait for the reset, if there's time
      const wait = Math.min(DEADLINE - Date.now(), 61 * 60e3);
      log(`rate limit reached, waiting up to ${Math.ceil(wait / 60e3)} min`); await sleep(Math.min(wait, 5 * 60e3)); attempt = -1; continue;
    }
    if (attempt < 3 && (r.status === 429 || r.status >= 500)) { await sleep(30e3 * (attempt + 1)); continue; }
    throw new Error('Warcraft Logs API: ' + (j.errors?.[0]?.message || r.status));
  }
}
const rate = async () => (await gql('{rateLimitData{limitPerHour pointsSpentThisHour pointsResetIn}}')).rateLimitData;

// ---- samples ----
const fileOf = d => path.join(DATA, d + '.json');
const readDay = d => fs.existsSync(fileOf(d)) ? JSON.parse(fs.readFileSync(fileOf(d), 'utf8')) : { reports: {}, zones: {} };
function seenReports() { const s = new Set(); for (const f of fs.existsSync(DATA) ? fs.readdirSync(DATA) : []) if (f.endsWith('.json')) Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')).reports).forEach(c => s.add(c)); return s; }

// the newest reports of each day in [from, to): up to LIST_PAGES pages of 100 per day
const LIST_PAGES = opt('list-pages', 2);
async function listReports(zone, from, to) {
  const out = [];
  for (let end = to; end > from; end -= 864e5) out.push(...await listWindow(zone, Math.max(from, end - 864e5), end));
  return out;
}
async function listWindow(zone, from, to) {
  const out = [];
  for (let page = 1; page <= LIST_PAGES; page++) {
    const d = await gql('query($z:Int,$s:Float,$e:Float,$p:Int){reportData{reports(zoneID:$z,startTime:$s,endTime:$e,limit:100,page:$p){data{code startTime}}}}', { z: +zone, s: from, e: to, p: page });
    const data = d.reportData.reports.data; out.push(...data);
    if (data.length < 100) break;
  }
  return out;
}

// every DPS player's DPS in every boss kill of the report, both metrics
async function readReport(code) {
  const d = await gql('query($c:String){reportData{report(code:$c){zone{id} boss:rankings(playerMetric:bossdps) all:rankings(playerMetric:dps)}}}', { c: code });
  // one report can hold kills from several raids: each kill is filed under its own raid (f.zone), not the report's
  const rep = d.reportData.report, out = {}; // out[zone][metric][spec] = [dps, ...]
  for (const metric of ['boss', 'all'])
    for (const f of rep?.[metric]?.data || []) {
      if (!f.kill || !ZONES[f.zone] || f.size !== ZONES[f.zone]) continue;
      for (const c of f.roles?.dps?.characters || []) {
        const id = SPEC[c.class + '/' + c.spec];
        if (id && c.amount > 0) (((out[f.zone] ??= {})[metric] ??= {})[id] ??= []).push(Math.round(c.amount * 10) / 10);
      }
    }
  return { zone: rep?.zone?.id, out };
}

async function collect() {
  await getToken();
  fs.mkdirSync(DATA, { recursive: true });
  const seen = seenReports(), now = Date.now(), queues = {};
  for (const z in ZONES) {
    const list = (await listReports(z, now - DAYS * 864e5, now)).filter(r => !seen.has(r.code));
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    queues[z] = list; log(`zone ${z}: ${list.length} new reports listed`);
  }
  let read = 0, cost = 40; // points one report costs (measured as we go)
  for (let hour = 0; hour < HOURS; hour++) {
    let out = false;
    while (!out) {
      const zones = Object.keys(queues).filter(z => queues[z].length);
      if (!zones.length) { hour = HOURS; break; }
      for (const z of zones) { // one report per raid per round, so the raids get the same budget
        const r = await rate(), left = Math.min(BUDGET, r.limitPerHour) - r.pointsSpentThisHour;
        if (left < cost * 1.5) {
          out = true;
          if (hour + 1 < HOURS) { log(`budget used, waiting ${Math.ceil(r.pointsResetIn / 60)} min`); await sleep((r.pointsResetIn + 5) * 1000); }
          break;
        }
        const rep = queues[z].pop();
        try {
          const { out } = await readReport(rep.code);
          const d = day(rep.startTime), s = readDay(d);
          s.reports[rep.code] = +z;
          for (const fz in out) for (const m in out[fz]) for (const id in out[fz][m]) ((s.zones[fz] ??= {})[m] ??= {})[id] = [...(s.zones[fz]?.[m]?.[id] || []), ...out[fz][m][id]];
          fs.writeFileSync(fileOf(d), JSON.stringify(s));
          read++;
          const after = (await rate()).pointsSpentThisHour; if (after > r.pointsSpentThisHour) cost = Math.max(cost * .7, after - r.pointsSpentThisHour);
        } catch (e) {
          if (/points/i.test(e.message)) { queues[z].push(rep); out = true; log('rate limit reached'); if (hour + 1 < HOURS) { const r2 = await rate(); await sleep((r2.pointsResetIn + 5) * 1000); } break; }
          log(`report ${rep.code}: ${e.message}`);
        }
      }
    }
  }
  // keep only the window
  const oldest = day(now - WINDOW * 864e5);
  for (const f of fs.readdirSync(DATA)) if (f.endsWith('.json') && f.slice(0, 10) < oldest) fs.unlinkSync(path.join(DATA, f));
  log(`read ${read} reports`);
}

// ---- statistics ----
const pctOf = (sorted, p) => { const x = (sorted.length - 1) * p / 100, i = Math.floor(x); return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (x - i); };
function stats() {
  const oldest = day(Date.now() - WINDOW * 864e5), pool = {};
  let reports = 0, from = null, to = null;
  for (const f of fs.existsSync(DATA) ? fs.readdirSync(DATA).sort() : []) {
    if (!f.endsWith('.json') || f.slice(0, 10) < oldest) continue;
    const s = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
    reports += Object.keys(s.reports).length; from ??= f.slice(0, 10); to = f.slice(0, 10);
    for (const z in s.zones) for (const m in s.zones[z]) for (const id in s.zones[z][m]) ((pool[z] ??= {})[m] ??= {})[id] = [...(pool[z][m][id] || []), ...s.zones[z][m][id]];
  }
  const res = { reports, from, to, zones: {} };
  for (const z in ZONES) for (const m of ['all', 'boss']) {
    const specs = pool[z]?.[m] || {}, r = ((res.zones[z] ??= {})[m] = { n: {}, p: { 50: {}, 75: {}, 95: {} }, ref: null });
    let wSum = 0, nSum = 0;
    for (const id of Object.values(SPEC)) {
      const a = (specs[id] || []).slice().sort((x, y) => x - y); r.n[id] = a.length;
      if (a.length < MIN) continue;
      for (const q of PCTS) r.p[q][id] = Math.round(pctOf(a, q) * 100) / 100;
      wSum += a.length * r.p[50][id]; nSum += a.length;
    }
    r.ref = nSum ? Math.round(wSum / nSum * 10) / 10 : null;
  }
  return res;
}

// ---- compare with the page ----
const grabObj = (html, name) => { const m = html.match(new RegExp(`const ${name}=(\\{.*?\\});`)); if (!m) throw new Error(name + ' not found in index.html'); return Function(`return (${m[1]})`)(); };
function compare() {
  const st = stats(), html = fs.readFileSync(INDEX, 'utf8');
  const cur = { all: grabObj(html, 'PDZ'), boss: grabObj(html, 'PDZB') }, RAID = grabObj(html, 'RAID'), REFB = grabObj(html, 'REFB');
  const names = { 10: 'Barrow Deeps', 20: 'Hyjal Summit', 40: "Onyxia's Lair" };
  const pc = (a, b) => (a / b - 1) * 100, f1 = x => (x >= 0 ? '+' : '') + x.toFixed(1) + '%';
  const out = [`Sample: ${st.reports} public reports, ${st.from} to ${st.to} (last ${WINDOW} days). Flag: any percentile more than ${FLAG}% off, with at least ${MIN} parses.`, ''];
  const flagged = [];
  for (const [z, size] of Object.entries(ZONES)) for (const m of ['boss', 'all']) {
    const r = st.zones[z][m], T = cur[m][size];
    out.push(`### ${names[size]} (${size}-man), ${m === 'boss' ? 'bosses only' : 'all damage'}`, '',
      '| Spec | Parses | 50th page → sample | 75th page → sample | 95th page → sample | Flag |', '|---|---|---|---|---|---|');
    const ids = Object.keys(T[75]).sort((a, b) => T[75][b] - T[75][a]);
    for (const id of ids) {
      const n = r.n[id] || 0;
      if (r.p[50][id] == null) { out.push(`| ${id} | ${n} | ${T[50][id]} → – | ${T[75][id]} → – | ${T[95][id]} → – | too few |`); continue; }
      const d = PCTS.map(q => pc(r.p[q][id], T[q][id])), bad = n >= MIN && d.some(x => Math.abs(x) > FLAG);
      if (bad) flagged.push(`${size}-man ${m} ${id}`);
      out.push(`| ${id} | ${n} | ${PCTS.map((q, i) => `${T[q][id]} → ${r.p[q][id].toFixed(1)} (${f1(d[i])})`).join(' | ')} | ${bad ? '**> ' + FLAG + '%**' : n < MIN ? 'few' : ''} |`);
    }
    const ref = m === 'all' ? RAID[size].ref : REFB[size];
    out.push('', `Score 100 (parse-weighted median): page ${ref} → sample ${r.ref ?? '–'}${r.ref ? ` (${f1(pc(r.ref, ref))})` : ''}`, '');
  }
  out.push(flagged.length ? `Flagged (${flagged.length}): ${flagged.join(', ')}` : 'Nothing flagged.');
  console.log(out.join('\n'));
}

(async () => {
  const steps = args.filter(a => !a.startsWith('--') && isNaN(+a));
  if (steps.includes('collect')) await collect();
  if (steps.includes('compare')) compare();
  if (!steps.length) console.log('Usage: node scripts/refresh-dps.js [collect] [compare] [--budget 900] [--hours 1] [--days 14] [--window 14] [--flag 10] [--min 30]');
})().catch(e => { console.error(e.message); process.exit(1); });
