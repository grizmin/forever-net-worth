// Calculator (public/index.html): rules that must hold whatever the numbers are, plus a snapshot of the totals.
const test = require('node:test'), assert = require('node:assert/strict');
const { loadCalc, rng, close, snapshot, readSnapshot } = require('./helpers');

const page = loadCalc();
const C = page.calc;
const IDS = Object.keys(C.K);
const cls = id => C.K[id].cl || id;

// Random raid of the given size, with tanks/healers around the default setup.
function randomRaid(r, size) {
  const sp = { ...C.SUPD[size] };
  for (const k of ['wT', 'dT', 'pT', 'pH', 'sH', 'dH', 'prH']) if (r() < .35) sp[k] = Math.max(0, (sp[k] || 0) + (r() < .5 ? -1 : 1));
  const nSup = Object.values(sp).reduce((a, x) => a + x, 0);
  const n = Math.max(1, size - nSup);
  return { size, sp, list: Array.from({ length: n }, () => IDS[Math.floor(r() * IDS.length)]) };
}
// Run assign/state for a raid. The page's functions read the current raid, so set it first.
function run({ size, sp, list }) { C.set(size, list, sp); return { pv: C.assign(list), st: C.state(list), total: C.raidTotal(list) }; }
const gain = (b, id) => C.CO[b][C.K[id].r] || 0;

test('page loads without errors and shows a total', () => {
  assert.deepEqual(page.errors, []);
  assert.match(page.document.getElementById('hTot').textContent, /^[\d,.]+$/);
});

test('raid total is preserved: buff damage moved away = buff damage credited', () => {
  const r = rng(42);
  for (let k = 0; k < 600; k++) {
    const raid = randomRaid(r, [10, 20, 40][k % 3]);
    const { st, total } = run(raid);
    assert.ok(close(total, st.act.reduce((a, x) => a + x, 0)), 'raidTotal = sum of seat DPS');
    let moved = 0;
    raid.list.forEach((id, i) => {
      const bs = Object.keys(st.pv), L = bs.reduce((a, b) => a + Math.log1p(gain(b, id)), 0);
      if (!(L > 0)) return;
      const buffPart = st.act[i] * (1 - Math.exp(-L));
      // the Faerie Fire part of Recklessness on the Druid's own damage stays his own (he'd have it from his own Faerie Fire)
      const r = Math.log1p(C.CO['Faerie Fire'].M) / Math.log1p(C.CO['Curse of Recklessness'].M);
      for (const b of bs) if (st.pv[b] !== i) moved += buffPart * Math.log1p(gain(b, id)) / L * (b === 'Curse of Recklessness' && st.pv.ffBy === i ? 1 - r : 1);
    });
    const credited = st.out.flat().reduce((a, x) => a + x[1], 0) + st.sup;
    assert.ok(close(moved, credited, 1e-9), `raid ${k}: moved ${moved} vs credited ${credited}`);
    st.out.flat().forEach(([, v]) => assert.ok(v >= -1e-12, 'no negative credit'));
  }
});

test('nobody is credited for their own buff', () => {
  // a lone Marksmanship Hunter: Trueshot Aura reaches no other Hunter, so it's worth nothing
  const { st } = run({ size: 10, sp: { wT: 1, prH: 1, sH: 1 }, list: ['hun', 'rog', 'rog', 'mag', 'wl', 'war', 'fer'] });
  const i = st.pv['Trueshot Aura'];
  assert.equal(i, 0);
  const ts = st.out[i].find(x => x[0] === 'Trueshot Aura');
  assert.ok(!ts || ts[1] === 0);
});

test('unbuffed DPS divides out every buff once, except Moonkin and Faerie Fire', () => {
  for (const r of ['M', 'H', 'C']) {
    const want = Object.keys(C.CO).filter(b => b !== 'Moonkin aura' && b !== 'Faerie Fire').reduce((a, b) => a * (1 + (C.CO[b][r] || 0)), 1);
    assert.ok(close(C.full(r), want));
  }
});

