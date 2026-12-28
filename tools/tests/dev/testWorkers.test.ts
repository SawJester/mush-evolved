import { describe, expect, it } from "vitest";
import { SHARED_MODULES_WORKER_BYTES, testWorkers, WEB_SHARED_MODULES_WORKER_BYTES } from "../../src/dev/testWorkers.ts";

const GB = 1024 ** 3;

describe("testWorkers", () => {
  it("keeps Vitest's default when there is memory for it", () => {
    expect(testWorkers(4, 14 * GB)).toBe(3);
    expect(testWorkers(32, 60 * GB)).toBe(31);
  });

  it("is limited by memory on a machine with many threads and little RAM", () => {
    expect(testWorkers(32, 4.6 * GB)).toBe(7);
  });

  it("never goes below one worker", () => {
    expect(testWorkers(32, 0.5 * GB)).toBe(1);
    expect(testWorkers(1, 16 * GB)).toBe(1);
  });

  it("allows fewer workers when each needs more memory", () => {
    const available = 4 * 1024 ** 3;
    expect(testWorkers(32, available)).toBe(6);
    expect(testWorkers(32, available, SHARED_MODULES_WORKER_BYTES)).toBe(3);
    expect(testWorkers(32, available, WEB_SHARED_MODULES_WORKER_BYTES)).toBe(4);
  });
});
