// @vitest-environment jsdom
//
// `Scroller` (Scroller.tsx): entering a feed places it and its Base UI scrollbar thumb at the bottom, and content
// growing while at the bottom (an outbox row replaced by a taller server message, or an image loading) keeps both
// pinned to the bottom without detaching the thumb.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ObserverEntry = { cb: ResizeObserverCallback; targets: Set<Element> };
const observers = new Set<ObserverEntry>();

vi.hoisted(() => {
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    #entry: ObserverEntry;
    constructor(cb: ResizeObserverCallback) {
      this.#entry = { cb, targets: new Set() };
      observers.add(this.#entry);
    }
    observe(target: Element) {
      this.#entry.targets.add(target);
    }
    unobserve(target: Element) {
      this.#entry.targets.delete(target);
    }
    disconnect() {
      observers.delete(this.#entry);
    }
  };
});

import { FeedScroller } from "../../src/hud/FeedScroller.tsx";
import { Scroller } from "../../src/hud/Scroller.tsx";

function triggerResize(target: Element) {
  act(() => {
    for (const entry of observers) {
      if (entry.targets.has(target)) entry.cb([], {} as ResizeObserver);
    }
  });
}

function flushMicrotasks() {
  return act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

let viewportHeight = 400;
let viewportWidth = 300;
let contentHeight = 1000;
const scrollPositions = new WeakMap<Element, number>();

function clampScroll(el: Element, value: number) {
  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  return Math.max(0, Math.min(max, value));
}

beforeEach(() => {
  observers.clear();
  viewportHeight = 400;
  viewportWidth = 300;
  contentHeight = 1000;
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("scroll-viewport") ? viewportHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("scroll-viewport") ? viewportWidth : 0;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("scroll-bar") ? viewportHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("scroll-viewport") ? contentHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("scroll-viewport") ? viewportWidth : 0;
  });
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return scrollPositions.get(this) ?? 0;
    },
    set(this: Element, v: number) {
      scrollPositions.set(this, clampScroll(this, v));
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const viewport = () => document.querySelector<HTMLElement>(".scroll-viewport")!;
const content = () => document.querySelector<HTMLElement>(".scroll-content")!;
const scrollbar = () => document.querySelector<HTMLElement>(".scroll-bar");
const thumb = () => document.querySelector<HTMLElement>(".scroll-thumb");

function thumbBottomOffset(): { offsetY: number; height: number } {
  const bar = scrollbar()!;
  const t = thumb()!;
  const height = Number.parseFloat(bar.style.getPropertyValue("--scroll-area-thumb-height"));
  const match = /translate3d\(0,\s*([\d.]+)px,\s*0\)/.exec(t.style.transform);
  return { offsetY: match ? Number.parseFloat(match[1]!) : Number.NaN, height };
}

describe("Scroller", () => {
  it("places both viewport and scrollbar thumb at the bottom on mount", async () => {
    render(
      <Scroller items={10}>
        <ol />
      </Scroller>,
    );
    await flushMicrotasks();
    expect(viewport().scrollTop).toBe(600);
    const { offsetY, height } = thumbBottomOffset();
    expect(offsetY + height).toBeCloseTo(viewportHeight, 1);
  });

  it("places a hidden thread at the bottom when entered and keeps it there if the header shrinks the viewport", async () => {
    viewportHeight = 0;
    contentHeight = 0;
    render(
      <Scroller items={10}>
        <ol />
      </Scroller>,
    );
    await flushMicrotasks();

    // Opening the thread: hidden -> visible.
    viewportHeight = 400;
    contentHeight = 1000;
    triggerResize(viewport());
    await flushMicrotasks();
    expect(viewport().scrollTop).toBe(600);

    // User scrolls up, then leaves the thread (hidden again).
    viewport().scrollTop = 100;
    fireEvent.scroll(viewport());
    viewportHeight = 0;
    contentHeight = 0;
    triggerResize(viewport());

    // Re-entering the thread resets to the bottom and marks it atBottom so a header resize keeps it pinned.
    viewportHeight = 400;
    contentHeight = 1000;
    triggerResize(viewport());
    expect(viewport().scrollTop).toBe(600);

    viewportHeight = 360;
    triggerResize(viewport());
    expect(viewport().scrollTop).toBe(640);
  });

  it("stays pinned to the bottom when content grows after sending a message (outbox replaced by taller row)", async () => {
    const { rerender } = render(
      <Scroller items={10}>
        <ol />
      </Scroller>,
    );
    await flushMicrotasks();
    expect(viewport().scrollTop).toBe(600);

    // Outbox row added (`items` 10 -> 11).
    contentHeight = 1060;
    rerender(
      <Scroller items={11}>
        <ol />
      </Scroller>,
    );
    expect(viewport().scrollTop).toBe(660);

    // Server ack replaces outbox row with a taller real message (`items` stays 11).
    // Even if the delayed scroll event from the outbox pin fires after content grew and before ResizeObserver runs,
    // `atBottom` must not be cleared.
    contentHeight = 1100;
    fireEvent.scroll(viewport());
    triggerResize(content());
    fireEvent.scroll(viewport());
    await flushMicrotasks();

    expect(viewport().scrollTop).toBe(700);
    const { offsetY, height } = thumbBottomOffset();
    expect(offsetY + height).toBeCloseTo(viewportHeight, 1);
  });

  it("does not jump back to the bottom when content grows while the user is scrolled up", async () => {
    render(
      <Scroller items={10}>
        <ol />
      </Scroller>,
    );
    await flushMicrotasks();
    viewport().scrollTop = 150;
    fireEvent.scroll(viewport());

    contentHeight = 1100;
    triggerResize(content());
    expect(viewport().scrollTop).toBe(150);
  });

  it("keeps top-anchored scrollers at the top when content grows", async () => {
    render(
      <Scroller items={10} top>
        <ol />
      </Scroller>,
    );
    await flushMicrotasks();
    expect(viewport().scrollTop).toBe(0);

    contentHeight = 1200;
    triggerResize(content());
    expect(viewport().scrollTop).toBe(0);
  });
});

const nothing = () => {};

const scrollers = [
  {
    name: "Scroller",
    element: (
      <Scroller items={10}>
        <ol />
      </Scroller>
    ),
  },
  {
    name: "FeedScroller",
    element: (
      <FeedScroller
        place={{ id: 1, at: "bottom" }}
        ready
        following
        onNearTop={nothing}
        onNearBottom={nothing}
        onBottom={nothing}
        onHidden={nothing}
        onScrolledTo={nothing}
      >
        <ol />
      </FeedScroller>
    ),
  },
];

describe.each(scrollers)("$name when the browser moves the scroll position after a resize", ({ element }) => {
  it("stays at the bottom when the phone keyboard closes and the bottom nav comes back", async () => {
    viewportHeight = 200;
    render(element);
    await flushMicrotasks();
    fireEvent.scroll(viewport());
    expect(viewport().scrollTop).toBe(800);

    // The keyboard closes: the taller viewport cuts `scrollTop` to 500. The nav takes 60px back before the scroll event.
    viewportHeight = 500;
    viewport().scrollTop = 500;
    viewportHeight = 440;
    fireEvent.scroll(viewport());
    triggerResize(viewport());
    expect(viewport().scrollTop).toBe(560);
  });

  it("stays at the bottom when rows grow and scroll anchoring moves it before the scroll event", async () => {
    render(element);
    await flushMicrotasks();
    fireEvent.scroll(viewport());

    contentHeight = 1300;
    viewport().scrollTop = 750;
    fireEvent.scroll(viewport());
    triggerResize(content());
    expect(viewport().scrollTop).toBe(900);
  });

  it("leaves a reader who scrolled up where they are when the keyboard closes", async () => {
    viewportHeight = 200;
    render(element);
    await flushMicrotasks();
    fireEvent.scroll(viewport());
    viewport().scrollTop = 300;
    fireEvent.scroll(viewport());

    viewportHeight = 440;
    triggerResize(viewport());
    expect(viewport().scrollTop).toBe(300);
  });
});
