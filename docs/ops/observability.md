# Observability

What the server is doing and what went wrong, for the operator only (plan: `docs/plans/observability.md`, issue #127). Moderators never get dashboard access.

## Logs (#430)

Workers Logs is on for production, staging and test (`"observability"` in `server/wrangler.jsonc`), so logs are stored and searchable in the Cloudflare dashboard (Workers & Pages > the Worker > Logs), not only while `wrangler tail` runs.

- **Query strings are redacted** (`redact_query_string: true`). This is required: the game socket's URL carries the seat token (`?token=`, read in `GameRoom.onConnect`). Never turn it off. Confirmed on staging (2026-11-14): a game socket's invocation entry shows the URL without its query string.
- **Every line comes from `server/src/log.ts`**: `logWarn(event, fields)` and `logError(event, fields)` write one JSON object per line, `{ "level", "event", ...fields }`, which the dashboard stores as fields. Biome's `noConsole` rejects any other `console.*` in `server/src/`.
- **`event` is a fixed list** (`LogEvent` in `log.ts`): a name per failure, such as `clock_failed`, `replay_copy_failed` or `model_call_failed`. The comments in `log.ts` group them by module. `UNAVAILABLE` (level `error`) is a ship whose snapshot this build can't read (`deploy.md`).
- **`fields` takes only known safe keys** (`LogFields`): `roomId`, `language`, `seat`, `status`, `attempt`, `page`, `stateVersion`, `storedVersion`, `code`, `kind`, `errorName`, `message`. Anything else doesn't compile (`server/src/log.typecheck.ts`).

### What must never be logged

Game state (roles, items, rooms, what a seat knows or did), chat or any player text, names, account or session IDs, tokens, keys, IPs, model prompts or replies.

- **Rule errors log their code only** (`code: "illegal_action"`); a `code` that isn't a bare snake_case code is replaced with `not_a_code`.
- **Infrastructure failures** (D1, R2, an RPC) may log their message (`failure(e)`). A model call logs only our own `ModelError` messages and the HTTP status, otherwise just the error's name (`failureName(e)`): anything else could carry the request. Errors thrown by rules or bot code (`bot_failed`, `chat_router_failed`) log their name only too, so a future error message quoting state can't reach the log.
- **An unreadable snapshot** logs the error's name and its message up to the first `": "` (`snapshotFailure(e)`): a normalizer's message names the stored value after it.
- **No private channel ids**: a missing chat page logs its page number only.

Adding a key to `LogFields` is a leak-review change: run the `leak-check` skill.

### Invocation logs: on (owner, 2026-11-14)

Each request the Worker runs gets an automatic entry. Checked on staging: Cloudflare redacts the `cookie` and `sec-websocket-key` headers. It keeps the client's IP (`cf-connecting-ip`, `x-real-ip`), its city, postal code, rough coordinates, network, user agent and TLS fingerprints, for the log retention period. That is personal data (IPs count under GDPR), kept briefly for security and abuse. The privacy page (`web/src/privacy/`, #966) says so, with the 7 days Workers Logs keeps them (Cloudflare's docs, read 2026-12-30). If a future entry shows a cookie, an `Authorization` header or a `?token=` in a URL, turn invocation logs off (`"logs": { "invocation_logs": false }`) until it is fixed.

### Issues view: on, as a backstop (owner, 2026-11-14)