test('Shamans: one Air totem each, Strength of Earth from the first', () => {
  let { pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['sha', 'rog', 'rog', 'war', 'mag', 'wl', 'hun'] });
  assert.equal(pv['Strength of Earth'], 0);
  assert.equal((pv['Windfury Totem'] === 0) + (pv['Grace of Air'] === 0), 1, 'one Shaman = one Air totem');
  ({ pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['sha', 'ele', 'rog', 'war', 'mag', 'wl', 'hun'] }));
  assert.notEqual(pv['Windfury Totem'], undefined); assert.notEqual(pv['Grace of Air'], undefined);
  assert.notEqual(pv['Windfury Totem'], pv['Grace of Air'], 'two Shamans = one totem each');
  ({ pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['rog', 'rog', 'war', 'mag', 'wl', 'hun', 'pri'] }));
  for (const b of ['Windfury Totem', 'Grace of Air', 'Strength of Earth']) assert.equal(pv[b], undefined, 'no Shaman, no totems');
});

test('Warlocks: one curse each, at most two curses', () => {
  const curses = pv => ['Curse of the Elements', 'Curse of Recklessness'].filter(b => pv[b] !== undefined).map(b => pv[b]);
  const base = ['rog', 'war', 'mag', 'fire', 'hun', 'pri'];
  let c = curses(run({ size: 10, sp: { wT: 1, prH: 2 }, list: [...base, 'wl'] }).pv);
  assert.equal(c.length, 1);
  c = curses(run({ size: 10, sp: { wT: 1, prH: 1 }, list: [...base, 'wl', 'demo'] }).pv);
  assert.equal(c.length, 2); assert.notEqual(c[0], c[1]);
  c = curses(run({ size: 20, sp: { wT: 1, prH: 2 }, list: [...base, 'wl', 'demo', 'dest', 'rog', 'rog', 'com', 'ass', 'fury', 'war', 'hun'] }).pv);
  assert.equal(c.length, 2, 'a third Warlock adds no curse');
});

test('Curse of Recklessness replaces Faerie Fire', () => {
  const r = rng(7);
  for (let k = 0; k < 300; k++) {
    const { pv } = run(randomRaid(r, [10, 20, 40][k % 3]));
    if (pv['Curse of Recklessness'] !== undefined) assert.equal(pv['Faerie Fire'], undefined);
  }
});

test('Druids: Leader of the Pack and Moonkin aura never both; tank Druid first', () => {
  let { pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['fer', 'bal', 'rog', 'war', 'mag', 'wl', 'hun'] });
  assert.equal(pv['Leader of the Pack'], 0); assert.equal(pv['Moonkin aura'], undefined);
  ({ pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['bal', 'rog', 'war', 'mag', 'wl', 'hun', 'pri'] }));
  assert.equal(pv['Moonkin aura'], 0); assert.equal(pv['Leader of the Pack'], undefined);
  ({ pv } = run({ size: 10, sp: { dT: 1, prH: 2 }, list: ['fer', 'bal', 'rog', 'war', 'mag', 'wl', 'hun'] }));
  assert.equal(pv['Leader of the Pack'], -2, 'tank Druid gets Leader of the Pack before a Feral');
  assert.equal(pv['Moonkin aura'], undefined);
  const r = rng(11);
  for (let k = 0; k < 300; k++) {
    const { pv } = run(randomRaid(r, [10, 20, 40][k % 3]));
    assert.ok(!(pv['Leader of the Pack'] !== undefined && pv['Moonkin aura'] !== undefined));
  }
});

test('Warriors: tank Warrior first for Battle Shout and Sunder', () => {
  let { pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['war', 'rog', 'rog', 'mag', 'wl', 'hun', 'pri'] });
  assert.equal(pv['Battle Shout'], -2); assert.equal(pv['Sunder Armor'], -2);
  ({ pv } = run({ size: 10, sp: { pT: 1, prH: 2 }, list: ['rog', 'fury', 'rog', 'mag', 'wl', 'hun', 'pri'] }));
  assert.equal(pv['Battle Shout'], 1); assert.equal(pv['Sunder Armor'], 1);
});

