// `npm run layout-check`: opens the main screens in headless Chromium, on a phone and a desktop, from a fixed made-up
// game, and measures them. Needs no dev server. Prints one line when all is well, else one line per problem.
//
//   npm run layout-check                       # every screen
//   npm run layout-check -- room settings      # just these
//   npm run layout-check -- --shots            # save a picture of each failing screen to .screenshots/layout-check/
//
// Fails when a page scrolls sideways, text is cut off without an ellipsis or a scroll area, or two visible controls
// overlap. Waits for any verify or layout-check already running on this machine. The output is also saved to
// .logs/layout-check.log. The screens and the deliberate exceptions are in screens.ts, the measuring in measure.js.

import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Browser, chromium } from "playwright";
import { runnerImport } from "vite";
import { acquireLock } from "../dev/runLock.ts";
import { startRunLog } from "../dev/runLog.ts";
import { startBuiltWeb } from "./fakeSite.ts";
import { checkScreen } from "./run.ts";
import { SCREENS, type Size, SIZES } from "./screens.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const SHOTS = join(ROOT, ".screenshots/layout-check");
/** Pages open at once. */
const PAGES = 4;

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { shots: { type: "boolean", default: false } } });
  const unknown = positionals.filter((name) => !Object.hasOwn(SCREENS, name));
  if (unknown.length) {
    console.error(`No screen called ${unknown.join(", ")}. Screens: ${Object.keys(SCREENS).join(", ")}`);
    return 2;
  }
  const names = positionals.length ? [...new Set(positionals)] : Object.keys(SCREENS);
  const jobs = names.flatMap((name) => (Object.keys(SIZES) as Size[]).map((size) => ({ name, size })));
  acquireLock("verify", ROOT);
  const log = startRunLog("layout-check", ROOT);
  if (values.shots) {
    rmSync(SHOTS, { recursive: true, force: true });
    mkdirSync(SHOTS, { recursive: true });
  }

  const started = Date.now();
  // Built before `runnerImport`, which sets NODE_ENV to development and would make this a development bundle.
  const web = await startBuiltWeb();
  // Through Vite: plain Node refuses the shared package's JSON imports.
  const { module } = await runnerImport<typeof import("./fakeGame.ts")>(join(import.meta.dirname, "fakeGame.ts"), { logLevel: "silent" });
  const views = module.fakeViews();
  const replay = module.fakeReplay();
  // A browser for each page: headless Chromium draws WebGL on the CPU in one process per browser, so pages sharing one wait.
  const browsers = await Promise.all(Array.from({ length: Math.min(PAGES, jobs.length) }, () => chromium.launch()));
  const lines: string[][] = jobs.map(() => []);
  try {
    let next = 0;
    const worker = async (browser: Browser) => {
      while (next < jobs.length) {
        const at = next++;
        const { name, size } = jobs[at]!;
        const shot = values.shots ? join(SHOTS, `${name}-${size}.png`) : undefined;
        try {
          const problems = await checkScreen(browser, web.url, views, name, size, shot, replay);
          lines[at] = problems.map((p) => `${name} (${size}): ${p.element} ${p.detail}`);
        } catch (e) {
          lines[at] = [`${name} (${size}): could not be opened: ${(e as Error).message.split("\n").slice(0, 3).join(" ")}`];
        }
        if (shot && lines[at]!.length) lines[at]!.push(`  picture: ${shot}`);
      }
    };
    await Promise.all(browsers.map(worker));
  } finally {
    await Promise.all(browsers.map((b) => b.close()));
    await web.close();
  }

  const failed = lines.filter((l) => l.length).length;
  for (const line of lines.flat()) log.print(line);
  const seconds = Math.round((Date.now() - started) / 1000);
  log.print(failed ? `layout-check: problems on ${failed} of ${jobs.length} (${seconds}s), full output: ${log.path}` : `layout-check: ok, ${names.length} screens at ${Object.keys(SIZES).length} sizes (${seconds}s)`);
  return failed ? 1 : 0;
}

process.exitCode = await main();
