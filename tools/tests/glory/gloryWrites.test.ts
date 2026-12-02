// Glory changes only through grantGlory and settleGlory (shared/src/glory.ts, #542): that is where the two ledgers,
// sealing and the living-only rule are kept. This scans the rules source for any other write to `.glory` or its
// subfields. mind.ts moves the field by name (`swapFields`), which is not a write this sees.
// It lives in tools because shared tests may not touch the filesystem.

import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SHARED = resolve(import.meta.dirname, "../../../shared/src");

/** A glory lvalue: `.glory`, `.byCause`, `.asHuman`, or a glory's `.score` or `.sealed` (the chat outbox has its own `sealed`), with any member or index after it. */
const TARGET = String.raw`(?:\.glory\b|\.byCause\b|\.asHuman\b|\bglory\.(?:score|sealed)\b)[\w.?!\[\]"']*`;
const WRITE = [
  new RegExp(`${TARGET}\\s*(?:[-+*/%]|\\?\\?|\\|\\||&&)?=(?![=>])`), // =, +=, ??=, …
  new RegExp(`${TARGET}\\s*(?:\\+\\+|--)`), // x.glory.score++
  new RegExp(`(?:\\+\\+|--)\\s*[\\w.]*${TARGET}`), // ++x.glory.score
  new RegExp(`\\bdelete\\s+[\\w.?\\[\\]"']*${TARGET}`), // delete p.glory.sealed[c]
  new RegExp(`${TARGET}\\.(?:push|pop|shift|unshift|splice|sort|reverse|fill)\\(`), // mutating array calls
  new RegExp(`Object\\.assign\\(\\s*[\\w.]*${TARGET}`), // Object.assign(p.glory, …)
];

const isWrite = (line: string) => WRITE.some((re) => re.test(line));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = resolve(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("glory writes", () => {
  it("catches the write forms it looks for, and not reads", () => {
    for (const line of [
      "p.glory = emptyGlory();",
      "p.glory.score += 3;",
      "glory.score += 3;",
      "player.glory.asHuman++;",
      "glory.asHuman++;",
      "p.glory.byCause.CYCLE_HUMAN = { n: 1, points: 1 };",
      "glory.byCause[cause]!.points -= 1;",
      "p.glory.sealed = {};",
      "delete p.glory.sealed[cause];",
      "p.glory.byCause ??= {};",
      "Object.assign(p.glory, other);",
    ])
      expect(isWrite(line), line).toBe(true);
    for (const line of [
      "const score = p.glory.score;",
      "if (p.glory.score === 0) return;",
      "glory: { score: glory.score, byCause: clone(glory.byCause) },",
      "state.chatOutbox.sealed = [];",
      "const f = (g) => g.glory.sealed;",
    ])
      expect(isWrite(line), line).toBe(false);
  });

  it("only glory.ts changes glory", () => {
    const offenders = sources(SHARED).flatMap((file) => {
      const name = relative(SHARED, file).replaceAll("\\", "/");
      if (name === "glory.ts") return [];
      return readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (isWrite(line) ? [`${name}:${i + 1}: ${line.trim()}`] : []));
    });
    expect(offenders, "change glory with grantGlory or settleGlory from glory.ts instead").toEqual([]);
  });
});
