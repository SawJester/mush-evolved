// @vitest-environment jsdom
//
// Chat export on the client (#701): Export as PDF sits in the ⋯ menu of a channel with messages, is absent without a
// socket (a replay), sends one `chatExport`, shows a preparing line until the answer, then the transcript, and opens
// the print dialog; the export's refusals show in the export view instead of a toast.

import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { roomChannel, type ChatLine, type LogLine } from "@mush2/shared";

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
import { ChatExportProvider, useChatExportClient, type ChatExport } from "../../src/chatExportClient.tsx";
import { buildExportRows } from "../../src/hud/ChatExportView.tsx";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { setRoomLogMode } from "../../src/roomLogMode.ts";
import { sampleState, sampleView, say } from "../../src/designKit/sampleView.ts";

afterEach(() => {
  cleanup();
  setRoomLogMode("both");
});

const line = (seq: number, text: string): ChatLine => ({ channel: "global", seq, from: "p1", cycle: 1, text, at: Date.UTC(2026, 11, 12, 10, 0) }) as ChatLine;
const roomLog = (seq: number, overrides: Partial<LogLine> = {}): LogLine =>
  ({
    seq,
    cycle: 1,
    at: Date.UTC(2026, 11, 12, 9, 59),
    room: "bridge",
    visibleTo: "all",
    key: "enteredRoom",
    params: { actor: "eleesha", room: "bridge" },
    ...overrides,
  }) as LogLine;

describe("useChatExportClient", () => {
  it("waits for the channel asked, then holds its transcript", () => {
    const send = vi.fn(() => true);
    const { result } = renderHook(() => useChatExportClient(send));
    act(() => result.current.value.request("global", "Global"));
    expect(send).toHaveBeenCalledWith({ type: "chatExport", channel: "global" });
    expect(result.current.value.state).toMatchObject({ status: "loading", channel: "global" });
    // An answer for another channel is stale.
    act(() => void result.current.handle({ type: "chatExport", channel: "mush", messages: [] }));
    expect(result.current.value.state).toMatchObject({ status: "loading" });
    act(() => void result.current.handle({ type: "chatExport", channel: "global", messages: [line(0, "hi")] }));
    expect(result.current.value.state).toMatchObject({ status: "ready", name: "Global", messages: [line(0, "hi")] });
  });

  it("takes its refusals while waiting, and leaves them to the toast otherwise", () => {
    const { result } = renderHook(() => useChatExportClient(() => true));
    expect(result.current.handle({ type: "error", message: "too_many_exports" })).toBe(false);
    act(() => result.current.value.request("global", "Global"));
    let taken = false;
    act(() => void (taken = result.current.handle({ type: "error", message: "too_many_exports" })));
    expect(taken).toBe(true);
    expect(result.current.value.state).toMatchObject({ status: "failed", error: "too_many_exports" });
    expect(result.current.handle({ type: "error", message: "cant_post" })).toBe(false);
  });

  it("fails at once when the socket is down, and when it drops while waiting", () => {
    const { result } = renderHook(() => useChatExportClient(() => false));
    act(() => result.current.value.request("global", "Global"));
    expect(result.current.value.state).toMatchObject({ status: "failed", error: "offline" });
    const up = renderHook(() => useChatExportClient(() => true));
    act(() => up.result.current.value.request("global", "Global"));
    act(() => up.result.current.disconnected());
    expect(up.result.current.value.state).toMatchObject({ status: "failed", error: "offline" });
  });

  it("skips the socket request when fetchChat is false, and merges log with chat when fetchChat is true", () => {
    const send = vi.fn(() => true);
    const { result } = renderHook(() => useChatExportClient(send));
    const entry = roomLog(0, { visibleTo: ["p1"], kind: "private" });
    act(() => result.current.value.request("room:bridge", "Room – Personal", { log: [entry], showRooms: true, fetchChat: false }));
    expect(send).not.toHaveBeenCalled();
    expect(result.current.value.state).toMatchObject({ status: "ready", messages: [], log: [entry], showRooms: true });

    act(() => result.current.value.request("room:bridge", "Room – Bridge", { log: [entry], showRooms: false, fetchChat: true }));
    expect(send).toHaveBeenCalledWith({ type: "chatExport", channel: "room:bridge" });
    act(() => void result.current.handle({ type: "chatExport", channel: "room:bridge", messages: [{ ...line(0, "hi"), channel: "room:bridge" }] }));
    expect(result.current.value.state).toMatchObject({ status: "ready", log: [entry], messages: [{ text: "hi" }] });
  });
});

describe("buildExportRows", () => {
  it("interleaves room log entries and chat messages by cycle then timestamp", () => {
    const earlier = roomLog(0, { at: 1000 });
    const later = roomLog(1, { at: 3000, visibleTo: ["p1"], kind: "private" });
    const chat: ChatLine = { ...line(0, "middle"), channel: "room:bridge", at: 2000 };
    expect(buildExportRows([chat], [earlier, later]).map((r) => r.kind)).toEqual(["log", "chat", "log"]);
  });
});

function renderITrackie(chatExport: ChatExport | null, withMessages = true) {
  const state = withMessages ? say(sampleState(), "global", "hello there") : sampleState();
  const ui = <ITrackie view={sampleView(state)} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />;
  return render(chatExport ? <ChatExportProvider value={chatExport}>{ui}</ChatExportProvider> : ui);
}