test('Paladins: 1st gives Might (melee) and Kings (Hunters, casters), 2nd adds Kings on melee, 3rd nothing', () => {
  assert.deepEqual({ ...C.CO['Blessing of Might'] }, { M: .087, T: .087, H: .04, C: .01 });
  assert.deepEqual({ ...C.CO['Blessing of Kings'] }, { M: .04, T: .04 });
  const list = ['rog', 'war', 'mag', 'wl', 'hun', 'pri', 'fer'];
  const pal = sp => { const { pv } = run({ size: 10, sp, list }); return [pv['Blessing of Might'], pv['Blessing of Kings']]; };
  assert.deepEqual(pal({ wT: 1, prH: 2 }), [undefined, undefined]);
  assert.deepEqual(pal({ pT: 1, prH: 2 }), [-2, undefined]);
  assert.deepEqual(pal({ pT: 1, pH: 1, prH: 1 }), [-2, -2]);
  const three = run({ size: 20, sp: { pT: 1, pH: 2, prH: 1 }, list: [...list, 'pal', 'rog', 'rog', 'mag', 'wl', 'hun', 'war', 'fury'] }).pv;
  assert.deepEqual([three['Blessing of Might'], three['Blessing of Kings']], [-2, -2], 'a 3rd Paladin (DPS seat) adds nothing');
});

test('Trueshot Aura only from Marksmanship', () => {
  const { pv } = run({ size: 10, sp: { wT: 1, prH: 2 }, list: ['surv', 'bm', 'rog', 'war', 'mag', 'wl', 'pri'] });
  assert.equal(pv['Trueshot Aura'], undefined);
});

test('every raid, damage setting and percentile loads; totals match the snapshot', () => {
  const ui = loadCalc(); // fresh page: the other tests change the raid
  const doc = ui.document, $ = s => doc.querySelector(s), got = {};
  for (const size of [10, 20, 40]) {
    ui.click($(`button.rcm[data-s="${size}"]`));
    for (const src of ['all', 'boss']) {
      ui.click($(`.rc.on [data-src="${src}"]`));
      for (const q of [50, 75, 95]) {
        ui.click($(`.rc.on [data-q="${q}"]`));
        const t = doc.getElementById('hTot').textContent;
        assert.match(t, /^[\d,.]+$/, `${size} ${src} ${q}`);
        got[`${size}-man ${src} ${q}th`] = t;
      }
    }
  }
  assert.deepEqual(ui.errors, []);
  // Changes on purpose? Run `npm run test:update` and say why in the pull request.
  assert.deepEqual(got, snapshot('calculator-totals', got));
});

test('reference totals in docs/model.md match the page (bosses only, 75th, default setup, Balanced)', () => {
  // the default DPS seats are the Balanced composition; a change to the numbers must update docs/model.md too
  const md = require('fs').readFileSync(require('path').join(__dirname, '..', 'docs', 'model.md'), 'utf8');
  const m = md.match(/Reference totals \(calculator, bosses only, 75th, default setup, Balanced composition\): Barrow Deeps ([\d,]+) DPS, Hyjal ([\d,]+), Onyxia ([\d,]+)\./);
  assert.ok(m, 'reference totals line not found in docs/model.md');
  const snap = readSnapshot('calculator-totals');
  assert.deepEqual([snap['10-man boss 75th'], snap['20-man boss 75th'], snap['40-man boss 75th']], [m[1], m[2], m[3]]);
});

test('best raid: at most 60% (10-man) / half (20-, 40-man) of the DPS seats from one class', () => {
  for (const size of [10, 20, 40]) {
    const sp = { ...C.SUPD[size] };
    const n = size - Object.values(sp).reduce((a, x) => a + x, 0);
    C.set(size, Array(n).fill('rog'), sp);
    const best = C.bestRaid(n), cnt = {};
    for (const id of best) cnt[C.K[id].n] = (cnt[C.K[id].n] || 0) + 1;
    assert.equal(best.length, n);
    const cap = Math.floor(n * (size >= 20 ? 0.5 : 0.6));
    for (const [c, k] of Object.entries(cnt)) assert.ok(k <= cap, `${size}-man: ${k} ${c} > ${cap}`);
  }
});
