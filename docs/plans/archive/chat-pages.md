# Chat pages (#355)

Status: planned 2026-11-06; phase 1 built 2026-11-06 (leak-checked); phase 2 redesigned and built 2026-11-06 (checkbox marks, below); phase 3 built 2026-11-06 (`chatPageSource`/`chatPageView` in `rules.ts`, `GameRoom.sendChatPage`); phase 4 built 2026-11-06 (`web/src/chatPages.tsx`, the page bar in `Thread.tsx`); wrap-up done 2026-11-08 (phone and desktop screenshots, the flat-view test "chat volume" in `shared/tests/chatPages.test.ts`). The decisions in the issue (page size 50, no history limit, editable checkboxes on sealed pages, threads from any global message, views carry `seq` not `id`) are the owner's, 2026-11-04 and 2026-11-05. The two choices below under "Design" are proposals; the tail in the view was taken as the default when the owner said to start (2026-11-06).

Replaces the 200-messages-per-channel trim (`CHAT_HISTORY`) with fixed pages of 50 messages for every channel and thread. Page n of a channel holds `seq` n·50 to n·50+49 and never changes once sealed: what can change about a message (its checkboxes) is kept beside it in the state, not in its page.

## Design

- **Seal on overflow, not on fill.** A page seals when message 51 arrives, not when message 50 does. `stampEntries` (`replay.ts`), the report `chatId` lookup (`GameRoom.act`) and the bot wake router all look for the message an input just posted in `state.chat`; sealing on fill would move it out first.
- **A tail page.** `state.chat` holds, per channel, the open page plus the last sealed page (the tail). The view sends both, so up to 100 messages per channel. Bots and the router keep recent context right after a seal, and the client never shows a near-empty page after a seal. Only pages two or more back are read from storage.
- **Outbox.** The rules stay pure: sealing puts the page in `state.chatOutbox`, and `GameRoom.persist` writes it as `chat:<channel>:<page>` in the same atomic `put` as the snapshot. A private channel deleted by its last member goes in the outbox too, and its keys are deleted in the same write.
- **`seq` in views, `id` in the state.** `id` is game-wide, so a gap in it tells a reader that someone posted where they can't read. A message is named `(channel, seq)` everywhere a client sees or sends it; `id` stays in the state, the full view, the record (`chatId`) and the replay helpers.

## Phase 1: data model, `seq` and storage

- `shared`: `ChatMessage.seq`; `state.chatSeq` (per-channel counter); `pushChat` seals on overflow into the tail and the outbox; `chatPageKey(channel, page)`, generic enough for the log's backscroll (#338, #281). `CHAT_HISTORY` goes.
- `viewFor`: `messageView` sends `seq`, never `id` (a view message type without `id`); `chatCounts` for readable channels.
- Threads: `Thread.from` is a global `seq`; `createThread` checks `seq < chatSeq.global` (global messages are never deleted, so this is pure and works for sealed messages).
- `removeFromChannel` puts the channel in `chatOutbox.dropped`.
- `server`: `persist()` drains the outbox into the snapshot's `put`; new state fields get defaults in their normalizers (`shared/src/normalizeState.ts`).
- `web`: `(channel, seq)` for keys, thread links, new-message detection (`announce.ts`, `useSpeechBubbles`, `ITrackie.tsx`), Threads, the checkbox. Protocol `toggleCheckbox` and `createThread` take `channel` + `seq`.
- Replay: the `viewDiff.ts` comment; check `replayView.ts` merging; replay format version bump.
- Tests: sealing at 51, `seq` per channel, the outbox, private-channel deletion, a thread from a sealed message, no `id` gap around a Mush-channel system message in a human's view.

## Phase 2: checkbox marks, old messages and replays

**Decision (owner, 2026-11-06), reversing an earlier one.** A ticked checkbox no longer changes the message's text. That was done "so replays and late joiners agree"; marks kept in the state do that too. The text stays as written. Whether each task line is ticked is kept in the state, beside the chat (`chatMarks`), and every message is sent with its marks applied to the text. Sealed pages are never written again, so nothing reads or rewrites a stored page, and the rules never need storage.

A first version that edited sealed pages in place (an outbox of edits, the server reading the page before the rules and writing it back, an in-memory page store for replays, edits in the replay history) was built and dropped for this one.

