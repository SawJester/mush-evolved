---
name: play
disable-model-invocation: true
description: Manual only, run when the user asks (/play). Launch the game and look at it in a real (headless) browser, on desktop and on a phone. Use after any UI, renderer, layout, or asset change, or when asked to run, screenshot, or check the game visually (including on mobile). Starts the dev servers if needed, joins a match as a desktop and a phone player, inspects, examines, chats, takes items, walks through doors, and saves screenshots to read.
---

# Play the game and look at it

Typecheck and unit tests don't show whether the UI looks right. This does.

## 1. Make sure the dev servers are up

Ports depend on the checkout: the main checkout uses :5173 (web) and :8787 (server); each git worktree gets its own pair so both can run at once. `npm run dev` and `npm run screenshot` pick the right pair themselves. Run `npm run ports` to see them, and use those numbers for the `curl`s below instead of 5173/8787 when in a worktree. Never point a worktree at the main checkout's servers: you would be testing the wrong code.

```bash
npm run ports
curl -sf http://localhost:5173 >/dev/null && curl -s http://localhost:8787 >/dev/null && echo up || echo down
```

If down, start them **as a background task** (Bash `run_in_background: true`), logging to the session's scratchpad directory (named in the system prompt; there is no environment variable for it):

```bash
npm run dev > <scratchpad>/dev.log 2>&1
```

