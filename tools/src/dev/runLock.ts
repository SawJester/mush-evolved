// One `npm run verify` or `npm run layout-check`, and one `npm run perf`, at a time across every session
// and worktree on this machine. Two or three verifies at once each took about
// 2.5x as long (Vitest uses a worker per core); two perf runs skew each other's
// timings and race to fill the same dev ship. So a run waits for the one
// already going. layout-check takes verify's lock: beside a verify its pages
// load too slowly and time out. perf's lock is separate: a verify doesn't hold
// up a perf.
//
// A lock is a file in the OS temp folder, created atomically ("wx"), holding
// the holder's pid, checkout and start time. A lock whose pid is gone, or that
// is older than its limit (covers a reused pid), is taken over.

import { openSync, readFileSync, rmSync, writeSync, closeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const lockPath = (name: string) => join(tmpdir(), `mush2-${name}.lock`);
/** Longer than any usual run; a lock this old is treated as abandoned, unless its holder set its own limit. */
export const STALE_MS = 20 * 60_000;

export interface LockHolder {
  pid: number;
  root: string;
  started: number;
  /** How old this lock may get before it counts as abandoned, if not STALE_MS. */
  staleMs?: number;
}

/** Takes the lock if it is free or stale, else returns who holds it. */
export function tryLock(path: string, me: LockHolder, now = Date.now()): { ok: true } | { ok: false; holder: LockHolder } {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, JSON.stringify(me));
      closeSync(fd);
      return { ok: true };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    const raw = readRaw(path);
    if (raw === null) continue; // released between our create and read
    const holder = parse(raw);
    if (holder && alive(holder.pid) && now - holder.started < (holder.staleMs ?? STALE_MS)) return { ok: false, holder };
    // Stale or unreadable: remove it, unless someone replaced it meanwhile.
    if (readRaw(path) === raw) rmSync(path, { force: true });
  }
  const holder = parse(readRaw(path) ?? "");
  return holder ? { ok: false, holder } : { ok: false, holder: { pid: 0, root: "?", started: now } };
}

/** Removes the lock only if it is still ours. */
export function releaseLock(path: string, pid: number): void {
  const holder = parse(readRaw(path) ?? "");
  if (holder?.pid === pid) rmSync(path, { force: true });
}

/**
 * Blocks until this process holds the `name` lock, saying who has it if it has
 * to wait, and releases it when the process exits. A run that may outlast
 * STALE_MS passes a longer `staleMs`.
 */
export function acquireLock(name: "verify" | "perf", root: string, { path = lockPath(name), staleMs = STALE_MS } = {}): void {
  const waitStarted = Date.now();
  let waited = false;
  for (;;) {
    const result = tryLock(path, { pid: process.pid, root, started: Date.now(), staleMs });
    if (result.ok) break;
    if (!waited) {
      const { holder } = result;
      const where = holder.root === root ? "this checkout" : holder.root;
      console.log(`wait  another ${name === "verify" ? "verify or layout-check" : name} is running in ${where} (pid ${holder.pid}, for ${Math.round((Date.now() - holder.started) / 1000)}s)`);
    }
    waited = true;
    sleepSync(1000);
  }
  process.on("exit", () => releaseLock(path, process.pid));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));
  if (waited) console.log(`go    after waiting ${Math.round((Date.now() - waitStarted) / 1000)}s`);
}

function readRaw(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function parse(raw: string): LockHolder | null {
  try {
    const v = JSON.parse(raw) as Partial<LockHolder>;
    if (typeof v.pid !== "number" || typeof v.started !== "number") return null;
    return { pid: v.pid, root: String(v.root ?? "?"), started: v.started, ...(typeof v.staleMs === "number" && { staleMs: v.staleMs }) };
  } catch {
    return null;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
