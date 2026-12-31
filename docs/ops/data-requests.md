# Data requests and posted personal details

How to answer a request sent to the address on the privacy page (`/privacy`, [#966](https://github.com/nearbear/mush-evolved/issues/966)), by hand, until account deletion ([#310](https://github.com/nearbear/mush-evolved/issues/310)) and text removal ([#969](https://github.com/nearbear/mush-evolved/issues/969)) are built. Someone's personal details were posted and need to go now: start at [Emergency](#emergency-personal-details-posted-in-a-game).

The privacy page's text is `web/src/privacy/privacy.<en|fr|es>.md`. When what the site stores or shows changes, change all three and their date.

## Before you start

- Commands run in `server/`, with your own wrangler login. They are written for production; for another deployment, change both `--env` and the database or bucket name. Try a command you haven't used before on test first.
- `D1` below stands for `npx wrangler d1 execute DB --env production --remote`. Use `--command "<SQL>"` for queries. **Put anything holding personal details in a file and use `--file`,** so it doesn't stay in the shell history.
- Before changing D1, save the current bookmark: `npx wrangler d1 time-travel info mush2-production --env production` (`docs/ops/d1-runbook.md`).
- Work in a new folder outside the repo, and delete it at the end.
- Keep a private list of the requests: the date, what was asked, the account or room ID, and what you did. Don't copy the personal details into it. It is needed to repeat the removals after a D1 restore.
- Answer within one month of the request.

## Check who is asking

No email address is stored, so an email proves nothing about an account.

If the person writes from Discord, check their Discord user ID on the account's staff page (`/staff/players/<id>`, "Check a Discord account", #970). Otherwise, or if the account has no Discord linked, ask the person to rename their account to a name you choose (one rename a day is allowed), then check it:

```sql
SELECT id, display_name, created_at FROM accounts WHERE name_key = 'the name in lower case';
```

`id` is `<ACCOUNT>` below. Someone asking for their personal details to be removed from a game doesn't need an account or this check.

## Asked for a copy or a correction

- **Correction:** a display name can be changed on the site. For anything else, see where it is stored in the tables below.
- **Copy:** export the rows of these tables that belong to the account. Leave out other people's data: who reported them, staff notes and staff accounts.

| Table | Column |
|---|---|
| `accounts` | `id` |
| `identities`, `sessions`, `name_history`, `account_ships`, `notifications`, `sanctions`, `sanction_appeals`, `disqualifications`, `game_players` | `account_id` |
| `reports` they sent | `reporter_account_id` |
| `setups` | `owner_id` |

Their games' chat is in the replays, which they can open from the site. Text as they typed it before the filter is in each game's `moderation.json` (`docs/ops/r2.md`): only send them their own.

## Asked to delete an account

The account row is **blanked, not deleted**. `setups.owner_id` and `reports.reporter_account_id` can't be empty, and sanctions need the account to stay linked to a login. What is left is a random ID with nothing that says who it was.

### 1. Look at what there is

```sql
SELECT room_id FROM account_ships WHERE account_id = '<ACCOUNT>' AND ended_at IS NULL;
SELECT id, kind, issued_at, expires_at, revoked_at FROM sanctions WHERE account_id = '<ACCOUNT>';
SELECT kind FROM grants WHERE account_id = '<ACCOUNT>' AND revoked_at IS NULL;
SELECT g.room_id, g.single_player, g.ended_at, p.seat
  FROM game_players p JOIN games g ON g.room_id = p.room_id WHERE p.account_id = '<ACCOUNT>';
```

- **Aboard a ship:** wait until the game has ended, since the room writes their account to D1 at the end. If that would take too long, a moderator can kick them (this leaves a sanction), and the steps for that game are done after it ends.
- **A game that ended less than 49 hours ago:** the room still holds its own copy (see [The first 48 hours](#the-first-48-hours-after-a-game-ends)). Wait, or do the steps now and check that game again later.
- **Staff:** revoke the role first (`npm run staff`).

### 2. Delete their single-player games

Only they could see them. Once the game ended 49 hours ago or more, delete every file of the game (`index.json` lists how many chunks there are) with `npx wrangler r2 object delete mush2-replays-production/replays/<ROOM>/<file> --remote`, then the rows:

```sql
DELETE FROM game_upvotes WHERE room_id = '<ROOM>';
DELETE FROM game_players WHERE room_id = '<ROOM>';
DELETE FROM games WHERE room_id = '<ROOM>';
```

### 3. Blank the account

Put this in a file and run it with `--file`:

```sql
DELETE FROM sessions WHERE account_id = '<ACCOUNT>';
DELETE FROM name_history WHERE account_id = '<ACCOUNT>';
DELETE FROM notifications WHERE account_id = '<ACCOUNT>';
DELETE FROM account_ships WHERE account_id = '<ACCOUNT>';
UPDATE game_players SET account_id = NULL WHERE account_id = '<ACCOUNT>';
UPDATE accounts SET display_name = '[deleted ' || lower(hex(randomblob(4))) || ']', public_id = lower(hex(randomblob(12))),
  renamed_at = NULL, join_cooldown_until = NULL, double_mush_odds = 0 WHERE id = '<ACCOUNT>';
UPDATE accounts SET name_key = display_name WHERE id = '<ACCOUNT>';
```

Their finished games and replays then show "[deleted]": those hold no names, and look them up from the account (#968). That is only true of older games once this deployment has been cleaned. Check with `npm run clean-replay-names -- --env production`: it must find no names, in chunks or in `game_players`. If it finds any, follow [Cleaning names from older copies](r2.md#cleaning-names-from-older-copies-968) before closing the request. Names that other players typed in chat stay, unless the person asks for specific text to be removed.

The new `public_id` makes links to the old profile stop working.

**If they have no sanctions that still count,** also run this. A sanction counts until it is forgiven (4 years), an active ban until it expires, and a permanent ban always; a revoked one doesn't count.

```sql
DELETE FROM identities WHERE account_id = '<ACCOUNT>';
DELETE FROM reports WHERE target_account_id = '<ACCOUNT>' AND status = 'closed'
  AND id NOT IN (SELECT report_id FROM report_sanctions);
```

**If they do,** keep `identities`: signing in with the same Google or Discord account then opens the blanked account, with its sanctions, instead of a new one. Note the date the last one is forgiven, and delete the row then.

Check open reports about them before closing the request. Reports they sent stay, linked to the blanked account; clear `note` if it says who they are.

### 4. Search for what is left

The old name can still be in text that staff or players wrote. Search the columns under [Clean D1](#4-clean-d1). Then reply, and say that backups keep the old data for up to 30 days.

## Emergency: personal details posted in a game

First find the game: the room ID is the last part of its `/replay/<ROOM>` or `/games/<ROOM>` address, or is on the report.

```sql
SELECT ending, single_player, ended_at FROM games WHERE room_id = '<ROOM>';
```

No row means that the game is still running (or never ended): go to [A game that is still running](#a-game-that-is-still-running).

### 1. Take the replay offline

**Write down `ending`,** then:

```sql
UPDATE games SET ending = 'retired' WHERE room_id = '<ROOM>';
```

This works at once and needs no deploy. The site then treats the game as a ship that staff retired: it leaves the games list and profiles, and its page, chat and replay answer only to moderators and admins.

It can't reach copies that people already have. A browser that opened the replay keeps its index for up to an hour and its files for up to a year.

Never take a replay offline by deleting its files: a room that ended recently would upload the original again.

### 2. Clean the files

[Download the files](#cleaning-a-games-files). Put the text to remove in `old.txt`, copied exactly. If it holds a quote mark, a backslash or a line break, use a piece without them, and repeat for each piece. Choose something specific, since every copy is replaced, whatever its capitals.

```sh
OLD="$(cat old.txt)"; export OLD
replace() { perl -pe 's/\Q$ENV{OLD}\E/[removed]/gi'; }
for f in cleaned/*; do
  case "$f" in
    *.gz) gunzip -c "$f" | replace | gzip > "$f.new" && mv "$f.new" "$f" ;;
    *) replace < "$f" > "$f.new" && mv "$f.new" "$f" ;;
  esac
done
# How many are left in each file: all must be 0.
for f in cleaned/*; do printf '%s ' "$f"; { gunzip -c "$f" 2>/dev/null || cat "$f"; } | grep -oiF -- "$OLD" | wc -l; done
```

Do it again for other ways the details were written (spaces in a phone number, a quote with a typo). `moderation.json` matters most here: it has the text the filter had already hidden.

### 3. Upload them

As under [Cleaning a game's files](#cleaning-a-games-files).

### 4. Clean D1

Search each of these for the text, with the queries in a file:

```sql
SELECT id FROM reports WHERE instr(lower(context_json), lower('the text')) OR instr(lower(note), lower('the text')) OR instr(lower(text), lower('the text'));
```

| Table | Columns that can hold typed text |
|---|---|
| `reports` | `context_json`, `note`, `text` |
| `game_players` | `commentary` |
| `accounts` | `display_name` |
| `name_history` | `old_name`, `new_name`, `old_key` |
| `sanctions` | `reason`, `staff_note`, `reset_name`, `revoke_reason` |
| `sanction_appeals` | `message`, `resolution_note` |
| `disqualifications` | `reason`, `reverse_reason` |
| `grants` | `grant_reason`, `revoke_reason` |
| `revoke_votes` | `reason` |
| `staff_audit` | `detail` |
| `setups` | `text` |
| `notifications` | `params` |

Then replace it. `replace` minds capitals, so copy the text as it is stored:

```sql
UPDATE reports SET context_json = replace(context_json, 'the text', '[removed]'), note = replace(note, 'the text', '[removed]'), text = replace(text, 'the text', '[removed]') WHERE id = 1;
```

A name on an account is changed with a name reset on the staff page, not here.

### 5. Check, and put the game back

1. Open `/staff/ships` as a moderator, in a private window so that no old file is cached. The game is under the retired ships: open its replay where the text was, and check it plays to the end.
2. Put the ending back: `UPDATE games SET ending = '<the old ending>' WHERE room_id = '<ROOM>';`
3. If the game ended less than 49 hours ago, check the files again after that time.
4. Deal with whoever posted it, on the staff page. Don't quote the details in the reason.
5. Delete your folder, `old.txt` and the SQL files included.

Backups keep the old text for up to 30 days.

## A game that is still running

**The text can't be removed from a running game** until #969 is built. The live state and the record are in the room's own storage, which nothing can edit by hand. The choices:

- **End the ship.** An admin retires it at `/staff/ships`. The game ends for everyone with no winner, spectators are cut off, and its replay is never public. Then clean its files as above, from step 2, and leave its ending as `retired`. This is the only way to stop it from spreading, so prefer it when someone could be in danger. Don't use `npm run retire-ships`: it ends every ship in the deployment.
- **Leave it running.** Kick whoever posted it. Everyone who can read that channel still can. If it was posted in a room, spectators may see it eight cycles later. The replay is public as soon as the game ends, so be there at that time, and take it offline at once.

Clean the reports that quote it now, in both cases (step 4).

## The first 48 hours after a game ends

The room keeps its own copy for about 48 hours after its replay is uploaded, then deletes it (`docs/ops/r2.md`). Until then:

- Players of that game who still have it open, or come back to it, may still read the original chat. Nothing can be done about it by hand.
- Before deleting its copy, the room checks the files. If one is **missing**, or the index's number of inputs is wrong, it uploads the originals again. So overwrite files, never delete them, and don't change `index.json` except for the text.

If something goes wrong, the room tries again later, up to every hour. To know that it is done, look for `reclaim_failed`, `replay_copy_failed` and `post_game_blocks_reclaim` with that `roomId` in the Worker's logs. Then check the files once more.

## Cleaning a game's files

A game's files are `index.json`, `chunk-000000.json.gz` and on, `chat.json.gz` and `moderation.json`, under `replays/<ROOM>/` (`docs/ops/r2.md`). An old game may have no `chat.json.gz`. Run this in `server/`, with `WORK` as your folder:

```sh
ROOM='<ROOM>'; WORK='<your folder>'; BUCKET=mush2-replays-production
mkdir -p "$WORK/files"
get() { npx wrangler r2 object get "$BUCKET/replays/$ROOM/$1" --remote --file "$WORK/files/$1"; }
get index.json; get moderation.json; get chat.json.gz
CHUNKS=$(jq '.chunks | length' "$WORK/files/index.json")
for n in $(seq 0 $((CHUNKS - 1))); do get "$(printf 'chunk-%06d.json.gz' "$n")"; done
cp -r "$WORK/files" "$WORK/cleaned"
cd "$WORK"
```

Change the copies in `cleaned/`, and keep `files/` until the end. Then go back to `server/` and upload them:

```sh
for f in "$WORK"/cleaned/*; do
  case "$f" in *.gz) ENCODING='--content-encoding gzip' ;; *) ENCODING='' ;; esac
  npx wrangler r2 object put "$BUCKET/replays/$ROOM/$(basename "$f")" --remote --file "$f" --content-type application/json $ENCODING
done
```

R2 has no copy of the files you overwrite.