async function openGlobalMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("tab", { name: /Global/ }));
  const menu = screen.queryByRole("button", { name: "Options" });
  if (menu) await user.click(menu);
  return user;
}

describe("Export as PDF", () => {
  it("asks for the open channel from the tab's ⋯ menu", async () => {
    const request = vi.fn();
    renderITrackie({ state: null, request, close: vi.fn() });
    const user = await openGlobalMenu();
    await user.click(await screen.findByRole("menuitem", { name: "Export as PDF" }));
    expect(request).toHaveBeenCalledWith("global", expect.any(String));
  });

  it("is absent without a socket (a replay) and for a channel with no messages", async () => {
    renderITrackie(null);
    await openGlobalMenu();
    expect(screen.queryByRole("menuitem", { name: "Export as PDF" })).toBeNull();
    cleanup();
    renderITrackie({ state: null, request: vi.fn(), close: vi.fn() }, false);
    await openGlobalMenu();
    expect(screen.queryByRole("menuitem", { name: "Export as PDF" })).toBeNull();
  });

  it("shows a preparing line, then the transcript, and prints it", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const close = vi.fn();
    const { rerender } = renderITrackie({ state: { status: "loading", channel: "global", name: "Global chat" }, request: vi.fn(), close });
    expect(screen.getByRole("status").textContent).toBe("Preparing the export…");
    const ready: ChatExport = {
      state: { status: "ready", channel: "global", name: "Global chat", messages: [line(0, "first words"), { ...line(1, "a bot speaks"), isBot: true }], at: Date.now() },
      request: vi.fn(),
      close,
    };
    rerender(
      <ChatExportProvider value={ready}>
        <ITrackie view={sampleView(say(sampleState(), "global", "hello there"))} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />
      </ChatExportProvider>,
    );
    const page = screen.getByRole("dialog", { name: "Chat export" });
    expect(page.querySelector("h1")?.textContent).toBe("Global chat");
    expect(page.querySelectorAll(".chat-export-message")).toHaveLength(2);
    expect(page.textContent).toContain("first words");
    expect(page.querySelectorAll(".chat-export-message")[1]?.querySelector(".tag")?.textContent).toBe("AI");
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    await userEvent.setup().keyboard("{Escape}");
    expect(close).toHaveBeenCalled();
    print.mockRestore();
  });

  it("shows a refusal with a retry", async () => {
    const request = vi.fn();
    renderITrackie({ state: { status: "failed", channel: "global", name: "Global chat", error: "chat_export_unavailable" }, request, close: vi.fn() });
    expect(screen.getByRole("alert").textContent).toContain("There is nothing to export in this channel.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(request).toHaveBeenCalledWith("global", "Global chat");
  });

  it("exports Room tab actions even with no room chat, following the Room / Personal filter chips", async () => {
    const base = sampleView(sampleState());
    const here = base.you.room;
    const otherRoom = here === "BRIDGE" ? "LABORATORY" : "BRIDGE";
    const pubHere = roomLog(0, { room: here, visibleTo: "all" });
    const privHere = roomLog(1, { room: here, visibleTo: [base.you.id], kind: "private" });
    const privOther = roomLog(2, { room: otherRoom, visibleTo: [base.you.id], kind: "private" });
    const view = { ...base, log: [pubHere, privHere, privOther], chatCounts: {} };

    // Room-only chip: only public lines in this room, no socket chat fetch.
    setRoomLogMode("room");
    const request = vi.fn();
    const { rerender } = render(
      <ChatExportProvider value={{ state: null, request, close: vi.fn() }}>
        <ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />
      </ChatExportProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Export as PDF" }));
    expect(request).toHaveBeenLastCalledWith(roomChannel(here), expect.stringMatching(/^Room log – /), {
      log: [pubHere],
      showRooms: false,
      fetchChat: false,
    });

    // Personal-only chip: private lines from every room, showRooms=true, no room chat.
    setRoomLogMode("mine");
    rerender(
      <ChatExportProvider value={{ state: null, request, close: vi.fn() }}>
        <ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />
      </ChatExportProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Export as PDF" }));
    expect(request).toHaveBeenLastCalledWith(roomChannel(here), "Room log – Personal", {
      log: [privHere, privOther],
      showRooms: true,
      fetchChat: false,
    });
  });

  it("renders interleaved room log entries with room names and visibility tags", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const priv = roomLog(0, { room: "LABORATORY", visibleTo: ["p1"], kind: "private", at: Date.UTC(2026, 11, 12, 10, 1) });
    const chat: ChatLine = { ...line(0, "in room"), channel: roomChannel("BRIDGE"), at: Date.UTC(2026, 11, 12, 10, 0) };
    renderITrackie({
      state: { status: "ready", channel: roomChannel("BRIDGE"), name: "Room log – Personal", messages: [chat], log: [priv], showRooms: true, at: Date.now() },
      request: vi.fn(),
      close: vi.fn(),
    });
    const page = screen.getByRole("dialog", { name: "Chat export" });
    expect(page.querySelectorAll(".chat-export-message")).toHaveLength(2);
    expect(page.textContent).toContain("in room");
    expect(page.querySelector(".chat-export-room")?.textContent).toBe("Laboratory");
    expect(page.querySelector(".tag")?.textContent).toBe("Private");
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    print.mockRestore();
  });
});
