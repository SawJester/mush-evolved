import { CHAT_PAGE, type ChatMessage, fullViewFor, pushChat, replayChatAccess, seatStarts } from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import { sampleState } from "../../src/designKit/sampleView.ts";
import { indexReplayChat, replayPagesFor } from "../../src/replay/useReplayChat.ts";

describe("replay chat page source (#606)", () => {
  it("returns undefined while idle or loading, [] when unavailable or failed, and filtered pages when ready", () => {
    const state = sampleState();
    const starts = seatStarts(state);
    const p0 = state.players[0]!;
    const p1 = state.players[1]!;
    state.chat = [];
    state.chatSeq = {};
    state.nextChatId = 1;
    const all: ChatMessage[] = [];
    for (let i = 0; i < CHAT_PAGE + 5; i++) {
      pushChat(state, "global", { from: p0.id, isBot: false, text: `msg ${i}` });
      all.push({ ...state.chat.at(-1)! });
    }
    const earlyFull = fullViewFor(state, starts);
    pushChat(state, "global", { from: p0.id, isBot: false, text: "spoiler" });
    all.push({ ...state.chat.at(-1)! });

    const byPage = indexReplayChat(all);
    const access = replayChatAccess(earlyFull, p1.mind, false);
    const request = vi.fn();

    expect(replayPagesFor(earlyFull, { status: "idle" }, access, request).get("global", 0)).toBeUndefined();
    expect(replayPagesFor(earlyFull, { status: "loading" }, access, request).get("global", 0)).toBeUndefined();
    expect(replayPagesFor(earlyFull, { status: "unavailable" }, access, request).get("global", 0)).toEqual([]);
    expect(replayPagesFor(earlyFull, { status: "failed" }, access, request).get("global", 0)).toEqual([]);

    const ready = replayPagesFor(earlyFull, { status: "ready", searchable: [], byPage }, access, request);
    const page0 = ready.get("global", 0)!;
    const page1 = ready.get("global", 1)!;
    expect(page0).toHaveLength(CHAT_PAGE);
    expect(page0[0]!.text).toBe("msg 0");
    // Spoiler message posted after `earlyFull` is excluded from page 1.
    expect(page1.map((m) => m.text)).toEqual(["msg 50", "msg 51", "msg 52", "msg 53", "msg 54"]);
    expect(ready.get("botany", 0)).toEqual([]);

    ready.request("global", 0);
    expect(request).toHaveBeenCalledWith("global", 0);
  });

  it("sets error only when the chat file is unavailable or failed", () => {
    const state = sampleState();
    const full = fullViewFor(state, seatStarts(state));
    const request = vi.fn();
    for (const status of ["idle", "loading", "ready"] as const) expect(replayPagesFor(full, status === "ready" ? { status, searchable: [], byPage: new Map() } : { status }, "all", request).error).toBeUndefined();
    expect(replayPagesFor(full, { status: "unavailable" }, "all", request).error).toBe("unavailable");
    expect(replayPagesFor(full, { status: "failed" }, "all", request).error).toBe("failed");
  });

  it("offers retry only after a failed load", () => {
    const state = sampleState();
    const full = fullViewFor(state, seatStarts(state));
    const retry = vi.fn();
    expect(replayPagesFor(full, { status: "unavailable" }, "all", vi.fn(), retry).retry).toBeUndefined();
    expect(replayPagesFor(full, { status: "loading" }, "all", vi.fn(), retry).retry).toBeUndefined();
    replayPagesFor(full, { status: "failed" }, "all", vi.fn(), retry).retry?.();
    expect(retry).toHaveBeenCalledOnce();
  });

  it("filters a page once per frame and keeps an unchanged page's objects across frames", () => {
    const state = sampleState();
    const starts = seatStarts(state);
    const p0 = state.players[0]!;
    state.chat = [];
    state.chatSeq = {};
    state.nextChatId = 1;
    const all: ChatMessage[] = [];
    for (let i = 0; i < CHAT_PAGE + 2; i++) {
      pushChat(state, "global", { from: p0.id, isBot: false, text: `msg ${i}` });
      all.push({ ...state.chat.at(-1)! });
    }
    const first = fullViewFor(state, starts);
    pushChat(state, "global", { from: p0.id, isBot: false, text: "later" });
    all.push({ ...state.chat.at(-1)! });
    const second = fullViewFor(state, starts);
    const byPage = indexReplayChat(all);
    const shared = new Map();

    const frame1 = replayPagesFor(first, { status: "ready", searchable: [], byPage }, "all", vi.fn(), undefined, shared);
    const page0 = frame1.get("global", 0)!;
    expect(frame1.get("global", 0)).toBe(page0);
    const page1 = frame1.get("global", 1)!;
    // The next frame: page 0 is unchanged and comes back as the same array; page 1 gained a message.
    const frame2 = replayPagesFor(second, { status: "ready", searchable: [], byPage }, "all", vi.fn(), undefined, shared);
    expect(frame2.get("global", 0)).toBe(page0);
    const page1Next = frame2.get("global", 1)!;
    expect(page1Next).not.toBe(page1);
    expect(page1Next.map((m) => m.text)).toEqual(["msg 50", "msg 51", "later"]);
    expect(page1Next[0]).toBe(page1[0]);
  });
});
