// Log checker (public/analysis.js): rules that must hold for any fight, on synthetic fights and on saved real ones.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { loadLog, rng, close, snapshot } = require('./helpers');
const { makeFight, sum, AB } = require('./fight');

const L = loadLog();
const find = (res, cls, i = 0) => res.rows.filter(x => x.cls === cls)[i];
const ALL = [['Warrior', 'Protection', 'tank'], ['Druid', 'Guardian', 'tank'], ['Paladin', 'Protection', 'tank'],
  ['Warrior', 'Fury', 'dps'], ['Rogue', 'Combat', 'dps'], ['Rogue', 'Subtlety', 'dps'], ['Hunter', 'Marksmanship', 'dps'], ['Hunter', 'Survival', 'dps'],
  ['Mage', 'Fire', 'dps'], ['Warlock', 'Destruction', 'dps'], ['Warlock', 'Affliction', 'dps'], ['Priest', 'Shadow', 'dps'],
  ['Druid', 'Feral', 'dps'], ['Druid', 'Balance', 'dps'], ['Shaman', 'Enhancement', 'dps'], ['Shaman', 'Elemental', 'dps'], ['Paladin', 'Retribution', 'dps'],
  ['Shaman', 'Restoration', 'healer'], ['Priest', 'Holy', 'healer'], ['Paladin', 'Holy', 'healer'], ['Druid', 'Restoration', 'healer']];

test('raid total is preserved: Σ meter = Σ net, on random fights', () => {
  const r = rng(5);
  for (let k = 0; k < 60; k++) {
    const players = ALL.filter(() => r() < .6);
    if (!players.length) continue;
    const res = L.analyze(makeFight(players, { seed: k + 1, seconds: 30, windfury: r() < .5, sunder: r() < .7, cor: r() < .5, ff: r() < .5, coe: r() < .5,
      auras: { 24932: [1, 2, 3, 4, 5, 6].filter(() => r() < .5), 24907: [4, 5, 6, 7].filter(() => r() < .3) } }));
    assert.ok(close(sum(res.rows, 'meter'), sum(res.rows, 'net'), 1e-9), `fight ${k}`);
    assert.ok(close(sum(res.rows, 'recv'), sum(res.rows, 'give'), 1e-9), `fight ${k}: received = given`);
    for (const x of res.rows) assert.ok(x.recv <= x.meter + 1e-9 && x.recv >= 0 && x.give >= 0, `${x.name}: 0 ≤ received ≤ own damage`);
  }
});

test('buff part of a hit = amount × (1 − 1/∏(1+g)), split by ln(1+g)', () => {
  // a Rogue with only Battle Shout and Blessing of Might (both assumed up all fight, no debuffs, no auras)
  const res = L.analyze(makeFight([['Warrior', 'Protection', 'tank'], ['Paladin', 'Protection', 'tank'], ['Rogue', 'Combat', 'dps']]));
  const rog = find(res, 'Rogue'), bs = L.BUFFS['Battle Shout'].M, bom = L.BUFFS['Blessing of Might'].M;
  assert.ok(close(rog.recv, rog.meter * (1 - 1 / ((1 + bs) * (1 + bom))), 1e-12), 'buff part');
  assert.ok(close(rog.recvFrom['Battle Shout'] / rog.recvFrom['Blessing of Might'], Math.log1p(bs) / Math.log1p(bom), 1e-12), 'split by ln(1+g)');
});

test('nobody is credited for their own buff', () => {
  // a lone Marksmanship Hunter: no other Hunter gets Trueshot Aura
  const res = L.analyze(makeFight([['Hunter', 'Marksmanship', 'dps'], ['Rogue', 'Combat', 'dps']]));
  const hun = find(res, 'Hunter');
  assert.equal(hun.givenBy['Trueshot Aura'], undefined);
  assert.equal(hun.recvFrom['Trueshot Aura'], undefined);
});

test('Paladins: 1st gives Might to melee and Kings to Hunters and casters, 2nd adds Kings on melee, 3rd nothing', () => {
  const party = [['Rogue', 'Combat', 'dps'], ['Hunter', 'Marksmanship', 'dps'], ['Mage', 'Fire', 'dps'], ['Warrior', 'Protection', 'tank']];
  const who = (res, cls, b) => res.rows.find(x => x.cls === cls).recvBy[b] || [];
  let res = L.analyze(makeFight([['Paladin', 'Protection', 'tank'], ...party]));
  const p1 = 'Paladin1';
  assert.deepEqual(who(res, 'Rogue', 'Blessing of Might'), [p1]);
  assert.deepEqual(who(res, 'Rogue', 'Blessing of Kings'), []);
  assert.deepEqual(who(res, 'Hunter', 'Blessing of Kings'), [p1]);
  assert.deepEqual(who(res, 'Mage', 'Blessing of Kings'), [p1]);
  assert.deepEqual(who(res, 'Hunter', 'Blessing of Might'), []);
  res = L.analyze(makeFight([['Paladin', 'Protection', 'tank'], ['Paladin', 'Holy', 'healer'], ...party]));
  assert.deepEqual(who(res, 'Rogue', 'Blessing of Kings'), ['Paladin2']);
  assert.deepEqual(who(res, 'Hunter', 'Blessing of Kings'), [p1]);
  res = L.analyze(makeFight([['Paladin', 'Protection', 'tank'], ['Paladin', 'Holy', 'healer'], ['Paladin', 'Holy', 'healer'], ...party]));
  assert.equal(res.rows.find(x => x.name === 'Paladin3')?.give || 0, 0, 'a 3rd Paladin adds nothing');
  assert.ok(res.assumed.includes('Blessing of Might') && res.assumed.includes('Blessing of Kings'));
});