`"issues": { "enabled": true }` on all three deployments (Worker > Observability > Issues). Tried on test: it groups **uncaught exceptions only** (five throws became one issue with five events, message and stack), not our `logError` lines. So it catches crashes `log.ts` never sees, such as a bug in the request handler or the cron, and shows how often each happens and since which version. It is not the error tracker: almost every known failure is caught and logged as a line, so alerts (#432, below) count our `level: "error"` lines, forwarded by the Tail Worker, plus uncaught exception names.

- An uncaught error's message and stack are stored unfiltered. Workers Logs stores the same text anyway, so Issues adds no new exposure, but no thrown message should quote game state.
- Not tried: whether a throw inside a Durable Object, or one PartyServer catches, appears there.

## Alerts (#432)

Discord is told when the error rate jumps, through Grafana Cloud (EU region, free tier). Decided by the owner 2026-11-26 and 2026-12-08.

- **Spike:** 10 or more `error` lines (ours and uncaught exceptions) in 5 minutes, per environment. **Quiet period:** 1 hour, so one incident sends one alert. `warn` lines are forwarded for context but don't count.
- **Environments:** production and staging alert. Test forwards (`env="test"`) but the rules leave it out.
- **Heartbeat:** every run of the daily cron sends one; no heartbeat for over 25 hours alerts, so a broken Tail Worker isn't mistaken for "no errors".

### The Tail Worker

`server/src/tail.ts`, one Worker per deployment (`server/tail/wrangler.jsonc`: `mush2-tail-production`, `-staging`, `-test`). Cloudflare hands it each finished invocation of the game Worker (`tail_consumers` in `server/wrangler.jsonc`), Durable Objects included (checked on staging 2026-12-08: Matchmaker and GameRoom fetch, GameRoom RPC and alarm). It runs after the invocation, off the request path, and sends one POST to Loki's push endpoint only when something is left, labelled `{ service="mush2", env, level }`.

What it forwards, and nothing else:

| What | `level` label | Line |
| --- | --- | --- |
| Our `log.ts` lines at `error` and `warn` | `error`, `warn` | `event` (must be in `LOG_EVENTS`) and the `LogFields` keys of the right type, every string cut to 200 characters |
| Uncaught exceptions | `error` | `event: "uncaught_exception"`, the exception's **name** and the entrypoint (`GameRoom`, `default`, …) |
| Logs Cloudflare cut (`truncated`) | `warn` | `event: "logs_truncated"` and the entrypoint |
| Each cron run | `info` | `event: "heartbeat"` and Cloudflare's outcome (`ok`, `exception`) |

**Never forwarded:** IPs, URLs, headers, account IDs, any other console output, an exception's message or stack. `tests/tail.test.ts` covers this. Nothing personal leaves Cloudflare; invocation logs stay on in Cloudflare as before. The privacy page (`web/src/privacy/`, #966) says that Grafana Labs gets error logs with no personal data.

A refused push throws, which shows in the Tail Worker's own Issues view; the missing heartbeat then raises the alert. Without `GRAFANA_USER` and `GRAFANA_TOKEN` it forwards nothing (`config.md`).

**Socket messages may arrive late.** GameRoom doesn't use hibernation, so each socket is one long `fetch` invocation, and a Tail Worker only gets it when it ends. A line logged while handling a socket message (`message_failed`, or `act_prepare_failed` from a player's input) probably reaches Grafana only when that socket closes, and a long socket can go over the per-invocation log limit (`logs_truncated`). Lines from alarms, RPCs, HTTP requests and the cron arrive within seconds. Not yet tested with a real line; if confirmed, either accept and keep this note or move GameRoom to hibernation (its own issue: it touches the `act()` invariants and in-memory model keys).

### Deploying

- The `deploy:*` scripts deploy the Tail Worker before the game Worker, which names it.
- **`tail_consumers` sticks:** removing it from `server/wrangler.jsonc` doesn't detach the Tail Worker (wrangler leaves the field out and Cloudflare keeps the old value). To detach, deploy with `"tail_consumers": []` or remove it in the dashboard.
- Secrets, once per Tail Worker: `npx wrangler secret put GRAFANA_USER --name mush2-tail-<env>` and the same for `GRAFANA_TOKEN`.

### Trying it: `POST /admin/test-errors`

With the deployment's `ADMIN_TOKEN` (`npm run init-admin-token -- --env <env>` sets it):

```bash
curl -X POST https://<worker>/admin/test-errors -H "Authorization: Bearer $(cat ~/.config/mush2/admin-token-staging)" \
  -H "Content-Type: application/json" -d '{"count": 10}'
```

It logs `count` (1 to 20) `test_error` lines at `error` level, or with `"level": "warn"` `test_warning` lines at `warn` level (forwarded with `level="warn"`, not counted by the spike rule); `"throw": true` then throws an uncaught exception (its name, `Error`, is what reaches Grafana). It touches no game, room or account.

### Grafana (set up by hand)

Alerting > Alert rules > New alert rule, in folder and evaluation group `mush2` (every 1m, pending period 0s).

