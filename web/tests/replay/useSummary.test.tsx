// @vitest-environment jsdom
// The summary is the replay's only source of player names (#968), so a failed request is tried again.

import { cleanup, render, renderHook } from "@testing-library/react";
import type { SeatReveal } from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RevealedStats } from "../../src/hud/RevealedStats.tsx";
import { loadGameLocale } from "../../src/i18n/index.ts";
import { useSummary } from "../../src/replay/useReplay.ts";

await loadGameLocale();
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

function load(...answers: (() => Promise<Response>)[]) {
  const fetch = vi.fn(() => (answers.length > 1 ? answers.shift()! : answers[0]!)());
  vi.stubGlobal("fetch", fetch);
  const onSummary = vi.fn();
  const hook = renderHook(() => useSummary("g1", onSummary));
  return { fetch, onSummary, ...hook };
}

describe("useSummary", () => {
  it("tries again after no answer and after a server error, until the summary arrives", async () => {
    const { fetch, onSummary } = load(
      () => Promise.reject(new TypeError("offline")),
      async () => answer(500),
      async () => answer(200, { id: "g1" }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onSummary).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(onSummary).toHaveBeenCalledWith({ id: "g1" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives up after the backoff, and at once for a game that isn't there or a page that has closed", async () => {
    const broken = load(async () => answer(500));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(broken.fetch).toHaveBeenCalledTimes(6);
    const missing = load(async () => answer(404));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(missing.fetch).toHaveBeenCalledTimes(1);
    const closed = load(async () => answer(500));
    await vi.advanceTimersByTimeAsync(0);
    closed.unmount();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(closed.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("RevealedStats' name", () => {
  const seat = { you: { role: "human", hp: 1, morale: 1, ap: 1, mp: 1 }, max: { hp: 1, morale: 1, ap: 1, mp: 1 }, contamination: 0, isBot: false } as SeatReveal;
  const nameOf = (names: Partial<SeatReveal>) => render(<RevealedStats seat={{ ...seat, ...names }} />).container.querySelector(".replay-account")?.textContent;

  it("shows nothing until names are known, and only then a hidden or deleted one", () => {
    expect(nameOf({})).toBeUndefined();
    expect(nameOf({ name: "Ann" })).toBe("Ann");
    expect(nameOf({ name: null })).toBe("Name hidden");
    expect(nameOf({ name: null, deleted: true })).toBe("[deleted]");
  });
});