test('Leader of the Pack: Druid with the aura on own hits first, else tank Druid before Feral', () => {
  const ps = [['Druid', 'Guardian', 'tank'], ['Druid', 'Feral', 'dps'], ['Rogue', 'Combat', 'dps']];
  let res = L.analyze(makeFight(ps, { auras: { 24932: [3] } }));
  assert.deepEqual(find(res, 'Rogue').recvBy['Leader of the Pack'], ['Druid1'], 'tank Druid first');
  res = L.analyze(makeFight(ps, { auras: { 24932: [2, 3] } }));
  assert.deepEqual(find(res, 'Rogue').recvBy['Leader of the Pack'], ['Druid2'], 'the Feral who has it on own hits');
});

test('Leader of the Pack and Moonkin aura: one per hit', () => {
  const ps = [['Druid', 'Feral', 'dps'], ['Druid', 'Balance', 'dps'], ['Rogue', 'Combat', 'dps']];
  const res = L.analyze(makeFight(ps, { auras: { 24932: [1, 3], 24907: [2, 3] } }));
  const rog = find(res, 'Rogue');
  assert.ok(rog.recvFrom['Leader of the Pack'] > 0);
  assert.equal(rog.recvFrom['Moonkin Aura'], undefined);
});

test('Windfury: whole extra hit goes to the first Shaman', () => {
  const d = makeFight([['Shaman', 'Restoration', 'healer'], ['Shaman', 'Enhancement', 'dps'], ['Rogue', 'Combat', 'dps']], { windfury: true });
  const res = L.analyze(d), rog = find(res, 'Rogue');
  const wf = d.damage.filter(e => e.ab === AB.windfury && e.src === 3).reduce((a, e) => a + e.amt, 0) / 60;
  assert.ok(close(rog.recvFrom['Windfury Totem'], wf, 1e-9));
  assert.deepEqual(rog.recvBy['Windfury Totem'], ['Shaman1']);
});

test('Curse of the Elements: fire, frost, shadow, arcane only', () => {
  const d = makeFight([['Warlock', 'Affliction', 'dps'], ['Mage', 'Fire', 'dps'], ['Priest', 'Shadow', 'dps'], ['Druid', 'Balance', 'dps']], { coe: true });
  d.players[2].spec = 'Holy'; // Smite (holy) and Wrath (nature) must get nothing
  const res = L.analyze(d);
  assert.ok(find(res, 'Mage').recvFrom['Curse of the Elements'] > 0);
  assert.equal(find(res, 'Priest').recvFrom['Curse of the Elements'], undefined);
  assert.equal(find(res, 'Druid').recvFrom['Curse of the Elements'], undefined);
});

test('armor: Sunder credit goes to whoever applied it; bleeds get none; base armor is measured', () => {
  const d = makeFight([['Warrior', 'Fury', 'dps'], ['Rogue', 'Combat', 'dps']], { sunder: true, seconds: 60 });
  const res = L.analyze(d), rog = find(res, 'Rogue');
  assert.deepEqual(rog.recvBy['Sunder Armor'], ['Warrior1']);
  assert.ok(Math.abs(res.armorBase.armor - 3731) <= 5, `base armor ${res.armorBase.armor}`);
  // with 5 Sunders on 3731 armor, a normal hit gains about 30%: received share of the Rogue's non-bleed damage
  const share = rog.recvFrom['Sunder Armor'] / rog.meter;
  assert.ok(share > .15 && share < .25, `Sunder share ${share}`);
});

test('synthetic fight snapshot', () => {
  const res = L.analyze(makeFight(ALL, { seed: 3, windfury: true, sunder: true, cor: true, ff: true, coe: true, auras: { 24932: [2, 4, 5], 24907: [14] } }));
  const got = Object.fromEntries(res.rows.map(x => [x.name, [x.meter, x.recv, x.give, x.net].map(v => +v.toFixed(2))]));
  // Changes on purpose? Run `npm run test:update` and say why in the pull request.
  assert.deepEqual(got, snapshot('log-synthetic', got));
});

// Real fights saved with scripts/save-fight.js (test/fixtures/fights/*.json.gz)
const FIGHTS = path.join(__dirname, 'fixtures', 'fights');
for (const f of fs.existsSync(FIGHTS) ? fs.readdirSync(FIGHTS).filter(f => f.endsWith('.json.gz')) : []) {
  test(`real fight ${f}: Σ meter = Σ net, matches snapshot`, () => {
    const res = L.analyze(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(FIGHTS, f)))));
    assert.ok(close(sum(res.rows, 'meter'), sum(res.rows, 'net'), 1e-9));
    const got = { bossArmor: res.armorBase?.armor ?? null, net: Object.fromEntries(res.rows.map(x => [x.name, +x.net.toFixed(1)])) };
    assert.deepEqual(got, snapshot('fight-' + f.replace('.json.gz', ''), got));
  });
}
