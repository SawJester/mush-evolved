// Measures the #196 scenario the same way every run: joins a ship with the fog on "whole ship", turns on 4x CPU
// throttling, walks a fixed route over the floor of the starting room (its four corners and back), then goes through
// a few doors. Prints the median and p90 of scene preparation (`prepareScene`), `describeScene`, the renderer's `setScene` and the whole React update
// (start to commit) for each walker step and each room change, plus frames per second, as a Markdown table for the
// #196 stories. The timings come from dev-only marks (`web/src/perfMarks.ts`). Expects `npm run dev` to be running.
//
// Runs only from a git worktree, never the main checkout: other sessions edit the main checkout, and each edit
// hot-reloads its dev server's page mid-walk, which breaks the join and lands in the numbers. A worktree has its own
// dev server on its own ports (`npm run ports`) and holds only committed code plus the change being measured.
//
//   npm run perf-walk                         # headless Chromium in WSL (software WebGL: before/after only)
//   npm run perf-walk -- --cdp windows        # the owner's Windows Chrome, real GPU (docs/process/commands.md)
//   npm run perf-walk -- --cdp http://host:9223
//   npm run perf-walk -- --trace /tmp/walk.json   # also save a Chrome performance trace of the walk
//   npm run perf-walk -- --rooms 5 --throttle 6
//   npm run perf-walk -- --walk "Front corridor,Bridge"   # these doors instead of the default route

import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { type Browser, chromium, type Page } from "playwright";
import { devPorts } from "../dev/ports.ts";
import { devSignIn, runName } from "./devSignIn.ts";
import { pointOn, targets, waitForArt } from "./isoProbe.ts";

requireWorktree();

const ports = devPorts();
const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: `http://localhost:${ports.web}` },
    cdp: { type: "string" },
    trace: { type: "string" },
    throttle: { type: "string", default: "4" },
    rooms: { type: "string", default: "3" },
    walk: { type: "string" },
    width: { type: "string", default: "1600" },
    height: { type: "string", default: "900" },
  },
});

/** The page's side of the probe and the marks, which this Node-only package has no DOM types for. */
interface Cell {
  x: number;
  y: number;
}
interface FloorPoint {
  cell: Cell;
  x: number;
  y: number;
}
interface Probe {
  hover: string | null;
  you: (Cell & { moving: boolean }) | null;
  floor(): FloorPoint[];
}
type PageGlobals = {
  document: { querySelector(s: string): unknown };
  performance: { now(): number; clearMeasures(): void; getEntriesByType(t: string): { name: string; duration: number }[] };
  requestAnimationFrame(cb: () => void): number;
  __mush2Perf?: boolean;
  __perfFrames?: number;
};
/** What evaluate callbacks cast the viewport to (they run in the page, so they can't call helpers from here). */
type Probed = { isoProbe?: Probe };

const MEASURES = ["prepareScene", "describeScene", "setScene", "commit"] as const;
type Measure = (typeof MEASURES)[number];
type Samples = Record<Measure, number[]>;
const emptySamples = (): Samples => ({ prepareScene: [], describeScene: [], setScene: [], commit: [] });

/** How long nothing may be re-described before a walk or room change counts as settled. */
const QUIET_MS = 600;
/** How long a walk across a room may take at the throttled rate before the run gives up. */
const WALK_TIMEOUT_MS = 30_000;
/** How long after moving the pointer to read what hit-testing has under it. */
const HOVER_WAIT_MS = 400;

const throttle = Number(args.throttle);

/** Stops unless this is a linked git worktree (its git dir differs from the shared one). */
function requireWorktree(): void {
  const [gitDir, commonDir] = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], { encoding: "utf8" }).trim().split("\n");
  if (gitDir !== commonDir) return;
  console.error("perf-walk runs only from a git worktree, not the main checkout: other sessions' edits hot-reload the dev server's page mid-walk. See \"perf-walk\" in docs/process/commands.md.");
  process.exit(1);
}

async function openBrowser(): Promise<Browser> {
  if (!args.cdp) return chromium.launch();
  const url = args.cdp === "windows" ? `http://${windowsHost()}:9223` : args.cdp;
  try {
    return await chromium.connectOverCDP(url, { timeout: 10_000 });
  } catch (e) {
    throw new Error(`Couldn't reach Chrome's DevTools at ${url}: is the debugging Chrome running and the port proxy set up? See "perf-walk" in docs/process/commands.md.\n${e}`);
  }
}

