// Render check: a move in a full game must stay inside a loose budget, so a component whose cost grows with the game
// (chat volume, threads, players) is caught before it lands. Fills the Spanish dev ship with 16 players and a lot of
// chat (fullGame.ts), then plays one of them in headless Chromium, on desktop and at 360px, making floor walks and
// door moves, and reads what each cost from `window.__mush2Renders` (web/src/RenderWatch.tsx).
//
//   npm run perf                    # needs `npm run dev`; takes one to two minutes
//   npm run perf -- --moves 10      # of each kind, per layout (default 3)
//
// Exits 0 within budget, 1 over it, 2 if it could not measure. An edit to `web` during the run reloads the page, which
// ends the run with 2.
//
// Only one perf runs at a time on this machine (`../dev/runLock.ts`): a second one prints who holds the lock and waits.

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { type BrowserContext, type BrowserContextOptions, chromium, type Page } from "playwright";
import { PERF_BUDGET_MS } from "../../../web/src/renderBudget.ts";
import { devPorts } from "../dev/ports.ts";
import { acquireLock, STALE_MS } from "../dev/runLock.ts";
import { targets, waitForArt } from "../play/isoProbe.ts";
import { fillGame, type Player, volumeOf } from "./fullGame.ts";
import { judge, type Move } from "./judge.ts";

const ports = devPorts();
const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: `http://localhost:${ports.web}` },
    server: { type: "string", default: `http://localhost:${ports.server}` },
    moves: { type: "string", default: "3" },
  },
});
const movesEach = Number(args.moves);

const ROOT = resolve(import.meta.dirname, "../../..");
/** Well over what one `--moves` step takes (three moves in each layout), so a long run keeps its lock. */
const STEP_MAX_MS = 60_000;

const LAYOUTS: { name: string; phone: boolean; options: BrowserContextOptions }[] = [
  { name: "desktop", phone: false, options: { viewport: { width: 1280, height: 800 } } },
  { name: "phone (360px)", phone: true, options: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
];

/** A move is over once no update has come for this long. */
const QUIET_MS = 500;
const SETTLE_TIMEOUT_MS = 20_000;
/** The least full a game may be for the numbers to mean anything. */
const FULL = { crew: 16, chat: 400, threads: 12, channels: 3, log: 50, planets: 4 };

interface Cell {
  x: number;
  y: number;
}
/** The page's side, which this Node-only package has no DOM types for. */
type PageGlobals = {
  document: {
    elementFromPoint(x: number, y: number): unknown;
    querySelector(selector: string): Probed | null;
  };
  performance: { now(): number };
  requestAnimationFrame(cb: () => void): number;
  __mush2Renders?: { at: number; ms: number }[];
};
type Probed = {
  isoProbe?: { hover: string | null; you: (Cell & { moving: boolean }) | null; floor(): { cell: Cell; x: number; y: number }[] };
  contains(o: unknown): boolean;
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
};

const VIEWPORT = ".iso-viewport";

async function main(): Promise<number> {
  if (!Number.isInteger(movesEach) || movesEach < 1) throw new Error("--moves must be a whole number from 1");
  acquireLock("perf", ROOT, { staleMs: Math.max(STALE_MS, movesEach * STEP_MAX_MS) });
  for (const url of [args.url!, args.server!]) {
    const up = await fetch(url, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
    if (!up) throw new Error(`Not reachable: ${url}. Start the dev servers with \`npm run dev\`.`);
  }
  const { player, close } = await fillGame(args.server!, (line) => console.log(line));
  const moves: Move[] = [];
  try {
    const { room, ...volume } = await volumeOf(args.server!, player);
    console.log(`full game: ${Object.entries(volume).map(([what, n]) => `${what} ${n}`).join(", ")}; starting in ${room}`);
    for (const [what, least] of Object.entries(FULL)) {
      const n = volume[what as keyof typeof FULL];
      if (n < least) throw new Error(`the game isn't full: ${what} is ${n}, expected at least ${least}`);
    }
    // One layout after the other, on the same seat: at once, they would slow each other down.
    for (const layout of LAYOUTS) {
      const browser = await chromium.launch();
      try {
        moves.push(...(await measure(await openGame(await browser.newContext(layout.options), player), layout)));
      } finally {
        await browser.close();
      }
    }
  } finally {
    close();
  }

  const rows = judge(moves, PERF_BUDGET_MS);
  console.log(`\nSlowest React update of each move, in ms (dev build):`);
  console.log("| Layout | Move | Moves | Updates | Median | Budget | Worst | |\n|---|---|---|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.layout} | ${r.kind} | ${r.moves} | ${r.updates} | ${r.median.toFixed(1)} | ${r.budget} | ${r.worst.toFixed(1)} | ${r.over ? "OVER" : "ok"} |`);
  if (!rows.some((r) => r.over)) return 0;
  console.log(`\nOver budget. Record a move with the React DevTools profiler; web/CLAUDE.md "Render cost" lists the usual causes.`);
  return 1;
}

/** Opens the game on the player's seat, past the lobby, with tips off so none covers the room, and still stars: drawing them in software slows every step. */
async function openGame(context: BrowserContext, player: Player): Promise<Page> {
  const split = player.cookie.indexOf("=");
  await context.addCookies([{ name: player.cookie.slice(0, split), value: player.cookie.slice(split + 1), url: args.url! }]);
  const seat = JSON.stringify({ roomId: player.roomId, token: player.token });
  await context.addInitScript(`sessionStorage.setItem("mush2.seat", ${JSON.stringify(seat)}); localStorage.setItem("mush2.tips", '{"on":false,"muted":[],"snoozed":[]}'); localStorage.setItem("mush2.graphics", '{"starfield":"still"}');`);
  const page = await context.newPage();
  await page.goto(new URL("/play", args.url!).href);
  await page.locator(".three-panel").waitFor({ timeout: 20_000 });
  await waitForArt(page);
  await page.locator(".wake").waitFor({ state: "detached" });
  return page;
}

async function measure(page: Page, { name, phone }: (typeof LAYOUTS)[number]): Promise<Move[]> {
  let reloaded = false;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) reloaded = true;
  });
  const moves: Move[] = [];
  const home = await roomTitle(page);
  await settle(page);
  try {
    for (let i = 0; i < movesEach; i++) {
      moves.push({ layout: name, kind: "floor", updates: await floorWalk(page, phone) });
      moves.push({ layout: name, kind: "leave", updates: await throughDoor(page) });
      moves.push({ layout: name, kind: "enter", updates: await throughDoor(page, home) });
    }
  } catch (e) {
    if (reloaded) throw new Error("the page reloaded mid-run (was a file under web edited?): run again");
    throw e;
  }
  if (reloaded) throw new Error("the page reloaded mid-run (was a file under web edited?): run again");
  return moves;
}

