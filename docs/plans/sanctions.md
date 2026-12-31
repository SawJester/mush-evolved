# Violations and sanctions (plan)

2026-12-08. Design for [#76](https://github.com/nearbear/mush-evolved/issues/76) (closed and split into sub-issues [#658](https://github.com/nearbear/mush-evolved/issues/658)–[#663](https://github.com/nearbear/mush-evolved/issues/663) under epic [#48](https://github.com/nearbear/mush-evolved/issues/48)). Builds on [moderation.md](moderation.md) ([#69](https://github.com/nearbear/mush-evolved/issues/69)), staff RBAC & audit ([#352](https://github.com/nearbear/mush-evolved/issues/352), [#77](https://github.com/nearbear/mush-evolved/issues/77), [#433](https://github.com/nearbear/mush-evolved/issues/433)), player reports ([#74](https://github.com/nearbear/mush-evolved/issues/74)), and quarantine ([#616](https://github.com/nearbear/mush-evolved/issues/616)). Built: [#658](https://github.com/nearbear/mush-evolved/issues/658) (storage, rules), [#659](https://github.com/nearbear/mush-evolved/issues/659) (enforcement, live kick and rename), [#661](https://github.com/nearbear/mush-evolved/issues/661) (player banners, warning gate, `/sanctions`; the link from notices waits for [#665](https://github.com/nearbear/mush-evolved/issues/665)) and [#660](https://github.com/nearbear/mush-evolved/issues/660) (staff player search and record at `/staff/players`, issuing, lifting and retrying the running ship's part) and [#662](https://github.com/nearbear/mush-evolved/issues/662) (appeals on `/sanctions`, the queue at `/staff/appeals`, and the operator's `resolve-appeal`); the rest is not.

## Prerequisites and seams

- **Hard prerequisite:** [#22](https://github.com/nearbear/mush-evolved/issues/22) (site notification storage, API, and site-nav UI). Issuing/revoking sanctions, resolving appeals, and private disqualifications batch `NotificationStore.insertStatement` with their own D1 writes.
- **Code of conduct ([#290](https://github.com/nearbear/mush-evolved/issues/290)):** sanctions store a `rule_code` validated against `CONDUCT_RULES` (`shared/src/conductRules.ts`), the rule numbers read from the code of conduct's headings.
- **Account deletion ([#310](https://github.com/nearbear/mush-evolved/issues/310)):** `account_id` on `sanctions`, `sanction_appeals`, and `disqualifications` is nullable so deleted accounts can detach while retaining unforgiven records for login re-inheritance.
- **Interim report restriction ([#296](https://github.com/nearbear/mush-evolved/issues/296)):** plugs into the same `Matchmaker` standing check.
- **Force-end ([#353](https://github.com/nearbear/mush-evolved/issues/353)) & rankings ([#552](https://github.com/nearbear/mush-evolved/issues/552)):** plug into `disqualifications` and a `recomputeRankings(roomId)` seam.

## Decisions (owner, 2026-12-08)

On top of the 2026-12-05 decisions in `docs/plans/moderation.md`:

1. **Site ban kicks immediately:** a **game ban** keeps the optional "also kick from current game" toggle; a **site ban** always kicks/quarantines the player from any running ship immediately.
2. **Game-ban & warning scope:**
   - A **game ban** blocks boarding new multiplayer ships and lobby setup voting (`Matchmaker.vote`), while allowing resuming an unkicked ship, single player, setups, and renaming.
   - A **game or site ban drops a vote already cast** in the lobby's open round, or in a closed round not tallied yet (owner, 2026-12-09).
   - An **unacknowledged warning** blocks both boarding a new multiplayer ship and resuming an active ship in `Matchmaker` until acknowledged (without kicking the live seat).
3. **Advisory escalation ladder:** starting ladder is `Warning → 1d game ban → 7d game ban → 30d game ban → Permanent ban` from unforgiven, unrevoked violations. Standalone `name_reset`, standalone `kick`, and the 1st and 2nd `inactivity_warning` games do **not** step the ladder; the 3rd+ unforgiven `inactivity_warning` game counts as a violation. Moderators may always override.
4. **Appeals edge cases:** at most one open appeal per sanction at a time; a **7-day cooldown** applies after a rejected appeal before appealing that same sanction again (still no deadline and unlimited retries). Independent review (`actorId !== issuedBy`) is strictly enforced server-side for all site staff; the operator CLI (`ADMIN_TOKEN`) is allowed as a break-glass fallback during early beta (audited).
5. **Name reset clears rename lock:** `name_reset` sets `accounts.renamed_at = NULL` (and logs to `name_history`) so a player who renamed earlier that day can pick a compliant name immediately.
6. **Sanctioning staff:** nobody can sanction themselves, moderators cannot sanction admins (`ROLE_TABLE` rank check), and a site ban immediately blocks `/api/staff/*` access for that account.
   - **Rank (owner, 2026-12-09):** staff issue and lift sanctions only on accounts of a lower rank than their own (`maySanction`), so a moderator can't act on another moderator, an admin or themselves, and an admin not on another admin. The operator is exempt. Refused as `outranked` (403, audited).
7. **Permissions (owner, 2026-12-09):** #660 reuses `sanction`, `resolve_appeal` and `disqualify` and adds only `view_sanctions` (search and the record); the four names in the issue are superseded.
8. **Retrying the running ship's part (owner, 2026-12-09):** `POST /api/staff/sanctions/<id>/retry-room` refuses a lifted sanction (`revoked`), a ban that has ended (`ended`), a name reset whose account has picked another name since (`renamed`; a name reset never ends), and, like issuing and lifting, a sanction on an account of equal or higher rank (`outranked`).
9. **Who answers an appeal (owner, 2026-12-30):** besides not having issued the sanction, staff need a higher rank than the sanctioned account (`appealBlock`; refused as `outranked`), as for lifting one. A moderator's own appeal goes to an admin or the operator.
10. **Appeal notices (owner, 2026-12-30):** the player is told with the two existing kinds, `sanction_revoked` with `viaAppeal` and `appeal_rejected`, instead of the issue's single `appeal_resolved`.
11. **Reports and sanctions (owner, 2026-12-30, [#961](https://github.com/nearbear/mush-evolved/issues/961)):** closing a report records an outcome, upheld or dismissed. An upheld report always has a sanction: the queue offers Sanction, linking to one the player already has (for reports that arrive late), or Dismiss. Issuing a sanction closes the reports ticked in its form as upheld and links them to it; the open ones from the sanction's game start ticked. A report can link to several sanctions. When a sanction is lifted or overturned, its reports stay closed and linked, but [#296](https://github.com/nearbear/mush-evolved/issues/296) doesn't count them as upheld in the reporter's record.
12. **Disqualifications as built ([#663](https://github.com/nearbear/mush-evolved/issues/663)); Claude's choices, for the owner to confirm, except where marked:** the permission is the existing `disqualify` (decision 7), not the issue's `disqualify_game`. Disqualifying a player, or reversing it, needs a higher rank than theirs, as sanctions do; a whole game needs only the permission, even from staff who played in it (owner, 2026-12-30). A retired ship's disqualification can't be reversed by anyone, nor by an accepted appeal, because it had no real ending (owner, 2026-12-30); its players' own can. Only finished multiplayer games. A sanction links to a disqualification of its own player, or of a whole game that player was in. Nobody is notified of a whole-game disqualification, and its reason is staff only. Telling the players of a whole game is the follow-on [#967](https://github.com/nearbear/mush-evolved/issues/967) (owner, 2026-12-30).

## Architecture

### Storage (D1)

- **`sanctions`:** one row per moderation action against an account (`kind`: `warning`, `inactivity_warning`, `name_reset`, `game_ban`, `site_ban`, `kick`; `rule_code`, optional `reason`, optional internal `staff_note`, optional `room_id`, optional `kicked_room_id`, optional `reset_name`, `issued_by`, `issued_at`, `expires_at`, `acknowledged_at`, `revoked_at`, `revoked_by`, `revoke_reason`, `revoked_via_appeal_id`). A ban paired with a kick is one row with `kicked_room_id` set.
- **`sanction_appeals`:** `sanction_id`, `account_id`, `message` (unfiltered, seen only by staff and the appellant), `status` (`open | accepted | rejected | closed`), `created_at`, `resolved_by`, `resolved_at`, `resolution_note` (shown to the player, except on a `closed` appeal, where it is the staff reason for lifting). Partial unique index on `(sanction_id) WHERE status = 'open'`.
- **`report_sanctions`:** `report_id`, `sanction_id` (many to many, #961). Kept when the sanction is lifted. Staff only.
- **`disqualifications`:** `room_id`, nullable `seat` & `account_id` (`NULL` = whole-game; set = per-player), optional `sanction_id`, optional `rule_code`, `reason`, `issued_by`, `issued_at`, `reversed_at`, `reversed_by`, `reverse_reason`. Partial unique indexes prevent duplicate active rows per room (whole-game) or per `(room_id, seat)`.

### Pure logic (`shared/src/`)

- `shared/src/sanctions.ts`: `SANCTION_KINDS`, `FORGIVENESS_PERIOD_MS` (4 years), `isForgiven`, `computeStanding`, `suggestNextSanction`, `pickRandomDisplayName`, and notification payload types.
- `shared/src/replay.ts`: server-only `{ type: "renamePlayer"; seat: PlayerId; name: string }` input alongside `quarantine`, updating `bodyOf(state, seat).name` deterministically across transfers without bumping `STATE_VERSION`.

### Enforcement & live rooms (`server/src/`)

- **Site-ban guard (`auth.ts`):** default-deny on mutating `/api/*` routes and `/api/staff/*`, with an explicit allowlist (`/auth/*`, `POST /auth/logout`, `GET /api/me`, public read-only `/api/games*` and `/api/setups*`, `/api/notifications*`, `/api/sanctions/mine`, acknowledge, appeal, and future GDPR unlink/delete).
- **Matchmaker (`Matchmaker.ts`):** checks standing on `board`, `resume`, and `vote`, read in one D1 batch with the session's account. `dropVote(accountId)` drops a banned account's vote.
- **Standing reads (#659):** only the sanctions in force are read (`IN_FORCE` in `sanctionStore.ts`, the `sanctions_in_force` partial index, `0013_sanctions_in_force.sql`), so an account with nothing in force reads no rows. A game socket reads standing only when its ship was flagged (`GameRoom.checkStanding`, which `enforceLive` calls for a warning or a site ban on the current ship); any other connect makes no D1 read.
- **Live `GameRoom` RPCs (`GameRoom.ts`):**
  - `kick(accountId)`: pre-selection runs `leaveShip` with no join cooldown and notifies Matchmaker (`shipChanged`); post-selection applies `quarantine` ([#616](https://github.com/nearbear/mush-evolved/issues/616)), revokes all seat tokens, closes sockets (`4001`), frees `account_ships` with no cooldown, and keeps `accounts[seat]` for records while `stillAboard()` and `resume()` refuse `deathCause === "quarantined"`.
  - `renameSeat(accountId, newName)`: applies `renamePlayer` and broadcasts views immediately.
  - `checkStanding(accountId)`: flags the account (in DO storage); its next connects read its standing from D1 and close with `STANDING_CLOSE` while it may not resume, until one finds it clear. The socket gets its state and view first, so messages sent during the read are handled.
- **Atomicity:** D1 writes (`sanctions` + `notifications` + `staff_audit` + optional `accounts`/`name_history`) run in one `batch()`. A failed follow-up DO RPC flags `roomActionFailed` so staff can retry idempotently without duplicating the sanction.

### Leak-check & security invariants

1. Nothing from `sanctions`, `sanction_appeals`, `disqualifications`, or `reports` ever reaches a `PlayerView` or game socket.
2. `issued_by`, `revoked_by`, `resolved_by`, and `staff_note` never leave staff routes.
3. Public `/api/games`, `/api/games/:id`, and `/replay/:id` expose `disqualified: true` only for active whole-game disqualifications; partial disqualifications stay hidden from everyone except staff and the disqualified player.
4. `actorId !== sanction.issuedBy` is enforced server-side in `SanctionStore`.

## Stories (under epic [#48](https://github.com/nearbear/mush-evolved/issues/48))

1. [#658](https://github.com/nearbear/mush-evolved/issues/658) **Sanctions 1:** core schema, escalation logic, and live rename input *(needs [#22](https://github.com/nearbear/mush-evolved/issues/22))*.
2. [#659](https://github.com/nearbear/mush-evolved/issues/659) **Sanctions 2:** site-ban enforcement, matchmaking gates, and live-room kick/rename *(needs [#658](https://github.com/nearbear/mush-evolved/issues/658))*.
3. [#660](https://github.com/nearbear/mush-evolved/issues/660) **Sanctions 3:** staff player dossier and sanction actions *(needs [#658](https://github.com/nearbear/mush-evolved/issues/658), [#659](https://github.com/nearbear/mush-evolved/issues/659))*.
4. [#661](https://github.com/nearbear/mush-evolved/issues/661) **Sanctions 4:** player standing banners, warning gate, and `/sanctions` page *(needs [#22](https://github.com/nearbear/mush-evolved/issues/22), [#659](https://github.com/nearbear/mush-evolved/issues/659))*.
5. [#662](https://github.com/nearbear/mush-evolved/issues/662) **Sanctions 5:** on-site appeals and staff appeals queue *(needs [#660](https://github.com/nearbear/mush-evolved/issues/660), [#661](https://github.com/nearbear/mush-evolved/issues/661))*.
6. [#663](https://github.com/nearbear/mush-evolved/issues/663) **Sanctions 6:** game and player disqualifications *(needs [#658](https://github.com/nearbear/mush-evolved/issues/658), [#660](https://github.com/nearbear/mush-evolved/issues/660))*.
7. [#967](https://github.com/nearbear/mush-evolved/issues/967) **Sanctions 7:** notify players when a whole game is disqualified *(needs [#663](https://github.com/nearbear/mush-evolved/issues/663))*.