/** The Windows host as WSL sees it: the default route's gateway, which can change on reboot. */
function windowsHost(): string {
  const route = execFileSync("ip", ["route", "show", "default"], { encoding: "utf8" });
  const host = route.split(/\s+/)[2];
  if (!host) throw new Error(`No default route in WSL to find the Windows host from: "${route.trim()}"`);
  return host;
}

async function run(page: Page): Promise<void> {
  await devSignIn(page, args.url!, runName("Perf walk"));
  await page.getByRole("button", { name: /Español/ }).click(); // the Spanish ship, off the one the owner plays on in dev
  await page.locator(".pod-state:not([inert]) .pod-character:not([disabled])").first().click(); // dev ships keep running: earlier runs hold some crew
  await page.locator(".pod-state:not([inert]) .pod-board").click();
  await page.locator(".three-panel").waitFor({ timeout: 90_000 });
  await waitForArt(page);
  await page.locator(".wake").waitFor({ state: "detached" }); // the cryo wake-up intro covers the room on joining
  await settle(page);

  console.error("  joined");
  const gl = await webglRenderer(page);
  const version = page.context().browser()?.version() ?? "?";
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  await page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    g.__perfFrames = 0;
    const tick = () => {
      g.__perfFrames!++;
      g.requestAnimationFrame(tick);
    };
    g.requestAnimationFrame(tick);
  });
  if (args.trace) await browser.startTracing(page, { path: args.trace, screenshots: false, categories: TRACE_CATEGORIES });

  const startRoom = await roomTitle(page);
  const steps = emptySamples();
  const stepFrames = { frames: 0, ms: 0 };
  const corners = await routeCells(page);
  const walked: Cell[] = [];
  for (const cell of corners) walked.push(await walkTo(page, cell, steps, stepFrames));

  const changes = emptySamples();
  const changeFrames = { frames: 0, ms: 0 };
  const route: string[] = [startRoom];
  const wanted = args.walk?.split(",").map((r) => r.trim());
  for (let i = 0; i < (wanted?.length ?? Number(args.rooms)); i++) {
    route.push(await throughDoor(page, wanted?.[i], route, changes, changeFrames));
  }

  if (args.trace) await browser.stopTracing();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  const software = /swiftshader|llvmpipe|software/i.test(gl);
  console.log(`\n${args.cdp ? "Chrome over CDP" : "Headless Chromium"} ${version}, ${throttle}x CPU throttling, ${args.width}x${args.height}, whole-ship fog, dev build`);
  console.log(`WebGL: ${gl}`);
  if (!args.cdp || software) {
    console.log("**Software WebGL (SwiftShader): these numbers are for before/after comparison only, not for the #196 tables.**");
  }
  console.log(`Route: floor of ${startRoom} (cells ${walked.map((c) => `${c.x},${c.y}`).join(" → ")}), then ${route.slice(1).join(" → ")}\n`);
  console.log("| | Samples | Scene preparation median / p90 | `describeScene` median / p90 | `setScene` median / p90 | React update median / p90 | fps |");
  console.log("|---|---|---|---|---|---|---|");
  console.log(row("Walker step (each update)", steps.commit.length, steps, stepFrames));
  console.log(row("Room change (sum per change)", route.length - 1, changes, changeFrames));
  if (args.trace) console.log(`\nTrace: ${args.trace} (open in DevTools' Performance panel)`);
}

const TRACE_CATEGORIES = [
  "-*",
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
  "disabled-by-default-devtools.timeline.stack",
  "v8.execute",
  "disabled-by-default-v8.cpu_profiler",
  "blink.user_timing",
  "latencyInfo",
  "toplevel",
];

function row(label: string, n: number, s: Samples, f: { frames: number; ms: number }): string {
  const cell = (xs: number[]) => (xs.length ? `${ms(quantile(xs, 0.5))} / ${ms(quantile(xs, 0.9))}` : "–");
  const fps = f.ms > 0 ? (f.frames / (f.ms / 1000)).toFixed(1) : "–";
  return `| ${label} | ${n} | ${cell(s.prepareScene)} | ${cell(s.describeScene)} | ${cell(s.setScene)} | ${cell(s.commit)} | ${fps} |`;
}

