// @vitest-environment jsdom
//
// The Threads tab holds global chat's threads and the features, which are threads like any other, in one list:
// - Without an iTrackie nothing in it is readable, features included: no rows, no thread form.
// - Threads and features interleave, most recently active first, each with when it was last posted in.
// - The + beside the Threads heading, at the top, opens the new-thread form; its optional first message is posted in the thread
//   once the server's view has it, and the thread opens.
// - What is open is remembered per device: a feature by name, a thread only if it is the same thread (ids restart
//   every game).

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isRoomChannel, type PlayerView } from "@mush2/shared";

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

import "../../src/i18n/index.ts";
import { loadThreadsTab, resolveThread, saveThreadsTab } from "../../src/threadsTab.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

const BASE_VIEW = sampleView(sampleState());

function itrackie(view: PlayerView, onChat = vi.fn(), onCreateThread = vi.fn()) {
  return <ITrackie view={view} roomLogRequest={0} onChat={onChat} onCreateThread={onCreateThread} onToggle={() => {}} quiet />;
}

const panel = () => screen.getByRole("tabpanel", { name: "Threads", hidden: true });

beforeEach(() => saveThreadsTab(null));
afterEach(() => {
  cleanup();
  saveThreadsTab(null);
});

describe("Threads tab", () => {
  it("lists no features and offers no thread without an iTrackie", async () => {
    const user = userEvent.setup();
    saveThreadsTab({ kind: "feature", feature: "botany" });
    const view: PlayerView = {
      ...BASE_VIEW,
      readChannels: BASE_VIEW.readChannels.filter(isRoomChannel),
      chatChannels: BASE_VIEW.chatChannels.filter(isRoomChannel),
    };
    render(itrackie(view));
    await user.click(screen.getByRole("tab", { name: /^Threads/ }));
    expect(within(panel()).queryByRole("list", { name: "Threads" })).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "Start a thread" })).toBeNull();
    // The remembered feature stays shut too.
    expect(panel().querySelector(".feature")).toBeNull();
    expect(within(panel()).getByText(/need an iTrackie/)).toBeTruthy();
  });

  it("interleaves features with the threads by activity, with when each was last posted in", async () => {
    const user = userEvent.setup();
    const view: PlayerView = {
      ...BASE_VIEW,
      threads: [
        { id: "th-1", name: "Old plans", createdBy: BASE_VIEW.you.id, cycle: 1 },
        { id: "th-2", name: "New plans", createdBy: BASE_VIEW.you.id, cycle: 9 },
      ],
      chat: [...BASE_VIEW.chat, { channel: "botany", seq: 0, from: "p1", text: "seeds", cycle: 5 }] as PlayerView["chat"],
    };
    render(itrackie(view));
    await user.click(screen.getByRole("tab", { name: /^Threads/ }));
    const list = within(panel()).getByRole("list", { name: "Threads" });
    const names = within(list).getAllByRole("button").map((b) => b.querySelector(".thread-name")?.textContent);
    expect(names.slice(0, 3)).toEqual(["New plans", "Botany", "Old plans"]);
    expect(within(list).getByRole("button", { name: /Botany/ }).textContent).toMatch(/Day \d+ · Cycle \d+/);
  });

  it("starts a thread from the + with a first message, posting it once the thread arrives", async () => {
    const user = userEvent.setup();
    const onChat = vi.fn();
    const onCreateThread = vi.fn();
    const view: PlayerView = { ...BASE_VIEW, threads: [] };
    const { rerender } = render(itrackie(view, onChat, onCreateThread));
    await user.click(screen.getByRole("tab", { name: /^Threads/ }));
    expect(within(panel()).queryByLabelText("Thread name")).toBeNull();
    await user.click(within(panel()).getByRole("button", { name: "Start a thread" }));
    await user.type(within(panel()).getByLabelText("Thread name"), "Repairs");
    await user.type(within(panel()).getByLabelText("First message"), "Who has a wrench?");
    await user.click(within(panel()).getByRole("button", { name: "Create thread" }));
    expect(onCreateThread).toHaveBeenCalledWith("Repairs", undefined);
    expect(onChat).not.toHaveBeenCalled();
    // The form closes and clears.
    expect(within(panel()).queryByLabelText("Thread name")).toBeNull();

    const made: PlayerView = { ...view, threads: [{ id: "th-4", name: "Repairs", createdBy: view.you.id, cycle: 2 }] };
    rerender(itrackie(made, onChat, onCreateThread));
    expect(onChat).toHaveBeenCalledWith("th-4", "Who has a wrench?");
    expect(screen.getByRole("heading", { name: "Repairs" })).toBeTruthy();
    expect(loadThreadsTab()).toEqual({ kind: "thread", id: "th-4", by: view.you.id, cycle: 2 });
  });

  it("creates a thread with no first message without posting", async () => {
    const user = userEvent.setup();
    const onChat = vi.fn();
    const view: PlayerView = { ...BASE_VIEW, threads: [] };
    const { rerender } = render(itrackie(view, onChat));
    await user.click(screen.getByRole("tab", { name: /^Threads/ }));
    await user.click(within(panel()).getByRole("button", { name: "Start a thread" }));
    await user.type(within(panel()).getByLabelText("Thread name"), "Quiet{Enter}");
    rerender(itrackie({ ...view, threads: [{ id: "th-1", name: "Quiet", createdBy: view.you.id, cycle: 1 }] }, onChat));
    expect(onChat).not.toHaveBeenCalled();
  });
});

describe("remembered open item", () => {
  const thread = { id: "th-3" as const, createdBy: "p1", cycle: 5 };

  it("keeps a feature as its plain name, readable by older saves", () => {
    saveThreadsTab({ kind: "feature", feature: "research" });
    expect(localStorage.getItem("mush2.featureTab")).toBe("research");
    expect(loadThreadsTab()).toEqual({ kind: "feature", feature: "research" });
  });

  it("reopens a thread only if it is the same one", () => {
    saveThreadsTab({ kind: "thread", id: "th-3", by: "p1", cycle: 5 });
    const saved = loadThreadsTab();
    expect(resolveThread(saved, [thread])).toBe(thread);
    // Another game's th-3: someone else started it, or at another cycle.
    expect(resolveThread(saved, [{ ...thread, createdBy: "p2" }])).toBeUndefined();
    expect(resolveThread(saved, [{ ...thread, cycle: 1 }])).toBeUndefined();
  });

  it("ignores what it can't read", () => {
    localStorage.setItem("mush2.featureTab", "{nope");
    expect(loadThreadsTab()).toBeNull();
  });
});
