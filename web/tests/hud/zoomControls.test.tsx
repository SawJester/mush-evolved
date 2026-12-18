// @vitest-environment jsdom
//
// #727: the zoom and recenter buttons are their own component, usable without the inventory overlay (a replay's room
// camera, #652).

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ZoomControls } from "../../src/hud/ZoomControls.tsx";

afterEach(cleanup);

// The zoom buttons are aria-hidden (the + and - keys do the same), so they are found by their label attribute.
const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;

describe("ZoomControls without InventoryOverlay", () => {
  it("steps the zoom in and out and stops at the ends", () => {
    const onZoom = vi.fn();
    const { rerender } = render(<ZoomControls zoom={1} onZoom={onZoom} />);
    fireEvent.click(button("Zoom in"));
    fireEvent.click(button("Zoom out"));
    expect(onZoom.mock.calls).toEqual([[2], [0.5]]);
    rerender(<ZoomControls zoom={2} onZoom={onZoom} />);
    expect(button("Zoom in").disabled).toBe(true);
    rerender(<ZoomControls zoom={0.5} onZoom={onZoom} />);
    expect(button("Zoom out").disabled).toBe(true);
  });

  it("shows recenter only while the camera is pinned", () => {
    const onRecenter = vi.fn();
    const { rerender } = render(<ZoomControls zoom={1} onZoom={() => {}} />);
    expect(document.querySelector('button[aria-label="Recenter on you"]')).toBeNull();
    rerender(<ZoomControls zoom={1} onZoom={() => {}} onRecenter={onRecenter} />);
    fireEvent.click(button("Recenter on you"));
    expect(onRecenter).toHaveBeenCalledTimes(1);
  });
});