const ms = (x: number) => `${x.toFixed(1)} ms`;

/** Nearest-rank quantile. */
function quantile(xs: number[], q: number): number {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!;
}

async function webglRenderer(page: Page): Promise<string> {
  return page.evaluate(`(() => {
    const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
    if (!gl) return "none";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  })()`);
}

const roomTitle = (page: Page) => page.locator(".room-title").innerText();

/**
 * The floor route: the room's four corner cells (top, right, bottom, left on screen) and back to the first. The room
 * and its floor are the same every run, so the route is too.
 */
async function routeCells(page: Page): Promise<Cell[]> {
  const floor = (await page.locator(".iso-viewport").evaluate((el) => (el as unknown as Probed).isoProbe?.floor() ?? [])).map((f) => f.cell);
  if (!floor.length) throw new Error("No floor in the starting room");
  const pick = (score: (c: Cell) => number) => floor.reduce((best, c) => (score(c) < score(best) ? c : best));
  const top = pick((c) => c.x + c.y);
  return [top, pick((c) => c.y - c.x), pick((c) => -(c.x + c.y)), pick((c) => c.x - c.y), top];
}

/**
 * Clicks the floor at `cell` (or, if something clickable covers it or it's off screen, the nearest cell that's bare),
 * waits until you stand there and the room has settled, and adds the updates it took to `into`. Returns the cell walked
 * to: other crew standing about can make it a neighbour of `cell`, which the printed route shows.
 */
async function walkTo(page: Page, cell: Cell, into: Samples, frames: { frames: number; ms: number }): Promise<Cell> {
  const viewport = page.locator(".iso-viewport");
  const box = (await viewport.boundingBox())!;
  const floor = await viewport.evaluate((el) => (el as unknown as Probed).isoProbe?.floor() ?? []);
  const inside = (p: FloorPoint) => p.x > box.x + 8 && p.y > box.y + 8 && p.x < box.x + box.width - 8 && p.y < box.y + box.height - 8;
  const near = floor.filter(inside).sort((a, b) => Math.abs(a.cell.x - cell.x) + Math.abs(a.cell.y - cell.y) - (Math.abs(b.cell.x - cell.x) + Math.abs(b.cell.y - cell.y)));
  const clickable = await targets(page);
  for (const p of near) {
    // Bare floor: outside every clickable thing's box (people, equipment, doors, items), with the room's own element
    // under the point (no HUD over it).
    if (clickable.some((t) => p.x > t.x - 4 && p.x < t.x + t.width + 4 && p.y > t.y - 4 && p.y < t.y + t.height + 4)) continue;
    const bare = await viewport.evaluate((el, at) => {
      const g = globalThis as unknown as { document: { elementFromPoint(x: number, y: number): unknown } };
      return (el as unknown as { contains(o: unknown): boolean }).contains(g.document.elementFromPoint(at.x, at.y));
    }, { x: p.x, y: p.y });
    if (!bare) continue;
    // A neighbouring room can be drawn over this room's floor, and clicking it acts as its door; only hit-testing
    // knows. The hover key lands with a React render, which takes a while at 4x throttling, so give it time.
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(HOVER_WAIT_MS);
    if ((await viewport.evaluate((el) => (el as unknown as Probed).isoProbe?.hover ?? null)) !== null) continue;
    await settle(page);
    const start = await mark(page);
    await page.mouse.click(p.x, p.y);
    const arrived = viewport.evaluate(
      (el, c) =>
        new Promise<void>((done) => {
          const g = globalThis as unknown as PageGlobals;
          const check = () => {
            const you = (el as unknown as Probed).isoProbe?.you;
            if (you && you.x === c.x && you.y === c.y && !you.moving) done();
            else g.requestAnimationFrame(check);
          };
          check();
        }),
      p.cell,
    );
    const late = new Promise<"late">((done) => setTimeout(() => done("late"), WALK_TIMEOUT_MS));
    if ((await Promise.race([arrived, late])) === "late") {
      const you = await viewport.evaluate((el) => (el as unknown as Probed).isoProbe?.you ?? null);
      throw new Error(`Clicked floor cell ${p.cell.x},${p.cell.y} but after ${WALK_TIMEOUT_MS / 1000}s you're at ${you ? `${you.x},${you.y}${you.moving ? ", still walking" : ""}` : "nowhere drawn"}`);
    }
    console.error(`  walked to ${p.cell.x},${p.cell.y}`);
    await countFrames(page, start, frames);
    await settle(page);
    await collect(page, into);
    return p.cell;
  }
  throw new Error(`No bare floor on screen near cell ${cell.x},${cell.y}`);
}

