# Deploys

Three Workers, each with the client as static assets and its own D1 database, R2 bucket for replays (`r2.md`; create the buckets before deploying) and Durable Object storage (`server/wrangler.jsonc`):

| Target | Worker | How it deploys |
| --- | --- | --- |
| Test | `mush2-server-test`, cheats on, public (not behind Cloudflare Access, by choice, 2026-11-08) | By hand, from any commit: `npm run deploy:test` |
| Staging | `mush2-server-staging` | Pushing a release tag (below) |
| Production | `mush2-server` | Promoting staging's release (below), after the owner approves |

Every deploy runs the same script, `tools/src/ops/deploy.ts`: the deploy guard (below), the build, that environment's Tail Worker (`observability.md`), its D1 migrations (`d1-runbook.md` says why they go first and must stay backward-compatible), then `wrangler deploy` with `RULES_VERSION` set to the commit hash and, for a release, `--tag <release>` on the Worker version. A release's build also gets `RELEASE_TAG`, which the site nav shows as the version (`web/vite.config.ts`).

## Releases (#702)

A release is an annotated git tag on a commit on `main`, named by date: `YYYY.MM.DD` for the day's first release, then `YYYY.MM.DD.2`, `YYYY.MM.DD.3`. Only releases reach staging and production. Any other tag deploys nothing. The workflow is `.github/workflows/release.yml`, and its checks are in `tools/src/ops/release.ts`.

