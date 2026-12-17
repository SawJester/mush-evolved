// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { killPlayer, logPrivate, logPublic, roomChannel, sendChat, viewFor, type ChannelId, type ChatLine, type RoomId } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ChatPagesProvider } from "../../src/chatPages.tsx";
import { ChatJumpContext } from "../../src/hud/chatJump.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { RoomLog } from "../../src/hud/RoomLog.tsx";
import { tabOf } from "../../src/hud/chatTabs.ts";
import { useSpeechBubbles } from "../../src/scene/useSpeechBubbles.ts";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

/** What a living player in `room` reads, for useSpeechBubbles. */
const readableIn = (room: string): ChannelId[] => ["global", roomChannel(room as RoomId)];

afterEach(cleanup);

describe("room chat UI", () => {
  it("maps room channels to the room tab", () => {
    expect(tabOf(roomChannel("LABORATORY"))).toBe("room");
  });

  it("interleaves room chat with room log lines by cycle and timestamp and sends on submit", () => {
    const base = sampleView(sampleState());
    const here = base.you.room;
    const ch = roomChannel(here);
    const other = base.players.find((p) => p.id !== base.you.id)!;
    const view = {
      ...base,
      log: [
        { seq: 0, cycle: 1, at: 100, key: "movedIn", room: here, visibleTo: "all" as const, params: { name: other.character } },
        { seq: 1, cycle: 1, at: 300, key: "movedOut", room: here, visibleTo: "all" as const, params: { name: other.character } },
      ],
      chat: [
        { seq: 0, cycle: 1, at: 200, channel: ch, from: other.id, isBot: false, text: "anyone here?" },
      ],
      chatCounts: { [ch]: 1 },
      readChannels: [ch],
      chatChannels: [ch],
    };
    const sent: [string, string][] = [];
    const channels = {
      onCreate: () => {},
      onInvite: () => {},
      onLeave: () => {},
      onRename: () => {},
    };
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <ITrackie
          view={view}
          roomLogRequest={0}
          onChat={(channel, text) => sent.push([channel, text])}
          onCreateThread={() => {}}
          onToggle={() => {}}
          channels={channels}
          quiet
        />
      </I18nextProvider>,
    );

    const items = [...container.querySelectorAll<HTMLLIElement>('[role="log"] ol.feed > li.entry')];
    expect(items).toHaveLength(3);
    expect(items[1]!.textContent).toContain("anyone here?");

    const box = screen.getByPlaceholderText("Say something to the room…");
    fireEvent.change(box, { target: { value: "right behind you" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(sent).toEqual([[ch, "right behind you"]]);
  });

  it("pops speech bubbles for new room chat without popping history on room entry", () => {
    const labCh = roomChannel("LABORATORY");
    const refCh = roomChannel("REFECTORY");
    const initial: ChatLine[] = [];
    const { result, rerender } = renderHook(({ chat, room }: { chat: ChatLine[]; room: string }) => useSpeechBubbles(chat, readableIn(room)), {
      initialProps: { chat: initial, room: "LABORATORY" },
    });
    expect(result.current.size).toBe(0);

    // First message in an empty room pops a bubble.
    const msg0: ChatLine = { seq: 0, cycle: 1, channel: labCh, from: "p1", isBot: false, text: "hello!" };
    rerender({ chat: [msg0], room: "LABORATORY" });
    expect(result.current.get("p1")?.map((b) => b.text)).toEqual(["hello!"]);

    // Walking into Refectory with existing history does NOT pop bubbles for old messages.
    const oldRef: ChatLine = { seq: 0, cycle: 1, channel: refCh, from: "p2", isBot: false, text: "old chat" };
    rerender({ chat: [oldRef], room: "REFECTORY" });
    expect(result.current.get("p2")).toBeUndefined();

    // A new message in Refectory DOES pop a bubble.
    const newRef: ChatLine = { seq: 1, cycle: 1, channel: refCh, from: "p2", isBot: false, text: "welcome!" };
    rerender({ chat: [oldRef, newRef], room: "REFECTORY" });
    expect(result.current.get("p2")?.map((b) => b.text)).toEqual(["welcome!"]);

    // When dead (`alive: false`), frozen room messages never trigger speech bubbles.
    const { result: deadResult, rerender: deadRerender } = renderHook(
      ({ chat, room, alive }: { chat: ChatLine[]; room: string; alive: boolean }) => useSpeechBubbles(chat, readableIn(room), alive),
      { initialProps: { chat: [oldRef], room: "REFECTORY", alive: false } },
    );
    expect(deadResult.current.size).toBe(0);
    deadRerender({ chat: [oldRef, newRef], room: "REFECTORY", alive: false });
    expect(deadResult.current.size).toBe(0);
  });

  it("shows the frozen death room log, chat, and mode chips read-only for a dead player (#605)", () => {
    const s = sampleState();
    const room = s.players[0]!.room;
    s.players[1]!.room = room;
    const ch = roomChannel(room);
    logPublic(s, room, "washed");
    logPrivate(s, "p0", "loseHp", { amount: 2 });
    const posted = sendChat(s, "p1", ch, "last words before death");
    if (!posted.ok) throw new Error(posted.error);
    killPlayer(posted.state, posted.state.players[0]!, "injury");
    const after = sendChat(posted.state, "p1", ch, "spoken after death");
    if (!after.ok) throw new Error(after.error);

    const view = viewFor(after.state, "p0");
    render(
      <I18nextProvider i18n={i18n}>
        <ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />
      </I18nextProvider>,
    );

    // Mode chips are visible for dead players, and the frozen chat is shown read-only (never post-death chat).
    expect(screen.getByRole("button", { name: "Room" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Personal" })).toBeTruthy();
    expect(screen.getByText("last words before death")).toBeTruthy();
    expect(screen.queryByText("spoken after death")).toBeNull();
    expect(screen.queryByPlaceholderText("Say something to the room…")).toBeNull();
  });

  it("waits for an evicted death-room live-window page before resolving a chat jump (#605)", () => {
    const s = sampleState();
    const room = s.players[0]!.room;
    const ch = roomChannel(room);
    killPlayer(s, s.players[0]!, "injury");
    const base = viewFor(s, "p0");
    // Simulate a dead player whose single pre-death room message on page 0 was later evicted from `state.chat`.
    const view = { ...base, chat: [], chatCounts: { ...base.chatCounts, [ch]: 1 } };
    const evictedMsg: ChatLine = { seq: 0, cycle: 1, channel: ch, from: "p1", isBot: false, text: "evicted pre-death line" };
    const requested: [string, number][] = [];
    const done = vi.fn();
    const jump = { target: { channel: ch, seq: 0, focus: false, id: 1 }, done };

    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <ChatPagesProvider value={{ get: () => undefined, request: (c, p) => requested.push([c, p]) }}>
          <ChatJumpContext.Provider value={jump}>
            <RoomLog view={view} onRead={() => {}} />
          </ChatJumpContext.Provider>
        </ChatPagesProvider>
      </I18nextProvider>,
    );

    // Page 0 was requested and the jump is still waiting (not given up on).
    expect(requested).toEqual([[ch, 0]]);
    expect(done).not.toHaveBeenCalled();

    // Once page 0 arrives in the cache, the row renders, gets highlighted, and `done` is called.
    rerender(
      <I18nextProvider i18n={i18n}>
        <ChatPagesProvider value={{ get: (c, p) => (c === ch && p === 0 ? [evictedMsg] : undefined), request: (c, p) => requested.push([c, p]) }}>
          <ChatJumpContext.Provider value={jump}>
            <RoomLog view={view} onRead={() => {}} />
          </ChatJumpContext.Provider>
        </ChatPagesProvider>
      </I18nextProvider>,
    );

    expect(done).toHaveBeenCalledWith(1);
    const row = screen.getByText("evicted pre-death line").closest("li");
    expect(row?.hasAttribute("data-jumped")).toBe(true);
  });
});
