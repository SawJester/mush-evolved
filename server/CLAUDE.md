# server/ guidelines

Loaded when working in `server/`.

- **PartyServer, not raw Durable Objects.** `GameRoom` and `Matchmaker` extend partyserver's `Server` (a Durable Object underneath), routed by `routePartykitRequest` in `src/index.ts`. The `durable-objects` skill is written for raw Durable Objects: its storage, alarm, and "persist before caching in memory" advice applies here, but where it conflicts with PartyServer's patterns (RPC methods instead of `fetch()`, `getByName` stubs, `@cloudflare/vitest-pool-workers` tests), follow PartyServer and the existing code. Room tests run under plain Vitest with `FakeServer` from `src/testing/fakes.ts`.

## `act()` invariants

`GameRoom.act()` is the only place the game changes (#586). Keep these when touching it or anything it calls:

- **No await between reading `this.game` and the commit.** Anything async it needs (a join's `account:<seat>` read) happens first; otherwise two interleaved calls build on the same game and one update is lost.
- **Prepare is side-effect free.** The next state, stamps, chat outbox, starts, `endedAt`, full view, history step, record entries and bot memories are all computed (`prepare()`) before any field on `this` changes. A throw there is local: it logs `act_prepare_failed`, returns `server_error`, and drops no socket, queue or storage.
- **`this` mutates only in one synchronous commit block**, right before `persist()`. Callers that change room fields along with an input do it in the `onCommit` hook (as `join()` does for tokens and accounts), never before calling `act()`. `onCommit` may return storage keys, deleted in the same `persist()` as the input (a seat release's per-seat keys, #611).
- **Only a `persist()` failure aborts the room** (`ctx.abort("persist_failed")`): memory may then be ahead of storage, and nothing after it runs (no `onSaved`, no views). Steps after a successful save each fail on their own (`afterSave`).
- **Seat picks are serialized:** `join()` and `spawnBots()` pick a seat and join it inside `serialJoin`, so concurrent joins never share a seat.
- **A seat is released in the commit that frees it** (#611): a pre-selection leave, kick or inactivity kick runs `releaseSeat` in its `onCommit`, so the input, the room fields and the per-seat deletes land in one save; `finishRelease` (sockets closed by captured token, D1 `leaveShip`) runs after. `freeSeat` (release, save, finish) is only for callers whose input already committed with no takeover possible in between.
- **Released sockets are inert at once:** `live(conn)` (its token still maps to its seat) gates `onMessage` and `send()`. `onMessage` relies on no await between that check and `act()` (except a join's `account:` read); don't add one.
- **The clock's cycle moves with its input:** `clockCycle` advances only in the commit block, for a `cycle` input, which carries the connected seats' `seen` (#607). A clock input that fails to prepare (or is refused) backs off (`clockRetry`) instead of throwing out of `onAlarm()`. A failed save still throws (the abort): Cloudflare's alarm retry and the reload from storage cover it, not `clockRetry`.
- **`send()` never throws**: a closed socket is ignored there, so post-save steps always run.
