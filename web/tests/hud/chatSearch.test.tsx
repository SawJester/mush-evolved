// @vitest-environment jsdom
//
// Chat search on the client (#618): the Search tab sends on Enter only, never shows an answer to an older query,
// shows "50+" when the server had more, is absent without a search provider, and a hit goes to its message: the
// right tab at the message's page, with the message highlighted (or, in a channel the view can't open, has no link).

import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatPageOf, roomChannel, type ChatLine, type GameState } from "@mush2/shared";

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
import { ChatPagesProvider } from "../../src/chatPages.tsx";
import { ChatSearchProvider, useChatSearchClient, type ChatSearch } from "../../src/chatSearchClient.tsx";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { setRoomLogMode } from "../../src/roomLogMode.ts";
import { sampleState, sampleView, say } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

function sayMany(state: GameState, n: number): GameState {
  let next = state;
  for (let i = 0; i < n; i++) next = say(next, "global", `message ${i}`, "p1");
  return next;
}

const hit = (seq: number, text = `message ${seq}`): ChatLine => ({ channel: "global", seq, from: "p1", cycle: 1, text }) as ChatLine;

describe("useChatSearchClient", () => {
  it("drops an answer to any query but the latest", () => {
    const send = vi.fn();
    const { result } = renderHook(() => useChatSearchClient(send));
    act(() => result.current.value.search({ query: "first" }));
    act(() => result.current.value.search({ query: "second" }));
    expect(send).toHaveBeenLastCalledWith({ type: "chatSearch", query: "second" });
    act(() => void result.current.handle({ type: "chatSearch", query: "first", hits: [hit(1)], more: false }));
    expect(result.current.value.state).toMatchObject({ filter: { query: "second" }, hits: null });
    act(() => void result.current.handle({ type: "chatSearch", query: "second", hits: [hit(2)], more: true }));
    expect(result.current.value.state).toMatchObject({ filter: { query: "second" }, hits: [hit(2)], more: true });
  });

  it("sends the author, and drops an answer for the same text with another author or none (#619)", () => {
    const send = vi.fn();
    const { result } = renderHook(() => useChatSearchClient(send));
    act(() => result.current.value.search({ query: "", author: "p1" }));
    act(() => result.current.value.search({ query: "", author: "p2" }));
    expect(send).toHaveBeenLastCalledWith({ type: "chatSearch", query: "", author: "p2" });
    act(() => void result.current.handle({ type: "chatSearch", query: "", author: "p1", hits: [hit(1)], more: false }));
    act(() => void result.current.handle({ type: "chatSearch", query: "", hits: [hit(1)], more: false }));
    expect(result.current.value.state).toMatchObject({ hits: null });
    act(() => void result.current.handle({ type: "chatSearch", query: "", author: "p2", hits: [hit(2)], more: false }));
    expect(result.current.value.state).toMatchObject({ filter: { query: "", author: "p2" }, hits: [hit(2)] });
  });

  it("stops waiting when the server refuses for searching too often, and passes the error on", () => {
    const { result } = renderHook(() => useChatSearchClient(vi.fn()));
    act(() => result.current.value.search({ query: "first" }));
    let taken = true;
    act(() => void (taken = result.current.handle({ type: "error", message: "too_many_searches" })));
    expect(taken).toBe(false);
    expect(result.current.value.state).toBeNull();
  });
});

function renderITrackie(search: ChatSearch | null, state = sampleState(), pages?: (page: number) => ChatLine[], pagesError?: "unavailable" | "failed") {
  const view = sampleView(state);
  const ui = <ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />;
  const withSearch = search ? <ChatSearchProvider value={search}>{ui}</ChatSearchProvider> : ui;
  return render(pages ? <ChatPagesProvider value={{ get: (_c, p) => pages(p), request: () => {}, ...(pagesError && { error: pagesError }) }}>{withSearch}</ChatPagesProvider> : withSearch);
}

