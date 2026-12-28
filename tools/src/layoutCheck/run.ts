// Opens screens in a real browser and measures them (measure.js). The command line is layoutCheck.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page } from "playwright";
import type { PlayerView } from "@mush2/shared";
import { type FakeReplay, fakeSite } from "./fakeSite.ts";
import { type Exception, EXCEPTIONS, NEXT_CYCLE_AT, NOW, type ProblemKind, type Viewer, SCREENS, type Size, SIZES } from "./screens.ts";

export interface Problem {
  kind: ProblemKind;
  element: string;
  detail: string;
}

const MEASURE = readFileSync(join(import.meta.dirname, "measure.js"), "utf8").replace(/^(\/\/.*\n)+/, "").trim();
/** Between two measurements that must agree, and how long a screen may take to stop moving. The limits are long for a busy machine; only a broken screen reaches them. */
const SETTLE_MS = 150;
const SETTLE_LIMIT_MS = 45_000;
const STEP_TIMEOUT_MS = 45_000;

/** What is wrong on the page as it is now. */
export function measure(page: Page, exceptions: readonly Exception[] = EXCEPTIONS): Promise<Problem[]> {
  return page.evaluate(`(${MEASURE})(${JSON.stringify(exceptions)})`);
}

/** Every visible box, as text: the same twice running means fonts, images and transitions are done moving things. */
const BOXES = `document.fonts.ready.then(() => [...document.images].every((i) => i.complete || i.loading === "lazy") + [...document.body.querySelectorAll("*")].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join(";"))`;

async function settle(page: Page): Promise<void> {
  const limit = Date.now() + SETTLE_LIMIT_MS;
  let last = "";
  for (;;) {
    const now = (await page.evaluate(BOXES)) as string;
    if (now === last && now.startsWith("true")) return;
    if (Date.now() > limit) throw new Error("the screen never stopped moving");
    last = now;
    await page.waitForTimeout(SETTLE_MS);
  }
}

/** Opens one screen at one size in a browser context of its own, and measures it. `shot` is saved if anything is wrong. */
export async function checkScreen(browser: Browser, url: string, views: Record<Viewer, PlayerView>, name: string, size: Size, shot?: string, replay?: FakeReplay): Promise<Problem[]> {
  const screen = SCREENS[name]!;
  const context = await browser.newContext({ ...SIZES[size], reducedMotion: "reduce", locale: "en-US", timezoneId: "UTC" });
  try {
    await fakeSite(context, { view: views[screen.at ? "spectator" : (screen.seat ?? "human")], now: NOW, nextCycleAt: NEXT_CYCLE_AT, ...(replay && { replay }) });
    // Nothing that differs between runs: the clock stands still, and tip cards (over the room on purpose) are off.
    await context.clock.setFixedTime(NOW);
    await context.addInitScript(`localStorage.setItem("mush2.tips", '{"on":false}');`);
    // A seat of its own opens the game at once, without the lobby or the wake-up.
    if (screen.seat) await context.addInitScript(`sessionStorage.setItem("mush2.seat", '{"roomId":"ship-test","token":"tok-test"}');`);
    const page = await context.newPage();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    try {
      await page.goto(`${url}${screen.at?.path ?? (screen.seat ? "/play" : "/")}`);
      await page.locator(screen.at?.ready ?? (screen.seat ? ".three-panel" : ".pod-ship")).first().waitFor({ state: "attached" });
      // The room's names and figures are placed once its art has loaded. The dead have no room view.
      if (screen.seat && screen.seat !== "dead") await page.locator('[data-art="ready"]').first().waitFor({ state: "attached" });
      if (screen.seat === "mush") await page.getByRole("dialog").getByRole("button").click();
      await screen.open(page, size);
      // Off whatever was clicked, so no tooltip opens.
      await page.mouse.move(0, 0);
      await settle(page);
      const problems = await measure(page);
      if (problems.length && shot) await page.screenshot({ path: shot });
      return problems;
    } catch (e) {
      if (shot) await page.screenshot({ path: shot }).catch(() => {});
      throw e;
    }
  } finally {
    await context.close();
  }
}
