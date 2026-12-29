import { describe, expect, it } from "vitest";
import {
  countMarkers,
  extractDocRefs,
  isCheckedDoc,
  isShorthand,
  isSourceFile,
  parseKnip,
  pathExists,
  rankDocs,
  rankHotspots,
} from "../../src/housekeeping/analyze.ts";

describe("isSourceFile", () => {
  it("keeps package source and drops tests, types and other folders", () => {
    expect(isSourceFile("shared/src/rules.ts")).toBe(true);
    expect(isSourceFile("web/src/styles/chat.css")).toBe(true);
    expect(isSourceFile("shared/src/rules.test.ts")).toBe(false);
    expect(isSourceFile("server/src/env.d.ts")).toBe(false);
    expect(isSourceFile("shared/tests/rules.test.ts")).toBe(false);
    expect(isSourceFile("Mush/derived/x.ts")).toBe(false);
  });
});

describe("isCheckedDoc", () => {
  const vendored = new Set(["pixijs"]);
  // Built from parts so the doc-path test (tools/tests/docs/docPaths.test.ts) doesn't read them as broken links.
  const notes = ["docs", "scratchpad", "notes.md"].join("/");
  const archived = ["docs", "plans", "archive", "old.md"].join("/");
  it("checks docs, CLAUDE.md files and project skills only", () => {
    expect(isCheckedDoc("docs/code-map/web.md", vendored)).toBe(true);
    expect(isCheckedDoc("web/CLAUDE.md", vendored)).toBe(true);
    expect(isCheckedDoc(".claude/skills/rule/SKILL.md", vendored)).toBe(true);
    expect(isCheckedDoc(".claude/skills/pixijs/SKILL.md", vendored)).toBe(false);
    expect(isCheckedDoc(notes, vendored)).toBe(false);
    expect(isCheckedDoc("docs/process/ai-workflow/2026-10.md", vendored)).toBe(false);
    expect(isCheckedDoc(archived, vendored)).toBe(false);
    expect(isCheckedDoc("Mush/README.md", vendored)).toBe(false);
  });
});

describe("rankHotspots", () => {
  it("orders by lines × recent commits and drops files with none", () => {
    const lines = new Map([
      ["a.ts", 100],
      ["b.ts", 1000],
      ["c.ts", 5000],
    ]);
    const commits = new Map([
      ["a.ts", 50],
      ["b.ts", 2],
    ]);
    expect(rankHotspots(lines, commits).map((h) => [h.file, h.score])).toEqual([
      ["a.ts", 5000],
      ["b.ts", 2000],
    ]);
  });
});

describe("countMarkers", () => {
  it("counts whole-word markers", () => {
    expect(countMarkers("// TODO: x\n// FIXME y\nconst TODOS = 1; // HACK")).toBe(3);
  });
});

describe("extractDocRefs", () => {
  it("sorts inline code into paths, identifiers and npm scripts", () => {
    const md = [
      "See `shared/src/rules.ts:12` and `viewFor`, `legalIn(view)` and `STATE_VERSION`.",
      "Run `npm run verify` or `npm run sim-readings -w tools`, not `npm run deploy:`.",
      "Words like `PixiJS`, `true`, `config` and commands like `git status` are skipped, as are `@mush2/assets`, `.ts`, `origin/main` and `*.md`.",
      "```ts",
      "const notChecked = `src/inFence.ts`;",
      "```",
    ].join("\n");
    const refs = extractDocRefs(md);
    expect(refs.paths).toEqual(["shared/src/rules.ts"]);
    expect(refs.identifiers).toEqual(["viewFor", "legalIn", "STATE_VERSION"]);
    expect(refs.scripts).toEqual([{ name: "verify" }, { name: "sim-readings", workspace: "tools" }]);
  });
});

describe("pathExists", () => {
  const tracked = new Set(["web/", "web/src/", "web/src/iso/", "web/src/iso/scene.ts", "docs/", "docs/code-map/", "docs/code-map/web.md"]);
  const basenames = new Set(["scene.ts", "web.md"]);
  const suffix = (s: string) => [...tracked].some((p) => p.endsWith(s));
  it("resolves against the repo, the doc's folder, its package and bare names", () => {
    expect(pathExists("web/src/iso/scene.ts", "CLAUDE.md", tracked, basenames, suffix)).toBe(true);
    expect(pathExists("iso/scene.ts", "docs/code-map/web.md", tracked, basenames, suffix)).toBe(true);
    expect(pathExists("src/iso/", "web/CLAUDE.md", tracked, basenames, suffix)).toBe(true);
    expect(pathExists("scene.ts", "docs/README.md", tracked, basenames, suffix)).toBe(true);
    expect(pathExists("iso/gone.ts", "docs/code-map/web.md", tracked, basenames, suffix)).toBe(false);
    expect(pathExists("gone.ts", "docs/README.md", tracked, basenames, suffix)).toBe(false);
  });
});

describe("isShorthand", () => {
  it("flags slash shorthand whose first part is no folder", () => {
    const folders = new Set(["web", "src", "iso"]);
    expect(isShorthand("pageleft/right.png", folders)).toBe(true);
    expect(isShorthand("src/gone.ts", folders)).toBe(false);
    expect(isShorthand("gone.ts", folders)).toBe(false);
  });
});

describe("rankDocs", () => {
  it("puts missing references before drift and drops clean docs", () => {
    const base = { missingPaths: [], missingIdentifiers: [], missingScripts: [], ageDays: 1, driftCommits: 0 };
    const ranked = rankDocs([
      { ...base, doc: "clean.md" },
      { ...base, doc: "drift.md", driftCommits: 40 },
      { ...base, doc: "broken.md", missingPaths: ["x.ts"] },
    ]);
    expect(ranked.map((d) => d.doc)).toEqual(["broken.md", "drift.md"]);
  });
});

describe("parseKnip", () => {
  it("flattens knip's JSON report", () => {
    const json = JSON.stringify({
      issues: [
        { file: "a.ts", files: [{ name: "a.ts" }], exports: [] },
        { file: "b.ts", exports: [{ name: "X", line: 3 }], duplicates: [[{ name: "A" }, { name: "B" }]] },
      ],
    });
    expect(parseKnip(json)).toEqual([
      { kind: "files", file: "a.ts", name: "a.ts" },
      { kind: "exports", file: "b.ts", name: "X", line: 3 },
      { kind: "duplicates", file: "b.ts", name: "A = B" },
    ]);
  });
});
