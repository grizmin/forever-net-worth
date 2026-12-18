// Builds synthetic Warcraft Logs fights in the shape server.js returns (/api/fight), for the log checker tests.
const { rng } = require('./helpers');

const K = 5882.5, BASE_ARMOR = 3731, RM = { 'Sunder Armor': 450, 'Curse of Recklessness': 640, 'Faerie Fire': 505 };
const AB = { melee: 1, fireball: 2, smite: 3, wrath: 4, rupture: 5, windfury: 6, shot: 7, shadowbolt: 8 };
const abilities = {
  [AB.melee]: { name: 'Melee', school: 1 }, [AB.fireball]: { name: 'Fireball', school: 4 }, [AB.smite]: { name: 'Smite', school: 2 },
  [AB.wrath]: { name: 'Wrath', school: 8 }, [AB.rupture]: { name: 'Rupture', school: 1 }, [AB.windfury]: { name: 'Windfury Totem', school: 1 },
  [AB.shot]: { name: 'Auto Shot', school: 1 }, [AB.shadowbolt]: { name: 'Shadow Bolt', school: 32 },
};
const BOSS = 900;

// players: [cls, spec, role] or {cls, spec, role}. opts: { seconds, seed, windfury, sunder, cor, ff, coe, auras: {id: [playerIds having it on their hits]} }
function makeFight(players, opts = {}) {
  const r = rng(opts.seed || 1), dur = (opts.seconds || 60) * 1000;
  const ps = players.map((p, i) => Array.isArray(p) ? { id: i + 1, name: p[0] + (i + 1), cls: p[0], spec: p[1], role: p[2] } : { id: i + 1, ...p });
  const by = c => ps.filter(p => p.cls === c);
  const debuffs = [];
  const ap = (name, src, t, type = 'applydebuff', stack) => debuffs.push({ t, type, src, tgt: BOSS, name, stack });
  const warSrc = by('Warrior')[0]?.id, lockSrc = by('Warlock')[0]?.id, druSrc = by('Druid')[0]?.id;
  if (opts.sunder && warSrc) { ap('Sunder Armor', warSrc, 1000); for (let s = 2; s <= 5; s++) ap('Sunder Armor', warSrc, 1000 * s, 'applydebuffstack', s); }
  if (opts.cor && lockSrc) ap('Curse of Recklessness', lockSrc, dur / 3);
  if (opts.ff && druSrc) ap('Faerie Fire', druSrc, 500);
  if (opts.coe && lockSrc) ap('Curse of the Elements', opts.coeSrc || lockSrc, 0);
  const at = (name, t) => { let st = 0; for (const d of debuffs) if (d.name === name && d.t <= t) st = d.stack || 1; return st; };
  const removed = t => at('Sunder Armor', t) * RM['Sunder Armor'] + (at('Curse of Recklessness', t) ? RM['Curse of Recklessness'] : at('Faerie Fire', t) ? RM['Faerie Fire'] : 0);
  const damage = [], phys = p => ['Warrior', 'Rogue', 'Hunter', 'Paladin'].includes(p.cls) || (p.cls === 'Shaman' && p.spec === 'Enhancement') || (p.cls === 'Druid' && /Feral|Guardian/.test(p.spec));
  for (let t = 0; t < dur; t += 100) for (const p of ps) {
    if (p.role === 'healer' || r() > .6) continue;
    const buffs = Object.entries(opts.auras || {}).filter(([, ids]) => ids.includes(p.id)).map(([id]) => id).join('.');
    const unmit = Math.round(400 + r() * 800);
    if (phys(p)) {
      const bleed = p.cls === 'Rogue' && r() < .2;
      const ab = bleed ? AB.rupture : p.cls === 'Hunter' ? AB.shot : AB.melee;
      const kept = bleed ? 1 : K / (Math.max(0, BASE_ARMOR - removed(t)) + K);
      damage.push({ t, src: p.id, tgt: BOSS, ab, amt: Math.round(unmit * kept), unmit, buffs });
      if (opts.windfury && p.cls !== 'Hunter' && r() < .15) damage.push({ t, src: p.id, tgt: BOSS, ab: AB.windfury, amt: Math.round(unmit * kept), unmit, buffs });
    } else {
      const ab = p.cls === 'Mage' ? AB.fireball : p.cls === 'Warlock' ? AB.shadowbolt : p.cls === 'Priest' ? AB.smite : AB.wrath;
      damage.push({ t, src: p.id, tgt: BOSS, ab, amt: unmit, unmit, buffs });
    }
  }
  return { fight: { name: 'Synthetic', start: 0, end: dur }, players: ps, petOwner: {}, abilities, damage, debuffs };
}

const sum = (rows, k) => rows.reduce((a, x) => a + x[k], 0);
module.exports = { makeFight, sum, AB, BOSS };
