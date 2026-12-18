import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { releaseLock, STALE_MS, tryLock } from "../../src/dev/verifyLock.ts";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "verify-lock-test-"));
  path = join(dir, "lock");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const me = (started = Date.now()) => ({ pid: process.pid, root: "/here", started });
/** A pid no process has (Linux pids stay under 2^22). */
const DEAD_PID = 2 ** 22 + 1;

describe("verify lock", () => {
  it("is taken when free, and a second taker is told who holds it", () => {
    expect(tryLock(path, me())).toEqual({ ok: true });
    const second = tryLock(path, { ...me(), root: "/there" });
    expect(second).toMatchObject({ ok: false, holder: { pid: process.pid, root: "/here" } });
  });

  it("takes over a lock whose process is gone, or that is older than STALE_MS", () => {
    writeFileSync(path, JSON.stringify({ pid: DEAD_PID, root: "/old", started: Date.now() }));
    expect(tryLock(path, me())).toEqual({ ok: true });
    expect(JSON.parse(readFileSync(path, "utf8")).root).toBe("/here");

    const now = Date.now();
    writeFileSync(path, JSON.stringify({ pid: process.pid, root: "/old", started: now - STALE_MS - 1 }));
    expect(tryLock(path, me(now), now)).toEqual({ ok: true });
  });

  it("takes over an unreadable lock file", () => {
    writeFileSync(path, "not json");
    expect(tryLock(path, me())).toEqual({ ok: true });
  });

  it("is released only by its holder", () => {
    tryLock(path, me());
    releaseLock(path, DEAD_PID);
    expect(existsSync(path)).toBe(true);
    releaseLock(path, process.pid);
    expect(existsSync(path)).toBe(false);
  });
});
