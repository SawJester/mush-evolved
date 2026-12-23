// The tracker panel (#673) in a real (headless) browser, on desktop and a 360px phone: the room view's corner row fits
// its buttons beside the minimap, the trackers button opens the panel and Escape gives focus back, and a feature
// thread's Open tracker button opens it on that feature's tab. Starts Vite in-process and fakes the account, the
// matchmaker and the game room, so it needs no dev servers running.

import { resolve } from "node:path";
import { createGame, DEFAULT_CONFIG, type GameServerMessage, viewFor } from "@mush2/shared";
import { chromium, devices, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const VIEWPORTS: Record<"desktop" | "phone", BrowserContextOptions> = {
  desktop: { viewport: { width: 1600, height: 1000 } },
  phone: { ...devices["Galaxy S8"], deviceScaleFactor: 2 },
};

const STATE = createGame(
  [
    { id: "p0", name: "Alice", character: "jinsu", isBot: false },
    { id: "p1", name: "Bob", character: "chun", isBot: false },
  ],
  { ...DEFAULT_CONFIG, mushCount: 1 },
  1,
);
// A human's seat: a Mush seat opens with the role popup over the game.
const VIEW = viewFor(STATE, STATE.players.find((p) => p.role !== "mush")!.id);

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

/** Boards the faked ship and waits for the game screen. */
async function enterGame(options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext(options);
  await context.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "signed_in",
        account: { id: "acc_1", publicId: "0123456789abcdef01234567", displayName: "Alice", providers: ["google"], renameAllowedAt: null, aboard: false, staffRoles: [], unreadNotifications: 0, standing: { siteBan: null, gameBan: null, pendingWarnings: [] }, doubleMushOdds: false },
        singlePlayer: true,
      }),
    }),
  );
  await context.route("**/api/games*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ games: [], next: null }) }));
  await context.route("**/parties/matchmaker/*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ waiting: 1, seats: 16, taken: [], unclaimed: [], lineup: [] }) }),
  );
  await context.routeWebSocket(/\/parties\/matchmaker\//, (ws) => {
    // The picker stays hidden until the queue's first message; a null lineup offers every character.
    ws.send(JSON.stringify({ type: "queued", waiting: 1, seats: 16, taken: [], unclaimed: [], lineup: null }));
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { type?: string };
      if (msg.type === "queue" || msg.type === "resume" || msg.type === "singlePlayer") ws.send(JSON.stringify({ type: "matched", roomId: "ship-test", token: "tok-test" }));
    });
  });
  await context.routeWebSocket(/\/parties\/game-room\//, (ws) => {
    const msg: GameServerMessage = { type: "view", seq: 1, view: VIEW, cheatsAllowed: false, botSpawning: false, now: Date.now(), nextCycleAt: null, botsPaused: null };
    ws.onMessage(() => {}); // notes and other requests go unanswered
    ws.send(JSON.stringify(msg));
  });
  const page = await context.newPage();
  await page.goto(`${url}/`);
  await page.getByRole("button", { name: /English/ }).click();
  await page.locator(".pod-character:not([disabled])").first().click();
  await page.locator(".pod-board").click();
  await page.locator(".three-panel").waitFor({ timeout: 20_000 });
  await page.locator(".wake").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
  return page;
}

// Each test boards a ship in a fresh browser context, longer than vitest's default 5s.
describe("tracker panel (#673)", { timeout: 60_000 }, () => {
  it("is offered while global chat is readable", () => {
    expect(VIEW.readChannels).toContain("global");
  });

  for (const [device, options] of Object.entries(VIEWPORTS) as ["desktop" | "phone", BrowserContextOptions][]) {
    const phone = device === "phone";

    it(`fits the corner row, opens, and gives focus back on Escape (${device})`, async () => {
      const page = await enterGame(options);
      try {
        const toggle = page.locator(".trackers-overlay .inventory-toggle");
        await toggle.waitFor();
        // The corner row: none of its buttons overlap each other or the minimap's card, and all are on screen.
        const boxes = await page.evaluate(() => {
          const box = (el: Element) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          };
          const buttons = [...document.querySelectorAll(".room-view .room-overlay .inventory-toggle")].filter((el) => el.getClientRects().length > 0).map(box);
          const corner = document.querySelector(".room-corner");
          return { buttons, corner: corner ? box(corner) : null, width: document.documentElement.clientWidth };
        });
        expect(boxes.buttons.length).toBe(phone ? 4 : 3);
        const overlap = (a: (typeof boxes.buttons)[number], b: (typeof boxes.buttons)[number]) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        for (const [i, a] of boxes.buttons.entries()) {
          expect(a.left).toBeGreaterThanOrEqual(0);
          expect(a.right).toBeLessThanOrEqual(boxes.width);
          for (const b of boxes.buttons.slice(i + 1)) expect(overlap(a, b)).toBe(false);
          if (boxes.corner) expect(overlap(a, boxes.corner)).toBe(false);
        }

        expect(await toggle.getAttribute("aria-expanded")).toBe("false");
        await toggle.click();
        const panel = page.locator(".trackers-popup");
        await panel.waitFor();
        expect(await toggle.getAttribute("aria-expanded")).toBe("true");
        const tabs = panel.getByRole("tablist", { name: "Tracker tabs" });
        expect(await tabs.getByRole("tab").count()).toBe(5);
        await tabs.getByRole("tab", { name: "Botany" }).click();
        expect(await tabs.getByRole("tab", { name: "Botany" }).getAttribute("aria-selected")).toBe("true");
        expect(await page.evaluate(() => localStorage.getItem("mush2.trackerTab"))).toBe("botany");

        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "detached" });
        expect(await page.evaluate(() => document.activeElement?.closest(".trackers-overlay") !== null)).toBe(true);
      } finally {
        await page.context().close();
      }
    });

    it(`opens from a feature thread on its tab (${device})`, async () => {
      const page = await enterGame(options);
      try {
        await page.evaluate(() => localStorage.setItem("mush2.featureTab", "comms"));
        await page.reload();
        await page.locator(".three-panel").waitFor({ timeout: 20_000 });
        if (phone) await page.locator(".bottom-nav").getByRole("button", { name: /iTrackie/ }).click();
        await page.getByRole("tab", { name: /^Threads/ }).click();
        const open = page.getByRole("button", { name: "Open tracker" });
        await open.click();
        const panel = page.locator(".trackers-popup");
        await panel.waitFor();
        await expect.poll(() => panel.getByRole("tab", { name: "Comms center" }).getAttribute("aria-selected")).toBe("true");
        expect(await panel.isVisible()).toBe(true);
      } finally {
        await page.context().close();
      }
    });
  }
});