- **Spike rule:** Loki data source, Code mode, query type **Instant**: `sum by (env) (count_over_time({service="mush2", env=~"production|staging", level="error"}[5m]))`, with Grafana's Threshold step set to **Is above 9** (the limit lives there, not in the query, so the alert can show the count). Preview only shows rows for errors in the last 5 minutes, so run a spike test first.
- **Heartbeat rule**, one per alerting environment: `absent_over_time({service="mush2", env="production", level="info"}[25h])`, threshold **Is above 0**.
- **No data → Normal** on both rules. With no errors (or while heartbeats arrive) the query returns no series, which Grafana's default would alert on.
- **Contact point:** Discord, one channel; group by `alertname`, `env`; repeat interval 1 hour. The message template carries the environment, the count and the event names (`sum by (env, event) (count_over_time({service="mush2", level="error"} | json [5m]))`).

### When nothing reaches Grafana

The Tail Worker has no invocation logs, so a failing push is easy to miss. Watch it live while sending a test spike: `npx wrangler tail mush2-tail-<env> --format json`. An exception `Loki push failed: 401` means the credentials are wrong. `GRAFANA_USER` must be the **Loki** user ID (Grafana Cloud portal > stack > Loki > Details), not the stack or Grafana instance ID, and the token needs `logs:write` on an access policy covering this stack (hit on staging 2026-12-12).

## Running ships (#431)

The `ships` table in D1 (`server/migrations/0005_ships.sql`, `server/src/shipStore.ts`) holds one row per ship running now: `room_id`, `language`, `single_player`, `seats`, `launched_at`. No player information.

- **Written at launch** by the room, without the game waiting on D1. A failed write logs `record_ship_failed` and is retried from the room's alarm with backoff; a room that restarts before the write was saved writes it again (idempotent). A ship that is already over by then writes nothing. Ships launched before this table existed write theirs on their next start.
- **Deleted when the game ends**, in the same D1 batch as its `games` row, so the table never holds a finished ship and needs no retention rule. A single-player game without an account has no `games` row; its ship row is deleted alone.
- **The daily cron** (`sweepRunning` in `shipSweep.ts`) asks each listed room whether it is still `running` and deletes the rows of those that aren't: retired by a `STATE_VERSION` bump, reclaimed, or crashed mid-launch. A room it can't ask keeps its row (`sweep_ask_failed`). A ship this build can't read (`UNAVAILABLE`) counts as running: a later build carries it on.

### `npm run ships -- --env <production|staging|test>`

Prints the running ships per language and mode, each with its room ID, signed-in players aboard (open `account_ships` rows) against seats, and launch time. It runs one fixed, read-only query through `wrangler d1 execute --remote` with your own wrangler login (`npx wrangler login`), so there is no web route to secure. It never prints account IDs or names.

- **Aboard counts signed-in players**: exact for multiplayer, which needs an account. Single player never boards, so it shows `-`.
- **A ship can be missing for a while** if its launch write failed: it appears once the room's retry succeeds.
- No cycle or phase yet (#434); a room ID is what to search for in the logs (`roomId`).

## Spend alerts and caps (#128)

Configured by the owner in the Cloudflare dashboard (2026-11-26). They cover the whole account, so `production`, `staging` and `test` share them. All amounts are on top of the $5/month Workers Paid base.

| What | Where to edit | Alerts | Hard cap |
| --- | --- | --- | --- |
| Budget alerts, every product (incl. D1, R2, Workers Logs) | Manage Account > Billing > Billable Usage > Create budget alert | $5, $15, $30 | none (email only) |
| Durable Objects | Manage Account > Billing > Spend limits | 50% ($25), 80% ($40) | $50 |
| Workers | Manage Account > Billing > Spend limits | 50% ($10), 80% ($16) | $20 |

Worst case with the caps: $5 + $50 + $20 = $75/month, as long as D1, R2 and Logs stay in their included allowances (they have no cap, only the budget alerts).

### When a hard cap trips

Not tried; this is what Cloudflare documents. Every environment stops together, since the caps are account-wide.

- **Workers cap**: requests fail with HTTP `1103`, so the site and the game sockets are down.
- **Durable Objects cap**: calls into rooms and the matchmaker are rejected and alarms stop, so ships stop ticking until the cap is raised or the month resets.

### When an alert fires

Open Billable Usage and find which product grew, then which environment: Workers requests and CPU, Durable Objects requests and duration, D1 rows read and written, R2 operations, Workers Logs events. Check the logs (above) for a loop or a burst of errors, and `npm run ships` for an unexpected number of running ships. No bot model spend is billed to the account: model bots are bring-your-own-key only.
