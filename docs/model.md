# How the numbers work

This is the full reasoning behind every number on the site: what is measured, what is calculated, what was decided and why. Read it before changing a value, and use it to answer "why is X worth Y?" questions. If code and this file disagree, one of them is a bug: fix the code or update this file in the same pull request.

## 1. The idea: decompose the damage meter

The damage meter credits every hit to the player who pressed the button. But much of that damage exists only because of someone else's buff or debuff. Net worth moves that part to whoever caused it:

```
net = own meter DPS − part caused by others' buffs + part of others' damage caused by my buffs
```

Nothing is added or removed: the raid total is the same before and after. It's a re-attribution of the meter, not a model of a new raid. Every change must keep Σ meter = Σ net (and in the calculator, Σ seat DPS = raid total).

A player gets no credit for his own buff on himself. That gain is already in his own meter. (Example: Trueshot Aura only counts for other Hunters.)

### Why buffs multiply, and how they're split

Buffs stack multiplicatively: a hit with gains g1, g2, … is base × ∏(1+gi). So the buff part of a hit (or of a seat's DPS) is

```
buffPart = amount × (1 − 1/∏(1+gi))
```

It's split between the buffs in proportion to ln(1+gi). That makes the shares add up exactly to buffPart. Adding gi/(1+gi) per buff (the obvious way) overcounts once several buffs stack, so don't use it.

Example: a melee hit for 1,000 with Sunder (+30%) and Battle Shout (+9%). ∏ = 1.30 × 1.09 = 1.417. Buff part = 1000 × (1 − 1/1.417) = 294. Split: ln 1.30 = 0.262, ln 1.09 = 0.086, total 0.348 → Sunder 222, Battle Shout 73, the attacker keeps 706.

## 2. The two tools

| | Calculator (`public/index.html`) | Log checker (`public/log.html` + `public/analysis.js`) |
|---|---|---|
| Input | A raid you build from seats | One boss kill from a Warcraft Logs report |
| Spec DPS | Warcraft Logs zone statistics (percentiles) | The actual hits in the log |
| Buffs | Assigned by rules (section 5) | Measured from the log where possible; the rest assumed |
| Answers | "What is each spec worth in a raid like this?" | "What was each player worth in this fight?" |

Both must use the same buff values and the same provider rules. The only allowed differences are that the log checker measures what the log records, and that the calculator has no tank DPS seats. The shared values are written as `BUFFS` and `PALADINS` in both files (the calculator stays one self-contained file); `node scripts/check-buffs.js` checks they match.

## 3. Calculator model

### Spec DPS (measured)

From Warcraft Logs Forever zone statistics (`/zone/statistics/{zone}?aggregate=amount&dataset={50|75|95}`, plus `&metric=bossdps` for bosses only), last 2 weeks, read 18 Dec 2026. Zones: 3003 Barrow Deeps (10-man), 3002 Hyjal Summit (20), 3001 Onyxia's Lair (40). All 20 DPS specs. Defaults: 75th percentile, damage to bosses only. Bosses only is the default because all-damage numbers include AoE on adds, which favours AoE specs, and because curses only hit one target.

The numbers are read by hand from the statistics page every 1–2 weeks; that page is the source of truth (it's behind a bot check, so no script reads it). `scripts/refresh-dps.js` is only a check: it samples public reports through the API, takes Warcraft Logs' own ranking DPS for every DPS player in every kill (`dps` = all damage ÷ fight duration, `bossdps` = damage to bosses ÷ fight duration), and lists each spec's sample size and how far its percentiles are from the page, flagging gaps over 10%. It never changes the data.

Score 100 = the raid's parse-weighted average DPS player at the median: all damage 507.3 / 616.8 / 430.5, bosses only 419.0 / 504.0 / 300.5 (Barrow Deeps / Hyjal / Onyxia). The default view is real DPS; Score is optional.

### Removing the buffs that are already in the parses

Ranked parses come from real raids that almost always have Shamans, Warlocks, Paladins, etc. A Rogue's parse already contains Windfury, curses and blessings. So:

```
unbuffed(spec) = parse(spec) ÷ full(role)
full(role)     = ∏ (1 + c) over every buff once
in raid(spec)  = unbuffed × ∏ (1 + c) over the buffs this raid actually has
```

`full()` leaves out Moonkin aura and Faerie Fire, because they don't stack with Leader of the Pack and Curse of Recklessness. A typical raid gets one of each pair, not both.

Consequence: specs that depend on buffs (melee, especially Rogues) look weak "unbuffed" and strong in a full raid. That's real: a Rogue with no Shaman, no Warrior and no Warlock loses roughly 40–50% of his parse.

### Seats, tanks and healers

- Tanks and healers have their own cards with steppers. Minimum 1 tank and 2 healers. Each one takes a DPS seat: DPS seats = raid size − tanks − healers.
- Defaults (`SUPD`) = the most common setup in ranked boss kills, from Warcraft Logs ranking reports (18 Dec 2026). These lean toward stronger guilds.
  - Barrow Deeps: Prot Paladin; Holy Priest, Resto Shaman → 1 / 2 / 7.
  - Hyjal Summit: Prot Warrior, Prot Paladin; 2 Priests, Resto Druid, Resto Shaman → 2 / 4 / 14.
  - Onyxia's Lair: 2 Prot Warriors, Prot Paladin; 3 Priests, 2 Druids, 2 Shamans, 2 Holy Paladins → 3 / 9 / 28.
- Tank/healer providers are seat index −2. They do no DPS but bring buffs, and they get the credit before DPS players of the same class.
- Healer-only buffs (Fortitude, Wisdom, Mana Spring, Innervate…) are listed as names on the cards and marked "no damage counted".

### Raid composition

Hill-climb: from a few fixed starting raids, swap any seat to any spec while the raid total goes up. Every raid it looks at is kept. Four compositions are picked from them and marked in the page's top 10 list (click a row to use it): **Balanced** (default) = most classes, then most specs, within 5% of the highest total; **Best** = highest total; **Melee-heavy** / **Caster-heavy** = most melee / casters within 5%. Raids that close are practically equal, and a mixed raid is closer to what guilds bring. The default DPS seats are the Balanced pick for the default tanks and healers, so the reference totals use it. The list holds the 10 best raids found (in 20- and 40-man skipping ones that differ from a better one in only 1–2 seats), always including the four. A second list, **Rainbow**, holds the 10 best raids with one of each DPS class (every seat a different class when the raid has no more DPS seats than there are classes, as in 10-man; otherwise every class at least once and the rest best picks under the class cap), with the % below the best raid. It's there to compare, not as advice. The chosen composition is found again when the raid, percentile, damage option or tanks and healers change; editing a seat by hand drops it. No class may take more than half the DPS seats in 20- and 40-man, or 60% in 10-man (rounded down: 4 of 7); without that it fills up with one class (Rogues, or Warlocks on Onyxia bosses-only; 7 Warlocks in Barrow Deeps).

## 4. Buff values

Roles: M melee, H Hunter, C caster, T tank (log checker only).

| Buff | From | M | H | C | Source |
|---|---|---|---|---|---|
| Windfury Totem | Shaman | .079 | .021 | | measured |
| Grace of Air | Shaman | .097 | .128 | | calculated |
| Strength of Earth | Shaman | .035 | | | calculated |
| Leader of the Pack | Feral or tank Druid | .025 | .025 | .012 | calculated |
| Moonkin aura | Balance Druid | .025 | .025 | .012 | calculated |
| Faerie Fire | any Druid | .07 | .07 | | measured |
| Curse of Recklessness | Warlock | .095 | .095 | | measured |
| Curse of the Elements | Warlock | | | .10 | calculated |
| Battle Shout | Warrior | .09 | | | calculated |
| Sunder Armor (5 stacks) | Warrior | .30 | .30 | | measured |
| Blessing of Might | Paladin | .087 | | | calculated |
| Blessing of Kings | Paladin | .04 | .04 | .01 | calculated |
| Trueshot Aura | Marksmanship Hunter | | .05 | | calculated |
| Arcane Brilliance | Mage | | | .003 | calculated |
| Mark of the Wild | Druid | .021 | .017 | .001 | calculated |

Tanks (T, log checker only) get the melee value of Grace of Air, Strength of Earth, Leader of the Pack, Moonkin aura, Battle Shout, Might and Kings.

### How the measured ones were measured

- **Windfury:** its extra attacks are their own damage line in logs. From the 12 fastest Hyjal full clears (865 player-fights): Windfury damage ÷ the rest of each player's damage. Melee .079; Hunters .021 (melee hits only).
- **Armor debuffs:** Warcraft Logs gives each hit's amount before armor (`unmitigatedAmount`). Two traps:
  - That number is also before crits, so only normal hits (kept ratio < 0.999) can be used.
  - Bleeds ignore armor (Rupture, Garrote, Deep Wounds, Death Mark…). Abilities where ≥ 90% of hits lose nothing to armor are skipped and get no credit.

  The share kept is K / (armor + K) with K = 5882.5 (level-60 attacker). Each armor state gives a reading base = K/kept − K + removed. Their median is the boss's base armor: Bandalar 3735, Chillhowl 3828, Onyxia 3907, close to the classic 3731. Logs fit Sunder 450 per stack, Faerie Fire 505, Curse of Recklessness 640, and Faerie Fire adds almost nothing while Recklessness is up.

  With base 3731: 5 Sunders remove 2250 → kept goes from .612 to .799 = +30%. Faerie Fire on top (−505) = +7%. Recklessness on top (−640) = +9.5%.
- **Spec DPS:** zone statistics, see section 3.

### How the calculated ones were worked out

Reference melee player: 765 attack power, 22% crit, about half of a hit's damage from attack power and half from the weapon. Reference Hunter: 1,000 ranged attack power, 25% crit. 20 Agility = 1% crit. +1% crit ≈ +0.8% damage for melee (crit = 2×) and +0.4% for casters (spell crit = 1.5×).

- Attack power buffs: gain ≈ AP added ÷ 765 × 0.5. Battle Shout 140 → 9%; Might 133 → 8.7%; Strength of Earth 53 Strength → 3.5%.
- Grace of Air: +89 Agility = 4.45% crit plus attack power. Melee ≈ 9.7%; Hunters get 2 RAP per Agility → 12.8%.
- Leader of the Pack / Moonkin: 3% crit → 2.4–2.5% melee and Hunters, 1.2% casters.
- Kings: +10% stats ≈ 4% melee and Hunters, 1% casters.
- Trueshot: +100 RAP ÷ 1000 × 0.5 = 5%, Hunters only.
- Arcane Brilliance: +31 Intellect ≈ 0.55% spell crit (≈ 57 Int per 1%) → 0.3%. Its mana isn't counted.
- Mark of the Wild: +12 to every stat (rank 7, without the Improved Mark of the Wild talent). Melee: 12 Strength + 12 Agility = 24 AP → 24 ÷ 765 × 0.5 = 1.6%, plus 12 Agility = 0.6% crit → 0.5%, about 2.1%. Hunters: 12 Agility = 24 RAP → 24 ÷ 1000 × 0.5 = 1.2%, plus 0.6% crit → 0.5%, about 1.7%. Casters: 12 Intellect ≈ 0.21% spell crit → 0.1%. Armor and health aren't counted. Tanks get the melee value.
- Curse of the Elements: the spell says +10% magic damage taken. Only fire, frost, shadow and arcane (school mask 4|16|32|64), not holy or nature.

These calculated values could be off by a few percent each. A log that shows a different number beats the calculation. No values from sims, ever.

## 5. Who provides what (decisions, don't re-ask)

- Same buff from two players doesn't stack. Only one counts.
- Raid-wide in WoW Forever (patch notes and live tooltips): totems, Battle Shout, Trueshot Aura, Leader of the Pack, Moonkin aura. Not party-only like original classic.
- **Shamans:** one Air totem each, any spec, healers included. With one Shaman the page picks Windfury or Grace of Air, whichever is worth more for the raid. With two, one each. Strength of Earth from the first Shaman. Healer Shamans come first, then DPS Shamans.
- **Warlocks:** one curse each on the boss: Elements or Recklessness, whichever is worth more. With two, one each.
- **Recklessness vs Faerie Fire:** they don't stack (Onyxia logs). In the calculator, Recklessness is valued only for what it adds over Faerie Fire when a Druid is present, and FF is removed. Its credit is split so the part Faerie Fire would have given stays with the Druid (`pv.ffBy`); the part on the Druid's own damage stays in his own DPS, not in his buff credit. Without this, Warlocks were over-ranked.
- **Druids:** Leader of the Pack (Feral, or a tank Druid) and Moonkin aura both give 3% crit to all attacks and spells on live Forever. They are exclusive: two Druids don't give 6% crit. When both are possible, Leader of the Pack counts (tank Druid first, then Feral) and Moonkin only counts if there's no Feral or tank Druid. Faerie Fire from any Druid: a tank or healer Druid first, else the first DPS Druid.
- **Warriors:** Battle Shout and Sunder from the tank Warrior first, else the first DPS Warrior.
- **Paladins:** one Paladin covers a whole class at once with Greater Blessings, but each player gets only one blessing from him.
  - 1st Paladin: Might on melee and tanks, Kings on Hunters and casters.
  - 2nd Paladin: adds Kings on melee and tanks.
  - A 3rd adds nothing for damage.

  This is written out as `PALADINS` (role → blessing, per Paladin) in both files. In the calculator's `CO`, the key "Blessing of Might" stands for the whole first Paladin (M .087, H .04, C .01) and "Blessing of Kings" for the second (M .04), built from `PALADINS` by `palCO()`. The log checker follows the same rule: with one Paladin, Hunters and casters get Kings from him.
- **Hunters:** Trueshot Aura from Marksmanship only.
- **Mages:** Arcane Brilliance from the first Mage.
- **Druids, Mark of the Wild:** from a healer or tank Druid first, else the first DPS Druid. In logs it isn't in the per-hit buff list, so the log checker assumes it.

## 6. Log checker specifics

- **Measured per hit:** Windfury (whole hit to the first Shaman), Leader of the Pack / Moonkin (buff IDs 24932 / 24907 in each hit's buff list; one per hit; provider = the Druid of that spec who has the aura on his own hits), Sunder / Faerie Fire / Recklessness (armor model above, gain split between them by armor removed), Curse of the Elements (debuff up on the target, right school).
- **Assumed,** because Forever logs don't record them at all (checked the Buffs and Casts tabs): Battle Shout, Grace of Air, Strength of Earth, Might, Kings, Trueshot Aura, Arcane Brilliance, Mark of the Wild. They're treated as up all fight, credited to the first (or second) player of the class, and labelled "assumed" in the breakdown.
- Grace of Air needs a second Shaman when Windfury is in the log.
- The breakdown shows who provided each buff. The "DPS only" toggle is off by default.
- Test reports: `ZV3m82wGgCbQyx9A` fight 1 (Hyjal, Bandalar; the example button), `pVFc1zkCqPQmZ6A8` (Barrow Deeps, 2 Enhancement Shamans), `hLj7AYdk19FyZJKX` fight 4 (Onyxia with Recklessness, Faerie Fire and Sunder). Saved as test fixtures: ZV3m82wGgCbQyx9A-1, pVFc1zkCqPQmZ6A8-7 (Chillhowl), hLj7AYdk19FyZJKX-4; the tests check their base armor (3735, 3828, 3907) and every player's net worth.

## 7. Common questions, answered from the model

- **"Why is there a hybrid tax?"** Hybrids are paid for their buffs. A Shaman's own DPS is lower, but Windfury and Grace of Air on every melee often make his net worth higher than a pure DPS. The meter hides this because the buff damage shows up on the melee.
- **"Why are Rogues so low without buffs?"** Rogues are melee: Windfury, Grace of Air, Battle Shout, Might, Sunder and Recklessness all hit them. Take those away and a large part of their parse goes with them. In a full raid they top the meters again. That's raid synergy, not the Rogue being weak.
- **"Is Moonkin better than Feral?"** Same 3% crit aura, and they don't stack, so the aura doesn't separate them; one Druid with either aura is enough. The difference is their own DPS, which depends on the raid: bosses only, 75th percentile, Feral beats Balance in Barrow Deeps (492 vs 468) and Hyjal (615 vs 509), and Balance beats Feral in Onyxia (416 vs 318). Feral also benefits from all the melee buffs; Balance doesn't.
- **"Why is Curse of the Elements often the top buff?"** +10% to every fire/frost/shadow/arcane caster at once, and caster-heavy raids have many of them. With few casters, Recklessness wins instead.
- **"Does a second Warlock add another curse?"** Yes, the other curse. A third adds no curse.
- **"Why is the log checker different from the calculator?"** The log is one fight with real buffs and real players; the calculator uses percentile players and assigned buffs. The values and provider rules are the same.

## 8. What's not counted

Healing, mana, survival and utility (Mana Spring, Wisdom, Fortitude, Mark of the Wild, battle res, interrupts, crowd control), buffs that only help the caster, skill and gear (every player in the calculator is the same percentile of his spec).

Known limits:

- The calculator applies armor debuffs to all physical damage; bleeds ignore armor, so armor debuffs are over-credited for bleed-heavy specs (Subtlety Rogue).
- Curses hit one target; all-damage stats include AoE on adds.
- Hemorrhage, Judgement of the Crusader and Stormstrike aren't counted.

## 9. Checks

- Σ meter = Σ net in the log checker, Σ seats = raid total in the calculator, for every test report and every raid.
- No console errors; all three raid cards load with both damage switches and all three percentiles.
- `npm test` passes. It checks the rules above on random raids and fights, the provider rules in section 5, and snapshots of every total (`test/fixtures/`). After an intended change, run `npm run test:update` and say why in the pull request.
- Reference totals (calculator, bosses only, 75th, default setup, Balanced composition): Barrow Deeps 3,759 DPS, Hyjal 9,699, Onyxia 12,840. A change that moves these must say why in the pull request.
