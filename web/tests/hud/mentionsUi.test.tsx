// @vitest-environment jsdom
// Mentions UI (#637): red badges on iTrackie tabs, channel rows, and BottomNav;
// accessible names; clearing on local read; row highlights; and @username announcements.

import { act, cleanup, render, renderHook } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import {
  CHARACTERS,
  characterUsername,
  createGame,
  DEFAULT_CONFIG,
  ITRACKIE_ITEM,
  MUSH_CHANNEL,
  roomChannel,
  sendChat,
  viewFor,
  type ChatLine,
  type PlayerView,
} from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

const announced = vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  return [] as Array<{ text: string; urgency: string }>;
});
let verbosity: "all" | "mentions" | "off" = "all";

vi.mock("../../src/announce.ts", async (actual) => ({
  ...(await actual<typeof import("../../src/announce.ts")>()),
  announce: (text: string, urgency = "polite") => announced.push({ text, urgency }),
  getVerbosity: () => verbosity,
}));

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ChatReadProvider, createChatReadStore } from "../../src/chatRead.ts";
import { BottomNav } from "../../src/hud/BottomNav.tsx";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { MentionsProvider } from "../../src/hud/mentionsContext.tsx";
import { MessageEntry } from "../../src/hud/Thread.tsx";
import { UnreadChip } from "../../src/hud/UnreadChip.tsx";
import { useAnnouncements } from "../../src/hud/useAnnouncements.ts";

afterEach(() => {
  cleanup();
  announced.length = 0;
  verbosity = "all";
});

const BASE_CHARACTERS = CHARACTERS.filter((c) => !(c.id in DEFAULT_CONFIG.alternateCharacters));

function makeView(playerCount = 4): { view: PlayerView; myTag: string; otherTag: string } {
  const seats = BASE_CHARACTERS.slice(0, playerCount).map((c, i) => ({ id: `p${i}`, name: `P${i}`, character: c.id }));
  const state = createGame(seats, { ...DEFAULT_CONFIG, startInventory: [ITRACKIE_ITEM] }, 1);
  for (const p of state.players) p.room = "BRIDGE";
  const myTag = `@${characterUsername(state.players[0]!.character)}`;
  const otherTag = `@${characterUsername(state.players[1]!.character)}`;
  const s1 = sendChat(state, "p1", "global", `hello everyone`);
  if (!s1.ok) throw new Error("chat failed");
  const s2 = sendChat(s1.state, "p1", "global", `hey ${myTag} check this`);
  if (!s2.ok) throw new Error("chat failed");
  const s3 = sendChat(s2.state, "p1", "global", `again ${myTag} please`);
  if (!s3.ok) throw new Error("chat failed");
  const s4 = sendChat(s3.state, "p1", roomChannel("BRIDGE"), `room ping ${myTag}`);
  if (!s4.ok) throw new Error("chat failed");
  return { view: viewFor(s4.state, "p0"), myTag, otherTag };
}

function makeStore() {
  return createChatReadStore({ key: "test-mentions", send: () => true, storage: undefined });
}

