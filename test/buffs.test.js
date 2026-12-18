const test = require('node:test'), assert = require('node:assert/strict');
const { execFileSync } = require('child_process'), path = require('path');
test('calculator and log checker use the same buff values', () => {
  assert.doesNotThrow(() => execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'check-buffs.js')], { stdio: 'pipe' }));
});
