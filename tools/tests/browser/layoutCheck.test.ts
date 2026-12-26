// The measuring half of `npm run layout-check` (src/layoutCheck/measure.js) on small made-up pages: it finds each kind of
// problem and leaves alone what only looks like one.

import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeViews } from "../../src/layoutCheck/fakeGame.ts";
import { measure } from "../../src/layoutCheck/run.ts";
import type { Exception } from "../../src/layoutCheck/screens.ts";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 400, height: 600 } });
}, 30_000);

afterAll(async () => {
  await browser?.close();
});

const LONG = "a long line of filler text that does not fit its box";

async function problems(body: string, exceptions: Exception[] = []): Promise<string[]> {
  await page.setContent(`<!doctype html><style>body { margin: 0; font: 16px/20px sans-serif } button { position: absolute; top: 0; left: 0; width: 80px; height: 30px }</style>${body}`);
  return (await measure(page, exceptions)).map((p) => `${p.kind} ${p.element.split(" ")[0]}`);
}

describe("layout-check's measuring", () => {
  it("finds nothing on a page that fits", async () => {
    expect(await problems(`<p>Fits.</p><button style="top: 100px">One</button><button style="top: 100px; left: 80px">Two</button>`)).toEqual([]);
  });

  it("finds what makes the page scroll sideways, hidden or not", async () => {
    const wide = `<div class="wide" style="width: 500px; height: 10px"></div>`;
    expect(await problems(wide)).toEqual(["sideways div.wide"]);
    expect(await problems(`<style>html { overflow-x: hidden }</style>${wide}`)).toEqual(["sideways div.wide"]);
    expect(await problems(`<div style="overflow-x: auto">${wide}</div>`)).toEqual([]);
  });

  it("finds text cut off by a box, but not with an ellipsis or a scroll area", async () => {
    const line = (style: string) => `<p class="line" style="width: 100px; white-space: nowrap; ${style}">${LONG}</p>`;
    expect(await problems(line("overflow: hidden"))).toEqual(["cut p.line"]);
    expect(await problems(line("overflow: hidden; text-overflow: ellipsis"))).toEqual([]);
    expect(await problems(line("overflow: auto"))).toEqual([]);
    expect(await problems(`<div style="overflow: hidden; width: 100px">${line("width: auto; overflow: visible")}</div>`)).toEqual(["cut p.line"]);
  });

  it("finds text cut off below, but not with a line clamp", async () => {
    const block = (style: string) => `<p class="block" style="width: 100px; height: 40px; overflow: hidden; ${style}">${LONG}</p>`;
    expect(await problems(block(""))).toEqual(["cut p.block"]);
    expect(await problems(block("display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2"))).toEqual([]);
  });

  it("ignores text only screen readers get, and hidden or inert text", async () => {
    const line = (style: string, attrs = "") => `<p ${attrs} style="width: 100px; white-space: nowrap; overflow: hidden; ${style}">${LONG}</p>`;
    expect(await problems(line("position: absolute; width: 1px; height: 1px") + line("visibility: hidden") + line("opacity: 0") + line("", "inert"))).toEqual([]);
  });

  it("finds two controls over each other, but not ones that only touch", async () => {
    expect(await problems(`<button>One</button><button style="left: 70px">Two</button>`)).toEqual(["overlap button"]);
    expect(await problems(`<button>One</button><button style="left: 79px">Two</button>`)).toEqual([]);
  });

  it("ignores a control inside another, one scrolled away, and one under an open panel", async () => {
    expect(await problems(`<label><a href="#">Link <input type="checkbox"></a></label>`)).toEqual([]);
    const scrolled = `<div style="position: absolute; top: 0; height: 40px; width: 200px; overflow: auto"><div style="position: relative; height: 200px"><button style="top: 60px">In</button></div></div>`;
    expect(await problems(`${scrolled}<button style="top: 60px">Below</button>`)).toEqual([]);
    expect(await problems(`<button>Under</button><div style="position: absolute; inset: 0; background: #fff"><button style="left: 10px">Over</button></div>`)).toEqual([]);
  });

  it("ignores links on neighbouring lines of text", async () => {
    expect(await problems(`<p style="width: 90px; line-height: 16px"><a href="#">one link</a> <a href="#">another link</a> <a href="#">a third one</a></p>`)).toEqual([]);
  });

  it("leaves out the listed exceptions and nothing else", async () => {
    const two = `<button class="badge">One</button><button class="tile" style="left: 70px">Two</button>`;
    const reason = "test";
    expect(await problems(two, [{ kind: "overlap", selector: ".tile", other: ".badge", reason }])).toEqual([]);
    expect(await problems(two, [{ kind: "overlap", selector: ".tile", other: ".menu", reason }])).toEqual(["overlap button.badge"]);
    expect(await problems(two, [{ kind: "cut", selector: ".tile", reason }])).toEqual(["overlap button.badge"]);
  });
});

it("opens its screens on the same made-up game every time", () => {
  expect(fakeViews()).toEqual(fakeViews());
});
