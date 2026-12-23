// Layout checks for the site nav's account row in a real (headless) browser, since Node can't compute layout: the
// player's name never overflows its chip, however long, with or without spaces, and the chip is as tall as the
// notifications button beside it. Runs in Chromium and Firefox (the owner's browser). Starts Vite in-process on the web package and fakes `/api/me` and `/api/games`,
// so it needs no dev servers running.

import { resolve } from "node:path";
import { MAX_NAME_LENGTH } from "@mush2/shared";
import { type BrowserType, chromium, devices, firefox, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const VIEWPORTS: Record<"desktop" | "phone", BrowserContextOptions> = {
  desktop: { viewport: { width: 1600, height: 1000 } },
  // 360px wide: the narrowest width we support.
  phone: devices["Galaxy S8"],
};

/** Names as wide as a name can be: no space at all (wraps anywhere), and spaced words (wraps at the spaces). */
const NAMES = {
  short: "Alice",
  "no spaces": "W".repeat(MAX_NAME_LENGTH),
  spaced: "WWWWWWW WWWWWWW WWWWWWWW".slice(0, MAX_NAME_LENGTH),
  hyphenated: "WWWWWWW-WWWWWWW-WWWWWWWW".slice(0, MAX_NAME_LENGTH),
};

const ENGINES: Record<string, BrowserType> = { chromium, firefox };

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

/** Opens the finished games page signed in as `displayName`, with the nav showing (the drawer opened on a phone). */
async function openNav(engine: string, options: BrowserContextOptions, displayName: string): Promise<Page> {
  // Firefox has no mobile emulation: a phone there is its viewport and touch, without `isMobile`.
  const { isMobile: _isMobile, ...firefoxOptions } = options;
  const context = await browsers[engine]!.newContext(engine === "firefox" ? firefoxOptions : options);
  await context.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "signed_in",
        account: {
          id: "acc_1",
          publicId: "0123456789abcdef01234567",
          displayName,
          providers: ["google"],
          renameAllowedAt: null,
          aboard: false,
          staffRoles: [],
          unreadNotifications: 0,
          doubleMushOdds: false,
          standing: { siteBan: null, gameBan: null, pendingWarnings: [] },
        },
        singlePlayer: true,
      }),
    }),
  );
  await context.route("**/api/games*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ games: [], next: null }) }),
  );
  const page = await context.newPage();
  await page.goto(`${url}/games`);
  if (options === VIEWPORTS.phone) {
    await page.locator(".site-nav-trigger").click();
    await page.locator(".site-nav-drawer").waitFor({ state: "visible" });
  }
  await page.locator(".site-nav-account-name").waitFor({ state: "visible" });
  return page;
}

/** The boxes and overflow of the account row's parts. */
function measure(page: Page) {
  return page.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
    };
    const button = document.querySelector<HTMLElement>(".site-nav-account")!;
    const nav = document.querySelector<HTMLElement>(".site-nav")!;
    return {
      row: box(".site-nav-account-row"),
      button: box(".site-nav-account"),
      name: box(".site-nav-account-name"),
      bell: box(".site-nav-notifications"),
      buttonOverflows: button.scrollWidth > button.clientWidth,
      navOverflows: nav.scrollWidth > nav.clientWidth,
    };
  });
}

const CASES = Object.keys(ENGINES).flatMap((engine) => Object.entries(VIEWPORTS).map(([label, options]) => [`${engine}, ${label}`, engine, options] as const));

describe.each(CASES)("site nav account row in %s", (_label, engine, options) => {
  it.each(Object.entries(NAMES))("keeps a %s name inside its chip and the row", async (_kind, name) => {
    const page = await openNav(engine, options, name);
    const m = await measure(page);
    expect(m.buttonOverflows).toBe(false);
    expect(m.navOverflows).toBe(false);
    expect(m.name.left).toBeGreaterThanOrEqual(m.button.left);
    expect(m.name.right).toBeLessThanOrEqual(m.button.right + 0.5);
    expect(m.button.right).toBeLessThanOrEqual(m.bell.left);
    expect(m.bell.right).toBeLessThanOrEqual(m.row.right + 0.5);
    await page.context().close();
  });

  it("stretches the name's chip to the notifications button's height", async () => {
    const page = await openNav(engine, options, NAMES.short);
    const m = await measure(page);
    expect(m.button.height).toBeCloseTo(m.bell.height, 0);
    expect(m.button.top).toBeCloseTo(m.bell.top, 0);
    await page.context().close();
  });

  it("wraps a long name onto more lines rather than widening the chip", async () => {
    const page = await openNav(engine, options, NAMES["no spaces"]);
    const m = await measure(page);
    expect(m.button.height).toBeGreaterThan(m.bell.height);
    await page.context().close();
  });
});
