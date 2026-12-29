# Configuration and secrets

Every variable the server reads. Secrets never go in the repo. Locally they live in `server/.dev.vars` (gitignored); on a deployment, `npx wrangler secret put <NAME> --env <production|staging|test>` run in `server/` (always pass `--env`: the top level of `server/wrangler.jsonc` is local dev only). A deploy keeps them.

| Name | Kind | Where | Purpose |
| --- | --- | --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Secret | Every deployment; `.dev.vars` if testing real sign-in locally | Google sign-in (`sign-in.md`). Without both, `/auth/google/start` answers 503. |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Secret | Same | Discord sign-in. |
| `MODEL_API_KEY` | Secret | `.dev.vars` only, **never a deployment** | Dev key for model-backed bots with `DEV_SERVER`. Players bring their own key in single player (#216). |
| `MODEL_BASE_URL`, `MODEL_NAME`, `MODEL_BOTS` | Dev setting | `.dev.vars` only | OpenAI-compatible base URL, model name, and how many bots are model bots. |
| `AI` | Binding (`ai`) | `wrangler.jsonc`: **test only**, never staging or production | Workers AI, for single player's hosted model (#954, `server/src/hostedModel.ts`). No key. |
| `HOSTED_MODEL_DAILY_NEURONS` | Var | `wrangler.jsonc`: **test only** | Turns the hosted model on and caps it: the most Neurons all games together may use per UTC day. Must be under Workers AI's free 10,000 a day, or the hosted model stays off. A game day costs roughly 3,200 to 4,500 (measured 2026-12-29), about 1,800 of it in the first cycle, so 9,000 is two to three. Used so far: the day's row in D1's `hosted_model_usage`. |
| `DEV_SERVER` | Dev flag | Passed by `npm run dev`; never a deployment | Spawning bots from the Superkube during pre-selection, looser rate limits, the dev model key. |
| `ALLOW_CHEATS` | Var | `wrangler.jsonc`: test and local dev only | Cheats, End cycle, `/api/docs`, single player (the lobby hides it otherwise, via `/api/me`). |
| `SPECTATE_WITHOUT_LOGIN` | Var | `wrangler.jsonc`: local dev, test and staging, **never production** | Lets signed-out visitors watch a running ship (#845). Missing: watching needs a signed-in account. |
| `ADMIN_TOKEN` | Secret | Only where you want `/admin/` routes (set by `npm run retire-ships -- --env <env> --init`; `.dev.vars` for dev) | Bearer token for `POST /admin/retire-ships` and the operator's staff commands (`/admin/staff*`, `npm run staff`). Unset: no `/admin/` routes (404). |
| `GRAFANA_USER`, `GRAFANA_TOKEN` | Secret | Each Tail Worker (`mush2-tail-<env>`, `server/tail/`), one token per deployment | Grafana Cloud Loki user ID and a `logs:write` token (`observability.md`, #432). Without both, the Tail Worker forwards nothing and the heartbeat alert fires. |
| `DEPLOYMENT`, `LOKI_URL` | Var | `server/tail/wrangler.jsonc` | The `env` label and Loki's push endpoint. |
| `CYCLE_SECONDS` | Var | Optional, dev | Overrides the cycle length (`server/src/cycleClock.ts`). |
| `RULES_VERSION` | Var | `wrangler.jsonc`; deploy scripts set the commit hash | Stored in each game's replay record. |
| `PATCH_NOTES_RELEASE` | Var | Set by `deploy.ts` on releases with a wiki patch-notes section (#720) | Sent in `BuildMessage.release` so stale tabs' update toast links to that release's patch notes. |

CI separately needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets on the `test` GitHub environment (`deploy.md`). The rate limit bindings (`AUTH_LIMIT`, `SIGNUP_LIMIT`, `SETUP_POST_LIMIT`, `SOLO_LAUNCH_LIMIT`) are config in `wrangler.jsonc`, not secrets.

Use a separate OAuth app per provider for production; test, staging and local development may share one, since none has real users.
