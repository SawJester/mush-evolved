// The saved output of the last `npm run verify` and `npm run layout-check` in this
// checkout, in `.logs/` (gitignored), so output cut by a pipe can be read
// without running the check again.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export interface RunLog {
  /** Relative to the checkout. */
  path: string;
  /** Prints the text and saves it. */
  print(text: string): void;
  /** Saves the text without printing it. */
  save(text: string): void;
}

/** Starts an empty log. Call it once the run holds its lock, or it wipes the log of the run it waits for. */
export function startRunLog(name: "verify" | "layout-check", root: string): RunLog {
  const file = join(root, ".logs", `${name}.log`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "");
  const save = (text: string) => appendFileSync(file, `${text}\n`);
  return {
    path: relative(root, file),
    save,
    print(text) {
      console.log(text);
      save(text);
    },
  };
}

/** verify's last line: the whole result, for a reader who sees only the end of the output. */
export function verifyResult(steps: number, failed: readonly string[], logPath: string): string {
  const result = failed.length ? `FAILED ${failed.join(", ")} (exit 1)` : `ok, ${steps} steps (exit 0)`;
  return `verify: ${result}, full output: ${logPath}`;
}