Then poll until both ports answer (don't `sleep` a fixed time):

```bash
timeout 60 bash -c 'until curl -sf http://localhost:5173 >/dev/null && curl -s http://localhost:8787 >/dev/null; do sleep 1; done'
```

If a background `npm run dev` exits immediately, the ports are probably already taken by servers that are still running (Vite runs with `--strictPort`, so it fails rather than moving). Check with the `curl` above before assuming failure. When you finish in a worktree, tell the user the worktree's web URL (from `npm run ports`) so they can try it in their own browser.

## 2. Drive it

```bash
npm run screenshot
```

Multiplayer needs an account, so every tool that joins first opens `/auth/dev?name=...` (dev sign-in, `tools/src/play/devSignIn.ts`; `npm run dev` on localhost only), with a random suffix on the name so each run boards a new ship instead of resuming the last one. A hand-driven browser does the same: open `http://localhost:<web port>/auth/dev?name=Tester` once, and it lands signed in on the lobby.

`tools/src/play/screenshot.ts` joins as "Playwright" on a 1600x1000 desktop and as "Playwright (phone)" on an emulated Galaxy S8 (touch, 360x740: **360px is the narrowest width we support**, so the phone pass tests it), at the same time so both land in one match (no bots: the ship stays in pre-selection with just the two of them unless you seat bots from the Superkube's Crew tab in the cheat room). The desktop pass runs first, then the phone pass. Saves to `.screenshots/` (gitignored). `-- --only desktop` or `-- --only mobile` runs one pass; `-- --phone "iPhone 13"` uses another Playwright device. The phone renders at device pixel ratio 2, not the S8's 3: headless Chromium draws WebGL on the CPU, so the phone pass's time grows with its pixel count (about 1.5 min at 3, 1 min at 2, 30 s at 1); `-- --scale 3` checks the real ratio. Each pass gets its own browser so the two don't share one software GPU. Once a step fails with the game no longer on screen (a failed join, or the dev server reloading because code was edited mid-run), the rest of that pass is skipped instead of each step waiting out 30 s, so don't edit `server/`, `shared/` or `web/` while it runs.

Desktop:

| File | State |
|---|---|
| `01-game.png` | In the starting room after joining |
| `02-inspect.png` | Inspect panel open on another crew member |
| `03-examine.png` | Room equipment selected and examined (private line in the room log) |
| `04-chat.png` | Global chat tab with a sent message |
| `05-take.png` | Inventory overlay open (sack button, room view's lower right) after taking an item |
| `06-moved.png` | After double-clicking a reachable door |

Phone (every phone step also fails if the page scrolls sideways):

| File | State |
|---|---|
| `m01-room.png` | Room panel after joining; bottom nav shown, ship map absent |
| `m02-peek-person.png` | Peek bar on another crew member (skipped if nobody else is in the room) |
| `m03-peek-examine.png` | Equipment examined from the peek bar, then the iTrackie room log |
| `m04-chat-focused.png` | Global chat sent with the input still focused; the nav must be hidden |
| `m05-inventory.png` | Inventory overlay over the room after a take (or drop) |
| `m05c-resources.png` | The nameplate's "…" open, showing your other resources past the first two |
| `m05b-ship.png` | Ship card (resources and titles) open from the ship button, room view's lower left |
| `m06-door-go.png` | After tapping a door and pressing Go in the peek bar |
| `m07-wide-room.png` | A room wider than the phone: scrolls sideways at 1x with you in view (walks up to 6 doors to find one; skipped if none) |
| `m08-landscape.png` | The phone rotated (740x360 by default); the top bar must be one row |

A failed step saves `<name>-FAILED.png` showing the page at the moment it failed. The script exits non-zero on any failed step **or any browser console error**, and prints the errors.

Options: `npm run screenshot -- --name Alice --out <dir> --url <web> --server <party>`.

## 3. Look at the screenshots

Hand the PNGs to the `visual-check` subagent (Agent tool, `subagent_type: "visual-check"`) instead of reading them here: an image stays in the conversation's context for the rest of the session, and screenshot-heavy sessions were the most expensive ones. Tell it which files to read, what the change was supposed to do, and which items below matter for this change; it reports back in text. Read a PNG yourself only when its report leaves you unsure, or when the user asks you to look. Whoever looks must **actually look** and check what the change was supposed to affect, and also glance for regressions:

- Isometric room: walls, floor, and furniture in the right order; people standing on the floor, not inside machinery.
- Top bar: AP (pink `pa1`) and MP (cyan `pa2`) pips match the numbers next to them.
- Panels: inspect on the left, iTrackie tabs on the right, nothing overflowing or clipped.

Phone screenshots (mobile is first-class, see CLAUDE.md rule 7):

- Top bar visible in every shot: two rows in portrait (name, role, buttons; then AP/MP and HP/morale side by side), one row in landscape. Long names cut off with an ellipsis, not wrapping. The stats row is tuned to fit 360px (about 10px to spare): adding anything to it needs a 360px check.
- Bottom nav visible (except while typing), with the active panel highlighted; nothing hidden under it or the notch.
- Iso room never below 1x: pixels crisp, doors big enough to tap. Wide rooms scroll sideways, not squeezed.
- Peek bar shows the right name and only legal actions; Go appears only for reachable doors.
- Touch targets look about 32px tall or more; no hover-only information.

**What headless can't check:** the on-screen keyboard. iOS Safari doesn't shrink the page for it, so after a layout change near the chat input, ask the user to check it on a real phone (`npm run dev -w web -- --host`, then open the LAN address) and say it's unverified until they do.

Report what you saw, including anything that looks off even if it's unrelated to the change.

## Extending the script

To check a new interaction, add a `step(...)` in `desktopSteps` and, if it's something a phone player does, in `mobileSteps` (use `.tap()` and the bottom nav there; throw `Skip` when the game state can't support the step). Prefer role/label locators (`getByRole`, `getByLabel`) over CSS classes where the UI exposes them. Code passed to `page.waitForFunction` runs in the browser: pass it as a string, because the `tools` package has no DOM types.

## Setup (already done on this machine)

Playwright's Chromium is in `~/.cache/ms-playwright`. On a fresh WSL install it needs system libraries, which require sudo (the user must run this; Claude can't enter a password):

```bash
cd ~/mush2/tools && npx playwright install chromium && sudo npx playwright install-deps chromium
```

A launch error mentioning `libnspr4.so` (or another missing `.so`) means that second command hasn't been run.

## Tooling commands

- `npm run ship-view`: one screenshot of the iso view showing the whole ship (`--walk "Front corridor"` into a room first, `--clip x,y,w,h` and `--scale 3` to zoom), to `.screenshots/ship.png`. Needs `npm run dev`. See `web/src/iso/CLAUDE.md`.
- `npm run ship-render`: the iso scene drawn offline from the atlases with the client's `placeScene`, to `.screenshots/ship-render.png`: no browser or dev server, no fog, the same image every time (`--cells=x0,y0,x1,y1` and `--scale 4` to zoom, `--room`/`--depth` for the scene as seen from a room, `--ends` to mark and list wall ends that touch nothing, `--add`/`--drop` to try wall pieces). No people or effects; use `ship-view` for what the browser shows. See `web/src/iso/CLAUDE.md`.
- `npm run ship-top`: the same scene from above as plain shapes, to `.screenshots/ship-top.png`: floor in each room's colour (lighter for walkways and paths), walls on the cell edges they stand on, doors, posts, furniture footprints, room names and a numbered grid on the ship plan. Same `--cells=`, `--room`, `--depth`, `--ends` options; `--cell 32` for bigger cells. The easiest way to read placements.
- `node tools/src/play/terminalShots.ts`: opens the Laboratory's research terminal (working once on the first offered research) and the Nexus's NERON core, on a desktop and a 360px phone, saving `term-*.png` and `m-term-*.png` (each with a `-mid` shot scrolled halfway) to `.screenshots/`. Needs `npm run dev`. Walks to the Nexus through the Room region's exit list, since some doors aren't clickable on the canvas.
- `npm run types -w server`: regenerate `server/worker-configuration.d.ts` after changing `wrangler.jsonc` or the exported Durable Object classes.
