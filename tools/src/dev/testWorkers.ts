// How many Vitest workers `npm run verify` allows. Vitest itself starts one per CPU thread minus one and never looks
// at memory, so a machine with many threads and little RAM (a laptop's WSL: 32 threads, 7 GB) runs out and dies.

const GB = 1024 ** 3;
/** Room allowed per worker. An estimate on the high side, not a measurement: jsdom and React make `web`'s the largest. */
export const WORKER_BYTES = 0.5 * GB;
/** Room per worker without isolation: it keeps every module it loads, and `shared`'s reached 0.73 GB (2026-12-23). */
export const SHARED_MODULES_WORKER_BYTES = 1 * GB;
/** The same for `web`, whose largest worker reached 0.69 GB (2026-12-28). */
export const WEB_SHARED_MODULES_WORKER_BYTES = 0.75 * GB;
/** Left free for Vitest's main thread, the editor and the rest of the machine. */
export const RESERVED_BYTES = 1 * GB;

/** Vitest's own default (threads minus one), lowered to what the available memory has room for; at least 1. */
export function testWorkers(cpuThreads: number, availableBytes: number, workerBytes = WORKER_BYTES): number {
  const byMemory = Math.floor((availableBytes - RESERVED_BYTES) / workerBytes);
  return Math.max(1, Math.min(cpuThreads - 1, byMemory));
}
