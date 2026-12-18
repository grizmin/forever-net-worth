// Checks that the buff values in the calculator (public/index.html) and the log checker (public/analysis.js) match.
// index.html stays one self-contained file, so the table is written in both. Run: node scripts/check-buffs.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const pub = path.join(__dirname, '..', 'public');

const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const grab = name => {
  const m = html.match(new RegExp(`const ${name}=(.*?);\\n`));
  if (!m) throw new Error(`index.html: "const ${name}=" not found`);
  return Function(`return (${m[1]})`)();
};
const calc = { BUFFS: grab('BUFFS'), PALADINS: grab('PALADINS') };

require(path.join(pub, 'analysis.js'));
const log = globalThis.NetWorthLog;

let ok = true;
for (const k of ['BUFFS', 'PALADINS']) {
  try { assert.deepStrictEqual(calc[k], log[k]); console.log(`${k}: match`); }
  catch (e) { ok = false; console.error(`${k} differ between index.html and analysis.js:\n${e.message}`); }
}
for (const [i, p] of log.PALADINS.entries())
  for (const [r, b] of Object.entries(p)) if (!log.BUFFS[b]?.[r]) { ok = false; console.error(`PALADINS[${i}].${r}: ${b} gives role ${r} nothing`); }
process.exit(ok ? 0 : 1);
