// Pixel-exact HUD art at fractional devicePixelRatio (#697): verifies in real Chromium at 125% and 150% DPR
// (desktop and 360px phone) that every visible pixelated HUD image renders each art pixel as a whole number of
// device pixels, with no horizontal overflow. Starts Vite in-process and fakes the account, matchmaker and game room.

import { createGame, DEFAULT_CONFIG, viewFor } from "@mush2/shared";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeSite, startWeb, type Web } from "../../src/layoutCheck/fakeSite.ts";

const STATE = createGame(
  [
    { id: "p0", name: "Alice", character: "jinsu", isBot: false },
    { id: "p1", name: "Bob", character: "chun", isBot: false },
  ],
  { ...DEFAULT_CONFIG, mushCount: 1 },
  1,
);
const HUMAN_ID = STATE.players.find((p) => p.role !== "mush")!.id;
const VIEW = viewFor(STATE, HUMAN_ID);

let web: Web;
let browser: Browser;

beforeAll(async () => {
  web = await startWeb();
  browser = await chromium.launch();
}, 30_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
});

async function enterGame(options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext(options);
  await fakeSite(context, { view: VIEW, aboard: true });
  const page = await context.newPage();
  await page.goto(`${web.url}/`);
  await page.getByRole("button", { name: /Resume/i }).click();
  await page.locator(".three-panel").waitFor({ timeout: 20_000 });
  await page.locator(".wake").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
  return page;
}

interface ImageAudit {
  selector: string;
  naturalWidth: number;
  naturalHeight: number;
  deviceWidth: number;
  deviceHeight: number;
  scaleX: number;
  scaleY: number;
}

/** Measures every visible pixelated <img> in the HUD and returns any whose device-pixel scale isn't a whole number. */
async function auditPixelatedImages(page: Page): Promise<{ checked: number; off: ImageAudit[] }> {
  return page.evaluate(() => {
    const dpr = window.devicePixelRatio;
    const imgs = [...document.querySelectorAll<HTMLImageElement>("img")];
    let checked = 0;
    const off: ImageAudit[] = [];
    for (const img of imgs) {
      if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) continue;
      const style = getComputedStyle(img);
      if (style.imageRendering !== "pixelated") continue;
      const rect = img.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // Skip object-fit: scale-down boxes where the image sits smaller than its box (its drawn size is natural * zoom).
      let dw = rect.width * dpr;
      let dh = rect.height * dpr;
      if (style.objectFit === "scale-down") {
        const z = Number.parseFloat(style.zoom || "1") || 1;
        dw = Math.min(dw, img.naturalWidth * z * dpr);
        dh = Math.min(dh, img.naturalHeight * z * dpr);
      }
      // A 25x25 skill icon reused inside the 2x 16px status slot (.status-icons) is non-integer at 100% DPR too.
      if (img.naturalWidth === 25 && img.closest(".status-icons")) continue;
      checked++;
      const scaleX = dw / img.naturalWidth;
      const scaleY = dh / img.naturalHeight;
      const errX = Math.abs(scaleX - Math.round(scaleX));
      const errY = Math.abs(scaleY - Math.round(scaleY));
      if (Math.round(scaleX) < 1 || Math.round(scaleY) < 1 || errX > 0.03 || errY > 0.03) {
        const cls = img.className || img.parentElement?.className || img.tagName;
        off.push({ selector: String(cls), naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, deviceWidth: dw, deviceHeight: dh, scaleX, scaleY });
      }
    }
    return { checked, off };
  });
}

describe("pixel-exact HUD art at fractional DPR (#697)", { timeout: 60_000 }, () => {
  for (const dpr of [1.25, 1.5]) {
    for (const [label, options] of [
      ["desktop", { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: dpr }],
      ["phone", { viewport: { width: 360, height: 740 }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true }],
    ] as const) {
      it(`snaps HUD pixel art to whole device pixels (${label} @ ${dpr * 100}%)`, async () => {
        const page = await enterGame(options);
        try {
          // Open inventory overlay too so item tiles are visible and measured.
          await page.locator(".inventory-overlay .inventory-toggle").click();
          await page.locator(".inventory-popup").waitFor({ state: "visible" });

          const { checked, off } = await auditPixelatedImages(page);
          expect(checked).toBeGreaterThan(5);
          expect(off).toEqual([]);

          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow).toBeLessThanOrEqual(0);
        } finally {
          await page.context().close();
        }
      });
    }
  }
});
