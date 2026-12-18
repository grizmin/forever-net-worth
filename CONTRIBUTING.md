# Contributing

Thanks for helping. Bug reports and number fixes matter most: commenters check these numbers against their own logs.

## Report something

- **Bug:** open an issue with the *Bug* template.
- **Wrong number:** use the *Data fix* template and include a public Warcraft Logs report that shows it. Logs beat opinions.
- **Security problem:** don't open a public issue; see [SECURITY.md](SECURITY.md).

## Before you change a number

Read [docs/model.md](docs/model.md). It has the reasoning behind every value, what is measured and what is calculated, and the decisions that are already made. If code and that file disagree, one of them is a bug: fix the code or update the file in the same pull request.

Project rules:

- No data from sims. Every value is measured (from logs or Warcraft Logs statistics) or calculated (from spell values), and labelled that way on the page.
- The raid total never changes: damage only moves to whoever caused it.
- `public/index.html` stays one self-contained file (it's also published on its own).
- Keep the dark style and the original class emblems (no Blizzard or Warcraft Logs icons).

## Run it

Node 22. `node server.js` serves the pages on port 80 (`PORT=8085 node server.js` for another port). The log checker needs a Warcraft Logs API key in `.env`; see the README.

## Tests

```
npm install
npm test
```

The tests check the rules that must always hold (raid total preserved, no credit for your own buff, who provides which buff), load every raid and setting, and compare totals with saved snapshots. If you change numbers on purpose, run `npm run test:update` and say why in the pull request. The same tests run on every pull request.

If you change a buff value, change it in both `public/index.html` and `public/analysis.js` (`BUFFS`, `PALADINS`); a test checks they match.

## Pull requests

- One topic per pull request.
- Add a line to `CHANGELOG.md` under *Unreleased*.
- For a number change: what changed, why, and a log or patch note that backs it.
- By contributing you agree your contribution is under the project's license ([PolyForm Noncommercial 1.0.0](LICENSE)).
