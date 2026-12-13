# Rollback

How to roll back a bad deploy on `production`, `staging`, or `test` (#129). Every command below runs from `server/` unless noted, and passes `--env production`, `--env staging` or `--env test`. Never omit `--env`: the top level of `server/wrangler.jsonc` is local dev only.

Rollback is the one way production changes without going through staging (`deploy.md`, "Releases"): the version you roll back to already ran in production.

| Component | Reverts with `wrangler rollback`? | Notes |
| --- | --- | --- |
| Worker code & static assets (`web/dist`) | Yes | Bundled in the Worker version and reverted together. |
| Plain `vars` (`RULES_VERSION`, `ALLOW_CHEATS`) | Yes | Reverts to the target version's values. |
| Worker secrets (`config.md`) | No (kept) | Current secrets stay attached; a rollback fails if a secret the old version needed was deleted. |
| D1 schema & data (`d1-runbook.md`) | No | Usually left alone; use D1 Time Travel only when needed (see below). |
| Durable Object storage (`GameRoom`, `Matchmaker`) | No | Rooms restart on the older code and load their current snapshot. |
| R2 replay buckets (`r2.md`) | No | Finished-game replays only; normally untouched on rollback. |

## 1. Check before rolling back

List recent deployments and inspect the currently live version and the version you want to roll back to:

```sh
cd server
npx wrangler deployments list --env production   # or --env staging, --env test
npx wrangler versions view <version-id> --env production   # check RULES_VERSION (the commit hash) and Tag (the release)
```

Before running `wrangler rollback`, check two things:

- **`STATE_VERSION` did not change** between the target version's `RULES_VERSION` and the currently deployed `RULES_VERSION` (`deploy.md`):

  ```sh
  git log -p -S STATE_VERSION -- shared/src/normalizeState.ts <target-commit>..<live-commit>
  ```

  If `STATE_VERSION` was bumped in the bad deploy, **do not roll back across it**: any room that already wrote a snapshot under the newer version will be refused as `UNAVAILABLE` by the older build until a newer build is deployed again. Fix forward instead. Logic changes and additive fields (no `STATE_VERSION` bump) roll back safely.
- **No new Durable Object migration** in `server/wrangler.jsonc` (`migrations`) was part of the deploy; `wrangler rollback` cannot cross a DO migration.

## 2. Roll back the Worker

From `server/`:

```sh
# Production
npx wrangler rollback --env production -m "why we are rolling back"

# Staging
npx wrangler rollback --env staging -m "why we are rolling back"

# Test
npx wrangler rollback --env test -m "why we are rolling back"
```

By default, `wrangler rollback` targets the previous version and prompts for confirmation. To roll back further (up to the 10 most recent versions shown by `wrangler versions list`), pass the `<version-id>` explicitly:

```sh
npx wrangler rollback <version-id> --env staging -m "why we are rolling back"
```

Rolling back creates a new deployment pointing at the chosen version and restarts every running Durable Object room on that code. Connected players reconnect and any action under way or queued is dropped (players press again), the same as a normal deploy.

### If `wrangler rollback` cannot be used

If the last known-good build is older than the 10 versions wrangler retains, or a binding/config change blocks `wrangler rollback`, check out the known-good release in a clean temporary git worktree and deploy it from there with the deploy script, which checks that the checkout is exactly that tag and labels the Worker version with it:

```sh
git worktree add ../mush2-rollback <release>   # e.g. 2026.12.12
cd ../mush2-rollback && npm ci
node tools/src/ops/deploy.ts --env production --tag <release>   # or --env staging; test: npm run deploy:test
```

This is the emergency path, done by hand with your own wrangler login. D1 skips migrations that are already recorded in `d1_migrations`. Remove the worktree afterwards (`git worktree remove ../mush2-rollback`).

## 3. D1: leave it alone unless data or schema broke

**In most bad deploys, do not roll back D1.** Migrations are append-only and expand-then-contract (`d1-runbook.md`), so adding a table, index, or nullable/defaulted column is safe to leave in place while the previous Worker runs. Leaving D1 alone preserves every account, session, rename, setup, and finished game written since the deploy, and avoids Durable Object drift.

**Roll back D1 only if** the bad deploy corrupted or deleted D1 rows, or shipped a non-backward-compatible migration that breaks the rolled-back Worker.

When you do need to roll back D1, use **D1 Time Travel** (`d1-runbook.md`) **after** rolling back the Worker (so the bad code stops writing):

1. Save the current bookmark first so the restore itself can be undone:

   ```sh
   cd server
   npx wrangler d1 time-travel info mush2-production --env production   # or mush2-staging --env staging, mush2-test --env test
   ```

2. Find the bookmark for a moment just before the bad deploy:

   ```sh
   npx wrangler d1 time-travel info mush2-production --env production --timestamp="2026-11-22T17:30:00+00:00"
   ```

3. Restore to that bookmark (save the undo bookmark wrangler prints):

   ```sh
   npx wrangler d1 time-travel restore mush2-production --env production --bookmark=<bookmark>
   ```

4. Account for the Durable Object drift documented in `d1-runbook.md` (`account_ships`, accounts/identities created after that timestamp, sessions, and renames). Restoring D1 also restores `d1_migrations` to that point, so the next deploy will re-apply any migrations after it.

## 4. Verify and follow up

1. Confirm the active deployment and `RULES_VERSION`:

   ```sh
   cd server # Use the appropriate command below

   npx wrangler deployments list --env test
   npx wrangler deployments list --env staging
   npx wrangler deployments list --env production
   ```

2. Watch logs for errors or `UNAVAILABLE` rooms (`observability.md`): check Workers Logs in the Cloudflare dashboard or run `npx wrangler tail --env <production|staging|test>`.
3. Check running ships: `npm run ships -- --env <production|staging|test>`.
4. Smoke-test the deployment in a browser (client loads, lobby and game socket connect).
5. Revert or fix the bad commit on `main` so the next release does not re-ship it.

