# Handoff: GameRoom.ts refactor, remaining steps (2026-11-28)

`server/src/GameRoom.ts` was 1,781 lines; it is 1,440 now. Behavior-preserving refactor only: no rule, protocol
or storage-format changes. One commit per step below, `npm run verify` once at the end of each step, one
`docs/process/ai-workflow.md` entry (append with `cat >>`) per step, and update `docs/code-map/server.md` when a
file is added.

## Already done (don't redo)

- `6bef2809` helpers: `allow()` (rate limit + count), `recordBlocked`/`blockedKey`, `sendToSeat`/`seatConnections`,
  `Backoff` (`server/src/backoff.ts`) for the post-game and model retries, `bodyState()` for lookups.
- `5b44d399` message groups in `shared/src/protocol.ts` (room, direct input, social, cheat) with a compile-time
  exhaustiveness check; `onMessage` dispatches by table; social moderation is pure in `server/src/socialModeration.ts`.
- `86684059` bot driver moved to `server/src/botDriver.ts` (`BotDriver`: `init`, `schedule`, `stop`,
  `restoreModelCalls`, `modelCalls`, `memories()`).

## Remaining, in suggested order

### 1. Per-seat side stores out of the room (about −150 lines)

Chat read counts (#400), room log read state (#513) and notes (#503) share one shape: a storage key prefix, all
loaded in `onStart`, a `Map` keyed by seat, `delete` in `leaveShip`, `clear` in `reclaimStorage`, and fan-out to
the seat's other connections through `sendToSeat`.

Methods and fields to move: `chatRead`, `sendChatRead`, `raiseChatRead`; `logRead`, `connectedFrom`,
`liveLogSavedAt`, `currentLogRead`, `storeLogRead`, `connectLogRead`, `disconnectLogRead`, `saveLiveLogReads`,
`raiseLogRead`; `notes`, `writeNote`; the `*_PREFIX`/`*Key` constants, `LOG_LIVE_SAVE_MS`, `NOTE_REFUSED`.

Shape: one class per store (`ChatReadStore`, `LogReadTracker`, `NoteStore`) in its own file, each taking `storage`
plus a small host interface (`game()`, `bodyState(seat)`, `isBotSeat(seat)`, `sendToSeat`), each with
`load()`, `forget(seat)`, `clear()`. The room then loops over them in `onStart`, `leaveShip` and reclaim.

Keep: several methods are documented "synchronous up to the write" (no `await` before the `storage.put`, so a
Transfer can't change the body in between). Don't add an `await` ahead of the put while moving them. The rate
limiters (`readLimiter`, `noteLimiter`) can stay in the room with the other limiters. Run the `leak-check` skill
after: these stores are private per seat and must never reach another seat.

### 2. Post-game pipeline into an archiver (about −150 lines)

`recordShip`/`tryRecordShip`, `recordFinished`, `copyReplay`/`tryCopyReplay`, `reclaimStorage`, `releaseAccounts`,
plus the `listed`, `shipRecorded`, `replayReady`, `recordingShip`, `copying` fields and the four `Backoff`s
(`listRetry`, `shipRetry`, `replayRetry`, `reclaim`). Shape: an `Archiver` with `afterInput()`, `onAlarm(now)`,
`nextDue()` and `stop()`, so `onAlarm`'s four retry lines and `scheduleTick`'s `retries()` become single calls.

Watch: `reclaimStorage` tears down the whole room on success, so the archiver needs a callback for that rather
than owning room fields. `recordFinished` awaits `recordingShip` first (ordering matters, #431). Tests reach in
with casts (`GameRoom.replay.test.ts`: `copyReplay`, `env`); update them in the same commit.

### 3. Persisted fields as one object (about −40 lines)

`onStart` (around `:400`–`:425`) assigns about 20 fields from `StoredRoom` one by one and `persist` (`:1405`)
writes them all back. Hold the plain persisted fields in one `private meta` (tokens, accounts, aboard,
tokenSessions, language, starts, inputs, rateLimited, clockCycle, singlePlayer, overrides, endedAt, …) so loading
and saving are one spread each and a new field can't be added to one side only. Easier after step 2, since the
archiver's flags then come from it. Tests cast to `aboard` and `game` (`GameRoom.accounts.test.ts`,
`GameRoom.test.ts` and others); update them with this step.

### 4. One teardown path (small, needs the owner's call)

`retire()` (`:570`) and the success branch of `reclaimStorage()` (`:807`) reset nearly the same fields. Remaining
differences:

- `reclaimStorage` also clears `accounts` and the four seat-store maps; `retire` keeps them (its storage is kept,
  so likely on purpose).
- `retire` sets `unavailable = false` and calls `scheduleTick()`; reclaim relies on `onAlarm` calling it after.
- Close reasons differ ("Ship retired" vs "Invalid seat token"), both code 4001.

Merge into one `becomeRetired({ forgetSeats, reason })`. Ask the owner whether `retire` should also forget seat
stores before changing that. (The old `pendingBots` gap is gone: `botDriver.stop()` clears it.)

## Expected result

GameRoom at roughly 1,050–1,100 lines: lifecycle, connections and tokens, dispatch, `act`, `persist`, the alarm.
