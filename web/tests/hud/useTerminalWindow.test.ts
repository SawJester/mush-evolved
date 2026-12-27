// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useTerminalWindow } from "../../src/hud/useTerminalWindow.ts";

/** The hook, told where the server has you by `seat`; `open` returns what answers it. */
function tab(seated: string | null = null, follow = true) {
  const onEnded = vi.fn();
  const { result, rerender } = renderHook(({ at }: { at: string | null }) => useTerminalWindow(at, follow, onEnded), { initialProps: { at: seated } });
  return {
    onEnded,
    shown: () => result.current.terminalId,
    seat: (at: string | null) => rerender({ at }),
    close: () => act(() => result.current.close()),
    open: (id: string) => {
      let answer = (_: { ok: boolean }) => {};
      act(() => result.current.open(id, new Promise<{ ok: boolean }>((r) => (answer = r))));
      return (ok = true) => act(async () => answer({ ok }));
    },
  };
}

describe("useTerminalWindow", () => {
  it("stays open until the server answers, and closes once it takes you away", async () => {
    const t = tab();
    const answer = t.open("A");
    t.seat(null);
    expect(t.shown()).toBe("A");
    await answer();
    expect(t.shown()).toBe("A");
    t.seat("A");
    expect(t.shown()).toBe("A");
    expect(t.onEnded).not.toHaveBeenCalled();
    t.seat(null);
    expect(t.shown()).toBeNull();
    expect(t.onEnded).toHaveBeenCalledTimes(1);
  });

  it("stays open going straight from one terminal to another and back", async () => {
    const t = tab();
    await t.open("A")();
    t.seat("A");
    const b = t.open("B");
    const a = t.open("A");
    await b();
    t.seat("B");
    expect(t.shown()).toBe("A");
    await a();
    t.seat("A");
    expect(t.shown()).toBe("A");
    expect(t.onEnded).not.toHaveBeenCalled();
  });

  it("isn't closed by the end of the last use when it was closed and opened again at once", async () => {
    const t = tab();
    await t.open("A")();
    t.seat("A");
    t.close();
    const answer = t.open("A");
    t.seat(null); // the walk that closing sent
    expect(t.shown()).toBe("A");
    await answer();
    t.seat("A");
    expect(t.shown()).toBe("A");
    t.seat(null);
    expect(t.shown()).toBeNull();
  });

  it("follows another tab: opens, changes and closes with it", () => {
    const t = tab();
    for (const at of ["A", "B", null]) {
      t.seat(at);
      expect(t.shown()).toBe(at);
    }
  });

  it("changes from the terminal it opened to the one another tab opened", async () => {
    const t = tab();
    await t.open("A")();
    t.seat("A");
    t.seat("B");
    expect(t.shown()).toBe("B");
  });

  it("ends at its own terminal when another tab's opening came first", async () => {
    const t = tab();
    await t.open("A")();
    t.seat("B");
    expect(t.shown()).toBe("A");
    t.seat("A");
    expect(t.shown()).toBe("A");
  });

  it("stays closed when closed before the server seated you, and follows another tab after", async () => {
    const t = tab();
    await t.open("A")();
    t.close();
    t.seat("A");
    expect(t.shown()).toBeNull();
    t.seat(null);
    t.seat("A");
    expect(t.shown()).toBe("A");
  });

  it("follows another tab to a terminal it was refused", async () => {
    const t = tab();
    await t.open("A")(false);
    t.close();
    t.seat("A");
    expect(t.shown()).toBe("A");
  });

  it("still follows another tab after opening again a terminal the server never took you from", async () => {
    const t = tab();
    await t.open("A")();
    t.seat("A");
    t.close(); // its walk is refused, so the seat stays
    await t.open("A")();
    expect(t.shown()).toBe("A");
    t.seat(null);
    expect(t.shown()).toBeNull();
    t.seat("B");
    expect(t.shown()).toBe("B");
  });

  it("opens nothing on loading seated, nor for a seat that isn't yours to use", () => {
    const loaded = tab("A");
    expect(loaded.shown()).toBeNull();
    loaded.seat(null);
    expect(loaded.onEnded).not.toHaveBeenCalled();
    const replay = tab(null, false);
    replay.seat("A");
    expect(replay.shown()).toBeNull();
  });
});
