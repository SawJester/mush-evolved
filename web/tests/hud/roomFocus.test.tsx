// @vitest-environment jsdom
//
// The room view's focus (#582): one overlay open at a time, and Escape backs out one layer at a time (the overlay,
// then the selection, then nothing).

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type RoomFocusState, useRoomFocus } from "../../src/hud/useRoomFocus.ts";

afterEach(cleanup);

function setup(selected: { current: boolean }) {
  const deselect = vi.fn(() => {
    selected.current = false;
  });
  const state: { current?: RoomFocusState } = {};
  function Harness() {
    state.current = useRoomFocus({ active: selected.current, back: deselect });
    return <div className="room-view" />;
  }
  const { rerender } = render(<Harness />);
  const escape = () => {
    act(() => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });
    rerender(<Harness />);
  };
  return { state: state as { current: RoomFocusState }, deselect, escape };
}

describe("useRoomFocus", () => {
  it("keeps at most one overlay open", () => {
    const { state } = setup({ current: false });
    act(() => state.current.openChange.map(true));
    act(() => state.current.openChange.inventory(true));
    expect(state.current.focus).toBe("inventory");
    // Closing one that isn't open leaves the open one alone.
    act(() => state.current.openChange.map(false));
    expect(state.current.focus).toBe("inventory");
    act(() => state.current.openChange.inventory(false));
    expect(state.current.focus).toBe("none");
  });

  it("backs out on Escape: the overlay, then the selection, then nothing", () => {
    const { state, deselect, escape } = setup({ current: true });
    act(() => state.current.openChange.notes(true));
    escape();
    expect(state.current.focus).toBe("none");
    expect(deselect).not.toHaveBeenCalled();
    escape();
    expect(deselect).toHaveBeenCalledOnce();
    escape();
    expect(deselect).toHaveBeenCalledOnce();
  });

  it("leaves Escape alone while something inside an overlay holds it, or once another handler took it", () => {
    const { state, escape } = setup({ current: false });
    act(() => state.current.openChange.notes(true));
    state.current.holdEscape.current = true;
    escape();
    expect(state.current.focus).toBe("notes");
    state.current.holdEscape.current = false;
    const taken = (e: KeyboardEvent) => e.preventDefault();
    document.addEventListener("keydown", taken);
    escape();
    document.removeEventListener("keydown", taken);
    expect(state.current.focus).toBe("notes");
    escape();
    expect(state.current.focus).toBe("none");
  });
});
