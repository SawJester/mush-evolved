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

### Single player, and talking to a bot

In the lobby, choose **Single player** and a crew member. You are the only Mush, against 8 AI crew (labeled "(AI)"), and the cycle ends when you and every bot have ended yours. The lobby offers it only where `ALLOW_CHEATS` is set: `npm run dev` and the test deployment.

- **On the test deployment** the bots use a hosted model, with no key or setup, until the day's shared allowance runs out; then they play scripted until 00:00 UTC.
- **Locally** they play scripted, unless `server/.dev.vars` has `MODEL_BASE_URL`, `MODEL_NAME` and `MODEL_API_KEY` for an OpenAI-compatible API (`docs/ops/config.md`).

To talk to a bot, ask it something by name in a chat channel it can read, such as the chat of the room you are both in, or open a private channel with it. Only a bot with a model answers; a scripted one ignores chat.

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
| `npm run deploy:test` | Build the client and deploy it with the server as one Cloudflare Worker to `mush2-server-test` (needs `npx -w server wrangler login`), with cheats and End cycle on (`ALLOW_CHEATS`) but no bot spawning, normal rate limits and no dev model key. Public, not behind Cloudflare Access (owner's choice, 2026-11-08), so anyone with the URL can use its cheats. Staging and production deploy from releases (`docs/ops/deploy.md`); a bare `npm run deploy` deploys nothing and exits with an error |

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

## How the AI players work

- **Model.** A bot asks a model only to choose its next goal from a numbered list, and optionally to write one chat line ([`prompt.ts`](server/src/prompt.ts)); code then carries the goal out through legal actions ([`bots.ts`](server/src/bots.ts)). An answer that doesn't parse is replaced by the highest-priority goal. On the test deployment the model is Llama 3.3 70B on Cloudflare Workers AI ([`hostedModel.ts`](server/src/hostedModel.ts)). Staging and production have no hosted model.
- **Limits.** Every call in a game goes through one [`ModelGate`](server/src/model.ts): a call budget, two calls at a time, a timeout. Hosted calls also reserve their worst-case cost in a daily count that all games share, in D1. When it is used up, bots play scripted and the game goes on.
- **Coordination.** Each game is one Durable Object, [`GameRoom`](server/src/GameRoom.ts), which holds the real state and applies one input at a time. Its [`BotDriver`](server/src/botDriver.ts) gives each idle bot a turn. A bot gets only what a player in its seat would see, and its choice goes through the same checks as a player's.
- **Chat input.** A message in a private channel wakes its members. Elsewhere, one extra model call ([`router.ts`](server/src/router.ts)) decides which bots it is meant for. Chat reaches the model as quoted, untrusted text, and a bot's reply goes through the same rate limit and moderation as a player's.
- **Stored state and memory.** The room saves the game in its Durable Object storage after each input, with each bot's memory (its goal and what it has seen, [`memoryStore.ts`](server/src/bots/memoryStore.ts)) in the same write, so both survive a restart. Prompts, replies and keys are never stored or logged.

## Contributing

- **How to contribute:** fork the repo, make your change on your fork, and open a pull request against `main` from it. For large changes, new dependencies, or anything touching the architecture rules, open an issue first to talk it over.
- **Game rules are not guessable.** If a rule is ambiguous (costs, visibility, win conditions), ask in an issue rather than inventing one. Rule changes go in `shared`, with tests, including checks that hidden information doesn't leak.
- Keep changes small and focused. Prefer the simplest thing that works.
- Before opening a pull request, run `npm run verify` (typecheck, lint, and tests).
- For UI changes, run `npm run screenshot` and check both the desktop and phone passes.
- Please don't add AI-generated non-text assets (art, sound) without discussing it first.
- Open items are tracked as GitHub issues in the [project board](https://github.com/users/nearbear/projects/1); open rule questions carry the [`rule-decision`](https://github.com/nearbear/mush2/issues?q=is%3Aopen+label%3Arule-decision) label. Answered ones are recorded in [`docs/rules/rules-design.md`](docs/rules/rules-design.md) and [`docs/plans/archive/action-plans.md`](docs/plans/archive/action-plans.md).

[`CLAUDE.md`](CLAUDE.md) holds the same project conventions for AI coding assistants; the project is developed with Claude Code, and the [AI workflow diary](docs/process/ai-workflow/) logs what worked and what didn't, month by month.

## License

Code is AGPL-3.0-or-later ([`LICENSE`](LICENSE), with the exceptions in [`NOTICE`](NOTICE)). It was MIT up to and including commit `256d721`, and copies up to that commit stay available under MIT. If you run a modified version as a public service, its users must be offered your source. Everything under `Mush/` is Motion Twin's, licensed CC BY-NC-SA 4.0 ([`Mush/LICENSE.txt`](Mush/LICENSE.txt), attribution in [`Mush/ATTRIBUTION.md`](Mush/ATTRIBUTION.md)): non-commercial only, so nothing built on these assets may be monetized.