**Release to staging:** `npm run release` (or `npm run release -- <commit>`; the default is HEAD). It fetches, refuses a commit that isn't on `origin/main` yet, picks today's next free tag (local date: `2026.12.12`, then `2026.12.12.2`, ...), shows the commit and the release notes, organized by Claude (see **Release notes** below), and once you answer `y` (`--yes` skips the question; `r` goes back to the plain list of `Changelog:` lines; `e` opens the new patch-notes section in `$VISUAL` or `$EDITOR`, nano if neither is set, then asks again, and the edited text is what gets committed and becomes the GitHub Release notes; `#` and `##` headings are refused because they would end the section, `###` is fine): if the range has `Changelog:` trailers, it prepends a `## <tag>` section to `wiki/src/content/docs/en/patch-notes.md`, commits that on `main`, tags the new commit, and pushes `main` and the tag together (`--atomic`) so the wiki ships with its own notes (#720; releasing an older commit with trailers is refused). When the range has no trailers, it adds no patch-notes section or commit and just tags and pushes `<commit>`. By hand, the same is:

```sh
git tag -a 2026.12.12 -m 2026.12.12 <commit>   # the day's next free tag
git push origin 2026.12.12
```

The workflow refuses a tag in the wrong format, a lightweight tag, or one whose commit is not on `origin/main`. It then runs CI (`ci.yml`) on the tagged commit and deploys it to staging. Once that deploy succeeds it creates the tag's GitHub Release, so a refused or failed tag has no Release. Two tag pushes queue: a running deploy is never cancelled, but a newer tag replaces one that is still waiting, and the replaced tag gets no deploy or Release (push it again to retry).

**Promote to production:** Actions tab > Release > Run workflow on `main`, or `gh workflow run Release`. It takes no input. The `resolve` job reads which release staging runs (`release.ts live --env staging`: the live Worker version's tag, which must be a release tag whose commit matches its `RULES_VERSION`) and names it in the run summary. The `promote-production` job then waits for the owner's approval of the `production` environment, checks out that tag and deploys it. If staging's live version has no release tag, promotion refuses and says to deploy a release to staging first.

**Which release is live:** `npx wrangler deployments list --env <staging|production>` (in `server/`) shows each version's tag, and `wrangler versions view <id>` shows its `RULES_VERSION`.

**Release notes:** player-facing changes since the previous release tag come from `Changelog:` lines in the commit messages, one bullet per line in commit order, with the text unchanged. When there are two or more, `npm run release` then asks Claude to organize them (`tools/src/ops/organizeNotes.ts`: the `claude` CLI with your login, no tools): it sorts them under `### Gameplay`, `UI/UX`, `Site`, `Bugfixes` and `Performance` (no headings for three bullets or fewer), merges lines about the same change, and covers small visual tweaks with one bullet. The script checks that every line is in exactly one bullet, keeps an unmerged line's own text, and lists each merged bullet with the lines it came from. It never leaves a change out; use `e` for that. If `claude` is missing, fails or gives an unusable answer, it says why and uses the plain list. With `--yes` the organized notes are published without a review. Any line starting with `Changelog:` counts, not only git's trailer block, because commits with a blank line between `Changelog:` and `Co-Authored-By:` (2026-12-17 to 18) have it outside the last paragraph, where `%(trailers)` doesn't see it (`release.ts notes <tag>`). Commits without the trailer (moderation/staff tools, refactors, tests, docs, tooling, DevOps) don't appear. The wiki's Patch notes page (`wiki/src/content/docs/en/patch-notes.md`, #720) gets one `## <tag>` section per release that has trailers (newest first; releases without trailers get no section), committed on `main` right before tagging so it deploys with the release; fr/es translations are added separately whenever someone gets to them. When a release has a section on that page, `deploy.ts` sets `PATCH_NOTES_RELEASE=<tag>` on the Worker so stale tabs' update toast links to that release's section. The GitHub Release gets `release.ts notes <tag>`: the tag's section of `patch-notes.md` as committed at the tag, so edits made at `npm run release` carry over, or else the `Changelog:` lines ("No gameplay changes in this release." when there are none, including releasing the same commit again). When to write a trailer and how is in the `wrap-up` skill. Write it as a real trailer anyway: a blank line between `Fixes #<n>` and the `Changelog:` line, and the attribution on the next line with no blank line before it. For a contributor's PR, put the trailer in the merge commit message. To fix a wrong line before the push, answer `e` at `npm run release`; after the push, edit the GitHub Release text and `patch-notes.md`.

**A game-version change:** `npm run release` compares `STATE_VERSION` and `MIN_STATE_VERSION` at the commit with the previous release (what staging normally runs). When either moved, it prints what changes and asks you to type `staging` (`--allow-version-change` with `--yes`), then adds `Allow-Version-Change: staging from <state>/<min>` to the tag's message. The deploy guard (`--tag`) accepts that line only on staging and only while staging still runs those exact versions, so the staging deploy goes through without the variable. Otherwise (production, a tag without the line, or staging running something else), without a terminal the guard stops unless `ALLOW_VERSION_CHANGE` names the environment. Set it as a repository variable, re-run only the failed job (the jobs before it don't re-run), then delete it. The deploy jobs warn while it is set.

```sh
gh variable set ALLOW_VERSION_CHANGE --body staging   # or production
gh run rerun <run-id> --failed
gh variable delete ALLOW_VERSION_CHANGE
```

**The first production deploy** goes through this flow too, so production never runs an untagged version. The `mush2-server` Worker doesn't exist yet, so the guard can't read what is live and stops: set `ALLOW_VERSION_CHANGE=production` for that run. Set its Worker secrets after it exists (`sign-in.md`, `config.md`).

### Setup (once)

- **GitHub environments** (Settings > Environments):
  - `staging`: secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Deployment branches and tags: the release tag pattern `20*` and the branch `main`. The promotion's `resolve` job reads staging from `main` with `deployment: false`, so it records no staging deployment.
  - `production`: its own `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, available only to the promotion job. Required reviewer: the owner. Deployment branches: `main` only. The promotion runs on `main` and checks out the tag itself, so this keeps a workflow edited on another branch or tag from deploying production.
- **Cloudflare API tokens**, one per environment: Account > Workers Scripts: Edit, D1: Edit and Workers R2 Storage: Edit, on this account only.
- **A tag ruleset** (Settings > Rules > Rulesets, target tags `20*`) limiting who can create release tags is worth adding, since a pushed tag deploys to staging.

## Live games across deploys (`STATE_VERSION`)

Games in progress survive a deploy (#384): on start, each room runs its stored snapshot through the upgrade steps it still needs and the normalizers (`shared/src/normalizeState.ts`), then continues. Rule changes and additive shape changes (a new field with a default) never change `STATE_VERSION`. A breaking shape change (a removed or renamed field or registry id) adds an upgrade step (`shared/src/upgradeSteps.ts`) and bumps it. A field or id that never reached a deploy (test or production) is in no stored snapshot, so changing or removing it needs no step. It never reached a deploy if, for each environment, `git merge-base --is-ancestor <commit that added it> <RULES_VERSION>` exits non-zero.

- **Roll back only to a build with the same `STATE_VERSION`** (see `rollback.md` for the full procedure). An older build reads an additive deploy's snapshots fine (it drops the keys it doesn't know), so logic and additive deploys roll back freely. A snapshot written after a step is above an older build's version: that build keeps it but can't read it, so the ship is unavailable until a build that reads it is deployed again.
- **A breaking step lands in a deploy of its own**, not bundled with rule changes you might want to undo, so undoing those never means rolling back across the step. Check with `git log -p -S STATE_VERSION -- shared/src/normalizeState.ts` between the deployed commit (`RULES_VERSION`) and the one going out.
- **An unreadable snapshot is kept, never deleted.** If the normalizers reject one, or it is newer than the build, the room logs an `UNAVAILABLE` event at level `error` (`observability.md`; search the Worker's logs or `wrangler tail` for it; `npm run ships` lists it with the running ships), refuses players with "Ship unavailable", and changes nothing. The fix is forward: deploy a build whose normalizer or step reads it, and the room loads it on its next start. The one exception is an admin's Retire ship on `/staff/ships` (#353; every retire there asks for the deployment's name, the `DEPLOYMENT` var in `wrangler.jsonc`): for such a room it then warns that the ship has no replay and can't be restored, and once confirmed it frees the accounts and deletes the snapshot, keeping the input record (`GameRoom.staffRetire`, audited as `retired_unread`).
- **Ending every live game on purpose** means raising `MIN_STATE_VERSION`: older snapshots are then dropped on start, their records kept for the replay. The owner decides that.
- **The deploy guard** (`tools/src/ops/deployGuard.ts`) runs first in every deploy (`deploy.ts`). It reads the live Worker's `RULES_VERSION` with `wrangler versions view`, compares `STATE_VERSION` and `MIN_STATE_VERSION` at that commit with the build going out, and when either moves (or `STATE_VERSION` goes down, or it can't tell what is live) prints a large warning and stops unless you type the environment's name. Without a terminal, as in CI, it stops unless `ALLOW_VERSION_CHANGE=<env>` is set (in the Release workflow, a repository variable; see "Releases").

## When to deploy

Test is deployed by hand; staging and production only get releases (above). CI on `main` only checks (`.github/workflows/ci.yml`; the CI deploy to test was removed 2026-12-12).

- **Not on every push.** A deploy restarts every game room (everyone reconnects, and any action under way or queued is dropped, so players press again) and runs the new rules under games in progress. Stored games carry over (#384): each room normalizes its snapshot on load. Deploy when nobody is mid-test, or when you mean to.
- **Failure.** A failed migration stops the deploy before the Worker is uploaded, so the previous version keeps running. For rolling back a bad deploy (code and, if needed, D1), see `rollback.md`.

Worker secrets (OAuth client IDs and secrets, `docs/ops/sign-in.md`) live on the Worker, not in GitHub, and a deploy keeps them.

## HTTPS on a custom domain (#81, #125)

On `workers.dev` HTTPS is already forced: every `.dev` domain is on the browsers' HSTS preload list, so no browser
will talk to it over plain HTTP. A custom domain (#125) gets none of that, so when one is added:

- In the Cloudflare dashboard for the zone, turn on **SSL/TLS → Edge Certificates → Always Use HTTPS** (HTTP
  requests are redirected) and set **Minimum TLS Version** to 1.2.
- Send `Strict-Transport-Security: max-age=31536000` from both places headers come from: `web/public/_headers`
  (static files) and `server/src/securityHeaders.ts` (Worker responses). Start without `includeSubDomains` and
  `preload`: both are hard to undo and affect every subdomain of the zone.
- Check from outside: `curl -sI http://<domain>/` answers a redirect to `https://`, and
  `curl -sI https://<domain>/` and `curl -sI https://<domain>/api/me` both show the header.
