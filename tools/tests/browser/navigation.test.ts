// Client-side navigation checks (#361) in a real (headless) browser, on desktop and a 360px phone.
// Starts Vite in-process on the web package and fakes `/api/me`, `/api/games`, the matchmaker socket,
// and the game room socket, so it needs no dev servers running.

import { resolve } from "node:path";
import { createGame, DEFAULT_CONFIG, type GameServerMessage, viewFor } from "@mush2/shared";
import { chromium, devices, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const VIEWPORTS: Record<"desktop" | "phone", BrowserContextOptions> = {
  desktop: { viewport: { width: 1600, height: 1000 } },
  // 360px wide: the narrowest width we support.
  phone: { ...devices["Galaxy S8"], deviceScaleFactor: 2 },
};

const GAME_STATE = createGame(
  [
    { id: "p0", name: "Alice", character: "jinsu", isBot: false },
    { id: "p1", name: "Bob", character: "chun", isBot: false },
    { id: "p2", name: "Carol", character: "hua", isBot: false },
    { id: "p3", name: "Dan", character: "ian", isBot: false },
  ],
  { ...DEFAULT_CONFIG, mushCount: 1 },
  1,
);
const SAMPLE_VIEW = viewFor(GAME_STATE, "p0");

let vite: ViteDevServer;
let browser: Browser;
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
  browser = await chromium.launch();
}, 30_000);

afterAll(async () => {
  await browser?.close();
  await vite?.close();
});

/** Wires fake `/api/me`, `/api/games`, matchmaker WS, and game-room WS onto a browser context. */
async function attachFakes(context: BrowserContext, state: { aboard: boolean }) {
  await context.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "signed_in",
        account: {
          id: "acc_1",
          publicId: "0123456789abcdef01234567",
          displayName: "Alice",
          providers: ["google"],
          renameAllowedAt: null,
          aboard: state.aboard,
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
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ games: [], next: null }),
    }),
  );
  await context.route("**/parties/matchmaker/*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ waiting: 1, seats: 16, taken: [], unclaimed: [], lineup: [] }),
    }),
  );
  await context.routeWebSocket(/\/parties\/matchmaker\//, (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { type?: string };
      if (msg.type === "queue" || msg.type === "resume" || msg.type === "singlePlayer") {
        state.aboard = true;
        ws.send(JSON.stringify({ type: "matched", roomId: "ship-test", token: "tok-test" }));
      }
    });
  });
  await context.routeWebSocket(/\/parties\/game-room\//, (ws) => {
    const viewMsg: GameServerMessage = {
      type: "view",
      seq: 1,
      view: SAMPLE_VIEW,
      cheatsAllowed: false,
      botSpawning: false,
      now: Date.now(),
      nextCycleAt: null,
      botsPaused: null,
    };
    ws.send(JSON.stringify(viewMsg));
  });
}

async function openNavIfPhone(page: Page, phone: boolean) {
  if (!phone) return;
  await page.locator(".site-nav-trigger").click();
  await page.locator(".site-nav-drawer").waitFor({ state: "visible" });
}

function snapshotStyles(page: Page) {
  return page.evaluate(() => {
    const pick = (sel: string, props: string[]) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      const out: Record<string, string> = {};
      for (const p of props) out[p] = cs.getPropertyValue(p);
      return out;
    };
    const common = ["color", "background-color", "font-family", "font-size", "line-height", "margin", "padding", "box-sizing"];
    return {
      html: pick("html", common),
      body: pick("body", common),
      pod: pick(".pod", [...common, "max-width", "display"]),
      button: pick(".pod button", [...common, "border", "border-radius"]),
    };
  });
}

