// Incremental test-cache logic for `npm run verify` (Gradle-style UP-TO-DATE inputs).
//
// Each workspace's test suite depends on:
//   1. `sourceHashes[ws]` — content hash of the non-test source/config/helper files that can affect `ws`.
//   2. `docHash`          — content hash of tracked docs (only invalidates `tools/tests/docs/docPaths.test.ts`).
//   3. Per-file hashes of each `*.test.ts(x)` file in that workspace.
//
// When a workspace's `sourceHash` matches the previous run, any test file that passed last time and
// whose own hash is unchanged is skipped; only previously failed, modified, or newly added test
// files run. A change to a workspace's inputs invalidates only the workspaces that depend on it
// (e.g., a `web`-only change skips `shared` and `server`).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDiaryMonth } from "../docs/diary.ts";
import { DEFERRED_TO_CI, type VitestReport } from "./slowTests.ts";

export const CACHE_VERSION = 2;
export const DOC_PATHS_TEST = "tools/tests/docs/docPaths.test.ts";

export const WORKSPACES = ["shared", "tools", "web", "server"] as const;
export type Workspace = (typeof WORKSPACES)[number];

export type FileKind =
  | { kind: "test"; workspace: Workspace }
  | { kind: "doc" }
  | { kind: "source" }
  | { kind: "ignored" };

export interface RepoSnapshot {
  /** Workspace -> sha256 hex of all non-test source inputs that can affect that workspace's tests. */
  sourceHashes: Record<Workspace, string>;
  docHash: string;
  /** Workspace -> (repo-relative test path -> sha256 hex). */
  tests: Record<string, Record<string, string>>;
}

export interface WorkspaceCache {
  sourceHash: string;
  docHash: string;
  /** Repo-relative test path -> sha256 hex at the time it last passed. */
  passed: Record<string, string>;
  /** Repo-relative test paths that failed in the last run. */
  failed: string[];
}

export interface VerifyCache {
  version: number;
  workspaces: Record<string, WorkspaceCache>;
}

export type WorkspacePlan =
  | { mode: "full" }
  | { mode: "incremental"; files: string[]; cachedCount: number };

const TEST_RE = /^(shared|tools|web|server)\/.*\.test\.tsx?$/;
const IGNORED_RE = [
  /^docs\/scratchpad\//,
  /^\.screenshots\//,
  /^reference\//,
  /^tools\/tests\/browser\//,
];
/** The code of conduct and its translations, which web's Rules page imports (`web/src/conduct/ConductPage.tsx`). */
const CONDUCT_RE = /^docs\/plans\/code-of-conduct(\.[a-z]{2})?\.md$/;
const DOC_RE = [
  /^docs\//,
  /^(CLAUDE|AGENTS|README)\.md$/,
  /^\.(claude|agents)\//,
  /^Mush\/.*\.md$/,
];

/** Classify a repo-relative path into how it affects `npm run verify`'s test step. */
export function classifyFile(relPath: string): FileKind {
  for (const re of IGNORED_RE) if (re.test(relPath)) return { kind: "ignored" };
  if (isDiaryMonth(relPath)) return { kind: "ignored" };
  // Left to CI, so never planned or cached here.
  if (relPath in DEFERRED_TO_CI) return { kind: "ignored" };

  if (relPath.startsWith("Mush/")) {
    if (relPath.endsWith(".md")) return { kind: "doc" };
    if (relPath.startsWith("Mush/derived/") || relPath === "Mush/package.json") return { kind: "source" };
    return { kind: "ignored" };
  }

  const testMatch = TEST_RE.exec(relPath);
  if (testMatch) return { kind: "test", workspace: testMatch[1] as Workspace };

  if (CONDUCT_RE.test(relPath)) return { kind: "source" };
  for (const re of DOC_RE) if (re.test(relPath)) return { kind: "doc" };

  return { kind: "source" };
}

/**
 * Files in `server/` that define or configure the `@mush2/server/api` types consumed by `web`
 * (`server/tsconfig.api.json`, its transitive API route/schema sources, and `server/package.json`).
 */
const SERVER_API_FILES = new Set([
  "server/package.json",
  "server/tsconfig.json",
  "server/tsconfig.api.json",
  "server/worker-configuration.d.ts",
  "server/src/apiTypes.ts",
  "server/src/auth.ts",
  "server/src/apiSchemas.ts",
  "server/src/http.ts",
  "server/src/openapi.ts",
  "server/src/gameRoutes.ts",
  "server/src/replayRoutes.ts",
  "server/src/setupRoutes.ts",
]);

/**
 * Which workspaces' tests can be affected by a change to a `source`-classified file.
 *
 * - `shared/`, `Mush/derived/`, `Mush/package.json`, and root config files affect all workspaces.
 * - `server/` affects `server` and `tools` (plus `web` for server API type files).
 * - `web/` affects `web` and `tools` (plus `server` for `web/src/locales/en/game.json`, read by `storedRooms.test.ts`).
 * - `tools/` affects `tools` (plus `web` for `tools/src/editor/` and `tools/src/shipLayout/`, imported by `web/vite.config.ts`).
 * - The code of conduct affects `web` (its Rules page) and `tools` (`docPaths.test.ts`).
 */
export function workspacesForSource(relPath: string): readonly Workspace[] {
  if (relPath.startsWith("server/")) {
    return SERVER_API_FILES.has(relPath) ? ["server", "web", "tools"] : ["server", "tools"];
  }
  if (relPath.startsWith("web/")) {
    return relPath === "web/src/locales/en/game.json" ? ["web", "server", "tools"] : ["web", "tools"];
  }
  if (relPath.startsWith("tools/")) {
    if (relPath.startsWith("tools/src/editor/") || relPath.startsWith("tools/src/shipLayout/")) {
      return ["tools", "web"];
    }
    return ["tools"];
  }
  if (CONDUCT_RE.test(relPath)) return ["web", "tools"];
  return WORKSPACES;
}

