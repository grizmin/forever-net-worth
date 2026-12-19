// Net worth from one real fight (Warcraft Logs data).
// What is measured from the log, and what is assumed, is listed in SOURCES below and shown on the page.
(function (root) {
  const SOURCES = {
    'Windfury Totem': 'measured: its extra attacks are their own damage line, the whole hit goes to the Shaman',
    'Leader of the Pack': 'measured: hits where the attacker had the aura (Warcraft Logs records it on every hit). On live Forever it gives 3% crit to all attacks and spells',
    'Moonkin Aura': 'measured: hits where the attacker had the aura. On live Forever it gives 3% crit to all attacks and spells, same as Leader of the Pack, and they don\'t stack: when both are up, the hit counts Leader of the Pack only',
    'Sunder Armor': 'measured: each normal hit shows how much armor the boss had at that moment (Warcraft Logs records every hit before armor). From that, the page works out the boss\'s armor without debuffs and what each armor state added. Logs fit 450 armor per Sunder stack. Bleeds ignore armor and get no credit; crits are counted at the same gain as normal hits',
    'Faerie Fire': 'measured, see Sunder Armor (logs fit 505 armor). Doesn\'t stack with Curse of Recklessness: logs show almost no gain from it while Recklessness is up, so it only counts when Recklessness isn\'t',
    'Curse of Recklessness': 'measured, see Sunder Armor (640 armor). Replaces Faerie Fire when both are up',
    'Curse of the Elements': 'measured: fire, frost, shadow and arcane hits while it was on the target (not holy or nature)',
    'Grace of Air': 'assumed up all fight for the whole raid when there is a Shaman free for it: with Windfury in the log, that takes a 2nd Shaman (not in the log)',
    'Strength of Earth': 'assumed up all fight for the whole raid when the raid has a Shaman (not in the log)',
    'Battle Shout': 'assumed up all fight when the raid has a Warrior (not in the log)',
    'Blessing of Might': 'assumed up all fight on melee and tanks when the raid has a Paladin (not in the log)',
    'Blessing of Kings': 'assumed up all fight: from the 1st Paladin on Hunters and casters, from a 2nd Paladin on melee and tanks (not in the log)',
    'Trueshot Aura': 'assumed up all fight when the raid has a Hunter (not in the log)',
    'Arcane Brilliance': 'assumed up all fight when the raid has a Mage (not in the log)',
    'Mark of the Wild': 'assumed up all fight when the raid has a Druid (not in the per-hit buff list); a healer or tank Druid first',
  };
  // gain per role (M melee, H hunter, C caster, T tank, X healer) of the buffs that logs don't record.
  // The same table is in index.html; scripts/check-buffs.js checks that the two match.
  const BUFFS = {
    'Grace of Air': { M: .097, H: .128, T: .097 },
    'Strength of Earth': { M: .035, T: .035 },
    'Leader of the Pack': { M: .025, H: .025, C: .012, T: .025 },
    'Moonkin Aura': { M: .025, H: .025, C: .012, T: .025 }, // Forever live: 3% crit for all attacks and spells, same as Leader of the Pack
    'Battle Shout': { M: .09, T: .09 },
    'Blessing of Might': { M: .087, T: .087 },
    'Blessing of Kings': { M: .04, H: .04, C: .01, T: .04 },
    'Trueshot Aura': { H: .05 },
    'Arcane Brilliance': { C: .003 },
    'Mark of the Wild': { M: .021, H: .017, C: .001, T: .021 },
  };
  // Paladins use Greater Blessings per class, one blessing per player from each Paladin: the 1st gives Might to melee and tanks
  // and Kings to Hunters and casters, the 2nd adds Kings to melee and tanks. A 3rd adds no damage. Also in index.html.
  const PALADINS = [
    { M: 'Blessing of Might', T: 'Blessing of Might', H: 'Blessing of Kings', C: 'Blessing of Kings' },
    { M: 'Blessing of Kings', T: 'Blessing of Kings' },
  ];
  const DEBUFF = {
    'Sunder Armor': { phys: .15, stacks: 5 },
    'Faerie Fire': { phys: .06 }, // doesn't stack with Curse of Recklessness (logs show no gain from FF while CoR is up)
    'Curse of Recklessness': { phys: .10 },
    'Curse of the Elements': { magic: .10, schools: 4 | 16 | 32 | 64 }, // fire, frost, shadow, arcane; not holy or nature
  };
  const AURA_ID = { 24932: 'Leader of the Pack', 24907: 'Moonkin Aura' }; // ids in the per-hit buff list
  const norm = n => (n || '').replace(/^Greater /, '').replace(/^Faerie Fire \(Feral\)$/, 'Faerie Fire');

  const MELEE = /^(Rogue|Warrior-(Arms|Fury)|Paladin-Retribution|Shaman-Enhancement|Druid-Feral)/;
  const CASTER = /^(Mage|Warlock|Priest-Shadow|Druid-Balance|Shaman-Elemental)/;
  function roleOf(p) {
    if (p.role === 'tank') return 'T';
    if (p.role === 'healer') return 'X';
    const k = p.cls + (p.spec ? '-' + p.spec : '');
    if (p.cls === 'Hunter') return 'H';
    if (MELEE.test(k)) return 'M';
    if (CASTER.test(k)) return 'C';
    return p.physShare > .5 ? 'M' : 'C';
  }

  function debuffTimeline(events, fight) {
    const open = {}, out = {};
    const close = (k, t) => { if (open[k]) { (out[k] ??= []).push({ ...open[k], to: t }); delete open[k]; } };
    for (const e of events) {
      const name = norm(e.name); if (!DEBUFF[name]) continue;
      const k = e.tgt + '|' + name;
      if (e.type === 'applydebuff') { close(k, e.t); open[k] = { from: e.t, src: e.src, stack: 1 }; }
      else if (e.type === 'applydebuffstack' || e.type === 'removedebuffstack') { close(k, e.t); open[k] = { from: e.t, src: e.src, stack: e.stack || 1 }; }
      else if (e.type === 'refreshdebuff') { if (!open[k]) open[k] = { from: fight.start, src: e.src, stack: e.stack || 1 }; }
      else if (e.type === 'removedebuff') { if (open[k]) close(k, e.t); else (out[k] ??= []).push({ from: fight.start, to: e.t, src: e.src, stack: 5 }); }
    }
    for (const k in open) close(k, fight.end);
    return out;
  }
  const at = (list, t) => { if (list) for (const iv of list) if (t >= iv.from && t <= iv.to) return iv; return null; };

  // d: {fight:{name,start,end}, players:[{id,name,cls,spec,role}], petOwner:{}, abilities:{id:{name,school}},
  //     damage:[{t,src,tgt,ab,amt,buffs}], debuffs:[{t,type,src,tgt,name,stack}]}
  function analyze(d) {
    const dur = (d.fight.end - d.fight.start) / 1000;
    const owner = id => d.petOwner[id] ?? id;
    const P = {};
    d.players.forEach(p => P[p.id] = { ...p, dmg: 0, phys: 0, recv: 0, give: 0, givenBy: {}, recvFrom: {}, recvBy: {} });
    for (const e of d.damage) { const p = P[owner(e.src)]; if (p && e.amt > 0) { p.dmg += e.amt; if ((d.abilities[e.ab]?.school ?? 1) == 1) p.phys += e.amt; } }
    Object.values(P).forEach(p => { p.physShare = p.dmg ? p.phys / p.dmg : 0; p.r = roleOf(p); });
    const list = Object.values(P), by = c => list.filter(p => p.cls === c);
    // providers of the buffs that the log doesn't record: first player(s) of the class
    const sham = by('Shaman'), war = by('Warrior'), pal = by('Paladin'), hun = by('Hunter'), mag = by('Mage');
    const fer = list.filter(p => p.cls === 'Druid' && /^(Feral|Guardian)$/.test(p.spec || '')), bal = list.filter(p => p.cls === 'Druid' && p.spec === 'Balance');
    // In WoW Forever totems, Battle Shout and Trueshot Aura reach the whole raid. Same totems don't stack,
    // so with 2+ Shamans one runs Windfury and the next one Grace of Air.
    const isWF = e => /^Windfury Totem$/.test(d.abilities[e.ab]?.name || '');
    const wfDmg = d.damage.some(isWF);
    const wfParties = wfDmg ? 1 : 0, wfSham = sham.slice(0, wfParties), wfRecv = new Set(), partyOnly = new Set();
    const assumed = {};
    if (sham.length) {
      assumed['Strength of Earth'] = sham[0].id;
      if (sham.length > wfParties) assumed['Grace of Air'] = sham[wfParties].id;
    }
    if (war.length) assumed['Battle Shout'] = war[0].id;
    const palUsed = pal.slice(0, PALADINS.length);
    if (hun.length) assumed['Trueshot Aura'] = hun[0].id;
    if (mag.length) assumed['Arcane Brilliance'] = mag[0].id;
    const dru = list.filter(p => p.cls === 'Druid').sort((a, b) => (a.role === 'healer' || a.role === 'tank' ? 0 : 1) - (b.role === 'healer' || b.role === 'tank' ? 0 : 1));
    if (dru.length) assumed['Mark of the Wild'] = dru[0].id;
    const deb = debuffTimeline(d.debuffs, d.fight);
    // aura provider: the Druid of the right spec who has the aura on his own hits (talented), else the first one;
    // for Leader of the Pack a tank Druid comes before a Feral (docs/model.md, section 5)
    const hasOwn = {}; for (const e of d.damage) { const o = owner(e.src); if (P[o]?.cls === 'Druid') for (const id of (e.buffs || '').split('.')) if (AURA_ID[id]) (hasOwn[AURA_ID[id]] ??= new Set()).add(o); }
    const pickProv = (name, pool) => (pool.find(p => hasOwn[name]?.has(p.id)) ?? pool[0] ?? list.find(p => p.cls === 'Druid' && hasOwn[name]?.has(p.id)) ?? list.find(p => p.cls === 'Druid'));
    const auraProv = { 'Leader of the Pack': pickProv('Leader of the Pack', [...fer].sort((a, b) => (a.role === 'tank' ? 0 : 1) - (b.role === 'tank' ? 0 : 1))), 'Moonkin Aura': pickProv('Moonkin Aura', bal) };
    const credit = (prov, recv, v, name) => {
      if (prov == null || prov === recv || !P[prov] || !P[recv] || !(v > 0)) return;
      P[prov].give += v; P[prov].givenBy[name] = (P[prov].givenBy[name] || 0) + v;
      P[recv].recv += v; P[recv].recvFrom[name] = (P[recv].recvFrom[name] || 0) + v;
      const by = (P[recv].recvBy[name] ??= {}); by[P[prov].name] = (by[P[prov].name] || 0) + v;
    };
    // Armor debuffs, from the log. Warcraft Logs gives each hit's amount before armor, but that number is also before
    // crits, and bleeds ignore armor. So only normal hits are used (kept < 100%). For level-60 attackers the share
    // kept is K/(armor+K), K = 5882.5. Each armor state (Sunder stacks, Recklessness or Faerie Fire) gives one reading
    // of the boss's armor, armor = K/kept - K + armor removed; their median is the boss's base armor.
    // Logs fit Sunder 450 per stack, Faerie Fire 505, Recklessness 640, and Faerie Fire adds nothing while Recklessness is up.
    const ARMOR = ['Sunder Armor', 'Faerie Fire', 'Curse of Recklessness'];
    const K = 5882.5, RM = { 'Sunder Armor': 450, 'Curse of Recklessness': 640, 'Faerie Fire': 505 }, A_DEF = 3731;
    const stOf = (tgt, t) => { const S = at(deb[tgt + '|Sunder Armor'], t), C = at(deb[tgt + '|Curse of Recklessness'], t), F = at(deb[tgt + '|Faerie Fire'], t);
      return { S: S ? Math.min(S.stack || 1, 5) : 0, C: !!C, F: !!F && !C, wS: S, wC: C, wF: F }; };
    const keyOf = x => x.S + '|' + (x.C ? 1 : 0) + '|' + (x.F ? 1 : 0);
    const removed = x => x.S * RM['Sunder Armor'] + (x.C ? RM['Curse of Recklessness'] : 0) + (x.F ? RM['Faerie Fire'] : 0);
    const abN = {}; // ability -> [hits, hits with nothing lost to armor]
    for (const e of d.damage) { const ab = d.abilities[e.ab]; if ((ab?.school ?? 1) != 1 || !(e.unmit > 0 && e.amt > 0)) continue;
      const x = (abN[e.ab] ??= [0, 0]); x[0]++; if (e.amt >= e.unmit * 0.999) x[1]++; }
    const noArmor = id => { const x = abN[id]; return !!x && x[0] >= 5 && x[1] / x[0] >= 0.9; }; // bleeds etc.
    const smp = {};
    for (const e of d.damage) { const ab = d.abilities[e.ab]; if ((ab?.school ?? 1) != 1 || !(e.unmit > 0 && e.amt > 0) || noArmor(e.ab)) continue;
      const r = e.amt / e.unmit; if (r >= 0.999) continue; const st = stOf(e.tgt, e.t);
      (((smp[e.tgt] ??= {})[keyOf(st)] ??= { st, r: [] }).r).push(r); }
    const med = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
    const baseArmor = {};
    for (const t in smp) { const est = [];
      for (const k in smp[t]) { const g = smp[t][k]; if (g.r.length < 10) continue; const a = K / med(g.r) - K + removed(g.st); for (let i = 0; i < g.r.length; i++) est.push(a); }
      if (est.length >= 30) baseArmor[t] = med(est); }
    const keptOf = a => K / (Math.max(0, a) + K);
    const keptAt = (tgt, st) => { const g = smp[tgt]?.[keyOf(st)]; return g && g.r.length >= 15 ? med(g.r) : keptOf((baseArmor[tgt] ?? A_DEF) - removed(st)); };
    let physHits = 0, physMit = 0;
    for (const t in smp) for (const k in smp[t]) for (const r of smp[t][k].r) { physHits++; physMit += 1 - r; }
    const physTo = {}; for (const e of d.damage) if (e.unmit > 0 && (d.abilities[e.ab]?.school ?? 1) == 1) physTo[e.tgt] = (physTo[e.tgt] || 0) + e.unmit;
    const mainT = Object.keys(physTo).sort((a, b) => physTo[b] - physTo[a])[0];
    const armorBase = mainT == null ? null : { armor: Math.round(baseArmor[mainT] ?? A_DEF), mit: 1 - keptOf(baseArmor[mainT] ?? A_DEF), measured: baseArmor[mainT] != null,
      hits: Object.values(smp[mainT] || {}).reduce((a, g) => a + g.r.length, 0) };
    let wfTotal = 0;
    for (const e of d.damage) {
      const src = owner(e.src), p = P[src];
      if (!p || !(e.amt > 0)) continue;
      const ab = d.abilities[e.ab] || { name: '', school: 1 };
      if (/^Windfury Totem$/.test(ab.name)) {
        wfTotal += e.amt;
        if (wfParties > 1) { if (p.cls !== 'Shaman') wfSham.forEach(s => credit(s.id, src, e.amt / wfParties, 'Windfury Totem')); }
        else credit(sham[0]?.id, src, e.amt, 'Windfury Totem');
        continue;
      }
      // Buffs multiply: the buff part of a hit is 1 - 1/prod(1+g). Split it between the buffs by ln(1+g),
      // so the shares add up exactly to that part (adding g/(1+g) per buff would overcount).
      const parts = []; // [providers[], name, g]
      for (const name in assumed) {
        if (partyOnly.has(name) && !wfRecv.has(src)) continue;
        const g = BUFFS[name][p.r]; if (!g) continue;
        if (name === 'Strength of Earth' && wfParties > 1) { if (p.cls !== 'Shaman') parts.push([wfSham.map(x => x.id), name, g]); }
        else parts.push([[assumed[name]], name, g]);
      }
      palUsed.forEach((pp, i) => { const name = PALADINS[i][p.r], g = name && BUFFS[name][p.r]; if (g) parts.push([[pp.id], name, g]); });
      const ids = (e.buffs || '').split('.');
      // Leader of the Pack and Moonkin aura give the same 3% crit and don't stack: count one per hit
      for (const id of ['24932', '24907'].filter(x => ids.includes(x)).slice(0, 1)) {
        const name = AURA_ID[id], prov = auraProv[name];
        const g = BUFFS[name][p.r]; if (g && prov) parts.push([[prov.id], name, g]);
      }
      const phys = ab.school == 1;
      for (const name in DEBUFF) {
        if (ARMOR.includes(name)) continue;
        const w = at(deb[e.tgt + '|' + name], e.t); if (!w) continue;
        const m = DEBUFF[name]; let g = phys ? (m.phys || 0) : (m.magic || 0);
        if (!phys && m.schools && !((ab.school ?? 0) & m.schools)) g = 0;
        if (g) parts.push([[w.src], name, g]);
      }
      if (phys && !noArmor(e.ab)) {
        const st = stOf(e.tgt, e.t), arm = [];
        if (st.S) arm.push([st.wS.src, 'Sunder Armor', RM['Sunder Armor'] * st.S]);
        if (st.C) arm.push([st.wC.src, 'Curse of Recklessness', RM['Curse of Recklessness']]);
        if (st.F) arm.push([st.wF.src, 'Faerie Fire', RM['Faerie Fire']]);
        if (arm.length) {
          // gain = kept in this state / kept with no armor debuffs, split between the debuffs by armor removed
          const G = Math.max(0, keptAt(e.tgt, st) / keptOf(baseArmor[e.tgt] ?? A_DEF) - 1), LG = Math.log1p(Math.min(1, G));
          const W = arm.reduce((a, x) => a + x[2], 0);
          if (LG > 0) arm.forEach(([sr, nm, a]) => parts.push([[sr], nm, Math.expm1(LG * a / W)]));
        }
      }
      const L = parts.reduce((a, x) => a + Math.log1p(x[2]), 0);
      if (L > 0) {
        const buffPart = e.amt * (1 - Math.exp(-L));
        for (const [provs, name, g] of parts) { const v = buffPart * Math.log1p(g) / L / provs.length; provs.forEach(pr => credit(pr, src, v, name)); }
      }
    }
    const rows = list.filter(p => p.dmg > 0 || p.give > 0).map(p => ({
      id: p.id, name: p.name, cls: p.cls, spec: p.spec, role: p.r,
      meter: p.dmg / dur, recv: p.recv / dur, give: p.give / dur, net: (p.dmg - p.recv + p.give) / dur,
      givenBy: Object.fromEntries(Object.entries(p.givenBy).map(([k, v]) => [k, v / dur])),
      recvFrom: Object.fromEntries(Object.entries(p.recvFrom).map(([k, v]) => [k, v / dur])),
      recvBy: Object.fromEntries(Object.entries(p.recvBy).map(([k, o]) => [k, Object.keys(o).sort((a, b) => o[b] - o[a])])),
    })).sort((a, b) => b.net - a.net);
    return { fight: d.fight.name, seconds: dur, raidDps: rows.reduce((a, r) => a + r.meter, 0), windfuryDps: wfTotal / dur,
      armorShare: physHits ? physMit / physHits : null, armorBase, assumed: [...Object.keys(assumed), ...new Set(palUsed.flatMap((_, i) => Object.values(PALADINS[i])))], rows };
  }
  root.NetWorthLog = { analyze, BUFFS, PALADINS, DEBUFF, SOURCES };
})(typeof window !== 'undefined' ? window : globalThis);
