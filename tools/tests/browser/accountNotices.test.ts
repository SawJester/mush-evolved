// The account's notice toasts (web/src/sanctions/AccountNotices.tsx) in a real browser: a ban and a removal for
// inactivity show on every page and close with their × for good. Only the removal is marked as an automatic message: staff issue bans. Starts Vite in-process
// and fakes the site API, so it needs no dev servers running.

import { resolve } from "node:path";
import { type Browser, type BrowserContextOptions, type BrowserType, chromium, devices, firefox, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DESKTOP: BrowserContextOptions = { viewport: { width: 1600, height: 1000 } };
// 360px wide: the narrowest width we support.
const PHONE: BrowserContextOptions = devices["Galaxy S8"];
const ENGINES: Record<string, BrowserType> = { chromium, firefox };

const LONG_REASON = "A long reason from the moderator. ".repeat(60);
const BAN = { sanctionId: 7, until: null, ruleCode: "2.1", reason: LONG_REASON };

let vite: ViteDevServer;
const browsers: Record<string, Browser> = {};
let url: string;

beforeAll(async () => {
  vite = await createServer({
    root: resolve(import.meta.dirname, "../../../web"),
    configFile: resolve(import.meta.dirname, "../../../web/vite.config.ts"),
    logLevel: "silent",
    server: { port: 0, hmr: false },
  });
  await vite.listen();
  url = vite.resolvedUrls!.local[0]!.replace(/\/$/, "");
  for (const [name, engine] of Object.entries(ENGINES)) browsers[name] = await engine.launch();
}, 60_000);

afterAll(async () => {
  for (const browser of Object.values(browsers)) await browser.close();
  await vite?.close();
});

/** A page signed in to a banned account that was also removed from its ship. Marking the notice read fails `failReads` times first. */
async function openSite(engine: string, options: BrowserContextOptions, failReads = 0): Promise<Page> {
  // Firefox has no mobile emulation: a phone there is its viewport and touch, without `isMobile`.
  const { isMobile: _isMobile, ...firefoxOptions } = options;
  const context = await browsers[engine]!.newContext(engine === "firefox" ? firefoxOptions : options);
  let inactiveKick: number | null = 4;
  let failuresLeft = failReads;
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await context.route("**/api/me", (route) =>
    route.fulfill(
      json({
        status: "signed_in",
        account: {
          id: "acc_1",
          publicId: "0123456789abcdef01234567",
          displayName: "Alice",
          providers: ["google"],
          renameAllowedAt: null,
          aboard: false,
          staffRoles: [],
          unreadNotifications: 0,
          doubleMushOdds: false,
          inactiveKick,
          standing: { siteBan: BAN, gameBan: null, pendingWarnings: [] },
        },
        singlePlayer: true,
      }),
    ),
  );
  await context.route("**/api/notifications/read", (route) => {
    if (failuresLeft > 0) {
      failuresLeft -= 1;
      return route.fulfill(json({ ok: false }, 404));
    }
    inactiveKick = null;
    return route.fulfill(json({ ok: true, unread: 0 }));
  });
  await context.route("**/api/games*", (route) => route.fulfill(json({ games: [], next: null })));
  const page = await context.newPage();
  await page.routeWebSocket(/\/parties\/matchmaker\//, () => {});
  return page;
}

const notices = (page: Page) => page.locator('.toast[data-type="notice"]:not([data-ending-style])');
const ban = (page: Page) => notices(page).filter({ hasText: "banned from the site" });
const kick = (page: Page) => notices(page).filter({ hasText: "Removed from your ship" });
const close = (page: Page, toast: ReturnType<typeof ban>) => toast.getByRole("button", { name: "Close", includeHidden: true }).click();

const CASES = Object.keys(ENGINES).flatMap((engine) => [
  [`${engine}, desktop`, engine, DESKTOP] as const,
  [`${engine}, phone`, engine, PHONE] as const,
]);

describe.each(CASES)("account notices: %s", (_label, engine, options) => {
  it("show on the lobby and other pages, and stay closed once closed", async () => {
    const page = await openSite(engine, options);
    for (const path of ["/", "/games", "/privacy"]) {
      await page.goto(url + path);
      await ban(page).waitFor();
      await kick(page).waitFor();
      expect(await kick(page).getByText("Automatic message").count()).toBe(1);
      expect(await ban(page).getByText("Automatic message").count()).toBe(0);
    }
    await close(page, ban(page));
    await close(page, kick(page));
    await expect.poll(() => notices(page).count()).toBe(0);

    await page.goto(`${url}/`);
    // The lobby still says why its ships are disabled.
    await page.locator(".ban-line").waitFor();
    await page.waitForTimeout(300);
    expect(await notices(page).count()).toBe(0);
    await page.context().close();
  }, 60_000);

  it("keep both close buttons on screen with a long reason", async () => {
    const page = await openSite(engine, options);
    await page.goto(`${url}/games`);
    await ban(page).waitFor();
    await kick(page).waitFor();
    await page.waitForTimeout(400);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${_label.replace(", ", "-")}.png` });
    const { width, height } = page.viewportSize()!;
    for (const toast of [ban(page), kick(page)]) {
      const box = (await toast.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      const button = toast.locator("button.dialog-header-close");
      await button.click({ trial: true });
    }
    await page.context().close();
  }, 60_000);
});

it("shows the removal again when closing it fails", async () => {
  const page = await openSite("chromium", DESKTOP, 1);
  await page.goto(`${url}/games`);
  await kick(page).waitFor();
  await close(page, kick(page));
  await page.getByText("Couldn't dismiss this notice. Try again.").waitFor();
  await kick(page).waitFor();
  await close(page, kick(page));
  await expect.poll(() => kick(page).count()).toBe(0);
  await page.context().close();
}, 60_000);
