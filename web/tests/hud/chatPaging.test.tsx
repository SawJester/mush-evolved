// @vitest-environment jsdom
//
// Chat page navigation in `Thread` (Thread.tsx): sending takes you to the latest page, and going back a page opens it
// at its bottom while going forward opens it at its top. jsdom has no layout, so `scrollHeight` and `scrollTop` are
// stubbed: every element is 1000px tall and remembers where it was scrolled.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "@mush2/shared";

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
import { Thread } from "../../src/hud/Thread.tsx";
import { sampleState, sampleView, say } from "../../src/designKit/sampleView.ts";

function sayMany(state: GameState, n: number): GameState {
  let next = state;
  for (let i = 0; i < n; i++) next = say(next, "global", `message ${i}`, "p1");
  return next;
}

const scrolled = new WeakMap<Element, number>();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(1000);
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return scrolled.get(this) ?? 0;
    },
    set(this: Element, v: number) {
      scrolled.set(this, v);
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const viewport = () => document.querySelector<HTMLElement>(".scroll-viewport");
const current = () => document.querySelector(".chat-page-current")?.textContent;
const go = (name: string) => act(() => void fireEvent.click(screen.getByRole("button", { name })));

// 101 messages: pages 1, 2 and 3 (shown 1-based); the view holds the last two, so no fetch is needed.
const renderThread = () =>
  render(<Thread view={sampleView(sayMany(sampleState(), 101))} channel="global" placeholder="Say something" onSend={() => {}} onToggle={() => {}} />);

describe("chat page navigation", () => {
  it("opens a page reached by going back at its bottom", () => {
    renderThread();
    expect(current()).toBe("3");
    go("Previous page");
    expect(current()).toBe("2");
    expect(viewport()?.scrollTop).toBe(1000);
  });

  it("opens a page reached by going forward at its top", () => {
    // 151 messages: pages 1 to 4. A page cache (answering every page empty) makes pages 1 and 2 reachable.
    const view = sampleView(sayMany(sampleState(), 151));
    render(
      <ChatPagesProvider value={{ get: () => [], request: () => {} }}>
        <Thread view={view} channel="global" placeholder="Say something" onSend={() => {}} onToggle={() => {}} />
      </ChatPagesProvider>,
    );
    go("Earliest page");
    expect(current()).toBe("1");
    expect(viewport()?.scrollTop).toBe(1000);
    go("Next page");
    expect(current()).toBe("2");
    expect(viewport()?.scrollTop).toBe(0);
  });

  it("goes to the latest page when you send a message", async () => {
    const user = userEvent.setup();
    renderThread();
    go("Previous page");
    expect(current()).toBe("2");
    await user.type(screen.getByRole("combobox"), "hi{Enter}");
    expect(current()).toBe("3");
    expect(viewport()?.scrollTop).toBe(1000);
  });
});

describe("an older page that can't load (#606)", () => {
  const renderOlder = (pages: Parameters<typeof ChatPagesProvider>[0]["value"]) => {
    render(
      <ChatPagesProvider value={pages}>
        <Thread view={sampleView(sayMany(sampleState(), 151))} channel="global" placeholder="Say something" onSend={() => {}} onToggle={() => {}} />
      </ChatPagesProvider>,
    );
    go("Earliest page");
  };

  it("offers Try again after a failed load", () => {
    const retry = vi.fn();
    renderOlder({ get: () => [], request: () => {}, error: "failed", retry });
    expect(screen.getByText("Could not load chat history.", { exact: false })).toBeTruthy();
    go("Try again");
    expect(retry).toHaveBeenCalledOnce();
  });

  it("offers no retry when the chat file is unavailable", () => {
    renderOlder({ get: () => [], request: () => {}, error: "unavailable" });
    expect(screen.getByText("Chat history is not available for this replay.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
