// Shared loaders for the tests. No browser needed: the calculator runs in jsdom, the log checker in plain Node.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');

// Loads public/index.html and runs its script. Returns { window, document, calc, errors }.
// calc = window.NetWorthCalc, the test handle at the end of the page's script.
// opts.page: file in public/ (default index.html); opts.gaId: fill in GA_TAG_ID as the Docker build does;
// opts.storage: local storage entries to start with
function loadCalc(opts = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('error', e => errors.push(String(e && e.message || e)));
  vc.on('jsdomError', e => errors.push(String(e && e.message || e)));
  let html = fs.readFileSync(path.join(PUB, opts.page || 'index.html'), 'utf8');
  if (opts.gaId) html = html.replaceAll('GA_TAG_ID', opts.gaId);
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', virtualConsole: vc, pretendToBeVisual: true,
    beforeParse: w => { w.NW_SYNC = true; for (const [k, v] of Object.entries(opts.storage || {})) w.localStorage.setItem(k, v); } });
  const { window } = dom;
  return { window, document: window.document, calc: window.NetWorthCalc, errors, click: el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) };
}

// Loads public/analysis.js in its own context. Returns window.NetWorthLog.
function loadLog() {
  const ctx = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(PUB, 'analysis.js'), 'utf8'), ctx, { filename: 'analysis.js' });
  const L = ctx.NetWorthLog;
  // results are rebuilt in this context, so assert.deepStrictEqual works on them (objects from another VM context have other prototypes)
  return { ...L, analyze: d => JSON.parse(JSON.stringify(L.analyze(d))) };
}

// Small seeded random generator, so failures can be reproduced.
function rng(seed = 1) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

// Snapshot files in test/fixtures. With UPDATE_SNAPSHOTS=1 (npm run test:update) they are rewritten.
function snapshot(name, actual) {
  const file = path.join(__dirname, 'fixtures', name + '.json');
  if (process.env.UPDATE_SNAPSHOTS || !fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(actual, null, 2) + '\n');
    return actual;
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Reads a snapshot without ever writing it.
const readSnapshot = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name + '.json'), 'utf8'));

module.exports = { ROOT, PUB, loadCalc, loadLog, rng, close, snapshot, readSnapshot };
