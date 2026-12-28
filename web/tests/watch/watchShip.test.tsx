// @vitest-environment jsdom
//
// The page watching a ship (#846): what it shows for each thing the feed can say, that it is read-only, and that the
// connection asks only for what a spectator may.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, fullViewFor, type GameServerMessage, type PlayerView, publicSpectatorView, seatStarts, SPECTATE_CLOSE, startGame, TOO_MANY_SOCKETS_CLOSE } from "@mush2/shared";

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

class FakeSocket extends EventTarget {
  readyState = 0;
  sent: { type: string }[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(JSON.parse(data));
    return true;
  }
  reconnect() {}
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  get(msg: GameServerMessage) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(msg) }));
  }
  drop(code: number, reason = "") {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close", { code, reason }));
  }
}

const sockets: FakeSocket[] = [];
vi.mock("../../src/net.ts", async (original) => ({
  ...(await original<typeof import("../../src/net.ts")>()),
  spectatorSocket: () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  },
}));

import { DeathNotice } from "../../src/hud/DeathNotice.tsx";
import { loadGameLocale } from "../../src/i18n/index.ts";
import WatchShipPage from "../../src/watch/WatchShipPage.tsx";
import { useSpectator } from "../../src/watch/useSpectator.ts";

await loadGameLocale();

const DELAY = 24 * 60 * 60 * 1000;
const state = startGame({
  seats: ["chun", "hua", "paola"].map((character, i) => ({ id: `p${i}`, name: `Player ${i}`, isBot: false, character: character as "chun" })),
  config: DEFAULT_CONFIG,
  seed: 846,
  rulesVersion: "test",
});
const room = state.players[0]!.room;
for (const p of state.players) p.room = room;
const view = publicSpectatorView(fullViewFor(state, seatStarts(state)), room) as PlayerView;

const status = (s: "watching" | "too_young" | "no_room"): GameServerMessage => ({ type: "spectator", status: s, delayMs: DELAY });
const full = (seq = 1): GameServerMessage => ({ type: "view", seq, view, cheatsAllowed: false, botSpawning: false, now: Date.now() - DELAY, nextCycleAt: null, botsPaused: null });
const LATE = "You are watching 8 cycles behind (24 hours).";

beforeEach(() => {
  sockets.length = 0;
});
afterEach(cleanup);

function open() {
  const router = createMemoryRouter([{ path: "/watch/:id", element: <WatchShipPage /> }], { initialEntries: ["/watch/ship-1"] });
  const { container } = render(<RouterProvider router={router} />);
  return { container, socket: sockets.at(-1)! };
}
const says = (socket: FakeSocket, ...msgs: GameServerMessage[]) => act(() => msgs.forEach((m) => socket.get(m)));

describe("watching a ship", () => {
  it("shows the view read-only, always with how late it is", () => {
    const { container, socket } = open();
    expect(container.querySelector(".system-panel .loading")).not.toBeNull();
    act(() => socket.open());
    says(socket, status("watching"), full());
    expect(container.querySelector("main.game")).not.toBeNull();
    expect(screen.getByText(LATE)).toBeTruthy();
    for (const gone of [".chat-input", ".self-hud", ".notes-overlay", ".peek-bar", ".inspect-actions button"]) expect(container.querySelector(gone), gone).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("tab", { name: /Search|Private/ })).toBeNull();
    expect(socket.sent).toEqual([]);
  });

  it("puts a notice in place of the view while no room has several players, then goes back to it", () => {
    const { container, socket } = open();
    act(() => socket.open());
    says(socket, status("watching"), full());
    says(socket, status("no_room"));
    expect(container.querySelector("main.game")).toBeNull();
    expect(container.textContent).toContain("No room has several players");
    expect(screen.getByText(LATE)).toBeTruthy();
    says(socket, status("watching"), full(2));
    expect(container.querySelector("main.game")).not.toBeNull();
  });

  it("says a young ship can't be watched yet, and from when", () => {
    const { container, socket } = open();
    act(() => socket.open());
    says(socket, status("too_young"));
    const panel = container.querySelector(".system-panel")!;
    expect(panel.textContent).toContain("once it is 8 cycles old (24 hours)");
    expect(panel.querySelector('[role="status"]')).not.toBeNull();
    expect(panel.querySelector("a")?.getAttribute("href")).toBe("/watch");
  });

  it("keeps the view when the connection is lost, and says it is reconnecting", () => {
    vi.useFakeTimers();
    try {
      const { container, socket } = open();
      act(() => socket.open());
      says(socket, status("watching"), full());
      act(() => socket.drop(1006));
      act(() => void vi.advanceTimersByTime(1000));
      expect(container.querySelector("main.game")).not.toBeNull();
      expect(screen.getByText("Reconnecting…")).toBeTruthy();
      expect(socket.closed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("links to the replay when the game ends", () => {
    const { container, socket } = open();
    act(() => socket.open());
    says(socket, status("watching"), full());
    act(() => socket.drop(SPECTATE_CLOSE, "ended"));
    expect(container.querySelector("main.game")).toBeNull();
    expect(screen.getByRole("link", { name: "Watch the replay" }).getAttribute("href")).toBe("/replay/ship-1");
    expect(socket.closed).toBe(true);
  });

  it("asks a signed-out visitor to sign in", () => {
    const { container, socket } = open();
    act(() => socket.drop(SPECTATE_CLOSE, "sign_in_required"));
    expect(container.querySelector(".system-panel")!.contains(screen.getByRole("alert"))).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("Sign in to watch this ship.");
    expect(screen.getAllByRole("button").length).toBe(2);
  });

  it.each([
    [SPECTATE_CLOSE, "full"],
    [SPECTATE_CLOSE, "a reason from a newer server"],
    [TOO_MANY_SOCKETS_CLOSE, ""],
  ])("says so and offers another try (%i %s)", (code, reason) => {
    const { container } = open();
    act(() => sockets.at(-1)!.drop(code, reason));
    expect(screen.getByRole("alert").textContent).not.toBe("");
    const before = sockets.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(sockets.length).toBe(before + 1);
    expect(container.querySelector(".system-panel .loading")).not.toBeNull();
  });
});

describe("older chat pages", () => {
  function Pages() {
    const { chatPages } = useSpectator("ship-1");
    return <button type="button" onClick={() => chatPages.request("global", 0)}>{chatPages.get("global", 0)?.length ?? "none"}</button>;
  }

  it("are asked for only once the server has let the socket in, and again after a reconnect", () => {
    render(<Pages />);
    const socket = sockets.at(-1)!;
    act(() => socket.open());
    fireEvent.click(screen.getByRole("button"));
    // The server would drop it: it still checks who this is.
    expect(socket.sent).toEqual([]);
    says(socket, status("watching"));
    expect(socket.sent).toEqual([{ type: "chatPage", channel: "global", page: 0 }]);
    act(() => socket.drop(1006));
    act(() => socket.open());
    says(socket, status("watching"));
    expect(socket.sent).toHaveLength(2);
    says(socket, { type: "chatPage", channel: "global", page: 0, messages: [] });
    expect(screen.getByRole("button").textContent).toBe("0");
  });
});

describe("the death view's link (#846)", () => {
  const notice = (watchId?: string) => {
    const router = createMemoryRouter([{ path: "/", element: <DeathNotice view={view} watchId={watchId} /> }]);
    render(<RouterProvider router={router} />);
  };
  it("goes to the player's own ship, and only where there is one to watch", () => {
    notice("ship-1");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/watch/ship-1");
    cleanup();
    notice();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
