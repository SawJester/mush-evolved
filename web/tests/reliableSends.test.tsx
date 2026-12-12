// @vitest-environment jsdom
//
// Recovering from dropped sends (#609): chat pages asked for again on reconnect, pop-up dismissals reconciled against
// fresh views, the composer usable while reconnecting, and the debounced "Reconnecting…" pill. The read stores' half
// is in chatRead.test.ts and logRead.test.ts.

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Announcement, GameClientMessage, PlayerView } from "@mush2/shared";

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

import { loadGameLocale } from "../src/i18n/index.ts";
await loadGameLocale();
import { useChatPageCache } from "../src/chatPages.tsx";
import type { GameTransport } from "../src/gameTransport.ts";
import { GameTransportProvider } from "../src/gameTransportContext.tsx";
import { Acknowledgements } from "../src/hud/Acknowledgements.tsx";
import { ChatInput } from "../src/hud/ChatInput.tsx";
import { ReconnectingPill, SHOW_AFTER_MS } from "../src/ReconnectingPill.tsx";
import { bodyTaken, sampleState, sampleView } from "../src/designKit/sampleView.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A transport whose socket opens and closes on demand, recording what went out. */
function fakeTransport() {
  const sent: (GameClientMessage & { reqId?: string })[] = [];
  const listeners = new Set<() => void>();
  let open = true;
  const out = (msg: GameClientMessage & { reqId?: string }) => {
    if (!open) return false;
    sent.push(msg);
    return true;
  };
  const transport: GameTransport = {
    send: out,
    request: (msg, reqId = "fresh") => out({ ...msg, reqId }),
    isOpen: () => open,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const setOpen = (next: boolean) => {
    open = next;
    for (const fn of listeners) fn();
  };
  return { transport, sent, setOpen };
}

describe("chat page cache (#609)", () => {
  function setup() {
    const link = { open: true };
    const sent: GameClientMessage[] = [];
    const send = (m: GameClientMessage) => {
      if (!link.open) return false;
      sent.push(m);
      return true;
    };
    const { result } = renderHook(() => useChatPageCache(send));
    return { result, sent, link };
  }
  const page = (n: number) => ({ type: "chatPage" as const, channel: "global" as const, page: n });

  it("asks again on open for a page whose request didn't go out", () => {
    const { result, sent, link } = setup();
    link.open = false;
    act(() => result.current.value.request("global", 0));
    expect(sent).toEqual([]);
    link.open = true;
    act(() => result.current.opened());
    expect(sent).toEqual([page(0)]);
  });

  it("asks again on open for a page lost with a closed socket, but not twice on one socket", () => {
    const { result, sent } = setup();
    act(() => result.current.value.request("global", 0));
    act(() => result.current.value.request("global", 0));
    expect(sent).toEqual([page(0)]);
    act(() => result.current.opened());
    expect(sent).toHaveLength(1);
    act(() => result.current.closed());
    act(() => result.current.opened());
    expect(sent).toEqual([page(0), page(0)]);
  });

  it("stops asking once the page arrives", () => {
    const { result, sent } = setup();
    act(() => result.current.value.request("global", 0));
    act(() => void result.current.handle({ type: "chatPage", channel: "global", page: 0, messages: [] }));
    expect(result.current.value.get("global", 0)).toEqual([]);
    act(() => result.current.closed());
    act(() => result.current.opened());
    act(() => result.current.value.request("global", 0));
    expect(sent).toEqual([page(0)]);
  });
});

describe("pop-up dismissals (#609)", () => {
  const announcement: Announcement = { id: 1, text: "All hands", by: "p1", character: "jinsu", cycle: 1 };
  const withAnnouncement = (base: PlayerView, a: Announcement | null, seen?: number): PlayerView => ({
    ...base,
    announcement: a,
    you: { ...base.you, announcementSeen: seen },
  });

  function renderWith(view: PlayerView) {
    const fake = fakeTransport();
    const r = render(
      <GameTransportProvider value={fake.transport}>
        <Acknowledgements view={view} />
      </GameTransportProvider>,
    );
    const rerender = (next: PlayerView) =>
      r.rerender(
        <GameTransportProvider value={fake.transport}>
          <Acknowledgements view={next} />
        </GameTransportProvider>,
      );
    return { ...fake, rerender };
  }
  const okButton = () => screen.getByRole("button", { name: "OK" });

  it("closes the announcement at once, resends the same request on each fresh view until it is seen, never after", () => {
    const base = sampleView(sampleState());
    const pending = withAnnouncement(base, announcement);
    const { sent, setOpen, rerender } = renderWith(pending);
    expect(screen.getByText("All hands")).toBeTruthy();
    // Dismissed while the socket is down: nothing goes out, but the pop-up closes.
    act(() => setOpen(false));
    fireEvent.click(okButton());
    expect(screen.queryByText("All hands")).toBeNull();
    expect(sent).toEqual([]);
    // Reconnecting alone sends nothing: only a fresh view reconciles.
    act(() => setOpen(true));
    expect(sent).toEqual([]);
    rerender(withAnnouncement(base, announcement));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: "seeAnnouncement", id: 1 });
    const reqId = sent[0]!.reqId;
    expect(reqId).toBeTruthy();
    // Another view before the server applied it: the same request again, so the server applies it at most once.
    rerender(withAnnouncement(base, announcement));
    expect(sent.map((m) => m.reqId)).toEqual([reqId, reqId]);
    // Seen: nothing more is sent, and the pop-up stays shut.
    rerender(withAnnouncement(base, announcement, 1));
    rerender(withAnnouncement(base, announcement, 1));
    expect(sent).toHaveLength(2);
    expect(screen.queryByText("All hands")).toBeNull();
    // A new announcement still shows.
    rerender(withAnnouncement(base, { ...announcement, id: 2, text: "Again" }, 1));
    expect(screen.getByText("Again")).toBeTruthy();
  });

  it("shows a second Transfer's pop-up after the first was dismissed", async () => {
    const first = sampleView(bodyTaken(sampleState(), "chun"));
    const { sent, rerender } = renderWith(first);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "I understand" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent).toMatchObject([{ type: "acknowledgeTransfer" }]);
    // Acknowledged on the server and taken again before this screen saw a view in between: you are in another body.
    const second: PlayerView = { ...first, you: { ...first.you, id: "p5", bodyTakenBy: "kuan_ti" } };
    rerender(second);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(sent).toHaveLength(1);
  });

  it("shows the conversion pop-up after the body-taken one, and its OK sends acknowledgeConversion", async () => {
    const taken = sampleView(bodyTaken(sampleState(), "chun"));
    const both: PlayerView = { ...taken, you: { ...taken.you, convertedNotice: true } };
    const { sent, rerender } = renderWith(both);
    expect(screen.queryByText("You are Mush now!")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "I understand" }));
    await waitFor(() => expect(screen.getByText("You are Mush now!")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "I understand and obey..." }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent).toMatchObject([{ type: "acknowledgeTransfer" }, { type: "acknowledgeConversion" }]);
    // Both applied on the server: nothing more is sent.
    rerender({ ...taken, you: { ...taken.you, bodyTakenBy: undefined } });
    expect(sent).toHaveLength(2);
  });
});

