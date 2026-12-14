# Mush: Evolved

A turn-based, browser-based social deduction game inspired by [Mush](https://github.com/motion-twin/WebGamesArchives) (Motion Twin) and [eMush](https://emush.eternaltwin.org/). Players wake up on a spaceship, a few of them are secretly infected, and the rest have to survive and unmask them.

It is a complete, playable game: matchmaking, a room-by-room ship, action points, inventory, infection, space combat, ship travel, chat, and a game end (return to Sol or travel to Eden, every human dead, or the ship destroyed) all work. It is not a full clone of the original's ruleset; the rules decided so far are in `docs/rules/rules-design.md`, and open rule questions are GitHub issues.

## Quick start

Requires **Node 24+**. On Windows, work inside WSL 1 or 2. If you installed Node with nvm, run `source ~/.nvm/nvm.sh` first in non-interactive shells.

```bash
npm install
npm run dev
```

This starts both halves:

- **Game server** (wrangler, local Durable Objects): <http://localhost:8787>
- **Web client** (Vite): <http://localhost:5173>. Open this in a browser.

These are the main checkout's ports; each git worktree gets its own offset so it can run beside them (`npm run ports` shows them).

Pick a ship (one per language), then a crew member. You are boarded onto that language's open ship, which waits in pre-selection until it fills or its deadline passes. On a local dev server (`npm run dev`, which passes `DEV_SERVER` and `ALLOW_CHEATS` to wrangler) the first join also seats log-parrot bots (labeled "(AI)") for every other character after about 8 seconds. This is test scaffolding: a deployed multiplayer ship has no bots, and bots are meant only for a single-player mode. To test with several humans, open more tabs before the bots arrive: each tab is a separate player. `ALLOW_CHEATS` turns on the cheat panel and End cycle; the test deployment sets it too, but never `DEV_SERVER`, which also loosens rate limits and enables the dev model key. Both come from the server's `dev` script, not `server/.dev.vars`, so a fresh clone needs no setup; `--var` overrides `.dev.vars`, so to try a server without them, run `npx wrangler dev` in `server/`.

Run the halves separately with `npm run dev -w server` and `npm run dev -w web`. The client always talks to its own origin: Vite proxies `/parties`, `/auth` and `/api` to wrangler (`MUSH2_SERVER_PORT`, default 8787), as the Worker serves both in production. To point the client at another server, copy `web/.env.example` to `web/.env` and set `VITE_PARTY_HOST`.

### Browser for tests and screenshots

`npm install` does not download a browser. The lobby test (`tools/tests/browser`, run by `npm run test:browser`) and `npm run screenshot` drive headless Chromium through Playwright, so install it once:

```bash
npx playwright install --with-deps chromium
```

`--with-deps` also installs the Linux libraries Chromium needs (it uses `sudo`, so it may ask for your password; on Windows or macOS you can drop the flag). Without this, `npm run test:browser` fails; plain `npm test` leaves the browser tests out. CI does the same in `.github/workflows/ci.yml`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run verify` | Typecheck, lint, and all tests in one call, quiet unless something fails |
| `npm run verify:web` | Typecheck, lint, `web` tests, and the build, for `web`-only changes |
| `npm test` | Vitest in `shared`, `tools`, `web`, and `server` (without the browser tests) |
| `npm run test:browser` | The browser tests (needs Chromium, see above) |
| `npm test -w shared -- rules.test.ts -t "name"` | One file or test while iterating |
| `npm run typecheck` | `tsc --noEmit` in every package |
| `npm run lint` | Biome (lint only), including import-boundary rules |
| `npm run build` | Production build of the web client |
| `npm run ports` | This checkout's dev-server ports |
| `npm run preview` | Build the client and serve the production build beside the local server (stop `npm run dev` first) |
| `npm run deploy:production` | Build the client and deploy it with the server as one Cloudflare Worker: production (needs `npx -w server wrangler login`). Being replaced by releases: staging deploys from a pushed release tag and production from promoting staging's release (`docs/ops/deploy.md`). A bare `npm run deploy` deploys nothing; it lists the targets and exits with an error |
| `npm run deploy:staging` | The same, to the `mush2-server-staging` Worker, with its own Durable Objects and secrets (set them with `wrangler secret put <NAME> --env staging`) |
| `npm run deploy:test` | The same, to the `mush2-server-test` Worker, with cheats and End cycle on (`ALLOW_CHEATS`) but no bot spawning, normal rate limits and no dev model key. Public, not behind Cloudflare Access (owner's choice, 2026-11-08), so anyone with the URL can use its cheats |

Sign-in needs Google and Discord OAuth apps and their secrets: see `docs/ops/sign-in.md`.

## Project layout

npm workspaces:

- `shared/`: pure game rules, types, wire protocol. Deterministic TypeScript with no I/O. Rules run headless and are unit tested.
- `server/`: [PartyServer](https://github.com/cloudflare/partykit) on Cloudflare Durable Objects. `Matchmaker` (one per language; boards each joiner onto that language's open ship) and `GameRoom` (one authoritative room per game), plus the bot interface.
- `web/`: React client (Vite, [Base UI](https://base-ui.com/), [PixiJS](https://pixijs.com/) for the isometric room) that renders a per-player view and sends intents.
- `tools/`: build-time scripts (ship layout converter, screenshot and contact-sheet helpers).
- `Mush/`: Motion Twin's original sources and art (see [License](#license)), exposed as the private package `@mush2/assets`.
- `docs/`: design notes. Start with [`docs/code-map/README.md`](docs/code-map/README.md) to find where things live, [`docs/rules/implemented-rules.md`](docs/rules/implemented-rules.md) for which rules exist, and [`docs/process/testing.md`](docs/process/testing.md) for what is and isn't covered.

## Architecture rules

Please read the architecture rules in [`CLAUDE.md`](CLAUDE.md) before changing code (server-authoritative state, pure rules, a thin view layer, mobile as first-class); pull requests that break them will need rework.

## Contributing

- **How to contribute:** fork the repo, make your change on your fork, and open a pull request against `main` from it. For large changes, new dependencies, or anything touching the architecture rules, open an issue first to talk it over.
- **Game rules are not guessable.** If a rule is ambiguous (costs, visibility, win conditions), ask in an issue rather than inventing one. Rule changes go in `shared`, with tests, including checks that hidden information doesn't leak.
- Keep changes small and focused. Prefer the simplest thing that works.
- Before opening a pull request, run `npm run verify` (typecheck, lint, and tests).
- For UI changes, run `npm run screenshot` and check both the desktop and phone passes.
- Please don't add AI-generated non-text assets (art, sound) without discussing it first.
- Open items are tracked as GitHub issues in the [project board](https://github.com/users/nearbear/projects/1); open rule questions carry the [`rule-decision`](https://github.com/nearbear/mush2/issues?q=is%3Aopen+label%3Arule-decision) label. Answered ones are recorded in [`docs/rules/rules-design.md`](docs/rules/rules-design.md) and [`docs/plans/archive/action-plans.md`](docs/plans/archive/action-plans.md).

[`CLAUDE.md`](CLAUDE.md) holds the same project conventions for AI coding assistants; the project is developed with Claude Code, and [`docs/process/ai-workflow.md`](docs/process/ai-workflow.md) logs what worked and what didn't.

## License

Code is AGPL-3.0-or-later ([`LICENSE`](LICENSE), with the exceptions in [`NOTICE`](NOTICE)). It was MIT up to and including commit `256d721`, and copies up to that commit stay available under MIT. If you run a modified version as a public service, its users must be offered your source. Everything under `Mush/` is Motion Twin's, licensed CC BY-NC-SA 4.0 ([`Mush/LICENSE.txt`](Mush/LICENSE.txt), attribution in [`Mush/ATTRIBUTION.md`](Mush/ATTRIBUTION.md)): non-commercial only, so nothing built on these assets may be monetized.
