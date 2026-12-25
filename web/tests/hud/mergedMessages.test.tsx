// @vitest-environment jsdom
//
// Consecutive messages from one speaker drawn as one entry (#818), in a channel, the Room tab and unsent rows.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { roomChannel, type ChannelId, type ChatLine, type PlayerView } from "@mush2/shared";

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

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ChatOutboxContext, createChatOutbox } from "../../src/chatOutbox.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

const BASE = sampleView(sampleState());
const ME = BASE.you.id;
const OTHER = BASE.players.find((p) => p.id !== ME)!.id;
const ROOM = roomChannel(BASE.you.room);
const CHANNELS = { onCreate() {}, onInvite() {}, onRename() {}, onLeave() {} };
const NOW = Date.now();

const line = (channel: ChannelId, seq: number, from: string, text: string): ChatLine => ({ seq, cycle: BASE.cycle, at: NOW - 60_000 + seq * 1000, channel, from, isBot: false, text });
const viewWith = (channel: ChannelId, chat: ChatLine[], over: Partial<PlayerView> = {}): PlayerView => ({ ...BASE, log: [], chat, chatCounts: { [channel]: chat.length }, chatUnheard: {}, ...over });

function setup(view: PlayerView) {
  const outbox = createChatOutbox({ isOpen: () => true, request: () => true });
  const { container } = render(
    <ChatOutboxContext.Provider value={outbox}>
      <ITrackie view={view} roomLogRequest={0} onChat={(c, text, as) => outbox.submit(c, text, as)} onCreateThread={() => {}} onToggle={() => {}} channels={CHANNELS} quiet />
    </ChatOutboxContext.Provider>,
  );
  const row = (text: string) => [...container.querySelectorAll<HTMLElement>("li.entry")].find((li) => li.textContent?.includes(text))!;
  return { outbox, row, continued: (text: string) => row(text).classList.contains("entry-continued") };
}

describe("merged messages", () => {
  it("draws the sprite and name once, keeping each message's row, time, menu and spoken author", () => {
    const { row, continued } = setup(viewWith("global", [line("global", 0, OTHER, "first"), line("global", 1, OTHER, "second"), line("global", 2, ME, "third")]));
    expect(["first", "second", "third"].map(continued)).toEqual([false, true, false]);
    const [first, second] = [row("first"), row("second")];
    expect(first.querySelector(".entry-avatar")).not.toBeNull();
    expect(second.querySelector(".entry-avatar, .entry-name")).toBeNull();
    expect(second.dataset.seq).toBe("1");
    expect(second.querySelector(".entry-marker .recency")).not.toBeNull();
    expect(second.querySelector(".sr-only")?.textContent).toBe(first.querySelector("strong")?.textContent);
    expect(within(second).getByRole("button", { name: "Message options", hidden: true })).toBeTruthy();
  });

  it("in the Room tab, a log line between two messages starts a new entry", () => {
    const chat = [line(ROOM, 0, OTHER, "one"), line(ROOM, 1, OTHER, "two"), line(ROOM, 2, OTHER, "three")];
    const log: PlayerView["log"] = [{ seq: 0, cycle: BASE.cycle, at: chat[1]!.at! + 500, key: "movedIn", room: BASE.you.room, visibleTo: "all", params: { name: BASE.you.character } }];
    const { continued } = setup(viewWith(ROOM, chat, { log, readChannels: [ROOM], chatChannels: [ROOM] }));
    expect(["one", "two", "three"].map(continued)).toEqual([false, true, false]);
  });

  it("merges an unsent message under your last one, and it still says when it failed", () => {
    const { outbox, row, continued } = setup(viewWith("global", [line("global", 0, ME, "sent")]));
    fireEvent.click(screen.getByRole("tab", { name: /^Global chat/ }));
    act(() => outbox.submit("global", "on its way"));
    expect(continued("on its way")).toBe(true);
    act(() => void outbox.ack(outbox.items("global")[0]!.id, "cant_post"));
    expect(row("on its way").textContent).toContain("Not sent.");
    expect(within(row("on its way")).getByRole("button", { name: "Message options" })).toBeTruthy();
  });
});
