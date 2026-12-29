// @vitest-environment jsdom
import type { LogLine, PlayerView } from "@mush2/shared";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOG_POPUP_SETTINGS, parseLogPopups, popsUp } from "../../src/logPopups.ts";
import { POP_MS, useLogPops } from "../../src/scene/useLogPops.ts";

const view = (...seqs: number[]) =>
  ({
    you: { id: "me", character: "chun", room: "LABORATORY" }, players: [], hostiles: [], roomItems: [], roomEquipment: [], cycle: 1,
    log: seqs.map((seq) => ({ seq, cycle: 1, key: "cooked", params: { name: "chun" }, room: "LABORATORY", visibleTo: "all" }) as LogLine),
  }) as unknown as PlayerView;
const hook = (on = true) => renderHook((p) => useLogPops(p.view, p.on, p.snap, false), { initialProps: { view: view(0), on, snap: false } });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("keeps each line up for its own five seconds", () => {
  const { result, rerender } = hook();
  expect(result.current).toEqual([]);
  rerender({ view: view(0, 1), on: true, snap: false });
  act(() => void vi.advanceTimersByTime(3000));
  rerender({ view: view(0, 1, 2), on: true, snap: false });
  expect(result.current).toHaveLength(2);
  act(() => void vi.advanceTimersByTime(POP_MS - 3000));
  expect(result.current).toHaveLength(1);
  act(() => void vi.advanceTimersByTime(3000));
  expect(result.current).toEqual([]);
});

it("switches off at once, and switching on brings back nothing missed", () => {
  const { result, rerender } = hook();
  rerender({ view: view(0, 1), on: true, snap: false });
  rerender({ view: view(0, 1), on: false, snap: false });
  expect(result.current).toEqual([]);
  rerender({ view: view(0, 1, 2), on: false, snap: false });
  rerender({ view: view(0, 1, 2), on: true, snap: false });
  expect(result.current).toEqual([]);
  rerender({ view: view(0, 1, 2, 3), on: true, snap: false });
  expect(result.current).toHaveLength(1);
});

it("clears on a jump and pops the same stretch up again when it is played again", () => {
  const { result, rerender } = hook();
  rerender({ view: view(0, 1), on: true, snap: false });
  const first = result.current[0]!.id;
  rerender({ view: view(0), on: true, snap: true });
  expect(result.current).toEqual([]);
  rerender({ view: view(0, 1), on: true, snap: false });
  expect(result.current).toHaveLength(1);
  expect(result.current[0]!.id).not.toBe(first);
});

it("has three settings, watched games only by default", () => {
  expect(LOG_POPUP_SETTINGS.map((s) => [popsUp(s, false), popsUp(s, true)])).toEqual([[false, false], [false, true], [true, true]]);
  expect(parseLogPopups(null)).toBe("watched");
  expect(parseLogPopups("nonsense")).toBe("watched");
  expect(parseLogPopups("always")).toBe("always");
});
