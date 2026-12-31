import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFERRED_TO_CI, type VitestReport } from "../../src/dev/slowTests.ts";
import {
  CACHE_VERSION,
  classifyFile,
  DOC_PATHS_TEST,
  mergeWorkspaceResult,
  planWorkspaceTests,
  type RepoSnapshot,
  WORKSPACES,
  type Workspace,
  type WorkspaceCache,
  workspacesForSource,
} from "../../src/dev/verifyCache.ts";

const ROOT = "/repo";
const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function hashes(overrides: Partial<Record<Workspace, string>> = {}): Record<Workspace, string> {
  return {
    shared: "shared-1",
    tools: "tools-1",
    web: "web-1",
    server: "server-1",
    ...overrides,
  };
}

function snap(overrides: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    sourceHashes: hashes(),
    docHash: "doc-1",
    tests: {
      shared: {
        "shared/tests/a.test.ts": "ha-1",
        "shared/tests/b.test.ts": "hb-1",
      },
      server: {
        "server/tests/s.test.ts": "hs-1",
      },
      web: {
        "web/tests/w.test.ts": "hw-1",
      },
      tools: {
        [DOC_PATHS_TEST]: "hd-1",
        "tools/tests/dev/verifyCache.test.ts": "hv-1",
      },
    },
    ...overrides,
  };
}

function report(entries: { path: string; ok: boolean }[]): VitestReport {
  return {
    testResults: entries.map(({ path, ok }) => ({
      name: `${ROOT}/${path}`,
      status: ok ? "passed" : "failed",
      assertionResults: [{ fullName: "case", status: ok ? "passed" : "failed" }],
    })),
  };
}

describe("verifyCache: classifyFile", () => {
  it("classifies workspace test files, excluding browser tests", () => {
    expect(classifyFile("shared/tests/ship.test.ts")).toEqual({ kind: "test", workspace: "shared" });
    expect(classifyFile("web/src/tips.test.ts")).toEqual({ kind: "test", workspace: "web" });
    expect(classifyFile("web/tests/hud/App.test.tsx")).toEqual({ kind: "test", workspace: "web" });
    expect(classifyFile("server/tests/goals.test.ts")).toEqual({ kind: "test", workspace: "server" });
    expect(classifyFile("tools/tests/dev/slowTests.test.ts")).toEqual({ kind: "test", workspace: "tools" });
    expect(classifyFile("tools/tests/browser/smoke.test.ts")).toEqual({ kind: "ignored" });
  });

  it("ignores the slow files left to CI, each of which exists", () => {
    for (const path of Object.keys(DEFERRED_TO_CI)) {
      expect(classifyFile(path), path).toEqual({ kind: "ignored" });
      expect(existsSync(resolve(REPO_ROOT, path)), path).toBe(true);
    }
  });

  it("treats non-test helpers, source files, configs, and derived assets as source", () => {
    expect(classifyFile("shared/src/ship.ts")).toEqual({ kind: "source" });
    expect(classifyFile("shared/tests/support.ts")).toEqual({ kind: "source" });
    expect(classifyFile("package.json")).toEqual({ kind: "source" });
    expect(classifyFile("Mush/derived/ship-map.json")).toEqual({ kind: "source" });
    expect(classifyFile("Mush/package.json")).toEqual({ kind: "source" });
  });

  it("treats docs as doc and workflow log, scratchpad, and raw Mush art as ignored", () => {
    expect(classifyFile("docs/rules/implemented-rules.md")).toEqual({ kind: "doc" });
    // The Rules page imports the code of conduct.
    expect(classifyFile("docs/plans/code-of-conduct.md")).toEqual({ kind: "source" });
    expect(classifyFile("docs/plans/code-of-conduct.fr.md")).toEqual({ kind: "source" });
    expect(classifyFile("CLAUDE.md")).toEqual({ kind: "doc" });
    expect(classifyFile("Mush/README.md")).toEqual({ kind: "doc" });
    expect(classifyFile("docs/process/ai-workflow/2026-10.md")).toEqual({ kind: "ignored" });
    expect(classifyFile("docs/scratchpad/notes.txt")).toEqual({ kind: "ignored" });
    expect(classifyFile("Mush/img/foo.png")).toEqual({ kind: "ignored" });
    expect(classifyFile("reference/emush/foo.php")).toEqual({ kind: "ignored" });
  });
});

