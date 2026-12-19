# CLAUDE.md: context for working on this repo

Fan-made WoW Forever (2026 Blizzard version of classic WoW) tool. Live at https://forevernetworth.grizmin.org (Docker, container port 8080). Shared on r/wowforever; commenters report errors, so every number must be defensible.

Read `docs/model.md` first. It has the full reasoning behind every number (values, derivations, provider rules, decisions, common questions). Answer number questions from it; if code and that file disagree, it's a bug.

## What it does

"Net worth" = a player's own DPS − the part of it caused by other players' buffs + the part of others' damage caused by their buffs. It's a decomposition of the damage meter: raid total never changes, damage only moves to whoever caused it.

- `public/index.html`: the calculator (single file: CSS, data, math, UI). Also published as a claude.ai artifact; keep it one self-contained file.
- `public/log.html` + `public/analysis.js`: "Check your own log". Paste a Warcraft Logs report, pick a boss kill, see per-player net worth. Math runs in the browser.
- `server.js`: Node 22, no npm deps. Serves `public/`, proxies the Warcraft Logs v2 GraphQL API (`/api/fights`, `/api/fight`), token cache, 1-hour result cache (size-limited, `CACHE_MB`, default 100), 20 req/min per IP (connection address; `X-Forwarded-For` is not used until the hosting is decided), 20 s timeout on Warcraft Logs calls (504), security headers + report-only CSP. Env: `WCL_CLIENT_ID`, `WCL_CLIENT_SECRET` (in `.env`, never commit), optional `ANTHROPIC_API_KEY` (class jokes via `/api/joke`: Claude Haiku 5.5, raw HTTPS, `anthropic-version: 2026-10-21`, thinking off, effort low; class/spec allowlist, recent jokes reused, 6 new per visitor per minute, `JOKE_DAILY_MAX` default 1000; 503 → page uses its own `JOKES` list; `JOKES` is a JSON block in `index.html` the server also reads and sends as style examples; the page shows a list joke half the time; `/api/joke-vote` logs 👍/👎 (`JOKE UP/DOWN`) and 👎 drops the joke from reuse; `JOKE_MODEL`, `ANTHROPIC_API_URL` for tests), optional `WCL_API`, `WCL_TOKEN_URL` (defaults to forever.warcraftlogs.com; falls back to www), `CACHE_MB`. Fills `APP_VERSION` in HTML from `VERSION`.
- `Dockerfile` (node:22-alpine, USER node, port 8080, `GA_ID` build arg replaces `GA_TAG_ID` in pages; `APP_VERSION` replaced from `VERSION`), `docker-compose.yml`.
- `VERSION` + `CHANGELOG.md` (Keep a Changelog, semver). Every change gets a line under *Unreleased*. Version shows in both pages' footer; the Docker image is also tagged with it.
- `scripts/refresh-dps.js`: read-only check of `PDZ`/`PDZB`. `collect` samples public reports (v2 API, `report.rankings` dps and bossdps, kills only, DPS role, each kill filed under its own raid) into `.dps-samples/` (not committed); `compare` prints per-spec sample size and 50/75/95th vs the page, flagging > 10%. Never writes the data: the statistics page, read by hand in a browser every 1–2 weeks, stays the source. No scheduled Action. Needs `WCL_CLIENT_ID`/`WCL_CLIENT_SECRET`; about 32 API points per report, 1,000 points per hour.
- `scripts/check-buffs.js`: checks `BUFFS` and `PALADINS` are identical in `index.html` and `analysis.js`.

## Project rules

- No data from sims. Every value is labelled measured (from logs/stats) or calculated (from spell values) on the page.
- Total raid damage is the headline number.
- Keep the dark style and the original class emblems (no Blizzard/WCL icons).

## Calculator model (index.html)

