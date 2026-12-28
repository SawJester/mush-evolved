// @vitest-environment jsdom
//
// The phone's back button (#847): each press goes up one level on the panel on screen, using one extra history entry
// that is there only while there is a level to go up. Closing something another way leaves no extra press behind, and
// forward never reopens anything.

import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyInput, createChannel, ITRACKIE_ITEM, viewFor, type PlayerView } from "@mush2/shared";

const media = vi.hoisted(() => {
  const media = { mobile: true };
  window.matchMedia = (query: string) =>
    ({ get matches() { return query === "(max-width: 1023px)" && media.mobile; }, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  return media;
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { GameView } from "../../src/GameView.tsx";
import { type BackStep, leaveBackEntry, useBackButton } from "../../src/hud/backButton.ts";
import { giveItems, SAMPLE_SEAT, sampleState, sampleView } from "../../src/designKit/sampleView.ts";
import { loadThreadsTab, saveThreadsTab } from "../../src/threadsTab.ts";

/** Lets the hook's timer and jsdom's asynchronous history run. */
const settle = async () => {
  // Rounds, not a fixed time: each lets one more step run (a pop, a render, Base UI's frame before it unmounts a closed
  // dialog), however slow the machine is.
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
};
const back = async () => {
  act(() => history.back());
  await settle();
};
const forward = async () => {
  act(() => history.forward());
  await settle();
};
/** Which test's page we are on: "game" (its own entry), "game+" (the back entry), or "before" (left the game). */
const at = () => {
  const s = history.state as { page?: string; mush2BackEntry?: boolean } | null;
  return `${s?.page}${s?.mush2BackEntry ? "+" : ""}`;
};

beforeEach(() => {
  media.mobile = true;
  saveThreadsTab(null);
  history.pushState({ page: "before" }, "", "/");
  history.pushState({ page: "game" }, "", "/play");
});
afterEach(async () => {
  cleanup();
  await settle();
  saveThreadsTab(null);
});

describe("useBackButton", () => {
  function setup(levels: number) {
    const state = { levels, runs: 0 };
    let rerender = () => {};
    const step: BackStep = () => {
      state.runs++;
      state.levels--;
      rerender();
    };
    function Harness() {
      useBackButton("room", { room: state.levels > 0 ? step : null, inspect: null }, true);
      return null;
    }
    const r = render(<Harness />);
    rerender = () => r.rerender(<Harness />);
    const set = async (n: number) => {
      state.levels = n;
      rerender();
      await settle();
    };
    return { state, set };
  }

  it("runs a step per press, then leaves", async () => {
    const { state } = setup(2);
    await settle();
    expect(at()).toBe("game+");
    await back();
    expect([state.runs, at()]).toEqual([1, "game+"]);
    await back();
    expect([state.runs, at()]).toEqual([2, "game"]);
    await back();
    expect([state.runs, at()]).toEqual([2, "before"]);
  });

  it("leaves no press behind after repeated opening and closing another way", async () => {
    const { state, set } = setup(0);
    for (let i = 0; i < 3; i++) {
      await set(1);
      expect(at()).toBe("game+");
      await set(0);
      expect(at()).toBe("game");
    }
    await back();
    expect([state.runs, at()]).toEqual([0, "before"]);
  });

  it("reopens nothing on forward", async () => {
    const { state } = setup(1);
    await settle();
    await back();
    await forward();
    expect([state.runs, state.levels, at()]).toEqual([1, 0, "game"]);
  });

  it("drops an entry left by a reload when there is nothing to go up from", async () => {
    history.pushState({ page: "game", mush2BackEntry: true }, "");
    setup(0);
    await settle();
    expect(at()).toBe("game");
  });

  it("takes the entry away before leaving the game, without running the step", async () => {
    const { state } = setup(1);
    await settle();
    act(() => leaveBackEntry(() => history.replaceState({ page: "lobby" }, "", "/")));
    await settle();
    expect([state.runs, at()]).toEqual([0, "lobby"]);
    await back();
    expect(at()).toBe("before");
  });

  it("is the same location to React Router", async () => {
    const seen = new Set<string>();
    function Probe() {
      const l = useLocation();
      seen.add(`${l.pathname} ${l.key}`);
      return null;
    }
    render(<BrowserRouter><Probe /></BrowserRouter>);
    const { state } = setup(1);
    await settle();
    await back();
    expect(state.runs).toBe(1);
    expect(seen.size).toBe(1);
    expect((history.state as { idx: number }).idx).toBe(0);
  });
});

describe("the phone's back button in the game", () => {
  const BASE = sampleView(giveItems(sampleState(), ["blaster"]));
  const VIEW: PlayerView = {
    ...BASE,
    threads: [{ id: "th-1", name: "Old plans", createdBy: BASE.you.id, cycle: 1 }],
    privateChannels: [{ id: "pc-1", name: "Den", createdBy: BASE.you.id, members: [BASE.you.id] }] as unknown as PlayerView["privateChannels"],
  };
  const game = async (view = VIEW) => {
    const r = render(<GameView view={view} send={() => {}} onLeave={() => {}} />);
    await settle();
    return r;
  };
  const nav = async (name: RegExp) => {
    await userEvent.click(within(document.querySelector<HTMLElement>(".bottom-nav")!).getByRole("button", { name }));
    await settle();
  };
  const inventoryToggle = () => document.querySelector<HTMLElement>(".inventory-overlay .inventory-toggle")!;
  const inspected = () => document.querySelector(".inspect-head-name strong")!.textContent;
  const deselectButton = () => document.querySelector(".inspect .dialog-header-close");
  const pickBlaster = async () => {
    await userEvent.click(inventoryToggle());
    await userEvent.click(within(document.querySelector<HTMLElement>(".inventory-overlay")!).getAllByRole("button", { name: /Blaster/ })[0]!);
    await settle();
  };

  it("closes the room's overlay, then deselects, then is the browser's", async () => {
    await game();
    const you = inspected();
    expect(deselectButton()).toBeNull();
    await pickBlaster();
    expect(inspected()).toBe("Blaster");
    expect(deselectButton()).not.toBeNull();
    expect(inventoryToggle().getAttribute("aria-expanded")).toBe("true");
    await back();
    expect(inventoryToggle().getAttribute("aria-expanded")).toBe("false");
    expect(inspected()).toBe("Blaster");
    await back();
    expect(inspected()).toBe(you);
    expect(at()).toBe("game");
  });

  it("deselects on Inspect, staying there", async () => {
    await game();
    const you = inspected();
    await pickBlaster();
    await nav(/Inspect/);
    await back();
    expect(inspected()).toBe(you);
    expect(at()).toBe("game");
    expect(within(document.querySelector<HTMLElement>(".bottom-nav")!).getByRole("button", { name: /Inspect/ }).getAttribute("aria-current")).toBe("page");
  });

  it("goes from a thread restored on reload to the list, only while it is on screen", async () => {
    saveThreadsTab({ kind: "thread", id: "th-1", by: BASE.you.id, cycle: 1 });
    await game();
    expect(at()).toBe("game");
    await nav(/iTrackie/);
    expect(at()).toBe("game"); // the Room tab
    await userEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    await settle();
    expect(at()).toBe("game+");
    await nav(/Room/);
    expect(at()).toBe("game");
    await nav(/iTrackie/);
    await back();
    expect(loadThreadsTab()).toBeNull();
    expect(screen.getByRole("tab", { name: /^Threads/ }).getAttribute("aria-selected")).toBe("true");
    expect(at()).toBe("game");
  });

  it("goes from a channel's plan to its messages, then to the channel list", async () => {
    const s = sampleState();
    s.preselection = false;
    if (!s.items.some((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === SAMPLE_SEAT)) {
      s.items.push({ id: "it-itrackie-back", type: ITRACKIE_ITEM, at: { kind: "player", id: SAMPLE_SEAT }, owner: SAMPLE_SEAT });
    }
    const made = createChannel(s, SAMPLE_SEAT, "Den", []);
    if (!made.ok) throw new Error(made.error);
    const channel = made.state.channels[0]!.id;
    const posted = applyInput(made.state, { type: "postPlan", by: SAMPLE_SEAT, plan: { channel, room: "REFECTORY", purpose: "meal", slots: [{ kind: "onCall" }] } });
    if (!posted.ok) throw new Error(posted.error);
    await game(viewFor(posted.state, SAMPLE_SEAT));
    await nav(/iTrackie/);
    await userEvent.click(screen.getByRole("tab", { name: /^Private/ }));
    await userEvent.click(within(screen.getByRole("tabpanel", { name: /Private/ })).getByRole("button", { name: /Den/ }));
    await userEvent.click(screen.getByRole("button", { name: "Channel options" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Plan" }));
    await settle();
    const title = () => document.querySelector(".itrackie-title")!.textContent;
    expect(title()).toBe("Den – Plan");
    await back();
    expect([title(), at()]).toEqual(["Den", "game+"]);
    await back();
    expect(title()).toMatch(/Private/);
    expect(at()).toBe("game");
  });

  it("goes from a private channel to the list", async () => {
    await game();
    await nav(/iTrackie/);
    await userEvent.click(screen.getByRole("tab", { name: /^Private/ }));
    await userEvent.click(within(screen.getByRole("tabpanel", { name: /Private/ })).getByRole("button", { name: /Den/ }));
    await settle();
    expect(at()).toBe("game+");
    await back();
    expect(document.querySelector(".itrackie-title")!.textContent).toMatch(/Private/);
    expect(at()).toBe("game");
  });

  it("does nothing on desktop", async () => {
    media.mobile = false;
    await game();
    await userEvent.click(screen.getAllByRole("button", { name: /Blaster/ })[0]!);
    await settle();
    expect(inspected()).toBe("Blaster");
    expect(at()).toBe("game");
  });
});