- **State.** `GameState.chatMarks: Record<string, ChatMark>`, keyed `"<channel>:<seq>"`. `ChatMark = { from: PlayerId; tasks: number[]; checked: number[] }`: the author, the 0-based lines that are task items (`taskLines`, outside code fences), and the lines ticked now. `pushChat` adds an entry only for a message with at least one task line, with `checked` taken from the `[x]` items as typed. System messages (`from` null) get none. No cap for now: an entry is small and only checklist messages have one; flag it if a sim shows otherwise.
- **`toggleCheckbox`** needs only the state: the entry exists, the sender is `from`, the sender may still post to the channel (`chatChannels`, as now), and `line` is in `tasks`. Errors unchanged (`message_not_found` for a missing entry, a message without tasks or a channel you can't use; `message_not_yours`; `checkbox_not_found`). It flips `line` in `checked` and touches neither `state.chat` nor the outbox. Works the same on the open page, the tail and any older page.
- **Applying marks.** One pure helper in `chat.ts` (e.g. `markedText(text, mark)`) rewrites each task line's box to `x` or space from `checked`. Every place that sends or shows a message uses it: `messageView` (live views, so bots and the wake router see ticks too), the phase 3 `chatPage` response, and the replay (`revealFor`). Stored pages and `state.chat` keep the text as typed.
- **Private channels.** `removeFromChannel` deletes the channel's entries when the last member leaves, as it deletes its pages.
- **Hidden information.** `chatMarks` never goes into a `PlayerView` as is (it covers the Mush channel and private channels). Add it to `leakFields.ts` as `never`. It stays in the full view (replay only), where the history diff records each toggle like any other state change. No `HistoryStep` change and no history format bump.
- **Old pages a client holds (phase 4).** A toggle on a message the view no longer carries (two or more pages back) sends `chatEdit {channel, seq, mark: {tasks, checked}}` to connections whose body can read the channel (`readChannels`); the client redraws its fetched copy with `markedText`. No storage involved: as built, it carries the ticks rather than the whole message (a `ChatLine` would need the text, which only the stored page holds). The view does not carry marks for old pages, so its size stays flat.
- **Replays.** `replayGame` and `rebuildGame` stay as phase 1 left them: marks are in the state, so they replay by themselves. `mergeStreams` keeps the text as typed; `revealFor` applies the marks of the frame shown.
- **Reports (#292).** The report message lookup (`chatId`) works for a message on a sealed page (the stored page holds it); add a server test.
- **Stored shape.** A default in the normalizer for each new field (#384); no `STATE_VERSION` change.
- **Tests.** A toggle on the open page, the tail and a page two back, all without storage; author only; refused once you can no longer post to the channel (dropped iTrackie, dead); a message typed with `[x]` starts ticked; ticks applied in `viewFor`, invisible to non-readers, and absent from the raw view; entries gone with a deleted private channel; `chatEdit` only to readers and only for messages outside the view, with no `id`; a replay of a toggle on an old page. Run `leak-check`.

## Phase 3: protocol and leak tests

Built as planned. The rate limit is chat's numbers (5 per 10 s per seat) in a limiter of its own, so paging back never stops you posting. The open page and the tail can be asked for too (answered from the state); only older pages read storage, and only after the access check passes, which runs again after the read.

- `chatPage {channel, page}` → `{channel, page, messages}`: `readChannels` checked at request time, projected by `messageView`, one error for every refusal, rate-limited like chat.
- Refused the same way: a private channel you left, after dropping your iTrackie, the dead outside `readChannels`, a human for the Mush channel, a page past the end. Run `leak-check`.

## Phase 4: client UI

- Page bar in `Thread.tsx`: `‹ 1 2 … 6 7 ›` on desktop, `‹ 6 / 7 ›` below 1024px; opens on the last page; "Latest (N new)" chip on an older page; new messages never move the reader.
- Sealed pages cached for the game; `chatEdit` updates a cached message's ticks. Thread "N messages" from `chatCounts`. Strings via `i18n` (en/fr/es). Screenshots on phone and desktop.

As built: the cache is a context (`web/src/chatPages.tsx`) owned by `GameScreen`, which has the socket; a view without one (a replay) gets no cache and pages only through what its view carries. The bar is `« ‹ 1 2 … 6 7 › »` (`« ‹ 6 / 7 › »` on the phone), « for the earliest page and » for the latest, whose screen-reader name carries the "N new" count. The latest page (the default) is the newest page alone, nearly empty right after a seal (owner, 2026-11-06), and follows new messages, scrolled to the bottom; any other page opens scrolled to its top (owner, 2026-11-08) and is fixed until the reader moves, including the tail, which is fetched once a later seal pushes it out of the view. A thread's starter on an older page is fetched for it (`Threads.tsx`); the "starter gone" text is gone, since global messages are never deleted. An open thread is titled by its own name in the iTrackie title row, with a `←` back button at its right (owner).

## Wrap-up

Decisions into `docs/rules/rules-design.md` and the code map; a headless sim showing the view's size stays flat as chat grows (#281/#338); one `ai-workflow.md` entry.

## Read state (#400)

Decided with the owner on 2026-11-08 (no game rule is involved, so they live here, not in `rules-design.md`):

- **Model.** One read count per channel, a high-water mark: everything below it is read. Unread =
  `chatCounts[c] − read[c]`, right past the ~100 messages a view carries. Since #513 a message is read one at a time
  (below, "Chat part"); the count is only the point everything before has been read up to.
- **Where it lives.** Both: the client writes `localStorage` at once (keyed by room and a hash of the seat token,
  never the token) and sends batches at most every 5 s and on hide, close and reconnect; on load it takes the higher of
  local and server counts. The server keeps it in Durable Object storage under `chatRead:<seat>`, not in `GameState`:
  not an input, never recorded or replayed, no view changes. It is sent only to that seat's connections, filtered to
  the body's current `readChannels`; refused, rate-limited and nothing-new updates get no reply, alike.
- **What counts as read.** Superseded by #513 (below): one message at a time, never everything before it. Mark all
  read (per tab, in the iTrackie title row) still reads everything.
- **Keyboard.** One tab stop per feed, with ArrowUp/Down, Home and End between messages.
- **History that becomes readable** (an iTrackie picked up, an invite, becoming Mush, dying, a Transfer) is unread: a
  channel with no count starts at 0.
- **Who.** Bots have no read state; the dead do, over their `readChannels`. Read state follows the mind (the seat)
  through a Transfer, which is also the leak-safe choice (following the body would reveal how far its previous
  occupant had read).
- **Read vs arrived.** "Read" drives the tab badges (the active tab shows its own), the Mush tab, the page bar's »,
  the divider, the chips and the count in the announcer's "N new messages in …". "Arrived since this client
  connected" still drives speech bubbles and when the announcer speaks, so a reload doesn't replay old bubbles.
- **Replay and ended games** show no unread: a replay has no read store, and an ended game has no readable channels.

### Divider, unread bar and chips

Decided with the owner on 2026-11-09:

- **Divider.** "New messages" goes before the first message unread when the channel was opened (its tab, thread,
  feature or entry picked), and stays put as you read (#513: clicking a message no longer moves it). Each opening
  places it afresh. With none placed, unread that arrives and isn't marked (the window wasn't focused) places one.
  Never above only your own messages, or messages read one at a time. Mark all read drops it; posting no longer does
  (#513, owner 2026-11-27), since older unread messages stay unread.
- **Opening a channel** still lands at the bottom of its latest page, not at the divider.
- **Unread bar.** While the divider is out of sight (on an earlier page, or scrolled above the feed), a bar between
  the page bar and the feed says how many are new and offers **Jump** only. Jump goes to the divider's page and
  scrolls it to the top; from the keyboard, focus moves to the first new message (which marks it read). A divider on a
  later page has no bar: » shows the count there.
- **Chips.** One channel's unread at the end of its row: each thread, private channel, shared planet or report, the
  general row of Astrophysics and Expeditions, and each feature in the drop-down (its shared entries included). The
  drop-down's trigger counts the *other* features, since the one picked is on screen.
- **Known limitation:** on the latest page, a new message scrolls the feed back to the bottom (`Scroller`), even after
  a jump up to the divider. It affects all chat; not changed here.

## Room log read state (#513)

Decided with the owner on 2026-11-27 (step 1 of [#513](https://github.com/nearbear/mush-evolved/issues/513), the room
log; step 2 moves chat to the same single-message reads). Not a game rule, so it lives here.

- **What is unread.** Only room log lines that arrived while the seat had **no connection open** on any device. Lines
  that arrive while connected are read at once, whatever is on screen. Room history seen on walking into a room is
  never unread; unread lines from a room you left stop counting (the Room tab no longer shows them). The dead have no
  Room tab and no room log unread.
- **What reads a line.** One line at a time: a ~400 ms mouse rest (`HOVER_READ_MS` in `web/src/hud/useFeedReading.ts`), a
  tap or click, or keyboard focus. Never everything up to it. **Mark all read** on the Room tab reads them all.
  Opening the tab reads nothing.
- **Server.** Per seat, `logRead:<seat>` in Durable Object storage beside `chatRead:<seat>`, never in the snapshot,
  record or a view (no `STATE_VERSION` change): `{ body, readUpTo, live }` in `PlayerView.logSeen` positions
  (`shared/src/logRead.ts`). `live` is saved when the seat's last connection closes and every 60 s while connected
  (a Durable Object can stop without `onClose`). On a seat's first connection, lines from `live` on are the missed
  ones. A new body (Transfer, `swapCharacter`) or a seat with no record starts with nothing unread. Messages:
  `logRead { upTo }` (client, clamped, behind `readLimiter`) and `logUnread { from }` (server, after the view on
  connect, and to the seat's other connections when the point moves). Bot seats are skipped.
- **Client** (`web/src/logRead.ts`). Lines read one at a time past the server's point are kept per device in
  localStorage (`mush2.logRead.*`); live lines go straight into that set. When the oldest unread line is read, the
  point moves past the run of read lines after it (and past lines the Room tab doesn't show or that left the window),
  dropping the set entries it passes, and goes to the server batched like `chatRead`.
- **Shown.** The Room tab's badge and its `itrackie.unreadTab` label; the phone bottom nav adds it to the iTrackie
  badge; each unread line has a 3 px amber (`--gold-mid`) bar down its right edge with the 16 px `recent.png` icon
  centred on it (`aria-hidden`; owner, 2026-11-27): the bar spans the row inside its vertical padding, the "⋯" button
  may cover it while shown, and both hide at once on mouse hover (the line is read after the rest); a "New messages" divider
  goes before the first unread line when the tab opens or you change room, and stays put while it is open.

Choices made by the AI and not asked (2026-11-27; open to change):

- **The server reads live lines itself** (`presentLogRead`): while a seat is connected and has nothing missed unread,
  the server moves its point to the end on its own, so a tab that closes before sending its point doesn't leave lines
  unread.
- **Re-matching after the log shifts.** Walking into a room or Defacer changes which line sits at each position. While
  connected, the client re-finds unread lines by content (identical lines matched newest first) and treats every
  other position as read.
- **Rate limit 6 → 12 per 10 s.** `readLimiter` is shared by chat and room log read updates, so a few open tabs fit.

### Chat part (#513 step 2)

Decided with the owner on 2026-11-27:

- **What reads a message.** The same as a room log line, one at a time (`useFeedReading`: hover rest, tap or click,
  keyboard focus), plus Mark all read. A message arriving while its channel is on screen on its latest page, in a
  visible focused window, reads only that message, never older unread ones.
- **Posting reads only your own message.** The server moves the poster's count past it only when everything before it
  was already read; older unread messages stay unread.
- **Stored.** As the room log: the server's count (`chatRead:<seat>`, unchanged from #400) plus a per-device set of
  messages read one at a time past it (`web/src/chatRead.ts`, never sent). Reading the oldest unread message moves the
  count past the run of read messages after it, dropping the entries it passes. `unreadCount` in `shared/src/chatRead.ts`
  subtracts the set.
- **Shown.** Each unread message from someone else has the same bar and icon as an unread room log line; badges,
  chips, » and the announcer's count subtract the local set.

Choices made by the AI and not asked (2026-11-27; open to change):

- **Your own messages are read wherever they were posted from** (`useOwnMessagesRead` in `ITrackie.tsx`): every own
  message in the view goes into the local set, so a post from another device is not unread here. A Radio Piracy spoof
  you post isn't (its `from` is the target).
- **A thread's opening message shows no unread icon**: it has no `data-seq` in the thread; its read state is global
  chat's.

**Known limitation** (from the issue): single-line reads stay on the device until the point catches up, so another
device can show a line as unread, and badge counts can differ between devices until then.

## Scrolling instead of pages ([#814](https://github.com/nearbear/mush-evolved/issues/814))

Built 2026-12-22. The stored pages of 50 and the `chatPage` message are unchanged; this is a client change. A feed is now
a run of loaded pages that grows as you scroll towards either end (`web/src/hud/chatRange.ts`, `FeedScroller.tsx`), so an
older page is no longer fixed on its own.

Decided by the owner on 2026-12-22: the page bar stays until the jump dialog
([#815](https://github.com/nearbear/mush-evolved/issues/815)) is in. It follows the scroll and is for long jumps.

Choices made by the AI and not asked (open to change):

- **A page bar click** loads that page alone, then reading goes on both ways. Back lands at the page's end, forward at
  its start, as before.
- **A thread's opening message** shows only at the very start of the feed, not above every page.
- **Arriving messages are read** only when the feed is at the bottom, since someone reading back doesn't see them.
- **The Back to latest count** is messages by others since the reader left the bottom, not the channel's unread count.
- **The Room tab** keeps its own Load older button.