describe("verifyCache: workspacesForSource", () => {
  it("pins which workspaces each source path invalidates", () => {
    const all = [...WORKSPACES].sort();
    const sorted = (p: string) => [...workspacesForSource(p)].sort();

    // Shared, derived assets, and root config invalidate every workspace.
    expect(sorted("shared/src/rules.ts")).toEqual(all);
    expect(sorted("shared/tests/support.ts")).toEqual(all);
    expect(sorted("Mush/derived/ship-map.json")).toEqual(all);
    expect(sorted("Mush/package.json")).toEqual(all);
    expect(sorted("package.json")).toEqual(all);
    expect(sorted("package-lock.json")).toEqual(all);
    expect(sorted("tsconfig.base.json")).toEqual(all);
    expect(sorted("biome.json")).toEqual(all);

    // Server changes skip shared (and skip web unless they touch API types).
    expect(sorted("server/src/GameRoom.ts")).toEqual(["server", "tools"]);
    expect(sorted("server/tests/storedRooms.ts")).toEqual(["server", "tools"]);
    expect(sorted("server/tsconfig.api.json")).toEqual(["server", "tools", "web"]);
    expect(sorted("server/src/apiTypes.ts")).toEqual(["server", "tools", "web"]);
    expect(sorted("server/src/auth.ts")).toEqual(["server", "tools", "web"]);
    expect(sorted("server/package.json")).toEqual(["server", "tools", "web"]);

    // Web changes skip shared and server (except en.json, read by server/tests/storedRooms.test.ts).
    expect(sorted("web/src/App.tsx")).toEqual(["tools", "web"]);
    expect(sorted("web/src/styles/app.css")).toEqual(["tools", "web"]);
    expect(sorted("web/src/locales/fr/game.json")).toEqual(["tools", "web"]);
    expect(sorted("web/src/locales/en/game.json")).toEqual(["server", "tools", "web"]);
    expect(sorted("docs/plans/code-of-conduct.es.md")).toEqual(["tools", "web"]);

    // Tools changes skip shared and server (and skip web except editor/shipLayout imported by web/vite.config.ts).
    expect(sorted("tools/src/dev/verify.ts")).toEqual(["tools"]);
    expect(sorted("tools/src/editor/vitePlugin.ts")).toEqual(["tools", "web"]);
    expect(sorted("tools/src/shipLayout/validate.ts")).toEqual(["tools", "web"]);
  });

  it("covers every cross-workspace relative path in shared, server, and web", () => {
    const out = execFileSync("git", ["ls-files", "shared", "server", "web"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    const files = out
      .split(/\r?\n/)
      .filter((f) => /\.(tsx?|mts|cts)$/.test(f));

    // Match string literals starting with `../` (imports, dynamic imports, new URL, readFileSync, globs).
    const relPathRe = /["'`]((?:\.\.\/)+[^"'`?]+)(?:\?[^"'`]*)?["'`]/g;
    const uncovered: string[] = [];

    for (const file of files) {
      const fullPath = resolve(REPO_ROOT, file);
      if (!existsSync(fullPath)) continue;
      const owner = file.split("/")[0] as Workspace;
      const content = readFileSync(fullPath, "utf8");
      for (const m of content.matchAll(relPathRe)) {
        const rawTarget = m[1]!;
        const target = posix.normalize(posix.join(dirname(file), rawTarget));
        if (target.startsWith(`${owner}/`) || target.startsWith("..")) continue;

        const kind = classifyFile(target);
        // Raw Mush art globs (Mush/www/*, Mush/clients/*) are intentionally ignored by the test cache.
        if (target.startsWith("Mush/") && kind.kind === "ignored") continue;

        if (kind.kind !== "source" || !workspacesForSource(target).includes(owner)) {
          uncovered.push(`${file} -> ${target} (kind=${kind.kind})`);
        }
      }
    }

    expect(uncovered).toEqual([]);
  });
});

describe("verifyCache: planWorkspaceTests", () => {
  const baseCache: WorkspaceCache = {
    sourceHash: "shared-1",
    docHash: "doc-1",
    passed: {
      "shared/tests/a.test.ts": "ha-1",
      "shared/tests/b.test.ts": "hb-1",
    },
    failed: [],
  };

  it("forces a full run when cache is missing, workspace source changed, or forceFull is true", () => {
    expect(CACHE_VERSION).toBeGreaterThanOrEqual(2);
    expect(planWorkspaceTests("shared", snap(), undefined, false)).toEqual({ mode: "full" });
    expect(planWorkspaceTests("shared", snap({ sourceHashes: hashes({ shared: "shared-2" }) }), baseCache, false)).toEqual({ mode: "full" });
    expect(planWorkspaceTests("shared", snap(), baseCache, true)).toEqual({ mode: "full" });
  });

  it("skips shared and server when only web and tools inputs change", () => {
    const webChanged = snap({ sourceHashes: hashes({ web: "web-2", tools: "tools-2" }) });
    const serverCache: WorkspaceCache = {
      sourceHash: "server-1",
      docHash: "doc-1",
      passed: { "server/tests/s.test.ts": "hs-1" },
      failed: [],
    };
    const webCache: WorkspaceCache = {
      sourceHash: "web-1",
      docHash: "doc-1",
      passed: { "web/tests/w.test.ts": "hw-1" },
      failed: [],
    };

    expect(planWorkspaceTests("shared", webChanged, baseCache, false)).toEqual({
      mode: "incremental",
      files: [],
      cachedCount: 2,
    });
    expect(planWorkspaceTests("server", webChanged, serverCache, false)).toEqual({
      mode: "incremental",
      files: [],
      cachedCount: 1,
    });
    expect(planWorkspaceTests("web", webChanged, webCache, false)).toEqual({ mode: "full" });
  });

  it("skips all tests when nothing changed", () => {
    expect(planWorkspaceTests("shared", snap(), baseCache, false)).toEqual({
      mode: "incremental",
      files: [],
      cachedCount: 2,
    });
  });

  it("runs only changed, newly added, and previously failed test files", () => {
    const cacheWithFailure: WorkspaceCache = {
      ...baseCache,
      passed: { "shared/tests/a.test.ts": "ha-1" },
      failed: ["shared/tests/b.test.ts"],
    };
    const nextSnap = snap({
      tests: {
        shared: {
          "shared/tests/a.test.ts": "ha-2",
          "shared/tests/b.test.ts": "hb-1",
          "shared/tests/c.test.ts": "hc-1",
        },
      },
    });
    expect(planWorkspaceTests("shared", nextSnap, cacheWithFailure, false)).toEqual({
      mode: "incremental",
      files: ["shared/tests/a.test.ts", "shared/tests/b.test.ts", "shared/tests/c.test.ts"],
      cachedCount: 0,
    });
  });

  it("re-runs only docPaths.test.ts when docs change", () => {
    const toolsCache: WorkspaceCache = {
      sourceHash: "tools-1",
      docHash: "doc-1",
      passed: {
        [DOC_PATHS_TEST]: "hd-1",
        "tools/tests/dev/verifyCache.test.ts": "hv-1",
      },
      failed: [],
    };
    expect(planWorkspaceTests("tools", snap({ docHash: "doc-2" }), toolsCache, false)).toEqual({
      mode: "incremental",
      files: [DOC_PATHS_TEST],
      cachedCount: 1,
    });
  });
});

describe("verifyCache: mergeWorkspaceResult", () => {
  it("records passing and failing files after a full run, then promotes fixed files after an incremental run", () => {
    const s1 = snap();
    const afterFull = mergeWorkspaceResult(
      "shared",
      s1,
      undefined,
      { mode: "full" },
      report([
        { path: "shared/tests/a.test.ts", ok: true },
        { path: "shared/tests/b.test.ts", ok: false },
      ]),
      ROOT,
    );
    expect(afterFull).toEqual({
      sourceHash: "shared-1",
      docHash: "doc-1",
      passed: { "shared/tests/a.test.ts": "ha-1" },
      failed: ["shared/tests/b.test.ts"],
    });

    const s2 = snap({
      tests: {
        shared: {
          "shared/tests/a.test.ts": "ha-1",
          "shared/tests/b.test.ts": "hb-2",
        },
      },
    });
    const plan2 = planWorkspaceTests("shared", s2, afterFull, false);
    expect(plan2).toEqual({ mode: "incremental", files: ["shared/tests/b.test.ts"], cachedCount: 1 });

    const afterFix = mergeWorkspaceResult(
      "shared",
      s2,
      afterFull,
      plan2,
      report([{ path: "shared/tests/b.test.ts", ok: true }]),
      ROOT,
    );
    expect(afterFix).toEqual({
      sourceHash: "shared-1",
      docHash: "doc-1",
      passed: {
        "shared/tests/a.test.ts": "ha-1",
        "shared/tests/b.test.ts": "hb-2",
      },
      failed: [],
    });
  });

  it("drops the workspace cache when the report is missing (e.g. worker crash)", () => {
    expect(mergeWorkspaceResult("shared", snap(), undefined, { mode: "full" }, null, ROOT)).toBeUndefined();
  });
});