/**
 * Double-clicks the reachable door labelled `label` (or, without one, the first by label whose room isn't on the
 * route yet), waits until the new room is drawn and settled, and adds the sum of each measure over it to `into`.
 */
async function throughDoor(page: Page, label: string | undefined, route: string[], into: Samples, frames: { frames: number; ms: number }): Promise<string> {
  const from = await roomTitle(page);
  const doors = (await targets(page, (t) => t.kind === "door" && t.reachable)).sort((a, b) => a.title.localeCompare(b.title));
  const door = label ? doors.find((d) => d.title.toLowerCase() === label.toLowerCase()) : (doors.find((d) => !route.includes(d.title)) ?? doors[0]);
  if (!door) throw new Error(`No reachable door${label ? ` to "${label}"` : ""} from ${from}; doors: ${doors.map((d) => d.title).join(", ")}`);
  const at = await pointOn(page, door);
  if (!at) throw new Error(`No clickable pixel on the door to ${door.title}`);
  await settle(page);
  const start = await mark(page);
  await page.mouse.dblclick(at.x, at.y);
  await page.locator(".room-title").filter({ hasNotText: from }).waitFor({ timeout: 60_000 });
  await page.locator(".iso-room[data-leaving]").waitFor({ state: "detached", timeout: 60_000 });
  await waitForArt(page);
  await countFrames(page, start, frames);
  await settle(page);
  const one = emptySamples();
  await collect(page, one);
  for (const m of MEASURES) into[m].push(one[m].reduce((a, b) => a + b, 0));
  const to = await roomTitle(page);
  console.error(`  ${from} → ${to}`);
  return to;
}

/** Clears the marks and notes the time and frame count, at the start of a measured span. */
async function mark(page: Page): Promise<{ at: number; frames: number }> {
  return page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    g.performance.clearMeasures();
    return { at: g.performance.now(), frames: g.__perfFrames ?? 0 };
  });
}

/** Adds the frames drawn since `start` to `frames`: read when the walk ends, so the quiet wait after it isn't counted. */
async function countFrames(page: Page, start: { at: number; frames: number }, frames: { frames: number; ms: number }): Promise<void> {
  const now = await page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    return { at: g.performance.now(), frames: g.__perfFrames ?? 0 };
  });
  frames.frames += now.frames - start.frames;
  frames.ms += now.at - start.at;
}

/** Adds the marks since the last `mark` to `into`. */
async function collect(page: Page, into: Samples): Promise<void> {
  const measures = await page.evaluate(() => (globalThis as unknown as PageGlobals).performance.getEntriesByType("measure").map((e) => ({ name: e.name, duration: e.duration })));
  for (const e of measures) {
    const name = e.name.replace(/^mush2:/, "") as Measure;
    if (MEASURES.includes(name)) into[name].push(e.duration);
  }
}

/** Waits until nothing has been re-described for QUIET_MS (walkers stopped, the next view drawn). */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(
    (quiet) => {
      const g = globalThis as unknown as PageGlobals;
      const all = g.performance.getEntriesByType("measure") as unknown as { name: string; startTime: number; duration: number }[];
      const last = all.filter((e) => e.name === "mush2:describeScene").at(-1);
      return !last || g.performance.now() - (last.startTime + last.duration) > quiet;
    },
    QUIET_MS,
    { polling: 100, timeout: 60_000 },
  );
}

const browser = await openBrowser();
try {
  const context = await browser.newContext({ viewport: { width: Number(args.width), height: Number(args.height) } });
  await context.addInitScript(() => {
    localStorage.setItem("mush2.fogDepth", "all");
    (globalThis as unknown as PageGlobals).__mush2Perf = true;
  });
  const page = await context.newPage();
  try {
    await run(page);
  } finally {
    await context.close();
  }
} finally {
  await browser.close(); // over CDP this only disconnects; the Windows Chrome keeps running
}
