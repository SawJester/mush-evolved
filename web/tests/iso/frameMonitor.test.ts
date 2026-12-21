import { describe, expect, it } from "vitest";
import { FrameDropMonitor } from "../../src/iso/frameMonitor.ts";

/** Feeds `count` rAF timestamps spaced by `stepMs` starting after `start`. */
function feedRaf(mon: FrameDropMonitor, start: number, count: number, stepMs: number): { now: number; triggered: boolean } {
  let now = start;
  let triggered = false;
  for (let i = 0; i < count; i++) {
    now += stepMs;
    if (mon.recordRaf(now)) triggered = true;
  }
  return { now, triggered };
}

describe("FrameDropMonitor (#791)", () => {
  it("measures refresh rate from rAF intervals and does not trigger on steady 60, 120, or 144 Hz", () => {
    for (const hz of [60, 120, 144]) {
      const frameMs = 1000 / hz;
      const mon = new FrameDropMonitor();
      const { triggered } = feedRaf(mon, 1000, hz * 15, frameMs);
      expect(triggered).toBe(false);
      expect(mon.estimatedFrameMs).toBeCloseTo(frameMs, 0);
    }
  });

  it("triggers a step-down when >= 25% of frames are dropped persistently over a 10 s window", () => {
    const mon = new FrameDropMonitor();
    // Warm up refresh rate at 60 Hz (16.67 ms).
    let { now, triggered } = feedRaf(mon, 1000, 30, 16.67);
    expect(triggered).toBe(false);

    // Alternate: 2 good frames (16.67 ms), 1 dropped frame (34 ms) => 33% dropped over >10 s.
    let stepped = false;
    for (let i = 0; i < 600 && !stepped; i++) {
      now += i % 3 === 2 ? 34 : 16.67;
      if (mon.recordRaf(now)) stepped = true;
    }
    expect(stepped).toBe(true);
  });

  it("detects drops on a 120 Hz display when frames drop to 60 Hz", () => {
    const mon = new FrameDropMonitor();
    let { now } = feedRaf(mon, 1000, 30, 1000 / 120);
    expect(mon.estimatedFrameMs).toBeCloseTo(1000 / 120, 0);

    let stepped = false;
    for (let i = 0; i < 1200 && !stepped; i++) {
      now += i % 2 === 0 ? 1000 / 120 : 1000 / 60;
      if (mon.recordRaf(now)) stepped = true;
    }
    expect(stepped).toBe(true);
  });

  it("detects drops even if a 60 Hz device is permanently stuck at 30 fps", () => {
    const mon = new FrameDropMonitor();
    const { triggered } = feedRaf(mon, 1000, 400, 33.33);
    expect(triggered).toBe(true);
  });

  it("ignores stalls during the room-change cooldown", () => {
    const mon = new FrameDropMonitor();
    let { now } = feedRaf(mon, 1000, 30, 16.67);
    mon.onRoomChange(now);
    // 2.5 s of terrible 100 ms frames right after room change: all ignored.
    const res = feedRaf(mon, now, 25, 100);
    expect(res.triggered).toBe(false);
    // Followed by 11 s of clean 60 Hz play: no trigger.
    const after = feedRaf(mon, res.now, 660, 16.67);
    expect(after.triggered).toBe(false);
  });

  it("ignores time while the tab is hidden and the resume cooldown", () => {
    const mon = new FrameDropMonitor();
    let { now } = feedRaf(mon, 1000, 30, 16.67);
    mon.onVisibilityChange(true, now);
    // 20 s of slow background ticks while hidden.
    const hidden = feedRaf(mon, now, 200, 100);
    expect(hidden.triggered).toBe(false);
    mon.onVisibilityChange(false, hidden.now);
    // Brief stall on resume, then clean 60 Hz.
    const resume = feedRaf(mon, hidden.now, 8, 100);
    expect(resume.triggered).toBe(false);
    const clean = feedRaf(mon, resume.now, 660, 16.67);
    expect(clean.triggered).toBe(false);
  });

  it("handles capped sky-only mode (Balanced 30 fps): steady 30 fps stays, drops past 50 ms step down", () => {
    const capMs = 1000 / 30;
    const steady = new FrameDropMonitor();
    let now = 1000;
    let steadyTriggered = false;
    for (let i = 0; i < 400; i++) {
      now += capMs;
      if (steady.recordCapped(now, capMs)) steadyTriggered = true;
    }
    expect(steadyTriggered).toBe(false);

    const slow = new FrameDropMonitor();
    now = 1000;
    let slowTriggered = false;
    for (let i = 0; i < 300 && !slowTriggered; i++) {
      now += i % 2 === 0 ? capMs : 60;
      if (slow.recordCapped(now, capMs)) slowTriggered = true;
    }
    expect(slowTriggered).toBe(true);
  });
});
