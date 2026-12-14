// Pixel art in the HUD follows the UI scale (#485): `--ui-art-N` (tokens.css, hudPixels.ts) is N art pixels per CSS
// pixel times the UI scale, snapped to device pixels. `--art-N` is the same without the UI scale, so art sized with it
// stays small at 125% or 150% while everything around it grows (the trade share's deal icons did, 2026-12-13).
//
// A declaration may use `--art-N` only when keeping the art's size is deliberate, and it says why with a
// `/* fixed scale: <why> */` comment inside the declaration or just before it. `UNREVIEWED` counts the uses from
// before this test, per file, while the owner reviews them one by one: fix a use (switch it to `--ui-art-N`) or mark
// it, then lower its file's count. The count can only go down. It lives in tools because web tests don't scan source.

import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = resolve(import.meta.dirname, "../../../web/src");

/** The pixel-snapping variables are defined here, not used. */
const DEFINES = new Set(["styles/tokens.css", "hudPixels.ts"]);

/** Unmarked `--art-N` declarations per file, from before this test (2026-12-13), awaiting the owner's review. */
const UNREVIEWED: Record<string, number> = {
  "hud/endScreen.css": 3,
  "hud/settings.css": 11,
  "styles/buttons.css": 12,
  "styles/chat.css": 6,
  "styles/inspect.css": 5,
  "styles/inventory.css": 1,
  "styles/iso.css": 1,
  "styles/itrackie.css": 5,
  "styles/minimap.css": 2,
  "styles/self-hud.css": 1,
  "styles/top-bar.css": 3,
};

const MARK = "fixed scale:";

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = resolve(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(css|tsx?)$/.test(e.name) ? [path] : [];
  });
}

/**
 * Each declaration in `text` that uses `--art-N` without the mark, as "line: declaration". A declaration runs from
 * the last `;`, `{` or `}` before the use to the next `;` or `}`, so a comment just before it counts as inside it.
 */
function unmarkedUses(text: string): string[] {
  const found = new Map<number, string>();
  for (const m of text.matchAll(/var\(--art-\d+\)/g)) {
    const start = Math.max(text.lastIndexOf(";", m.index), text.lastIndexOf("{", m.index), text.lastIndexOf("}", m.index)) + 1;
    const ends = [text.indexOf(";", m.index), text.indexOf("}", m.index)].filter((i) => i >= 0);
    const end = ends.length ? Math.min(...ends) : text.length;
    if (found.has(start)) continue;
    const declaration = text.slice(start, end);
    if (declaration.includes(MARK)) continue;
    const line = text.slice(0, m.index).split("\n").length;
    found.set(start, `${line}: ${declaration.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim()}`);
  }
  return [...found.values()];
}

describe("fixed-scale pixel art (--art-N)", () => {
  const files = sources(WEB)
    .map((path) => ({ name: relative(WEB, path).split("\\").join("/"), path }))
    .filter(({ name }) => !DEFINES.has(name));

  it("is used only where a comment says why, beyond the uses still under review", () => {
    const over = files.flatMap(({ name, path }) => {
      const uses = unmarkedUses(readFileSync(path, "utf8"));
      const allowed = UNREVIEWED[name] ?? 0;
      return uses.length > allowed ? [`${name} (${uses.length} unmarked, ${allowed} under review):\n  ${uses.join("\n  ")}`] : [];
    });
    expect(over, `use --ui-art-N so the art follows the UI scale, or add /* ${MARK} <why> */ to the declaration`).toEqual([]);
  });

  it("keeps UNREVIEWED no higher than what is left", () => {
    const stale = Object.entries(UNREVIEWED).flatMap(([name, allowed]) => {
      const file = files.find((f) => f.name === name);
      const left = file ? unmarkedUses(readFileSync(file.path, "utf8")).length : 0;
      return left < allowed ? [`${name}: ${left} left, lower UNREVIEWED to ${left}`] : [];
    });
    expect(stale).toEqual([]);
  });

  it("finds a use and honours the mark inside or just before its declaration", () => {
    expect(unmarkedUses(".a {\n  zoom: var(--art-1);\n}")).toEqual(["2: zoom: var(--art-1)"]);
    expect(unmarkedUses(".a { zoom: var(--ui-art-1); }")).toEqual([]);
    expect(unmarkedUses(".a {\n  /* fixed scale: sprite edges */\n  border: calc(5px * var(--art-1)) solid;\n}")).toEqual([]);
    expect(unmarkedUses(".a { width: calc(2px * var(--art-1)); /* fixed scale: x */ height: calc(2px * var(--art-1)); }")).toHaveLength(1);
    // One declaration with several uses counts once.
    expect(unmarkedUses(".a { background: x / calc(5px * var(--art-1)), y / calc(5px * var(--art-1)); }")).toHaveLength(1);
  });
});
