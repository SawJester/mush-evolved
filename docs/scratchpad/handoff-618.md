# Handoff: [#618](https://github.com/nearbear/mush-evolved/issues/618) Chat search: iTrackie Search tab

Written 2026-12-05 by Claude Code (Opus 5.5).

## Goal
The client half of chat search (epic [#596](https://github.com/nearbear/mush-evolved/issues/596)): a Search tab in the iTrackie that sends `chatSearch`, lists the hits and jumps to a clicked message. The issue's Invariants section is the bar. It must work in both layouts (`web/CLAUDE.md`), including seven tabs at 360px.

## State
- Worktree `.claude/worktrees/chat-search`, branch `worktree-chat-search`, based on `main` at `26a81038`.
- Nothing is committed. The worktree holds the finished, uncommitted server half, [#617](https://github.com/nearbear/mush-evolved/issues/617). The owner hasn't approved landing #617 yet; the plan is to land #617 and #618 together.
- No #618 code exists yet.
- Passing: `shared/tests/chatSearch.test.ts` (13), `shared/tests/radioPiracy.test.ts`, and the 3 `chatSearch (#617)` tests in `server/tests/GameRoom.test.ts`. `npm run verify` and `npm run build` passed on the #617 work.
- `npm install` has been run in the worktree. Without it, `@mush2/shared` resolves to the main checkout's copy.

## Done (#617, the server half #618 builds on)
- `shared/src/chatSearch.ts`:
  - `chatSearchScan`: a generator that yields stored page keys.
  - `chatSearchResults`: checks every hit again and returns the newest 50, newest first, without `id`, plus `more`.
  - `plainText` and `searchFold`: the Markdown stripping and the case/accent folding.
  - `searchChatNow`: runs a whole search at once (tests, and later #606).
- `shared/src/chat.ts`: `chatSearchQuery` and `CHAT_SEARCH_MIN`/`CHAT_SEARCH_MAX` (2 to 100 characters, trimmed). Reuse them for client-side validation.
- `shared/src/protocol.ts`: the client sends `{ type: "chatSearch", query }`; the server answers `{ type: "chatSearch", query, hits: ChatLine[], more }`. A bad query gets `malformed_message`.
- `server/src/GameRoom.ts` `sendChatSearch`: one search per 10 s per seat; the rate-limit error is `too_many_searches`, already translated in en/fr/es.
- The code maps (`docs/code-map/shared.md`, `server.md`) and `docs/process/ai-workflow.md` are updated for #617.

## Decisions
- **owner (2026-12-03):** a tab with the magnifier icon `search.png`. Rename the `TAB_ICONS.items` key to `search` in `web/src/art/assets.ts`.
- **owner (2026-12-05):** the tab is hidden in a replay (no socket); replay search is #606.
- **AI choice, not asked:** hits come newest first.
- **AI choice, not asked:** emphasis markers (`*`, `_`, `~`, backticks) are dropped from both the text and the query, rather than parsing Markdown in `shared`.
- **AI choice, not asked:** a seat with no body gets an empty answer, not an error.

## Next step
1. Add the `search` tab to `web/src/hud/ITrackie.tsx` (the `IconTab` list starts near line 245): an input that searches on Enter only, validated with `chatSearchQuery`.
2. Handle the reply where `GameScreen.tsx` routes `chatPage` (see `web/src/chatPages.tsx`). Drop any answer whose `query` isn't the latest one sent. Show `too_many_searches` like other errors.
3. Results: channel or thread name, author, cycle; draw the message with `MessageEntry` (`web/src/hud/Thread.tsx`); show "50+" when `more`. Memoize the rows (render-cost rules in `web/CLAUDE.md`).
4. Jump to a message:
   - Problem: the page choice is local state, `picked` in `usePaging` (`Thread.tsx:186`).
   - Fix: make it settable from outside, through a context or a prop.
   - Then: open the tab, thread, feature or private channel; set the page; scroll to the message and highlight it the way the unread divider's `jumpPage` already does.
5. Accessibility: announce the result count in a live region, silently in `quiet` mode. Hide the tab in replays.
6. i18n en/fr/es (`i18n` skill). Check 360px with seven tabs (a living Mush player).
7. Wrap-up for both stories: `npm run verify:web` (or `verify`, since shared and server changed too) and `build`; one `ai-workflow.md` entry; ask the owner before landing. Delete this note when it lands.

## Open questions
- Should the three AI choices above stand (newest first, approximate Markdown matching, empty answer without a body)?

## How to check
- `npm test -w shared -- chatSearch.test.ts`
- `npm test -w server -- GameRoom.test.ts -t chatSearch`
- Web tests to add, under `web/tests/hud/` (see `threadsTab.test.tsx` for the pattern).
- A visual check only if the owner asks (`play` skill); worktree ports via `npm run ports`.
