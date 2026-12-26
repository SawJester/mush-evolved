// @vitest-environment jsdom
import type { LogLine } from "@mush2/shared";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGas } from "../../src/fx/useGas.ts";
import { GAS_MS } from "../../src/iso/gas.ts";

const CLOCK = { offset: 0 };
const soiled = (at: number) => [{ key: "soiledByMassMouldering", at }] as LogLine[];
const EMPTY: LogLine[] = [];
const hook = (log: LogLine[], snap = false) => renderHook((p) => useGas(p.log, CLOCK, p.snap), { initialProps: { log, snap } });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("starts with the line, keeps its start as views come in or the line leaves the log, and ends", () => {
  const { result, rerender } = hook(EMPTY);
  expect(result.current).toBeNull();
  const log = soiled(Date.now());
  rerender({ log, snap: false });
  const start = result.current;
  expect(start).toBe(performance.now());
  act(() => void vi.advanceTimersByTime(3000));
  rerender({ log: [...log], snap: false });
  expect(result.current).toBe(start);
  rerender({ log: EMPTY, snap: false });
  expect(result.current).toBe(start);
  act(() => void vi.advanceTimersByTime(GAS_MS));
  expect(result.current).toBeNull();
});

it("picks the gas up where it was after a reload", () => {
  expect(hook(soiled(Date.now() - 4000)).result.current).toBe(performance.now() - 4000);
});

it("shows none on a replay's jump", () => {
  expect(hook(soiled(Date.now()), true).result.current).toBeNull();
});
