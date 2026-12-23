// @vitest-environment jsdom
//
// Scrolling back through a chat channel (#814): the loaded range (chatRange.ts), the Load more and Back to latest
// buttons in `Thread`, refused pages and the request pacing (chatPages.tsx). jsdom has no layout: every element is
// 100px tall with 1000px of content (`contentHeight`), so where rows sit on screen (the anchor) isn't checked here.

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatLine, GameClientMessage, PlayerView } from "@mush2/shared";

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
import { ChatPagesProvider, useChatPageCache } from "../../src/chatPages.tsx";
import { firstReadablePage, growNewer, growOlder } from "../../src/hud/chatRange.ts";
import { Thread } from "../../src/hud/Thread.tsx";
import { sampleState, sampleView, say } from "../../src/designKit/sampleView.ts";

const full = () => 50;

describe("the loaded range", () => {
  it("starts after a leading unheard run only", () => {
    expect(firstReadablePage(300, undefined)).toBe(0);
    expect(firstReadablePage(300, [[0, 120]])).toBe(2);
    expect(firstReadablePage(300, [[60, 120], [0, 60]])).toBe(2);
    expect(firstReadablePage(300, [[10, 120]])).toBe(0);
    expect(firstReadablePage(120, [[0, 120]])).toBe(2);
    expect(firstReadablePage(0, undefined)).toBe(0);
  });

  it("grows back a page at a time, stopping at the first readable page", () => {
    expect(growOlder({ from: 9, to: null }, 0, 9, full)).toEqual({ from: 8, to: null });
    expect(growOlder({ from: 2, to: 4 }, 2, 9, full)).toEqual({ from: 2, to: 4 });
  });

  it("drops the far page once 150 messages stay without it", () => {
    expect(growOlder({ from: 7, to: null }, 0, 9, full)).toEqual({ from: 6, to: null });
    expect(growOlder({ from: 6, to: null }, 0, 9, full)).toEqual({ from: 5, to: 8 });
    // A latest page with few messages doesn't count as a full one.
    expect(growNewer({ from: 2, to: 5 }, 9, full)).toEqual({ from: 3, to: 6 });
    expect(growNewer({ from: 2, to: 4 }, 9, (p) => (p === 4 ? 5 : 50))).toEqual({ from: 2, to: 5 });
  });

  it("follows the latest page once it grows to it", () => {
    expect(growNewer({ from: 7, to: 8 }, 9, full)).toEqual({ from: 7, to: null });
    expect(growNewer({ from: 7, to: null }, 9, full)).toEqual({ from: 7, to: null });
  });
});

describe("the page cache's requests", () => {
  afterEach(() => void vi.useRealTimers());

  it("holds the sixth request back until the server's window has passed", () => {
    vi.useFakeTimers();
    const sent: GameClientMessage[] = [];
    const { result } = renderHook(() => useChatPageCache((m) => sent.push(m) > 0));
    act(() => {
      for (let p = 0; p < 6; p++) result.current.value.request("global", p);
    });
    expect(sent).toHaveLength(5);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(sent).toHaveLength(5);
    act(() => void vi.advanceTimersByTime(1000));
    expect(sent[5]).toMatchObject({ channel: "global", page: 5 });
  });
});

// p0's own line and p1's, as the view draws them; the rest of a channel is copies with their own `seq`.
const base = sampleView(say(say(sampleState(), "global", "theirs", "p1"), "global", "mine", "p0"));
const [theirs, mine] = ["p1", "p0"].map((id) => base.chat.find((m) => m.channel === "global" && m.from === id)) as [ChatLine, ChatLine];
const line = (seq: number, from: ChatLine = theirs): ChatLine => ({ ...from, seq, text: `message ${seq}` });
const lines = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => line(from + i));
/** The view carries the last two pages. */
function viewOf(total: number, own: readonly number[] = []): PlayerView {
  const start = Math.max(0, Math.floor((total - 1) / 50) - 1) * 50;
  return { ...base, chat: lines(start, total).map((m) => (own.includes(m.seq) ? line(m.seq, mine) : m)), chatCounts: { ...base.chatCounts, global: total } };
}

let contentHeight = 1000;
const tops = new WeakMap<Element, number>();

