// Stats change only through stats.ts (#564, #565, #566): that is where the ended and unclaimed guards and
// sparse-map convention are kept. This scans the rules source for any other write to `.stats` or `.shipStats`.
// mind.ts moves `stats` by name (`swapFields`), which is not a write this sees.
// It lives in tools because shared tests may not touch the filesystem.

import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SHARED = resolve(import.meta.dirname, "../../../shared/src");

/** A stats lvalue: `.stats` or `.shipStats` with any member or index after it. */
const TARGET = String.raw`\.(?:stats|shipStats)\b[\w.?!\[\]"']*`;
const WRITE = [
  new RegExp(`${TARGET}\\s*(?:[-+*/%]|\\?\\?|\\|\\||&&)?=(?![=>])`), // =, +=, ??=, …
  new RegExp(`${TARGET}\\s*(?:\\+\\+|--)`), // p.stats.placeholder++
  new RegExp(`(?:\\+\\+|--)\\s*[\\w.]*${TARGET}`), // ++p.stats.placeholder
  new RegExp(`\\bdelete\\s+[\\w.?\\[\\]"']*${TARGET}`), // delete p.stats[k]
  new RegExp(`Object\\.assign\\(\\s*[\\w.]*${TARGET}`), // Object.assign(p.stats, …)
];

const isWrite = (line: string) => WRITE.some((re) => re.test(line));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = resolve(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("stats writes", () => {
  it("catches the write forms it looks for, and not reads", () => {
    for (const line of [
      "p.stats = {};",
      "p.stats.rooms_moved = 1;",
      "player.stats[stat] += 1;",
      "p.stats.rooms_moved++;",
      "++p.stats.rooms_moved;",
      "delete p.stats.rooms_moved;",
      "p.stats.rooms_moved ??= 0;",
      "Object.assign(p.stats, other);",
      "state.shipStats = {};",
      "state.shipStats.total_cycles = 1;",
      "state.shipStats[stat] += 1;",
      "state.shipStats.total_deaths++;",
    ])
      expect(isWrite(line), line).toBe(true);
    for (const line of [
      "const n = p.stats.placeholder;",
      "if (p.stats.placeholder === 0) return;",
      "stats: clone(stats),",
      "const s = this.stats(state);",
      "return this.stats(state).inventorySlots;",
    ])
      expect(isWrite(line), line).toBe(false);
  });

  it("only stats.ts changes stats", () => {
    const offenders = sources(SHARED).flatMap((file) => {
      const name = relative(SHARED, file).replaceAll("\\", "/");
      if (name === "stats.ts") return [];
      return readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (isWrite(line) ? [`${name}:${i + 1}: ${line.trim()}`] : []));
    });
    expect(offenders, "change stats with recordStat from stats.ts instead").toEqual([]);
  });
});
