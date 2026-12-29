// The slow-test report `npm run verify` prints after a passing test step
// (#383). Pure: it reads Vitest's JSON reports (already parsed) and returns
// the lines to print. Budgets are in docs/process/testing.md, "Test cost".

/** A single test over this is slow. */
export const TEST_BUDGET_MS = 1000;
/** A file whose tests add up to more than this is slow. */
export const FILE_BUDGET_MS = 3000;

/**
 * Files already over budget when the check landed, each with its own
 * ceiling (about 1.5x its time on 2026-11-07; the 2026-12-17 file splits about 1.3x their time in a full workspace run), so the warning means "new or
 * slower". `file` caps the sum of the file's tests, `test` its slowest test;
 * a missing one means the normal budget. Shrink or drop an entry when a file
 * gets faster.
 */
export const SLOW_ALLOWED: Record<string, { file?: number; test?: number; why: string }> = {
  "shared/tests/replay.test.ts": { file: 6_500, test: 4_000, why: "replays whole random games step by step, on one seed (the perspective check only in npm run test:slow, #382)" },
  "shared/tests/replayHistory.test.ts": { file: 11_000, test: 11_000, why: "rebuilds the full view at every step of a random game, on one seed" },
  "shared/tests/replayChunks.test.ts": { file: 7_000, test: 7_000, why: "chunks a whole random game's history and rebuilds it" },
  "shared/tests/replayActivity.bigGame.test.ts": { file: 21_000, test: 21_000, why: "measures stepActivity over a seeded 16-seat game of 2,000 inputs" },
  "shared/tests/replayActivity.preselection.test.ts": { file: 7_500, test: 7_500, why: "measures stepActivity over a seeded pre-selection game of 1,500 inputs" },
  "server/tests/GameRoom.singlePlayer.test.ts": { file: 22_000, test: 11_000, why: "single player drives a real room with bots on fake timers" },
  "server/tests/GameRoom.chatHistory.test.ts": { file: 17_000, test: 3_500, why: "chat search and export fill real rooms with many sealed chat pages" },
  "server/tests/GameRoom.persistence.test.ts": { file: 11_000, test: 2_500, why: "restarts real rooms from storage, many times per test" },
  "server/tests/goals.test.ts": { file: 12_000, why: "many short seeded GoalBot runs" },
  "server/tests/goals.legality.test.ts": { file: 9_000, test: 9_000, why: "long seeded GoalBot runs for every character" },
  "shared/tests/invariants.test.ts": { test: 1_600, why: "each test is one random game long enough to cross a day, checked at every step (#112)" },
  "tools/tests/shipLayout/shipLayout.test.ts": { test: 1_600, why: "regenerates ship-art.json to check it is up to date" },
};

/**
 * Slow files `npm run verify` leaves out: long simulations and an end-to-end smoke test that ordinary changes rarely
 * break. CI's `npm test` runs them on every push, and `npm run verify -- --full` runs them here. Times are from
 * 2026-12-28. Don't add a file that checks hidden information or a rule nothing else in `verify` covers.
 */
export const DEFERRED_TO_CI: Record<string, string> = {
  "shared/tests/replayActivity.bigGame.test.ts": "12s: stepActivity over a 16-seat game of 2,000 inputs",
  "shared/tests/replayActivity.preselection.test.ts": "5s: stepActivity over a pre-selection game of 1,500 inputs",
  "shared/tests/replayHistory.test.ts": "6s: rebuilds the full view at every step of a random game",
  "shared/tests/replayChunks.test.ts": "4s: chunks and rebuilds a whole random game's history",
  "server/tests/accountStore.d1.test.ts": "15s: starts wrangler's local D1; accountStore.test.ts covers the behavior on node:sqlite",
  "server/tests/goals.legality.test.ts": "7s: long GoalBot runs; goals.test.ts covers the goals",
};

/** The parts of Vitest's JSON reporter output verify tools read. */
export interface VitestReport {
  testResults: {
    name: string;
    status?: string;
    message?: string;
    assertionResults: {
      fullName: string;
      status?: string;
      duration?: number | null;
      failureMessages?: string[];
    }[];
  }[];
}

/**
 * `slow` lines for tests and files over budget (or over their allowlist
 * entry), slowest first. File time is the sum of its tests' durations: it
 * leaves out import and transform time, which swings with the cache.
 */
export function slowLines(reports: VitestReport[], root: string): string[] {
  const found: { ms: number; text: string }[] = [];
  for (const report of reports) {
    for (const file of report.testResults) {
      const path = relative(file.name, root);
      const allowed = SLOW_ALLOWED[path];
      const fileLimit = allowed?.file ?? FILE_BUDGET_MS;
      const testLimit = allowed?.test ?? TEST_BUDGET_MS;
      let sum = 0;
      for (const test of file.assertionResults) {
        const ms = test.duration ?? 0;
        sum += ms;
        if (ms > testLimit) found.push({ ms, text: `${path} > ${test.fullName} ${seconds(ms)}${limitNote(allowed?.test)}` });
      }
      if (sum > fileLimit) found.push({ ms: sum, text: `${path} ${seconds(sum)}${limitNote(allowed?.file)}` });
    }
  }
  return found.sort((a, b) => b.ms - a.ms).map((f) => `slow  ${f.text}`);
}

function relative(name: string, root: string): string {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function limitNote(limit: number | undefined): string {
  return limit === undefined ? "" : ` (allowlisted up to ${seconds(limit)})`;
}
