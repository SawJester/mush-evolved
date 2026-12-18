// @vitest-environment jsdom
//
// Drag to reorder a row of tabs (#723, web/src/hud/useTabReorder.ts): a mouse drags past a few px, a finger only after
// holding still, the release's click is swallowed, and Escape cancels.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dropIndex, LONG_PRESS_MS, movedIndex, useTabReorder } from "../../src/hud/useTabReorder.ts";

describe("movedIndex and dropIndex", () => {
  it("follows a tab through a move", () => {
    // [a b c d], b (1) to 3: [a c d b]
    expect([0, 1, 2, 3].map((i) => movedIndex(i, 1, 3))).toEqual([0, 3, 1, 2]);
    // d (3) to 0: [d a b c]
    expect([0, 1, 2, 3].map((i) => movedIndex(i, 3, 0))).toEqual([1, 2, 3, 0]);
  });

  it("counts the other tabs left of the pointer", () => {
    const centres = [10, 30, 50, 70];
    expect(dropIndex(centres, 0, 5)).toBe(0);
    expect(dropIndex(centres, 0, 55)).toBe(2);
    expect(dropIndex(centres, 0, 99)).toBe(3);
    expect(dropIndex(centres, 3, 35)).toBe(2);
    expect(dropIndex(centres, 3, 0)).toBe(0);
  });
});

/** A pointer event on the window; jsdom has no PointerEvent, so a MouseEvent carrying the fields the hook reads. */
const windowPointer = (type: string, x: number, pointerId = 1) => {
  const ev = new MouseEvent(type, { clientX: x, bubbles: true });
  Object.defineProperty(ev, "pointerId", { value: pointerId });
  act(() => {
    window.dispatchEvent(ev);
  });
};

/** A one-finger touch event on the window; jsdom has no Touch, so plain objects with the fields the hook reads. */
const windowTouch = (type: "touchmove" | "touchend", x: number) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  const at = [{ clientX: x, clientY: 0 }];
  Object.defineProperty(ev, "touches", { value: type === "touchend" ? [] : at });
  Object.defineProperty(ev, "changedTouches", { value: at });
  act(() => {
    window.dispatchEvent(ev);
  });
  return ev;
};

function Row({ onMove, onClick }: { onMove: (from: number, to: number) => void; onClick: (i: number) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const { tabProps } = useTabReorder(row, onMove);
  return (
    <div ref={row}>
      {[0, 1, 2, 3].map((i) => (
        <button key={i} type="button" {...tabProps(i)} onClick={() => onClick(i)}>
          {i}
        </button>
      ))}
    </div>
  );
}

describe("useTabReorder", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Tabs 20px wide from x = 0: centres at 10, 30, 50, 70.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const i = Number(this.dataset.reorderIndex ?? -1);
      const left = i < 0 ? 0 : i * 20;
      const width = i < 0 ? 400 : 20;
      return { left, right: left + width, width, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const setup = () => {
    const onMove = vi.fn();
    const onClick = vi.fn();
    const { getAllByRole } = render(<Row onMove={onMove} onClick={onClick} />);
    return { onMove, onClick, tabs: getAllByRole("button") };
  };

  it("drags with a mouse past the slop, marks the landing spot, and swallows the release's click", () => {
    const { onMove, onClick, tabs } = setup();
    fireEvent.pointerDown(tabs[0]!, { pointerId: 1, pointerType: "mouse", button: 0, clientX: 10 });
    windowPointer("pointermove", 55);
    expect(tabs[0]!.dataset.dragging).toBe("true");
    expect(tabs[2]!.dataset.drop).toBe("after");
    windowPointer("pointerup", 55);
    expect(onMove).toHaveBeenCalledWith(0, 2);
    fireEvent.click(tabs[0]!);
    expect(onClick).not.toHaveBeenCalled();
    expect(tabs[0]!.dataset.dragging).toBeUndefined();
  });

  it("leaves a mouse press that doesn't move as a click", () => {
    const { onMove, onClick, tabs } = setup();
    fireEvent.pointerDown(tabs[1]!, { pointerId: 1, pointerType: "mouse", button: 0, clientX: 30 });
    windowPointer("pointermove", 33);
    windowPointer("pointerup", 33);
    fireEvent.click(tabs[1]!);
    expect(onMove).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledWith(1);
  });

  it("drags with a finger only after it holds still, by touch events, and blocks the row's scroll", () => {
    const { onMove, tabs } = setup();
    // Moving at once is a scroll: not blocked, and no drag.
    fireEvent.pointerDown(tabs[3]!, { pointerId: 2, pointerType: "touch", clientX: 70 });
    expect(windowTouch("touchmove", 40).defaultPrevented).toBe(false);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(tabs[3]!.dataset.dragging).toBeUndefined();
    windowTouch("touchend", 5);
    expect(onMove).not.toHaveBeenCalled();
    // Held, it drags, even after the browser cancels the pointer (the row could pan).
    fireEvent.pointerDown(tabs[3]!, { pointerId: 3, pointerType: "touch", clientX: 70 });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(tabs[3]!.dataset.dragging).toBe("true");
    windowPointer("pointercancel", 70, 3);
    expect(windowTouch("touchmove", 5).defaultPrevented).toBe(true);
    expect(tabs[0]!.dataset.drop).toBe("before");
    windowTouch("touchend", 5);
    expect(onMove).toHaveBeenCalledWith(3, 0);
  });

  it("cancels on Escape", () => {
    const { onMove, tabs } = setup();
    fireEvent.pointerDown(tabs[0]!, { pointerId: 1, pointerType: "mouse", button: 0, clientX: 10 });
    windowPointer("pointermove", 55);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(tabs[0]!.dataset.dragging).toBeUndefined();
    windowPointer("pointerup", 55);
    expect(onMove).not.toHaveBeenCalled();
  });
});
