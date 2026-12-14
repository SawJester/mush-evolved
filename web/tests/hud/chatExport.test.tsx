// @vitest-environment jsdom
//
// Chat export on the client (#701): Export as PDF sits in the ⋯ menu of a channel with messages, is absent without a
// socket (a replay), sends one `chatExport`, shows a preparing line until the answer, then the transcript, and opens
// the print dialog; the export's refusals show in the export view instead of a toast.

import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatLine } from "@mush2/shared";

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
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView, say } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

const line = (seq: number, text: string): ChatLine => ({ channel: "global", seq, from: "p1", cycle: 1, text, at: Date.UTC(2026, 11, 12, 10, 0) }) as ChatLine;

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
});