describe("the Search tab", () => {
  it("is absent without a search provider", () => {
    renderITrackie(null);
    expect(screen.queryByRole("tab", { name: "Search" })).toBeNull();
  });

  it("searches on Enter only, and refuses a query under 2 characters", async () => {
    const search = vi.fn();
    renderITrackie({ state: null, search });
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    const box = screen.getByRole("searchbox", { name: "Search chat" });
    await userEvent.type(box, "x");
    await userEvent.keyboard("{Enter}");
    expect(search).not.toHaveBeenCalled();
    expect(screen.getByText("Type at least 2 characters.")).toBeTruthy();
    await userEvent.type(box, "ylophone ");
    expect(search).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(search).toHaveBeenCalledExactlyOnceWith({ query: "xylophone" });
  });

  it("picks an author from the whole crew, yours and the dead included, and needs no text then (#619)", async () => {
    const search = vi.fn();
    const state = sampleState();
    const dead = state.players.find((p) => p.id !== "p0")!;
    dead.alive = false;
    renderITrackie({ state: null, search }, state);
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    const picker = screen.getByRole("combobox", { name: "Author" });
    const options = within(picker).getAllByRole("option");
    expect(options[0]!.textContent).toBe("Anyone");
    expect(options.map((o) => (o as HTMLOptionElement).value).slice(1).sort()).toEqual(state.players.map((p) => p.id).sort());
    await userEvent.selectOptions(picker, dead.id);
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(search).toHaveBeenCalledExactlyOnceWith({ query: "", author: dead.id });
    // Back to anyone: text is needed again.
    await userEvent.selectOptions(picker, "");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(search).toHaveBeenCalledOnce();
    expect(screen.getByText("Type at least 2 characters.")).toBeTruthy();
  });

  it("lists the hits with where and when, and says 50+ when there were more", async () => {
    const hits = Array.from({ length: 50 }, (_, i) => hit(60 - i, `hit ${60 - i}`));
    renderITrackie({ state: { filter: { query: "hit" }, hits, more: true, answer: 1 }, search: vi.fn() });
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    expect(screen.getByText("50+ messages found: the newest 50 are shown.")).toBeTruthy();
    const results = screen.getByRole("list", { name: "Search results" });
    expect(within(results).getAllByRole("button", { name: /^Go to the message in Global chat, Day \d+ · Cycle \d+$/ })).toHaveLength(50);
    expect(within(results).getByText("hit 60")).toBeTruthy();
  });

  it("goes to a hit on an older page: Global chat, at that page, the message highlighted", async () => {
    // 151 messages: pages 1 to 4 on screen; the view holds pages 3 and 4, the cache serves the rest.
    const state = sayMany(sampleState(), 151);
    const all = sampleView(state).chat.filter((m) => m.channel === "global");
    const template = all[0]!;
    const page = (p: number) => Array.from({ length: 50 }, (_, i) => ({ ...template, seq: p * 50 + i, text: `message ${p * 50 + i}` }));
    renderITrackie({ state: { filter: { query: "message 10" }, hits: [hit(10)], more: false, answer: 1 }, search: vi.fn() }, state, page);
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    await userEvent.click(screen.getByRole("button", { name: /^Go to the message in Global chat/ }));
    expect(screen.getByRole("tab", { name: /Global chat/ }).getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel", { name: "Global chat" });
    // The page bar is in the iTrackie's header, above the panels (itrackieHead.tsx).
    expect(screen.getByRole("navigation", { name: "Chat pages" }).querySelector(".chat-page-current")?.textContent).toBe(String(chatPageOf(10) + 1));
    expect(panel.querySelector('li[data-seq="10"]')?.hasAttribute("data-jumped")).toBe(true);
  });

  it("goes to a room chat hit in the Room tab, switching Personal alone to show room chat", async () => {
    const start = sampleState();
    const me = start.players.find((p) => p.id === "p0")!;
    const state = say(start, roomChannel(me.room), "over here", "p0");
    const line = sampleView(state).chat.find((m) => m.text === "over here")!;
    setRoomLogMode("mine");
    renderITrackie({ state: { filter: { query: "over" }, hits: [line], more: false, answer: 1 }, search: vi.fn() }, state);
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    await userEvent.click(screen.getByRole("button", { name: /^Go to the message in / }));
    const panel = screen.getByRole("tabpanel", { name: "Room log" });
    expect(panel.querySelector(`li[data-pos="chat:${line.seq}"]`)?.hasAttribute("data-jumped")).toBe(true);
    setRoomLogMode("both");
  });

  it("draws a hit in a channel the view can't open without a link (all-seeing: another room, #606)", async () => {
    const state = sampleState();
    const me = state.players.find((p) => p.id === "p0")!;
    const elsewhere = state.players.find((p) => p.room !== me.room)?.room ?? (me.room === "bridge" ? "laboratory" : "bridge");
    const line = { channel: roomChannel(elsewhere), seq: 0, from: "p1", cycle: 1, text: "far away" } as ChatLine;
    renderITrackie({ state: { filter: { query: "far" }, hits: [line], more: false, answer: 1 }, search: vi.fn() }, state);
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    const results = screen.getByRole("list", { name: "Search results" });
    expect(within(results).getByText("far away")).toBeTruthy();
    expect(within(results).queryByRole("button", { name: /^Go to the message in / })).toBeNull();
    fireEvent.click(within(results).getByText("far away"));
    expect(screen.getByRole("tab", { name: "Search" }).getAttribute("aria-selected")).toBe("true");
  });

  it("says in red that an older page can't come when the replay's chat file is missing (#606)", async () => {
    const state = sayMany(sampleState(), 151);
    renderITrackie({ state: { filter: { query: "message 10" }, hits: [hit(10)], more: false, answer: 1 }, search: vi.fn() }, state, () => [], "unavailable");
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    await userEvent.click(screen.getByRole("button", { name: /^Go to the message in Global chat/ }));
    const panel = screen.getByRole("tabpanel", { name: "Global chat" });
    const line = within(panel).getByText("Chat history is not available for this replay.");
    expect(line.classList.contains("chat-pages-error")).toBe(true);
    expect(within(panel).queryByText("No messages yet.")).toBeNull();
  });

  it("clicking the message itself goes there too", async () => {
    const state = say(sampleState(), "global", "hello there", "p1");
    const line = sampleView(state).chat.find((m) => m.text === "hello there")!;
    renderITrackie({ state: { filter: { query: "hello" }, hits: [line], more: false, answer: 1 }, search: vi.fn() }, state);
    await userEvent.click(screen.getByRole("tab", { name: "Search" }));
    fireEvent.click(within(screen.getByRole("list", { name: "Search results" })).getByText("hello there"));
    const panel = screen.getByRole("tabpanel", { name: "Global chat" });
    expect(panel.querySelector(`li[data-seq="${line.seq}"]`)?.hasAttribute("data-jumped")).toBe(true);
  });
});