describe("client-side navigation (#361)", () => {
  for (const [device, options] of Object.entries(VIEWPORTS) as [("desktop" | "phone"), BrowserContextOptions][]) {
    const phone = device === "phone";

    it(`navigates without reloads, preserves seat on Back/Forward, leaves cleanly, and leaks no styles (${device})`, async () => {
      const state = { aboard: false };
      const context = await browser.newContext(options);
      await attachFakes(context, state);
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
      page.on("pageerror", (e) => consoleErrors.push(e.message));

      try {
        await page.goto(`${url}/`);
        await page.locator(".pod-ship").first().waitFor();
        const stylesBefore = await snapshotStyles(page);

        // 1. Lobby -> /games -> Lobby without full page reload.
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).__navMarker = "alive";
        });
        await openNavIfPhone(page, phone);
        await page.locator(".site-nav").getByRole("link", { name: /Voyages/i }).click();
        await page.locator(".games-page").waitFor();
        expect(new URL(page.url()).pathname).toBe("/games");
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("alive");

        await page.locator(".games-nav a").click();
        await page.locator(".pod").waitFor();
        expect(new URL(page.url()).pathname).toBe("/");
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("alive");

        // 2. Join -> /play; Back -> / with seat kept; Forward -> /play.
        await page.getByRole("button", { name: /English/ }).click();
        await page.locator(".pod-character:not([disabled])").first().click();
        await page.locator(".pod-board").click();
        await page.locator(".three-panel").waitFor({ timeout: 20_000 });
        await page.locator(".wake").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
        expect(new URL(page.url()).pathname).toBe("/play");
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("alive");

        await page.goBack();
        await page.locator(".pod").waitFor();
        await page.getByRole("button", { name: /Resume/i }).waitFor();
        expect(new URL(page.url()).pathname).toBe("/");
        expect(await page.evaluate(() => sessionStorage.getItem("mush2.seat"))).not.toBeNull();
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("alive");

        await page.goForward();
        await page.locator(".three-panel").waitFor({ timeout: 20_000 });
        expect(new URL(page.url()).pathname).toBe("/play");
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("alive");

        // 3. Reloading /play stays in the game without replaying .wake.
        await page.addInitScript(() => {
          (window as unknown as Record<string, unknown>).__wakeSeen = false;
          const obs = new MutationObserver(() => {
            if (document.querySelector(".wake")) (window as unknown as Record<string, unknown>).__wakeSeen = true;
          });
          const start = () => document.documentElement && obs.observe(document.documentElement, { childList: true, subtree: true });
          if (document.documentElement) start();
          else document.addEventListener("DOMContentLoaded", start);
        });
        const reloadPlay = await page.reload();
        expect(reloadPlay?.status()).toBe(200);
        await page.locator(".three-panel").waitFor({ timeout: 20_000 });
        expect(new URL(page.url()).pathname).toBe("/play");
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__wakeSeen)).toBe(false);

        // 4. "Main menu" in Settings leaves to /; Back does not return to the left game.
        if (phone) {
          await page.locator(".menu-button").click();
          await page.getByRole("menuitem", { name: /Settings/i }).click();
        } else {
          await page.getByRole("button", { name: /Settings/i }).click();
        }
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        await dialog.getByRole("button", { name: /Main menu/i }).click();
        await page.locator(".pod").waitFor();
        expect(new URL(page.url()).pathname).toBe("/");
        expect(await page.evaluate(() => sessionStorage.getItem("mush2.seat"))).toBeNull();

        await page.goBack();
        await page.locator(".pod").waitFor();
        expect(new URL(page.url()).pathname).not.toBe("/play");

        // 5. Reloading /games shows the list.
        await page.goto(`${url}/games`);
        await page.locator(".games-page").waitFor();
        const reloadGames = await page.reload();
        expect(reloadGames?.status()).toBe(200);
        await page.locator(".games-page").waitFor();
        expect(new URL(page.url()).pathname).toBe("/games");

        // 6. /play in a new tab with no seat redirects to /.
        const freshTab = await context.newPage();
        await freshTab.goto(`${url}/play`);
        await freshTab.locator(".pod").waitFor();
        expect(new URL(freshTab.url()).pathname).toBe("/");
        await freshTab.close();

        // 7. Pasting /play with a seat: Back leaves the site.
        const pasteTab = await context.newPage();
        await pasteTab.goto(`${url}/`);
        await pasteTab.getByRole("button", { name: /Resume/i }).click();
        await pasteTab.locator(".three-panel").waitFor({ timeout: 20_000 });
        await pasteTab.goto("data:text/html,<title>Outside</title><h1>Outside</h1>");
        await pasteTab.goto(`${url}/play`);
        await pasteTab.locator(".three-panel").waitFor({ timeout: 20_000 });
        await pasteTab.goBack();
        expect(pasteTab.url()).toContain("data:text/html");
        await pasteTab.close();

        // 8. Dev links (/editor, /design-kit-mush2) open without reload.
        await page.goto(`${url}/`);
        await page.locator(".pod").waitFor();
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).__navMarker = "dev";
        });
        await openNavIfPhone(page, phone);
        await page.locator(".site-nav").getByRole("link", { name: /Ship editor/i }).click();
        await page.locator(".editor").waitFor({ timeout: 20_000 });
        expect(new URL(page.url()).pathname).toBe("/editor");
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("dev");

        await page.goBack();
        await page.locator(".pod").waitFor();
        await openNavIfPhone(page, phone);
        await page.locator(".site-nav").getByRole("link", { name: /Design kit/i }).click();
        await page.locator(".m2k").waitFor({ timeout: 20_000 });
        expect(new URL(page.url()).pathname).toMatch(/^\/design-kit-mush2/);
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__navMarker)).toBe("dev");

        await page.goBack();
        await page.locator(".pod").waitFor();

        // 9. Ctrl/middle-click opens a new tab on desktop; native <a> on phone.
        await openNavIfPhone(page, phone);
        const gamesLink = page.locator(".site-nav").getByRole("link", { name: /Voyages/i });
        if (!phone) {
          const [ctrlPage] = await Promise.all([context.waitForEvent("page"), gamesLink.click({ modifiers: ["Control"] })]);
          await ctrlPage.locator(".games-page").waitFor();
          expect(new URL(ctrlPage.url()).pathname).toBe("/games");
          await ctrlPage.close();

          const [midPage] = await Promise.all([context.waitForEvent("page"), gamesLink.click({ button: "middle" })]);
          await midPage.locator(".games-page").waitFor();
          expect(new URL(midPage.url()).pathname).toBe("/games");
          await midPage.close();
        } else {
          expect(await gamesLink.evaluate((el) => el.tagName)).toBe("A");
          expect(await gamesLink.getAttribute("href")).toBe("/games");
          await page.locator(".site-nav-close").click();
          await page.locator(".site-nav-drawer").waitFor({ state: "detached" });
        }

        // 10. No style leaks after visiting /games, /editor, /design-kit-mush2.
        expect(await snapshotStyles(page)).toEqual(stylesBefore);
        expect(consoleErrors).toEqual([]);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
});