beforeEach(() => {
  contentHeight = 1000;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => contentHeight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
  // As a browser does, never past the end.
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return Math.min(tops.get(this) ?? 0, contentHeight - 100);
    },
    set(this: Element, v: number) {
      tops.set(this, v);
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** `Thread` on a real page cache; `answer` is the server's side. */
function setup(total: number) {
  const sent: number[] = [];
  let cache: ReturnType<typeof useChatPageCache>;
  const onSend = vi.fn();
  const send = (m: GameClientMessage) => {
    if (m.type === "chatPage") sent.push(m.page);
    return true;
  };
  function Host({ view }: { view: PlayerView }) {
    cache = useChatPageCache(send);
    return (
      <ChatPagesProvider value={cache.value}>
        <Thread view={view} channel="global" placeholder="Say something" onSend={onSend} onToggle={() => {}} />
      </ChatPagesProvider>
    );
  }
  const { rerender } = render(<Host view={viewOf(total)} />);
  return {
    sent,
    show: (view: PlayerView) => rerender(<Host view={view} />),
    answer: (page: number) => act(() => void cache.handle({ type: "chatPage", channel: "global", page, messages: lines(page * 50, page * 50 + 50) })),
    refuse: () => act(() => void cache.handle({ type: "error", message: "chat_page_unavailable" })),
  };
}

const seqs = () => [...document.querySelectorAll<HTMLElement>("ol.feed > li[data-seq]")].map((li) => Number(li.dataset.seq));
const ends = () => [seqs()[0], seqs().at(-1)];
const press = (name: string | RegExp) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
const more = () => press("Load more messages");
const scrollTo = (top: number) => {
  const el = document.querySelector<HTMLElement>(".feed-viewport")!;
  act(() => {
    el.scrollTop = top;
    fireEvent.scroll(el);
  });
};
const toLatest = () => screen.queryByRole("button", { name: /Back to latest/ })?.textContent;

describe("reading back in a channel", () => {
  it("loads older pages one at a time until the first message", () => {
    const { sent, answer } = setup(170);
    expect(ends()).toEqual([150, 169]);
    more();
    expect(ends()).toEqual([100, 169]);
    more();
    expect(sent).toEqual([1]);
    const button = screen.getByRole("button", { name: "Loading…" });
    fireEvent.click(button);
    expect(sent).toEqual([1]);
    answer(1);
    expect(ends()).toEqual([50, 169]);
    more();
    answer(0);
    expect(sent).toEqual([1, 0]);
    expect(ends()[0]).toBe(0);
    expect(screen.queryByRole("button", { name: "Load more messages" })).toBeNull();
  });

  it("says a page was refused, asks no more by itself, and loads it on Try again", () => {
    const { sent, refuse, answer } = setup(170);
    more();
    more();
    refuse();
    expect(screen.getByText("Could not load chat history.", { exact: false })).toBeTruthy();
    expect(ends()).toEqual([100, 169]);
    expect(sent).toEqual([1]);
    press("Try again");
    expect(sent).toEqual([1, 1]);
    answer(1);
    expect(ends()).toEqual([50, 169]);
  });

  it("keeps what is loaded when new pages begin, and counts what others posted since", () => {
    const { show, sent } = setup(170);
    more();
    expect(toLatest()).toBeUndefined();
    scrollTo(500);
    expect(toLatest()).toBe("Back to latest");
    show(viewOf(171));
    expect(toLatest()).toBe("Back to latest (1 new)");
    // Page 2 leaves the view here; its messages stay drawn while the cache fetches it.
    show(viewOf(205, [172]));
    expect(sent).toEqual([2]);
    expect(ends()).toEqual([100, 204]);
    expect(toLatest()).toBe("Back to latest (34 new)");
    press(/Back to latest/);
    expect(ends()).toEqual([200, 204]);
    expect(toLatest()).toBeUndefined();
  });

  it("keeps only the last two pages when a page begins at the bottom", () => {
    const { show, sent } = setup(199);
    more();
    expect(ends()).toEqual([100, 198]);
    show(viewOf(201));
    expect(ends()).toEqual([150, 200]);
    expect(sent).toEqual([]);
  });

  it("goes to the newest messages when you post", async () => {
    const user = userEvent.setup();
    setup(170);
    more();
    scrollTo(500);
    await user.type(screen.getByRole("combobox"), "hi{Enter}");
    expect(toLatest()).toBeUndefined();
  });

  it("isn't taken to the end when the rows get shorter", () => {
    setup(170);
    more();
    scrollTo(800);
    contentHeight = 700;
    scrollTo(800);
    expect(toLatest()).toBe("Back to latest");
  });
});
