import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startRunLog, verifyResult } from "../../src/dev/runLog.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "run-log-test-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it("saves printed and unprinted text, and starts empty on the next run", () => {
  const printed = vi.spyOn(console, "log").mockImplementation(() => {});
  const log = startRunLog("verify", root);
  log.print("shown");
  log.save("hidden");
  expect(printed.mock.calls).toEqual([["shown"]]);
  expect(readFileSync(join(root, log.path), "utf8")).toBe("shown\nhidden\n");
  startRunLog("verify", root);
  expect(readFileSync(join(root, log.path), "utf8")).toBe("");
});

it("names every failed step in verify's last line", () => {
  expect(verifyResult(4, ["typecheck", "test"], "x.log")).toBe("verify: FAILED typecheck, test (exit 1), full output: x.log");
  expect(verifyResult(4, [], "x.log")).toBe("verify: ok, 4 steps (exit 0), full output: x.log");
});
