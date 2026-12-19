# Class net worth (WoW Forever)

**Live:** https://forevernetworth.grizmin.org

Damage meters show who swung the sword, not who made it hit that hard. This page splits every player's damage into what they did themselves and what other players' buffs added, and gives that part to whoever brought the buff. Nothing is added or removed: the raid total stays the same.

- **Calculator** (`/`): pick a raid (Barrow Deeps 10, Hyjal Summit 20, Onyxia's Lair 40), a DPS percentile, tanks and healers, and the DPS seats. See each spec's net worth and the raid's total DPS.
- **Check your own log** (`/log.html`): paste a WoW Forever Warcraft Logs report and see every player's net worth for a boss kill.

This is a fan project. It isn't affiliated with Blizzard or Warcraft Logs. Bugs are expected; please report them.

## Where the numbers come from

Everything is either **measured** from public Warcraft Logs data or **calculated** from spell values. No simulations.

| What | Source |
|---|---|
| Spec DPS (median, 75th, 95th; all damage or bosses only) | Warcraft Logs Forever zone statistics, per raid, last 2 weeks |
| Windfury | Measured: its extra attacks are a separate damage line |
| Armor debuffs (Sunder, Faerie Fire, Recklessness) | Measured: Warcraft Logs records each hit before armor, which gives the boss's armor at every hit. Fits Sunder 450 per stack, Faerie Fire 505, Recklessness 640; Faerie Fire doesn't stack with Recklessness |
| Leader of the Pack / Moonkin aura | Measured per hit in the log checker (the buff list on each hit) |
| Curses, blessings, shouts, totems, Trueshot, Arcane Brilliance, Mark of the Wild | Calculated from spell values (logs don't record most of these on hits) |
| Default tanks/healers per raid | Most common setup in boss kills from reports on the Warcraft Logs rankings |

The full list, with every value, is on the page under "How it's calculated". The reasoning behind every number is in [`docs/model.md`](docs/model.md).

## How the math works

- Parses come from raids that already have buffs, so a player's **unbuffed** DPS = parse ÷ all the buffs that reach their role.
- In your raid: DPS = unbuffed × the buffs your raid actually has.
- Buffs multiply. Each hit's buff part, `1 − 1/∏(1+g)`, is split between the buffs in proportion to `ln(1+g)`, so the shares add up exactly.
- **Net worth = own DPS − what came from others' buffs + what your buffs gave others.**

Code:
- `public/index.html`: calculator, all data and math in one file (`CO` buff values, `PDZ`/`PDZB` spec DPS, `assign()` who provides what, `state()` the split)
- `public/analysis.js`: log checker math (runs in the browser)
- `public/log.html`: log checker UI
- `server.js`: serves the pages and proxies the Warcraft Logs API (keeps the key on the server, 1-hour cache, rate limit)

## Run it yourself

Requires Docker (or Node 22).

1. Create a Warcraft Logs API client at https://forever.warcraftlogs.com/api/clients/ (any name; redirect URL can stay blank).
2. `cp .env.example .env` and fill in `WCL_CLIENT_ID` and `WCL_CLIENT_SECRET`. Optional: `ANTHROPIC_API_KEY` for AI-written class jokes (without it the page uses its own jokes). **Never commit `.env`.**
3. `docker compose up -d --build`, then open http://localhost:8085

Without `.env` the calculator still works; only the log checker is off.

Without Docker: `node server.js` (reads `WCL_CLIENT_ID`, `WCL_CLIENT_SECRET`, `PORT` from the environment).

Optional setting: `CACHE_MB` (memory for cached Warcraft Logs results, default 100).

The Docker build inserts the site's Google tag (`GA_ID` build arg in `docker-compose.yml`). Change or remove it for your own copy.

## Versions

The current version is in `VERSION` and is shown in the page footer. Every change goes in `CHANGELOG.md` under *Unreleased*. To release: move those entries under a new version heading, bump `VERSION` (semantic versioning), and tag the commit `vX.Y.Z`. The Docker image is also tagged with the version.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security problems: [SECURITY.md](SECURITY.md).


- **Bug?** Open an issue with the *Bug* template.
- **Wrong number?** Use the *Data fix* template and include a Warcraft Logs report that shows it. Logs beat opinions.
- Pull requests are welcome. Keep the page a single file, and keep every value labelled measured or calculated.
- Run the tests before a pull request: `npm install`, then `npm test`. They check the rules that must always hold (the raid total never changes, nobody is credited for their own buff, who provides which buff) and compare the page's totals with saved snapshots. If you change the numbers on purpose, run `npm run test:update` and say why in the pull request. The same tests run on every pull request.
- The buff table is written in both `public/index.html` and `public/analysis.js` (the calculator stays one self-contained file). If you change a buff value, change both and run `node scripts/check-buffs.js`.
- Add a line to `CHANGELOG.md` under *Unreleased* for every change.

## AI disclosure

The idea, the model and the checking against real logs are mine. Claude helped write the code and pull data from Warcraft Logs. The small class icons are AI-made.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use is not permitted.