describe("composer while reconnecting (#609)", () => {
  it("keeps the text box enabled and blocks only sending", () => {
    const fake = fakeTransport();
    fake.setOpen(false);
    const onSend = vi.fn();
    render(
      <GameTransportProvider value={fake.transport}>
        <ChatInput enabled placeholder="Say something" onSend={onSend} />
      </GameTransportProvider>,
    );
    const box = screen.getByRole<HTMLTextAreaElement>("combobox");
    expect(box.disabled).toBe(false);
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const sendButton = screen.getByRole<HTMLButtonElement>("button", { name: "Send" });
    expect(sendButton.disabled).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe("hello");
    act(() => fake.setOpen(true));
    expect(sendButton.disabled).toBe(false);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("hello");
  });
});

describe("Reconnecting… pill (#609)", () => {
  it("shows only after the socket has been down a moment", () => {
    vi.useFakeTimers();
    const fake = fakeTransport();
    render(
      <GameTransportProvider value={fake.transport}>
        <ReconnectingPill />
      </GameTransportProvider>,
    );
    expect(screen.queryByText("Reconnecting…")).toBeNull();
    act(() => fake.setOpen(false));
    act(() => void vi.advanceTimersByTime(SHOW_AFTER_MS - 1));
    expect(screen.queryByText("Reconnecting…")).toBeNull();
    // A blip: back before the delay, nothing ever showed.
    act(() => fake.setOpen(true));
    act(() => void vi.advanceTimersByTime(SHOW_AFTER_MS));
    expect(screen.queryByText("Reconnecting…")).toBeNull();
    act(() => fake.setOpen(false));
    act(() => void vi.advanceTimersByTime(SHOW_AFTER_MS));
    expect(screen.getByText("Reconnecting…")).toBeTruthy();
    act(() => fake.setOpen(true));
    expect(screen.queryByText("Reconnecting…")).toBeNull();
  });
});