describe("Mentions UI (#637)", () => {
  it("turns tab badges, channel chips, and BottomNav red with mention accessible names, and clears on local read", () => {
    const { view } = makeView();
    const store = makeStore();

    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <ChatReadProvider value={store}>
          <ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => undefined} onToggle={() => {}} quiet />
          <BottomNav panel="room" onChange={() => {}} view={view} />
          <UnreadChip channel="global" total={view.chatCounts.global ?? 0} unheard={view.chatUnheard?.global} mentions={view.you.mentions.global} />
        </ChatReadProvider>
      </I18nextProvider>,
    );

    // Global tab has 3 unread with mentions at seq 1 and 2 -> red badge + mention in aria-label.
    const globalTab = container.querySelector<HTMLElement>('[role="tab"][aria-label*="Global"]');
    expect(globalTab).not.toBeNull();
    expect(globalTab!.getAttribute("aria-label")).toContain("includes mention");
    expect(globalTab!.querySelector(".tab-badge.alert")).not.toBeNull();

    // Room tab has an unread room-speech mention -> red badge + mention in aria-label.
    const roomTab = container.querySelector<HTMLElement>('[role="tab"][aria-label*="Room"]');
    expect(roomTab!.getAttribute("aria-label")).toContain("includes mention");
    expect(roomTab!.querySelector(".tab-badge.alert")).not.toBeNull();

    // BottomNav iTrackie button is red with mention accessible name.
    const navBtn = container.querySelector<HTMLElement>(".bottom-nav-button[aria-label*='iTrackie']");
    expect(navBtn).not.toBeNull();
    expect(navBtn!.getAttribute("aria-label")).toContain("includes mention");
    expect(navBtn!.querySelector(".tab-badge.alert")).not.toBeNull();

    // UnreadChip is red with sr-only mention text.
    expect(container.querySelector(".unread-chip.alert")).not.toBeNull();
    expect(container.querySelector(".unread-chip + .sr-only")?.textContent).toContain("includes mention");

    // Reading ONLY the newest mention (seq 2) leaves the older mention (seq 1) red.
    act(() => store.markSeqs("global", [2], view.chatCounts.global ?? 0));
    expect(globalTab!.querySelector(".tab-badge.alert")).not.toBeNull();
    expect(container.querySelector(".unread-chip.alert")).not.toBeNull();

    // Reading the older mention (seq 1) clears red immediately, even while seq 0 stays unread!
    act(() => store.markSeqs("global", [1], view.chatCounts.global ?? 0));
    expect(globalTab!.querySelector(".tab-badge.alert")).toBeNull();
    expect(globalTab!.querySelector(".tab-badge")).not.toBeNull();
    expect(globalTab!.getAttribute("aria-label")).not.toContain("includes mention");
    expect(container.querySelector(".unread-chip.alert")).toBeNull();
    expect(container.querySelector(".unread-chip")).not.toBeNull();
  });

  it("highlights message rows that mention you and skips code mentions", () => {
    const { view, myTag, otherTag } = makeView();
    const row = (text: string, seq: number): ChatLine => ({ seq, cycle: 1, channel: "global", from: "p1", isBot: false, text });

    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <MentionsProvider view={view}>
          <ol className="feed">
            <MessageEntry message={row(`hi ${myTag}`, 0)} character={view.players[0]!.character} mine={false} />
            <MessageEntry message={row(`hi ${otherTag}`, 1)} character={view.players[0]!.character} mine={false} />
            <MessageEntry message={row(`\`${myTag}\``, 2)} character={view.players[0]!.character} mine={false} />
          </ol>
        </MentionsProvider>
      </I18nextProvider>,
    );

    const items = container.querySelectorAll("li.entry");
    expect(items[0]!.classList.contains("entry-mention")).toBe(true);
    expect(items[0]!.querySelector(".mention.mention-self")?.textContent).toBe(myTag);
    expect(items[1]!.classList.contains("entry-mention")).toBe(false);
    expect(items[1]!.querySelector(".mention")?.textContent).toBe(otherTag);
    expect(items[2]!.classList.contains("entry-mention")).toBe(false);
    expect(items[2]!.querySelector(".mention")).toBeNull();
  });

  it("in mentions verbosity, useAnnouncements matches @username (not given name) and skips code", () => {
    verbosity = "mentions";
    const { view, myTag } = makeView();
    const givenName = CHARACTERS.find((c) => c.id === view.you.character)!.name.split(" ")[0]!;
    const baseView: PlayerView = { ...view, chat: [], chatCounts: { global: 0 } };
    const { rerender } = renderHook(({ v }) => useAnnouncements(v, null), { initialProps: { v: baseView } });

    // Plain given name in global chat should NOT be announced in mentions mode.
    const msgGiven: ChatLine = { seq: 0, cycle: 1, channel: "global", from: "p1", isBot: false, text: `hello ${givenName}` };
    rerender({ v: { ...baseView, chat: [msgGiven], chatCounts: { global: 1 } } });
    expect(announced).toEqual([]);

    // Code-wrapped @username should NOT be announced in mentions mode.
    const msgCode: ChatLine = { seq: 1, cycle: 1, channel: "global", from: "p1", isBot: false, text: `\`${myTag}\`` };
    rerender({ v: { ...baseView, chat: [msgGiven, msgCode], chatCounts: { global: 2 } } });
    expect(announced).toEqual([]);

    // Actual @username mention IS announced.
    const msgMention: ChatLine = { seq: 2, cycle: 1, channel: "global", from: "p1", isBot: false, text: `wake up ${myTag.toUpperCase()}` };
    rerender({ v: { ...baseView, chat: [msgGiven, msgCode, msgMention], chatCounts: { global: 3 } } });
    expect(announced.length).toBe(1);
    expect(announced[0]!.text).toContain(myTag.toUpperCase());

    // Mush channel still announces even without a mention (as unread count when not on screen).
    const msgMush: ChatLine = { seq: 0, cycle: 1, channel: MUSH_CHANNEL, from: "p1", isBot: false, text: "secret plan" };
    rerender({ v: { ...baseView, readChannels: [...baseView.readChannels, MUSH_CHANNEL], chat: [msgGiven, msgCode, msgMention, msgMush], chatCounts: { global: 3, [MUSH_CHANNEL]: 1 } } });
    expect(announced.length).toBe(2);
    expect(announced[1]!.text).toContain("Mush");
  });

  it("renders a full 50-message page with 16 players cleanly without per-message overhead", () => {
    const seats = BASE_CHARACTERS.slice(0, 16).map((c, i) => ({ id: `p${i}`, name: `P${i}`, character: c.id }));
    let state = createGame(seats, { ...DEFAULT_CONFIG, startInventory: [ITRACKIE_ITEM] }, 1);
    const myTag = `@${characterUsername(state.players[0]!.character)}`;
    const otherTag = `@${characterUsername(state.players[1]!.character)}`;
    for (let i = 0; i < 50; i++) {
      const r = sendChat(state, `p${(i % 15) + 1}`, "global", i % 5 === 0 ? `msg ${i} for ${myTag} and ${otherTag}` : `msg ${i} plain`);
      if (!r.ok) throw new Error("chat failed");
      state = r.state;
    }
    const view = viewFor(state, "p0");
    const store = makeStore();
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <ChatReadProvider value={store}>
          <ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => undefined} onToggle={() => {}} quiet />
        </ChatReadProvider>
      </I18nextProvider>,
    );
    expect(container.querySelectorAll(".entry-mention").length).toBe(10);
    expect(container.querySelectorAll(".mention-self").length).toBe(10);
  });
});
