// @vitest-environment jsdom
//
// The unread bar (#400) and unread chips in the DOM: `useUnreadBar` in Thread.tsx, anchored to the oldest unread
// message row (`li[data-seq]`), and Mark all read clearing it in ITrackie.tsx. Same harness as readMarking.test.tsx: a
// real store on in-memory storage, `getClientRects` stubbed to report a box unless something above is `hidden`.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState, PlayerView } from "@mush2/shared";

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
import { ChatReadProvider, createChatReadStore, type ChatReadStore } from "../../src/chatRead.ts";
import { Thread } from "../../src/hud/Thread.tsx";
import { UnreadChip } from "../../src/hud/UnreadChip.tsx";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView, say } from "../../src/designKit/sampleView.ts";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

/** `n` more messages in global chat, from `from` (p1 by default; p0 is the reader). */
function sayMany(state: GameState, n: number, from = "p1"): GameState {
  let next = state;
  for (let i = 0; i < n; i++) next = say(next, "global", `message ${i}`, from);
  return next;
}

let store: ChatReadStore;
let focused: boolean;
let sent: string[];

beforeEach(() => {
  store = createChatReadStore({ key: "test", send: () => true, storage: memoryStorage() });
  focused = true;
  sent = [];
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    const rects = this.closest("[hidden]") ? [] : [new DOMRect(0, 0, 100, 20)];
    return Object.assign(rects, { item: (i: number) => rects[i] ?? null }) as unknown as DOMRectList;
  });
});

afterEach(() => {
  cleanup();
  store.dispose();
  vi.restoreAllMocks();
});

const withStore = (node: ReactNode) => <ChatReadProvider value={store}>{node}</ChatReadProvider>;

function renderThread(view: PlayerView, active = true) {
  const thread = (v: PlayerView, a: boolean) => withStore(<Thread view={v} channel="global" placeholder="Say something" onSend={(text) => sent.push(text)} onToggle={() => {}} active={a} />);
  const result = render(thread(view, active));
  return { ...result, update: (next: PlayerView, a = active) => result.rerender(thread(next, a)) };
}

const bar = () => document.querySelector<HTMLElement>(".unread-bar");
const rows = () => Array.from(document.querySelectorAll<HTMLElement>("ol.feed > [data-seq]"));

/** Stubs `IntersectionObserver` so tests can simulate the oldest unread row scrolling out of sight. */
function installIntersectionObserver() {
  let observed: Element | null = null;
  let callback: IntersectionObserverCallback | null = null;
  const orig = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb: IntersectionObserverCallback) {
      callback = cb;
    }
    observe(el: Element) {
      observed = el;
    }
    unobserve() {}
    disconnect() {
      observed = null;
      callback = null;
    }
  } as unknown as typeof IntersectionObserver;
  return {
    observed: () => observed as HTMLElement | null,
    setIntersecting: (isIntersecting: boolean) => {
      if (callback && observed) callback([{ isIntersecting, target: observed } as IntersectionObserverEntry], {} as IntersectionObserver);
    },
    restore: () => {
      globalThis.IntersectionObserver = orig;
    },
  };
}

describe("the unread bar", () => {
  it("renders no New messages divider in the feed", () => {
    act(() => store.markAll({ global: 1 }));
    renderThread(sampleView(sayMany(sampleState(), 4)));
    expect(document.querySelector("li.unread-divider")).toBeNull();
  });

  it("offers a jump to an earlier page, lands on the page with the oldest unread row, and goes once there", () => {
    // 101 messages: pages 0, 1 and 2 (seq 100). The view holds pages 1 and 2, so no fetch is needed.
    act(() => store.markAll({ global: 60 }));
    renderThread(sampleView(sayMany(sampleState(), 101)));
    expect(bar()?.textContent).toContain("41 new messages");
    fireEvent.click(screen.getByRole("button", { name: "Jump to the first new message" }));
    expect(rows().some((r) => r.dataset.seq === "60")).toBe(true);
    expect(bar()).toBeNull();
  });

  it("isn't shown while the oldest unread row is on the page and on screen", () => {
    act(() => store.markAll({ global: 1 }));
    renderThread(sampleView(sayMany(sampleState(), 4)));
    expect(bar()).toBeNull();
  });

  it("anchors to the oldest unread row, moves on as it is read, and hides when none is left (#513)", () => {
    const io = installIntersectionObserver();
    try {
      renderThread(sampleView(sayMany(sampleState(), 4)));
      expect(io.observed()?.dataset.seq).toBe("0");
      act(() => io.setIntersecting(false));
      expect(bar()?.textContent).toContain("4 new messages");

      // Reading a later message keeps the anchor on seq 0.
      act(() => fireEvent.click(rows()[1] as HTMLElement));
      expect(io.observed()?.dataset.seq).toBe("0");

      // Reading seq 0 moves the anchor to seq 2 (seq 1 was already read).
      act(() => rows()[0]?.focus());
      expect(io.observed()?.dataset.seq).toBe("2");
      act(() => io.setIntersecting(false));
      expect(bar()?.textContent).toContain("2 new messages");

      // Reading the remaining unread rows clears the anchor and hides the bar.
      act(() => fireEvent.click(rows()[2] as HTMLElement));
      act(() => fireEvent.click(rows()[3] as HTMLElement));
      expect(io.observed()).toBeNull();
      expect(bar()).toBeNull();
    } finally {
      io.restore();
    }
  });

  it("isn't shown while the channel isn't active, and hides when Mark all read runs", async () => {
    const user = userEvent.setup();
    act(() => store.markAll({ global: 60 }));
    const view = sampleView(sayMany(sampleState(), 101));
    const { update, unmount } = renderThread(view, false);
    expect(bar()).toBeNull();
    update(view, true);
    expect(bar()?.textContent).toContain("41 new messages");
    unmount();

    render(withStore(<ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />));
    await user.click(screen.getByRole("tab", { name: /global/i }));
    expect(bar()?.textContent).toContain("41 new messages");
    await user.click(document.querySelector("button.tab-menu-button") as HTMLButtonElement);
    await user.click(await screen.findByRole("menuitem", { name: /Mark all read/i }));
    expect(bar()).toBeNull();
  });

  it("sending keeps the bar when older unread remains (#513)", async () => {
    const user = userEvent.setup();
    act(() => store.markAll({ global: 60 }));
    renderThread(sampleView(sayMany(sampleState(), 101)));
    expect(bar()).not.toBeNull();
    await user.type(screen.getByRole("combobox"), "hi{Enter}");
    expect(sent).toEqual(["hi"]);
    expect(bar()).not.toBeNull();
  });
});

describe("unread chips", () => {
  it("show a channel's unread, in the row's accessible name too, and go when it is read", () => {
    act(() => store.markAll({ botany: 1 }));
    render(
      withStore(
        <button type="button">
          Botany
          <UnreadChip channel="botany" total={4} />
        </button>,
      ),
    );
    expect(document.querySelector(".unread-chip")?.textContent).toBe("3");
    expect(screen.getByRole("button", { name: "Botany 3 unread" })).not.toBeNull();
    // A message read one at a time comes off it (#513).
    act(() => store.markSeqs("botany", [3], 4));
    expect(document.querySelector(".unread-chip")?.textContent).toBe("2");
    act(() => store.markAll({ botany: 4 }));
    expect(document.querySelector(".unread-chip")).toBeNull();
  });
});
