import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseLock, STALE_MS, tryLock } from "../../src/dev/runLock.ts";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "run-lock-test-"));
  path = join(dir, "lock");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const me = (started = Date.now()) => ({ pid: process.pid, root: "/here", started });
/** A pid no process has (Linux pids stay under 2^22). */
const DEAD_PID = 2 ** 22 + 1;

describe("run lock", () => {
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

  it("keeps a lock older than STALE_MS when its holder set a longer limit", () => {
    const now = Date.now();
    const holder = { pid: process.pid, root: "/long", started: now - STALE_MS - 1, staleMs: STALE_MS * 2 };
    writeFileSync(path, JSON.stringify(holder));
    expect(tryLock(path, me(now), now)).toEqual({ ok: false, holder });
    expect(tryLock(path, me(now), now + STALE_MS)).toEqual({ ok: true });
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

describe("acquireLock", () => {
  const LOCK_MODULE = new URL("../../src/dev/runLock.ts", import.meta.url).href;
  /** A process that takes the lock, prints "held", then runs `then`. */
  function run(root: string, then: string) {
    const code = `import { acquireLock } from ${JSON.stringify(LOCK_MODULE)}; acquireLock("perf", ${JSON.stringify(root)}, { path: ${JSON.stringify(path)} }); console.log("held"); ${then}`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    const says = (text: string) => vi.waitFor(() => expect(output).toContain(text), { timeout: 10_000, interval: 20 });
    return { child, says, output: () => output, exit: once(child, "exit") };
  }
  const STAY = "setInterval(() => {}, 1000);";

  it.each([0, 1, 2])("is released when its holder exits with %i", async (code) => {
    const [status] = await run("/a", `process.exit(${code});`).exit;
    expect(status).toBe(code);
    expect(existsSync(path)).toBe(false);
  });

  it("makes a second run wait, naming the holder, until Ctrl-C ends the first", async () => {
    const first = run("/a", STAY);
    await first.says("held");
    const second = run("/b", "process.exit(0);");
    await second.says(`wait  another perf is running in /a (pid ${first.child.pid}, for `);
    expect(second.output()).not.toContain("held");
    first.child.kill("SIGINT");
    expect((await first.exit)[0]).toBe(130);
    await second.exit;
    expect(second.output()).toMatch(/go {4}after waiting \d+s\nheld/);
    expect(existsSync(path)).toBe(false);
  }, 20_000);

  it("takes over at once from a run that was killed", async () => {
    const first = run("/a", STAY);
    await first.says("held");
    first.child.kill("SIGKILL");
    await first.exit;
    expect(existsSync(path)).toBe(true);
    const second = run("/b", "process.exit(0);");
    await second.exit;
    expect(second.output()).toBe("held\n");
  }, 20_000);
});