/** Decide whether a workspace needs a full run or only a subset of test files. */
export function planWorkspaceTests(
  workspace: Workspace,
  snapshot: RepoSnapshot,
  cached: WorkspaceCache | undefined,
  forceFull: boolean,
): WorkspacePlan {
  if (forceFull || !cached || cached.sourceHash !== snapshot.sourceHashes[workspace]) {
    return { mode: "full" };
  }

  const currentTests = snapshot.tests[workspace] ?? {};
  const failedSet = new Set(cached.failed);
  const docsChanged = cached.docHash !== snapshot.docHash;
  const toRun: string[] = [];
  let cachedCount = 0;

  for (const [relPath, hash] of Object.entries(currentTests)) {
    const docInvalidated = docsChanged && relPath === DOC_PATHS_TEST;
    if (docInvalidated || failedSet.has(relPath) || cached.passed[relPath] !== hash) {
      toRun.push(relPath);
    } else {
      cachedCount++;
    }
  }

  return { mode: "incremental", files: toRun.sort(), cachedCount };
}

/**
 * Update a workspace's cache entry from a Vitest JSON report.
 * Returns `undefined` if the report is missing or invalid on a failing run (forcing a full
 * run next time instead of trusting partial results).
 */
export function mergeWorkspaceResult(
  workspace: Workspace,
  snapshot: RepoSnapshot,
  previous: WorkspaceCache | undefined,
  plan: WorkspacePlan,
  report: VitestReport | null,
  root: string,
): WorkspaceCache | undefined {
  if (!report) return undefined;

  const sourceHash = snapshot.sourceHashes[workspace];
  const currentTests = snapshot.tests[workspace] ?? {};
  const passed: Record<string, string> = {};
  const failed = new Set<string>();

  if (plan.mode === "incremental" && previous && previous.sourceHash === sourceHash) {
    for (const [path, hash] of Object.entries(previous.passed)) {
      if (currentTests[path] === hash) passed[path] = hash;
    }
    for (const path of previous.failed) {
      if (path in currentTests) failed.add(path);
    }
  }

  for (const file of report.testResults) {
    const relPath = relativeToRoot(file.name, root);
    const hash = currentTests[relPath];
    if (!hash) continue;
    const fileFailed = file.status === "failed" || file.assertionResults.some((a) => a.status === "failed");
    if (fileFailed) {
      delete passed[relPath];
      failed.add(relPath);
    } else {
      failed.delete(relPath);
      passed[relPath] = hash;
    }
  }

  return {
    sourceHash,
    docHash: snapshot.docHash,
    passed,
    failed: [...failed].sort(),
  };
}

/** Build a content-hash snapshot of the repo's tracked and untracked (non-ignored) files. */
export function snapshotRepo(root: string): RepoSnapshot {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  const paths = out.split(/\r?\n/).filter(Boolean).sort();

  const sourceHashers = Object.fromEntries(WORKSPACES.map((ws) => [ws, createHash("sha256")])) as Record<
    Workspace,
    ReturnType<typeof createHash>
  >;
  const docHasher = createHash("sha256");
  const tests: Record<string, Record<string, string>> = {};

  for (const relPath of paths) {
    const kind = classifyFile(relPath);
    if (kind.kind === "ignored") continue;

    const abs = join(root, relPath);
    if (!existsSync(abs)) continue;
    let content: Buffer;
    try {
      content = readFileSync(abs);
    } catch {
      continue;
    }

    if (kind.kind === "source") {
      for (const ws of workspacesForSource(relPath)) {
        sourceHashers[ws].update(relPath).update("\0").update(content).update("\0");
      }
    } else if (kind.kind === "doc") {
      docHasher.update(relPath).update("\0").update(content).update("\0");
    } else {
      const wsTests = (tests[kind.workspace] ??= {});
      wsTests[relPath] = createHash("sha256").update(content).digest("hex");
    }
  }

  const sourceHashes = Object.fromEntries(
    WORKSPACES.map((ws) => [ws, sourceHashers[ws].digest("hex")]),
  ) as Record<Workspace, string>;

  return {
    sourceHashes,
    docHash: docHasher.digest("hex"),
    tests,
  };
}

/**
 * The checkout's cache file, in its own ignored `node_modules/.cache`. Not the OS temp folder: WSL keeps that in memory,
 * so a restart after a crashed run would lose the results already saved.
 */
export function cachePathForRoot(root: string): string {
  return join(root, "node_modules/.cache/mush2-verify.json");
}

export function loadVerifyCache(cachePath: string): VerifyCache {
  try {
    const raw = JSON.parse(readFileSync(cachePath, "utf8")) as Partial<VerifyCache>;
    if (raw.version === CACHE_VERSION && raw.workspaces && typeof raw.workspaces === "object") {
      return { version: CACHE_VERSION, workspaces: raw.workspaces };
    }
  } catch {
    // Missing or corrupt cache: start fresh.
  }
  return { version: CACHE_VERSION, workspaces: {} };
}

export function saveVerifyCache(cachePath: string, cache: VerifyCache): void {
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, JSON.stringify(cache), "utf8");
  } catch {
    // Non-fatal: failing to persist cache only means the next run is full.
  }
}

function relativeToRoot(name: string, root: string): string {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}
