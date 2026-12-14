// `npm run test:seeds` (#408): runs the `shared` and `server` suites under a few seed salts and lists every test that
// fails under any of them. A salt mixes into every `createGame` seed (`setup.ts`), so a test that passes only because
// its hard-coded seed happens to give a lucky outcome fails under some salt. See "No lucky seeds" in
// docs/process/testing.md.
//
//   npm run test:seeds                  salts 1 to 4
//   npm run test:seeds -- --salts 7,8   these salts
//   npm run test:seeds -- -- tests/research.test.ts   only these test files (passed to every Vitest run)
//
// Runs one Vitest per workspace and salt, up to four at a time. Exits non-zero if any test outside EXPECTED fails.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import type { VitestReport } from "../slowTests.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const CONFIG = resolve(import.meta.dirname, "vitest.config.ts");
const WORKSPACES = ["shared", "server"] as const;
const PARALLEL = 4;

/**
 * Tests that fail under any salt by design: they check what `createGame` does with the exact seed it was given, which
 * the salt changes on purpose. Keyed by `<file> > <full name>`; listed apart in the report, never counted as failures.
 */
const EXPECTED: Record<string, string> = {
  "shared/tests/rng.test.ts > createGame's setup draws > leave the main stream as the role shuffle and the first rebel call leave it":
    "compares createGame's rng with shuffle(seats, seed) on the unsalted seed",
  "shared/tests/lostAnalysis.test.ts > Finola's lost analysis (#394) is the same for a seed, and comes from its own stream":
    "compares createGame's lostAnalysis with streamFor(seed, 'lost-analysis') on the unsalted seed",
};

const argv = process.argv.slice(2);
const dashDash = argv.indexOf("--");
const files = dashDash === -1 ? [] : argv.slice(dashDash + 1);
const own = dashDash === -1 ? argv : argv.slice(0, dashDash);
const saltsAt = own.indexOf("--salts");
const salts = saltsAt === -1 ? ["1", "2", "3", "4"] : (own[saltsAt + 1] ?? "").split(",").filter(Boolean);
if (salts.length === 0) throw new Error("--salts needs a comma-separated list");

interface Run {
  ws: (typeof WORKSPACES)[number];
  salt: string;
}

const dir = mkdtempSync(join(tmpdir(), "mush2-seeds-"));
/** `<file> > <full name>` → the salts it failed under. */
const failed = new Map<string, Set<string>>();
/** `<file> > <full name>` → the first line of its first failure. */
const firstError = new Map<string, string>();
const broken: string[] = [];

function runOne({ ws, salt }: Run): Promise<void> {
  const report = join(dir, `${ws}-${salt}.json`);
  const args = ["vitest", "run", "--root", ".", "--config", CONFIG, "--testTimeout=60000", "--hookTimeout=120000", "--reporter=json", `--outputFile=${report}`, ...files];
  return new Promise((done) => {
    const child = spawn("npx", args, { cwd: join(ROOT, ws), env: { ...process.env, TEST_SEED_SALT: salt }, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("close", (code) => {
      let parsed: VitestReport | undefined;
      try {
        parsed = JSON.parse(readFileSync(report, "utf8")) as VitestReport;
      } catch {
        broken.push(`[${ws}, salt ${salt}] no report (exit ${code}):\n${stderr.trimEnd()}`);
      }
      for (const file of parsed?.testResults ?? []) {
        const path = relative(ROOT, file.name);
        const failedTests = file.assertionResults.filter((t) => t.status === "failed");
        // A file that fails to load (a throw at import) has no test results of its own.
        if (file.status === "failed" && failedTests.length === 0) note(`${path} (file failed: ${(file.message ?? "").split("\n")[0]})`, salt);
        for (const t of failedTests) note(`${path} > ${t.fullName}`, salt, t.failureMessages?.[0]);
      }
      console.log(`done  ${ws} salt ${salt}`);
      done();
    });
  });
}

function note(key: string, salt: string, message?: string) {
  if (message && !firstError.has(key)) firstError.set(key, message.split("\n")[0]!.slice(0, 200));
  const set = failed.get(key) ?? new Set<string>();
  set.add(salt);
  failed.set(key, set);
}

const queue: Run[] = salts.flatMap((salt) => WORKSPACES.map((ws) => ({ ws, salt })));
await Promise.all(
  Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    for (let run = queue.shift(); run; run = queue.shift()) await runOne(run);
  }),
);
rmSync(dir, { recursive: true, force: true });

const unexpected = [...failed].filter(([key]) => !(key in EXPECTED)).sort(([a], [b]) => a.localeCompare(b));
const expected = [...failed].filter(([key]) => key in EXPECTED);
console.log(`\nSalts: ${salts.join(", ")}`);
for (const b of broken) console.log(`\nBROKEN  ${b}`);
for (const [key, s] of expected) console.log(`expected  ${key} (salts ${[...s].join(", ")}): ${EXPECTED[key]}`);
if (unexpected.length === 0) console.log("No test failed under a salt.");
else {
  console.log(`\n${unexpected.length} test(s) failed under a salt:`);
  for (const [key, s] of unexpected) {
    console.log(`FAIL  ${key} (salts ${[...s].sort().join(", ")})`);
    if (firstError.has(key)) console.log(`      ${firstError.get(key)}`);
  }
}
process.exitCode = unexpected.length > 0 || broken.length > 0 ? 1 : 0;
