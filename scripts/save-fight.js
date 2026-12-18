// Saves a real fight as a test fixture (test/fixtures/fights/<report>-<fight>.json.gz).
// Needs a running server with a Warcraft Logs key (local or live). Then run `npm run test:update` once
// to record its snapshot, and commit both files.
//   node scripts/save-fight.js <report code> <fight id> [server, default http://localhost:8085]
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const [code, fight, base = 'http://localhost:8085'] = process.argv.slice(2);
if (!/^[A-Za-z0-9]{16}$/.test(code || '') || !(+fight > 0)) {
  console.error('Usage: node scripts/save-fight.js <report code> <fight id> [server]'); process.exit(1);
}
(async () => {
  const r = await fetch(`${base}/api/fight?report=${code}&fight=${fight}`);
  const body = await r.text();
  if (!r.ok) { console.error(`${r.status}: ${body.slice(0, 300)}`); process.exit(1); }
  const dir = path.join(__dirname, '..', 'test', 'fixtures', 'fights');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${code}-${fight}.json.gz`);
  fs.writeFileSync(file, zlib.gzipSync(body, { level: 9 }));
  console.log(`Saved ${path.relative(process.cwd(), file)} (${(fs.statSync(file).size / 1024).toFixed(0)} KB). Now run: npm run test:update`);
})();
