# Changelog

All notable changes to this project are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).
The current version is in the `VERSION` file.

## [Unreleased]

### Added
- Spec chart opens on the damage meter view: meter DPS, sorted like Warcraft Logs, with the part each other player's buff adds in the giver's class colour. "Net worth" button switches to own DPS + buffs given; each view shows the other number under the main one.

### Added
- Spec row details: a "How your damage is composed" table from meter DPS, minus each buff other players give it (with % and who gives it), to own DPS.
- On the Druid who gives Faerie Fire, Curse of Recklessness shows only what it adds over that Faerie Fire (+2.3%), matching its DPS.

### Fixed
- Healer Shamans get Strength of Earth and totem credit before DPS Shamans, and a tank or healer Druid gets Faerie Fire before DPS Druids, as the model says (tanks and healers first).
- A Druid was credited for Faerie Fire on his own damage when a Warlock used Curse of Recklessness. That part now stays in his own DPS. Raid totals don't change.
- "Not in your raid" rows and "next": worth = own DPS + only buffs the raid doesn't have yet. Before, a buff a tank or healer already gave (e.g. Grace of Air from a healer Shaman) was counted again when its credit moved to the new player, so an Elemental Shaman showed 1,100 DPS while adding it raised the raid total by 489.
- Log checker: "above 95th" cells no longer pick up the page header's style (taller rows with a dark box).
- Calculator: a player's own DPS now leaves out what other players' buffs added (as `docs/model.md` and the log checker define it). Before, buffs were counted twice, on the player who got them and on the one who gave them, so the cards added up to more than the raid total (Hyjal default: 11,163 vs 9,699). Raid totals are unchanged; melee who receive many buffs show lower own DPS.
- Spec rows: every player of a spec who gives buffs gets a row (e.g. 2nd Enhancement Shaman with Grace of Air, 2nd Warlock with Curse of Recklessness), so no buff is missing from the chart.
- "In your raid" spec rows show the first player of each spec (as on its seat card), not the average, so a 2nd or 3rd Druid no longer seems to shrink the Druid buffs.
- Spec list, "In your raid": each spec shows what its players actually give (same as their seat cards), so buffs a 2nd player of the class would also give (e.g. Arcane Brilliance with two Mages) are no longer hidden; small buff parts get a visible bar.
- Class buff cards: Mage (Arcane Brilliance), Hunter (Trueshot Aura) and Mark of the Wild on the Druid card.
- GitHub button lines up with the page content on wide screens.
- Tests: `npm run test:update` no longer empties the totals snapshot.
- Log checker: when the log can't tell which Druid had Leader of the Pack, the tank Druid gets the credit before a Feral, as in the calculator.
- Log checker: with one Paladin, Hunters and casters now get Blessing of Kings from that Paladin (Greater Blessings per class), as the calculator already assumed. With two Paladins, Kings on Hunters and casters is credited to the 1st Paladin, Kings on melee and tanks to the 2nd.
- Server: the rate limit uses the connection's address, not the `X-Forwarded-For` header, which visitors can fake.
- Server: a malformed request URL no longer crashes the server.
- Server: requests to Warcraft Logs time out after 20 seconds and return a clear error (504).
- Server: the per-visitor rate-limit list no longer grows forever, and the result cache is limited by size (100 MB by default) instead of by count.
- Server: the file check no longer accepts folders next to `public/` whose names start with `public`.