- Raid cards: Barrow Deeps (10), Hyjal Summit (20), Onyxia's Lair (40). Each card has DPS percentile (Median/75th/95th, default 75th) and Damage (All / Bosses only, default bosses). Whole card is clickable.
- Spec DPS: Warcraft Logs Forever zone statistics, last 2 weeks, read 18 Dec 2026 (shown in the intro's "DPS data" line; update it with the data). Zones: 3003 Barrow Deeps, 3002 Hyjal, 3001 Onyxia. `PDZ` = all damage, `PDZB` = `metric=bossdps`. `RAID[z].ref` / `REFB[z]` = parse-weighted median average = Score 100.
- All 20 DPS specs. `K[id]` has `r` role (M melee, C caster, H hunter) and `cl` class key for non-base specs (class buffs come from any spec of the class via `idc()`; Trueshot only from MM `hun`, Leader of the Pack from Feral `fer`, Moonkin from Balance `bal`).
- Tanks & healers: cards with steppers (`sup`). Min 1 tank, 2 healers; each takes a DPS seat (DPS seats = raid size − support). Defaults `SUPD` = most common setup in ranked boss kills: 10: Prot Pal + Holy Priest + Resto Shaman (1/2/7); 20: Prot War + Prot Pal, 2 Priests, Resto Druid, Resto Shaman (2/4/14); 40: 2 Prot War + Prot Pal, 3 Priests, 2 Druids, 2 Shamans, 2 Holy Pal (3/9/28). Support providers are index −2 and get credit before DPS of the same class.
- Unbuffed = parse ÷ `full(role)` (every buff once; Moonkin and Faerie Fire excluded because they don't stack with LotP / Recklessness). In raid = unbuffed × buffs present.
- Buffs multiply. Each seat's buff part `1−1/∏(1+c)` is split by `ln(1+c)` so shares add up exactly (adding c/(1+c) per buff overcounts).
- Buff values: `BUFFS` (shared with analysis.js, roles M/H/C/T) + calculator-only averages in `CO` (M/H/C): Windfury .079/.021 (measured), Grace of Air .097/.128, SoE .035, LotP & Moonkin .025/.025/.012 (exclusive, one Druid aura counts), Faerie Fire .07 (not with Recklessness), CoE C .10, CoR .095, Battle Shout .09 M, Sunder .30 (5×450 armor vs 3731), Might .087 M/T, Kings .04 M/H/T, .01 C, Trueshot H .05, Arcane Brilliance C .003, Mark of the Wild .021/.017/.001 (T .021; healer/tank Druid first, else first DPS Druid). One Air totem per Shaman. One curse per Warlock (best choice; Recklessness valued only over Faerie Fire, and its credit is split so the part Faerie Fire would give stays with the Druid).
- WoW Forever specifics (verified): totems, Battle Shout, Trueshot, LotP, Moonkin are raid-wide. Live tooltips: LotP and Moonkin both 3% crit to everything; owner decided they're exclusive. Faerie Fire doesn't stack with Recklessness (Onyxia logs).
- Raid compositions (replace the old presets and Best raid): hill-climb over all specs from fixed starts; one fold-out "Top 10 DPS compositions for your tanks & healers", rows clickable, four marked: balanced (default, most classes then specs within 5% of the highest), best, melee-heavy, caster-heavy (most melee/casters within 5%). Default DPS seats = balanced; re-picked when raid/percentile/damage/support change, dropped on a hand edit; kept in the share link (`c=`). Rainbow list (`diverseRaids`): 10 best with one of each DPS class, searched when opened, for comparison. Tests set `window.NW_SYNC` so the search runs synchronously. At most 60% of the DPS seats (10-man) or half (20- and 40-man), rounded down, from one class (`classCap`).

## Decisions already made (don't re-ask; change only if the owner says so)

- Paladins: one Paladin buffs everyone he wants via Greater Blessings per class. 1st Paladin = Might on melee/tanks + Kings on Hunters/casters. 2nd Paladin = adds Kings on melee/tanks. A 3rd adds nothing for damage. Might and Kings can't both be on one player from one Paladin. Values: Might M/T .087; Kings M/H/T .04, C .01. Written out as `PALADINS` (role → blessing per Paladin) in both files. In the calculator the `CO` key "Blessing of Might" stands for the whole 1st Paladin and "Blessing of Kings" for the 2nd (built from `PALADINS` by `palCO()`; resulting M .087, H .04, C .01 / M .04).
- Shamans: one Air totem per Shaman (Windfury or Grace of Air), any spec, healers included. Totems are raid-wide in Forever.
- Warlocks: one curse per Warlock; page picks the better one. Curse of the Elements only boosts fire/frost/shadow/arcane.
- Druids: Leader of the Pack (Feral or talented bear) and Moonkin aura both 3% crit to everything on live Forever, and they're exclusive (owner's call; tooltips no longer say so, but 6% from two Druids isn't possible). Faerie Fire from any Druid; doesn't stack with Curse of Recklessness.
- Warriors: Battle Shout raid-wide, one needed. Sunder from whoever applied it (log) or the tank Warrior.
- Hunters: Trueshot Aura from Marksmanship only, raid-wide.
- Assumed buffs (not in Forever logs at all: Battle Shout, totems except Windfury, blessings, Trueshot, Arcane Brilliance, Mark of the Wild) go to the first player of the class and are labelled "assumed".
- Mana, healing, tanking: not counted, on purpose. Damage only.
- Defaults: 75th percentile, bosses-only damage, most common tank/healer setup per raid, Real DPS view (Score optional; 100 = raid's average median player).
- No sims, ever. Logs or spell values only.

## Log checker model (analysis.js)

- Windfury: its own damage line, whole hit credited to the first Shaman.
- LotP/Moonkin: per-hit buff IDs 24932 / 24907; credit to the Druid of that spec who has it on own hits; only one of the two counts per hit.
- Armor: WCL `unmitigatedAmount` is before armor and before crits; bleeds ignore armor. Use only normal hits (ratio < 0.999) of abilities that aren't ≥90% armor-ignoring. K = 5882.5 (level 60). Boss base armor = median of `K/kept − K + removed` over armor states (Sunder 450/stack, FF 505, CoR 640). Measured 3735 Bandalar, 3828 Chillhowl, 3907 Onyxia ≈ 3731 classic. Gain per hit = kept(state)/kept(base) − 1, split between debuffs by armor removed.
- CoE only on fire/frost/shadow/arcane (school mask 4|16|32|64).
- Assumed (not in logs at all, checked Buffs and Casts tabs): Battle Shout, GoA, SoE, Might, Kings, Trueshot, Arcane Brilliance, Mark of the Wild → credited to the first (or second) player of the class, labelled "assumed". Blessings follow `PALADINS`: 1st Paladin in the log gives Might to M/T and Kings to H/C, 2nd gives Kings to M/T.
- Breakdown shows provider names (`recvBy`). "DPS only" toggle off by default. Sortable columns.
- Test reports: ZV3m82wGgCbQyx9A fight 1 (Hyjal Bandalar, example button), pVFc1zkCqPQmZ6A8 (Barrow Deeps, 2 Enh), hLj7AYdk19FyZJKX fight 4 (Onyxia with CoR+FF+Sunder).

## Known limits / open ideas

- Calculator applies armor debuffs to all melee damage; logs show bleeds (Sub Rogue: Death Mark, Rupture, Garrote) ignore armor. Per-spec armor-affected share not modelled yet.
- Curses apply to one target; all-damage stats include AoE on adds (one reason bosses-only is default).
- Hemorrhage, Judgement of the Crusader, Stormstrike, healer mana/healing, tanking: not counted.
- CSP is report-only; switch to enforcing once the browser console shows no violations on the live site (GTM may load more hosts).

## Testing

`npm test` (Node's built-in test runner; jsdom, a dev dependency, loads the calculator page; the server itself still has no npm deps). Tests in `test/`:
- `calculator.test.js`: raid total preserved on random raids, no self-credit, `full()`, provider rules (Shamans, Warlocks, CoR vs FF, Druids, Warriors, Paladins, Trueshot), every raid/damage/percentile loads, totals snapshot (`test/fixtures/calculator-totals.json`) and the three reference totals. Uses `window.NetWorthCalc` (test handle at the end of the page script; `set()` the raid before `assign()`/`state()`).
- `log.test.js`: Σ meter = Σ net on random synthetic fights (`test/fight.js`), exact buff-part split, no self-credit, Paladins, LotP order and exclusivity, Windfury, CoE schools, armor/Sunder, synthetic snapshot, and real fights in `test/fixtures/fights/*.json.gz` (saved with `scripts/save-fight.js`, needs a server with a key).
- `buffs.test.js`: runs `scripts/check-buffs.js`.
- `joke.test.js`: `/api/joke` against a local stand-in for the Claude API (headers, model, allowlist, no key / refusal → 503).
Intended number changes: `npm run test:update`, and say why in the pull request. The GitHub check `.github/workflows/test.yml` runs on every pull request.

Also useful by hand: jsdom/Playwright scripts that load `public/index.html`, click raid cards / percentile / steppers / the top 10 list and read `#hTot`, `#rank`, `#supCnt`; node checks that Σ meter = Σ net in `analysis.js`; headless Chrome screenshots for layout. Always check: no console errors, totals add up, all three raids load, `node scripts/check-buffs.js` passes. Reference totals (bosses only, 75th, default setup): Barrow Deeps 3,759, Hyjal 9,699, Onyxia 12,840 (Balanced composition); a change that moves them must say why.

When changing calculator math without meaning to change numbers: load an old and a new copy of `index.html`, run the same random raids through both with `window.NetWorthCalc` (`set()`, then `state()`), and compare. The totals snapshot catches most of it too.