const roomTitle = (page: Page) => page.locator(".room-title h2").innerText();

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Goes through the door to `to` (or the first one that works), and returns the updates that took. It uses the exits in
 * the screen reader's room list (hud/RoomList.tsx), which make the same move in every layout: a door in a near wall is
 * not drawn, so the way back into a room may have nothing to press in the room view.
 */
async function throughDoor(page: Page, to = ""): Promise<number[]> {
  const from = await roomTitle(page);
  await clear(page);
  const exit = to ? { hasText: new RegExp(`(?:^|\\s)${escapeRegExp(to)},`) } : undefined;
  await page.locator('section[aria-keyshortcuts="R"] [data-group="exits"] button:not([aria-disabled])', exit).first().focus();
  // A move takes a double press (hud/DoublePress.tsx).
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.locator(".room-title h2", { hasNotText: new RegExp(`^${escapeRegExp(from)}$`) }).waitFor({ timeout: 10_000 });
  await page.locator(".iso-room[data-leaving]").waitFor({ state: "detached" });
  return settle(page);
}

/** Walks to the farthest bare floor cell on screen, and returns the updates that took. */
async function floorWalk(page: Page, phone: boolean): Promise<number[]> {
  const viewport = page.locator(VIEWPORT);
  const { you, floor } = await viewport.evaluate((el) => {
    const room = el as unknown as Probed;
    const r = room.getBoundingClientRect();
    const onScreen = room.isoProbe!.floor().filter((p) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom);
    return { you: room.isoProbe!.you, floor: onScreen };
  });
  if (!you) throw new Error("your character isn't drawn in the room");
  const away = (c: Cell) => Math.abs(c.x - you.x) + Math.abs(c.y - you.y);
  const things = await targets(page);
  const clear4 = (p: Cell) => !things.some((t) => p.x > t.x - 4 && p.x < t.x + t.width + 4 && p.y > t.y - 4 && p.y < t.y + t.height + 4);
  // Bare cells first; in a crowded room there may be none, and then hit-testing decides below.
  const cells = floor.filter((f) => away(f.cell) > 0).sort((a, b) => Number(clear4(b)) - Number(clear4(a)) || away(b.cell) - away(a.cell));
  for (const p of cells) {
    await page.mouse.move(p.x, p.y);
    // The hover key lands with React's next render; wait for a frame so even a slow render commits before we read it.
    const bare = await viewport.evaluate(
      (el, at) =>
        new Promise<boolean>((done) => {
          const g = globalThis as unknown as PageGlobals;
          g.requestAnimationFrame(() => {
            const room = el as unknown as Probed;
            done(room.contains(g.document.elementFromPoint(at.x, at.y)) && room.isoProbe?.hover === null);
          });
        }),
      { x: p.x, y: p.y },
    );
    if (!bare) continue;
    await clear(page);
    if (phone) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    const updates = await settle(page);
    const now = await viewport.evaluate((el) => (el as unknown as Probed).isoProbe?.you ?? null);
    if (now && (now.x !== you.x || now.y !== you.y)) return updates;
  }
  throw new Error(`no floor to walk to in ${await roomTitle(page)}`);
}

/** Forgets the updates so far. */
async function clear(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as PageGlobals).__mush2Renders = [];
  });
}

/** Waits until QUIET_MS has passed with no update and nobody walking, then returns the updates since `clear`. */
async function settle(page: Page): Promise<number[]> {
  const since = await page.evaluate(() => (globalThis as unknown as PageGlobals).performance.now());
  await page.waitForFunction(
    ({ quiet, since, viewport }) => {
      const g = globalThis as unknown as PageGlobals;
      if (g.document.querySelector(viewport)?.isoProbe?.you?.moving) return false;
      const last = g.__mush2Renders?.at(-1);
      return g.performance.now() - Math.max(since, last ? last.at + last.ms : 0) > quiet;
    },
    { quiet: QUIET_MS, since, viewport: VIEWPORT },
    { polling: 50, timeout: SETTLE_TIMEOUT_MS },
  );
  return page.evaluate(() => ((globalThis as unknown as PageGlobals).__mush2Renders ?? []).map((r) => r.ms));
}

// Exits outright: the dev server can leave a closed WebSocket's handshake unfinished, which would keep Node running.
try {
  process.exit(await main());
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
