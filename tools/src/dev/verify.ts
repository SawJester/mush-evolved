// `npm run verify`: typecheck, lint and the full test suite in one command,
// with quiet output. A passing step prints one line; a failing step prints its
// errors without truncation (for tests, only failed tests/files from Vitest's
// JSON report, falling back to that workspace's raw output if the report is
// missing or has no recorded failures). Exits non-zero if any step failed.
// The last line is the whole result, and names the log with every step's full
// output (`runLog.ts`), so a run piped through `tail` needs no rerun.
// Meant to be run once, at the end of a change, so an AI session spends one
// turn on checks instead of three and doesn't keep pages of passing output in
// its context.
//
// The test step runs each workspace on its own with Vitest's JSON reporter
// as well, and after a pass prints a `slow` line for every test or file over
// budget (`slowTests.ts`, #383). It warns and never fails: timings are noisy.
//
// Results are cached per worktree (`verifyCache.ts`): when non-test inputs are
// unchanged since the last run, only previously failed, modified, or new test
// files run. Pass `--full` to bypass the cache and also run the slow files left to
// CI (`DEFERRED_TO_CI` in `slowTests.ts`). The cache is saved after each
// workspace, so a run that dies partway keeps the workspaces it finished.
//
// The number of test workers is limited by free memory (`testWorkers.ts`); set
// VITEST_MAX_WORKERS to choose it yourself.
//
// `shared`'s and `web`'s test files share their worker's modules instead of
// importing them again for each file, which more than halves `shared`'s time and
// takes about 40% off `web`'s. A few `web` files can't, and stay isolated
// (`web/vitest.verify.config.ts`). `npm test`, and so CI, keeps every file
// isolated and catches what sharing could hide.
//
// Only one verify or layout-check runs at a time on this machine (`runLock.ts`):
// a second one prints who holds the lock and waits.
//
// `--web` runs only `web`'s tests, plus the `tools` tests that scan or import
// `web/src` (WEB_TOOLS_TESTS), which otherwise only full `verify` would catch.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, freemem, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { acquireLock } from "./runLock.ts";
import { startRunLog, verifyResult } from "./runLog.ts";
import { DEFERRED_TO_CI, slowLines, type VitestReport } from "./slowTests.ts";
import { formatTestFailures, stripAnsi } from "./testFailures.ts";
import { SHARED_MODULES_WORKER_BYTES, testWorkers, WEB_SHARED_MODULES_WORKER_BYTES, WORKER_BYTES } from "./testWorkers.ts";
import {
  cachePathForRoot,
  loadVerifyCache,
  mergeWorkspaceResult,
  planWorkspaceTests,
  saveVerifyCache,
  snapshotRepo,
  WORKSPACES,
  type Workspace,
} from "./verifyCache.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const webOnly = process.argv.includes("--web");
const forceFull = process.argv.includes("--full");
/** The root `npm test` runs these, in this order. Kept sequential so timings aren't skewed by contention. */
const TEST_WORKSPACES: readonly Workspace[] = webOnly ? ["web", "tools"] : WORKSPACES;
/**
 * `tools` tests that read `web/src` (hardcoded text and catalogs, `title=` attributes, the editor's
 * misalignment list). `--web` runs these always, outside the cache: recording a partial `tools` run
 * as passed would let a later full `verify` skip the other `tools` tests.
 */
const WEB_TOOLS_TESTS = ["tools/tests/i18n/i18n.test.ts", "tools/tests/a11y/noTitleAttr.test.ts", "tools/tests/shipLayout/check.test.ts"];

/** Workspaces whose test files share one module graph per worker: the Vitest flags for it, and the memory a worker needs. */
const SHARED_MODULES: Partial<Record<Workspace, { flags: readonly string[]; workerBytes: number }>> = {
  shared: { flags: ["--no-isolate"], workerBytes: SHARED_MODULES_WORKER_BYTES },
  web: { flags: ["--config", "vitest.verify.config.ts"], workerBytes: WEB_SHARED_MODULES_WORKER_BYTES },
};

const steps: [name: string, run: () => { ok: boolean; output: string; summary?: string; after?: string[] }][] = [
  ["typecheck", () => npm(["run", "typecheck"])],
  ["lint", () => npm(["run", "lint"])],
  ["test", runTests],
  // The wiki's build (#678): Starlight's content checks, then its CSP headers. `--web` covers it through `build`.
  ...(webOnly ? [] : [["wiki", () => npm(["run", "build", "-w", "@mush2/wiki"])] as [string, () => { ok: boolean; output: string }]]),
  ...(webOnly ? [["build", () => npm(["run", "build"])] as [string, () => { ok: boolean; output: string }]] : []),
];

acquireLock("verify", ROOT);
const log = startRunLog("verify", ROOT);

const failed: string[] = [];
for (const [name, run] of steps) {
  const started = Date.now();
  const { ok, output, summary: explicitSummary, after = [] } = run();
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  if (ok) {
    const summary = explicitSummary ?? (name === "test" ? testSummary(output) : "");
    log.print(`ok    ${name} (${seconds}s)${summary ? `: ${summary}` : ""}`);
    for (const line of after) log.print(line);
    log.save(output.trimEnd());
    continue;
  }
  failed.push(name);
  log.print(`FAIL  ${name} (${seconds}s):`);
  log.print(output.trimEnd());
}
log.print(verifyResult(steps.length, failed, log.path));
process.exit(failed.length ? 1 : 0);