### Added
- Log checker: "Compare with 50th / 75th / 95th percentile" button. Shows each DPS player's spec numbers for that raid (the calculator's Warcraft Logs data, read from its page) and where the player lands between them; below 50th or above 95th is shown as such, not extrapolated.
- "Show the math": click a spec row, then the small button, to see every step from the Warcraft Logs number to the worth shown (unbuffed DPS, buffs received and who gives them, buffs given).
- Spec bars show each buff as its own segment (lighter/darker shade of the class color); hover a segment for its value, click a row for the full breakdown with DPS and share.
- Link preview image (og.png) shows the current page with the Top 10 and Rainbow lists, the spec list, tanks & healers and DPS seats (20-man).
- Calculator: the spec list (step 2) is split into "In your raid" (with a 2× style count) and "Not in your raid" (dimmed: what one would be worth if you swapped it in).
- Calculator: "Rainbow" list under the Top 10 button: the 10 best raids with one of each DPS class (every seat a different class when there are no more seats than classes, as in 10-man; else every class at least once), each with how far it is below the best raid for the same tanks and healers. Click a row to use it. For comparison only.
- Calculator: tanks & healers take about half the height: smaller cards, tanks and healers side by side on wide screens, one-line buff text; the non-damage buffs moved to the card tooltip.
- Calculator: "Top 10 DPS compositions for your tanks & healers": one fold-out list, found for the current tanks and healers and found again when the raid, percentile, damage option or tanks and healers change. Four are marked: balanced (most classes, the default), best (highest total), melee-heavy and caster-heavy (most melee / casters), each within 5% of the best. Click a row to use it (rows highlight on hover; keyboard works too); the list closes. It replaces the fixed presets and the Best raid button. In 20- and 40-man the list skips raids that differ from a better one in only 1–2 seats. The chosen composition is kept in the share link. The list is a large, shiny accent button at the top of step 4 (pink twinkling sparkles, light sweep and soft glow; off with reduced motion), always there; with hand-picked seats it is searched when you open it.
- Calculator: the default raid is now the balanced composition, so the reference totals move (Barrow Deeps 2,852 → 3,759, Hyjal 8,996 → 9,699, Onyxia 11,397 → 12,840): the old default seats were a fixed melee preset, not a raid anyone would pick.
- Calculator: raid compositions in 10-man take at most 60% of the DPS seats from one class (4 of 7), so the best is no longer 7 Warlocks.
- Calculator: class names in the composition message and the list are shown in class colors.
- Calculator: on wide screens the spec list (step 2) follows you while you scroll through tanks, healers and DPS seats (no scrollbar of its own), and its header with the raid total stays at the top.
- Calculator: paste a Warcraft Logs link right at the top ("Check your own log"); it opens the log checker with the report loaded, or the example log when left empty. The log checker accepts `?report=<link>`.
- Mark of the Wild counts as a damage buff: melee +2.1%, Hunters +1.7%, casters +0.1% (calculated from +12 stats), credited to a healer or tank Druid first. Totals of raids with a Druid don't change; damage moves to the Druid. Raids without a Druid are a little lower.
- Calculator: copy or share a link to the current raid (raid, players, damage, seats, tanks and healers are kept in the link).
- GitHub link with the GitHub icon in the top right of both pages (icon only on phones).
- Privacy page (`/privacy.html`), linked from both pages' footers.
- `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, a pull request template, `CODEOWNERS` and Dependabot for GitHub Actions and npm.
- Paladin blessings are written out explicitly in both the calculator and the log checker (`BUFFS` and `PALADINS`), and `scripts/check-buffs.js` checks that the two tables match.
- Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`) and a report-only Content Security Policy.
- Setting `CACHE_MB`.
- Automated tests (`npm test`, Node's built-in runner, jsdom for the calculator page) and a GitHub check that runs them on every pull request. They check that the raid total never changes, that nobody is credited for their own buff, the provider rules in `docs/model.md`, and snapshots of the totals. `scripts/save-fight.js` saves real fights as test fixtures; the three test reports are saved, with their boss armor and every player's net worth.
- `scripts/refresh-dps.js`: checks the spec DPS on the page against a sample of public Warcraft Logs reports and flags specs more than 10% off. It never changes the numbers; they are still read by hand from the Warcraft Logs statistics page.
- `window.NetWorthCalc` in the calculator: a read-only handle for the tests.
- `docs/model.md`: the reasoning behind every number.

### Changed
- Log checker: boss kills are a table (pulled at, length, players, raid DPS once read) instead of a dropdown; clicking a kill loads it right away, and kills already read open instantly.
- Log checker: the percentile columns are always shown (no button).
- Calculator heading is now "DPS class net worth" (browser tab title and search text unchanged).
- Calculator: Best raid in 20- and 40-man takes at most half the DPS seats from one class.
- Calculator: "Most common setup" looks like the DPS presets; tanks and healers always list their non-damage buffs (Innervate, Demoralizing Shout, Devotion Aura, …).
- Calculator: numbered steps (pick a raid, see each spec, set tanks and healers, pick the DPS seats); tanks and healers come before the DPS seats, with a "Most common setup" button; plain labels on the switches (Percentile: Average 50th / Good 75th / Top 95th, Count damage on: Everything / Bosses only); the Real DPS / Score switch is a small toggle next to the spec list; tanks and healers have their own box, split into Tanks and Healers.
- Calculator: shorter intro under the title, with the date range of the DPS data; the Score note sits next to the Score switch.
- Search: page titles and descriptions say what the site is for (WoW Forever class DPS and buff value), structured data (WebSite, WebApplication, FAQ), a Common questions section, current sitemap dates, and gzip compression and image caching in the server.
- Page footer: links to the source on GitHub, bug reports, changelog and license, plus a not-affiliated notice and Warcraft Logs credit. Both pages also get a favicon, a canonical link and a theme color.
- Link preview image (`og.png`) shows the current page: raid cards, real DPS and the Barrow Deeps default raid.
- Identical API requests that arrive at the same time share one call to Warcraft Logs.

## [1.0.0] - 2026-12-19

### Added
- Calculator (`/`): spec net worth and raid DPS for Barrow Deeps 10, Hyjal Summit 20 and Onyxia's Lair 40.
- Log checker (`/log.html`): per-player net worth for a boss kill from a WoW Forever Warcraft Logs report.
- Server that serves the pages and proxies the Warcraft Logs API with caching and rate limiting.
- Docker image and GitHub Actions workflow that builds and pushes it.
- Version number shown in the page footer, linked to this changelog.

### Changed
- License switched to PolyForm Noncommercial 1.0.0.

[Unreleased]: https://github.com/grizmin/forever-net-worth/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/grizmin/forever-net-worth/releases/tag/v1.0.0