function npm(args: string[], env: NodeJS.ProcessEnv = {}): { ok: boolean; output: string } {
  const run = spawnSync("npm", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", npm_config_loglevel: "notice", ...env } });
  // Vitest colours its output even with NO_COLOR, so strip the ANSI codes.
  return { ok: run.status === 0, output: stripAnsi(`${run.stdout ?? ""}${run.stderr ?? ""}`) };
}

/** `npm run test`, with as many workers as memory has room for right now (Vitest reads VITEST_MAX_WORKERS). */
function npmTest(args: string[], workerBytes = WORKER_BYTES): { ok: boolean; output: string } {
  // On Linux `freemem` is the kernel's "available" memory, so reclaimable file cache counts as free.
  const workers = process.env.VITEST_MAX_WORKERS || String(testWorkers(availableParallelism(), freemem(), workerBytes));
  return npm(["run", "test", ...args], { VITEST_MAX_WORKERS: workers });
}

/** Every workspace's tests, skipping unchanged passing files when source inputs match the last run. */
function runTests(): { ok: boolean; output: string; summary?: string; after: string[] } {
  const snapshot = snapshotRepo(ROOT);
  const cachePath = cachePathForRoot(ROOT);
  const cache = loadVerifyCache(cachePath);
  const dir = mkdtempSync(join(tmpdir(), "mush2-verify-"));
  try {
    let ok = true;
    let passedOutput = "";
    let cachedFiles = 0;
    const reports: VitestReport[] = [];
    const failures: string[] = [];

    for (const ws of TEST_WORKSPACES) {
      // What the workspaces before this one passed, in case this one takes the machine down.
      saveVerifyCache(cachePath, cache);
      if (webOnly && ws === "tools") {
        const reportPath = join(dir, `${ws}.json`);
        const run = npmTest(["-w", ws, "--", ...WEB_TOOLS_TESTS.map((f) => f.slice(ws.length + 1)), "--reporter=default", "--reporter=json", `--outputFile=${reportPath}`]);
        const report = readReport(reportPath);
        if (run.ok) {
          passedOutput += run.output;
          if (report) reports.push(report);
        } else {
          ok = false;
          failures.push((report && formatTestFailures(ws, report, ROOT)) ?? `FAIL  [${ws}] (raw output):\n${run.output.trimEnd()}`);
        }
        continue;
      }
      const plan = planWorkspaceTests(ws, snapshot, cache.workspaces[ws], forceFull);
      if (plan.mode === "incremental") {
        cachedFiles += plan.cachedCount;
        if (plan.files.length === 0) {
          cache.workspaces[ws] = {
            sourceHash: snapshot.sourceHashes[ws],
            docHash: snapshot.docHash,
            passed: { ...(snapshot.tests[ws] ?? {}) },
            failed: [],
          };
          continue;
        }
      }

      const reportPath = join(dir, `${ws}.json`);
      const wsFiles = plan.mode === "incremental" ? plan.files.map((f) => f.slice(ws.length + 1)) : [];
      // An incremental plan never names a deferred file; a full one has to exclude them.
      const deferred = plan.mode === "full" && !forceFull ? Object.keys(DEFERRED_TO_CI).filter((f) => f.startsWith(`${ws}/`)) : [];
      const excludes = deferred.flatMap((f) => ["--exclude", f.slice(ws.length + 1)]);
      const run = npmTest(["-w", ws, "--", ...wsFiles, ...excludes, ...(SHARED_MODULES[ws]?.flags ?? []), "--reporter=default", "--reporter=json", `--outputFile=${reportPath}`], SHARED_MODULES[ws]?.workerBytes);
      const report = readReport(reportPath);
      if (run.ok) {
        const merged = mergeWorkspaceResult(ws, snapshot, cache.workspaces[ws], plan, report, ROOT);
        if (merged) cache.workspaces[ws] = merged;
        else delete cache.workspaces[ws];
        passedOutput += run.output;
        if (report) reports.push(report);
        continue;
      }
      ok = false;
      const formatted = report ? formatTestFailures(ws, report, ROOT) : null;
      if (formatted) {
        const merged = mergeWorkspaceResult(ws, snapshot, cache.workspaces[ws], plan, report, ROOT);
        if (merged) cache.workspaces[ws] = merged;
        else delete cache.workspaces[ws];
      } else {
        delete cache.workspaces[ws];
      }
      failures.push(formatted ?? `FAIL  [${ws}] (raw output):\n${run.output.trimEnd()}`);
      if (SHARED_MODULES[ws]) failures.push(`note  [${ws}] ran without isolation: if a failing file passes on its own (npm test -w ${ws} -- <file>), another file's leftover module state broke it`);
    }

    saveVerifyCache(cachePath, cache);
    if (!ok) return { ok, output: failures.join("\n\n"), after: [] };

    const ranSummary = testSummary(passedOutput);
    const summary = cachedFiles > 0
      ? ranSummary
        ? `${ranSummary} (${cachedFiles} cached)`
        : `up to date (${cachedFiles} cached)`
      : ranSummary;
    const after = slowLines(reports, ROOT);
    if (!webOnly && !forceFull) after.push(`note  ${Object.keys(DEFERRED_TO_CI).length} slow test files left to CI (npm run verify -- --full runs them)`);
    return { ok, output: passedOutput, summary, after };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function readReport(reportPath: string): VitestReport | null {
  try {
    return JSON.parse(readFileSync(reportPath, "utf8")) as VitestReport;
  } catch {
    return null;
  }
}

/** Vitest's "Tests  N passed" lines, one per workspace, summed. */
function testSummary(output: string): string {
  let passed = 0;
  let files = 0;
  for (const m of output.matchAll(/^\s*Tests\s+(\d+) passed/gm)) passed += Number(m[1]);
  for (const m of output.matchAll(/^\s*Test Files\s+(\d+) passed/gm)) files += Number(m[1]);
  return passed ? `${passed} tests in ${files} files passed` : "";
}
