// @vitest-environment jsdom
//
// Watching another room through its camera (Watchman, #713): the picker, the room view, both rooms in the Room tab, and
// messages signed by the camera.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAction, CAMERA_EQUIPMENT, cameraEquipmentId, logPublic, roomChannel, sendChat, viewFor, type Action, type GameState, type PlayerView, type RoomId } from "@mush2/shared";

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

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { CAMERA_ICON } from "../../src/art/assets.ts";
import { sampleState } from "../../src/designKit/sampleView.ts";
import { freshIn } from "../../src/announce.ts";
import { cameraView } from "../../src/cameraView.ts";
import { GameView } from "../../src/GameView.tsx";
import type { RoomViewProps } from "../../src/iso/roomViewProps.ts";
import { senderName } from "../../src/hud/chatSender.ts";
import { InspectPanel } from "../../src/hud/InspectPanel.tsx";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { optionsOn } from "../../src/hud/targets.ts";
import { collapseWatch } from "../../src/hud/WatchDialog.tsx";

/** What the room view was last given; it draws nothing here, having no ship layout to load. */
const room = vi.hoisted(() => ({ props: null as RoomViewProps | null }));
vi.mock("../../src/iso/RoomView.tsx", () => ({
  RoomView: (props: RoomViewProps) => {
    room.props = props;
    return null;
  },
}));
vi.mock(import("../../src/iso/shipLayout.ts"), async (original) => ({ ...(await original()), useShipLayout: () => ({ rooms: [], sheets: {} }) as never }));

afterEach(cleanup);

const HOME: RoomId = "LABORATORY";
const AWAY: RoomId = "REFECTORY";
const BROKEN: RoomId = "COMMAND_CENTER";
const ok = (r: { ok: true; state: GameState } | { ok: false; error: string }): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

/** You at HOME with one crewmate; another at AWAY. Cameras in both, and a broken one in BROKEN. */
function ship(): { s: GameState; me: string; mate: string; other: string } {
  const s = structuredClone(sampleState());
  const [you, mate, other] = s.players.filter((p) => p.alive);
  for (const p of s.players) p.room = "NEXUS_ROOM" as RoomId;
  you!.room = mate!.room = HOME;
  other!.room = AWAY;
  you!.skills = ["watchman"];
  you!.statuses = [];
  delete you!.current;
  s.fires = [];
  for (const room of [HOME, AWAY, BROKEN]) {
    s.equipment[room] = [...(s.equipment[room] ?? []).filter((e) => e.type !== CAMERA_EQUIPMENT), { id: cameraEquipmentId(room), type: CAMERA_EQUIPMENT, ...(room === BROKEN && { broken: true }) }];
  }
  return { s, me: you!.id, mate: mate!.id, other: other!.id };
}

const watching = () => {
  const c = ship();
  return { ...c, s: ok(applyAction(c.s, c.me, { type: "watch", room: AWAY })) };
};
const draw = (ui: React.ReactElement) => render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
const doublePress = (el: HTMLElement) => {
  fireEvent.click(el);
  fireEvent.click(el);
};
const inspectSelf = (view: PlayerView, onAction: (a: Action) => void) => draw(<InspectPanel view={view} target={{ kind: "player", id: view.you.id }} onAction={onAction as never} />);

describe("the camera picker", () => {
  it("is one button that opens a dialog of rooms, broken cameras disabled, and one press watches", async () => {
    const { s, me } = ship();
    const onAction = vi.fn();
    inspectSelf(viewFor(s, me), onAction);
    doublePress(screen.getByRole("button", { name: /Watch a camera/ }));
    expect(onAction).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    const broken = within(dialog).getByRole("button", { name: /Bridge/ });
    expect(broken.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(broken);
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: /Refectory/ }));
    expect(onAction).toHaveBeenCalledWith({ type: "watch", room: AWAY });
  });

  it("is a disabled button when the camera here is broken, or there is no other", () => {
    const { s, me } = ship();
    const lacksOf = (st: GameState) => collapseWatch(viewFor(st, me).actions).options.filter((o) => o.action.type === "watch").map((o) => o.lacks);
    expect(lacksOf(s)).toEqual([[]]);
    s.equipment[HOME]!.find((e) => e.type === CAMERA_EQUIPMENT)!.broken = true;
    expect(lacksOf(s)).toEqual([["broken"]]);
    s.equipment[HOME]!.find((e) => e.type === CAMERA_EQUIPMENT)!.broken = false;
    for (const room of Object.keys(s.equipment)) if (room !== HOME) s.equipment[room] = s.equipment[room]!.filter((e) => e.type !== CAMERA_EQUIPMENT);
    expect(lacksOf(s)).toEqual([["noOtherCamera"]]);
  });
});

describe("the game while watching", () => {
  it("puts Stop watching first, where the phone's one row of actions shows it", () => {
    const { s, me } = watching();
    expect(optionsOn(viewFor(s, me), { kind: "player", id: me })[0]?.action).toEqual({ type: "stop_watching" });
  });

  it("shows the watched room, not yours, with Stop watching at hand", () => {
    const { s, me, mate, other } = watching();
    const send = vi.fn(() => true);
    const view = viewFor(s, me);
    const { container } = draw(<GameView view={view} send={send as never} onLeave={() => {}} />);
    expect(container.querySelector(".room-title h2")?.textContent).toBe("Refectory");
    expect(container.querySelector(`.room-icons img[src="${CAMERA_ICON}"]`)).toBeTruthy();
    const people = container.querySelector('[data-group="people"]')!.textContent!;
    const nameOf = (id: string) => i18n.t(`characters.${view.players.find((p) => p.id === id)!.character}`, { defaultValue: "" });
    expect(container.querySelectorAll('[data-group="people"] button')).toHaveLength(1);
    expect(people).not.toBe("");
    if (nameOf(other)) expect(people).toContain(nameOf(other));
    if (nameOf(mate)) expect(people).not.toContain(nameOf(mate));
    // Doors there can't be walked through.
    for (const b of container.querySelectorAll('[data-group="exits"] button')) expect(b.getAttribute("aria-disabled")).toBe("true");
    doublePress(screen.getByRole("button", { name: /Stop watching/ }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "action", action: { type: "stop_watching" } }));
  });

  it("doesn't let you through a door there, even to a room yours also leads to", () => {
    const { s, me } = watching();
    s.players.find((p) => p.id === me)!.mp = 10;
    const view = viewFor(s, me);
    const moves = view.actions.flatMap((o) => (o.action.type === "move" ? [o.action.to] : []));
    expect(moves.length).toBeGreaterThan(0);
    // As if both rooms led to the same place.
    const there = { ...view, watching: { ...view.watching!, doors: view.doors } };
    expect(cameraView(there, there.watching).actions.some((o) => o.action.type === "move")).toBe(false);
    const send = vi.fn(() => true);
    draw(<GameView view={there} send={send as never} onLeave={() => {}} />);
    const shown = room.props!;
    expect(shown.room.id).toBe(AWAY);
    expect([...shown.you.reachable]).toEqual([]);
    shown.on.move(moves[0]!);
    expect(send).not.toHaveBeenCalled();
    cleanup();
    draw(<GameView view={viewFor(ok(applyAction(s, me, { type: "stop_watching" })), me)} send={send as never} onLeave={() => {}} />);
    expect([...room.props!.you.reachable].sort()).toEqual([...moves].sort());
  });

  it("offers no Rename on your own item there", () => {
    const { s, me } = watching();
    s.items.push({ id: "mine", type: "support_drone", owner: me, at: { kind: "room", id: AWAY } } as never);
    const view = viewFor(s, me);
    const item = view.watching!.roomItems.find((i) => i.id === "mine")!;
    expect(item.owner).toBe(me);
    const { container } = draw(<GameView view={view} send={(() => true) as never} onLeave={() => {}} />);
    fireEvent.click(container.querySelector<HTMLElement>('[data-item="mine"], [data-id="mine"]') ?? screen.getAllByRole("button", { name: /drone/i })[0]!);
    expect(container.querySelector(".inspect-head-name strong")?.textContent).toMatch(/drone/i);
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
  });

  it("selects what is in the watched room, and goes back to yourself when watching ends", () => {
    const { s, me } = watching();
    const ui = (st: GameState) => (
      <I18nextProvider i18n={i18n}>
        <GameView view={viewFor(st, me)} send={(() => true) as never} onLeave={() => {}} />
      </I18nextProvider>
    );
    const { container, rerender } = render(ui(s));
    const heading = () => container.querySelector(".inspect-head-name strong")?.textContent;
    const mine = heading();
    fireEvent.click(container.querySelector<HTMLElement>('[data-group="people"] button')!);
    expect(heading()).not.toBe(mine);
    rerender(ui(ok(applyAction(s, me, { type: "stop_watching" }))));
    expect(container.querySelector(".room-title h2")?.textContent).toBe("Laboratory");
    expect(heading()).toBe(mine);
  });
});

describe("the Room tab while watching", () => {
  const trackie = (view: PlayerView, onChat = vi.fn()) => {
    const channels = { onCreate() {}, onInvite() {}, onLeave() {}, onRename() {} };
    const r = draw(<ITrackie view={view} onChat={onChat} onCreateThread={(() => undefined) as never} onToggle={() => {}} channels={channels as never} roomLogRequest={0} />);
    return { ...r, onChat };
  };

  it("reads and posts in the watched room, and switches to your own and back", () => {
    const c = watching();
    let s = structuredClone(c.s);
    logPublic(s, AWAY, "shipDestroyed");
    s = ok(sendChat(s, c.other, roomChannel(AWAY), "refectory talk"));
    s = ok(sendChat(s, c.mate, roomChannel(HOME), "lab talk"));
    const { onChat, container } = trackie(viewFor(s, c.me));
    const feed = () => container.querySelector('[role="log"]')!.textContent;
    expect(feed()).toContain("refectory talk");
    expect(feed()).not.toContain("lab talk");
    const say = (text: string) => {
      const box = container.querySelector<HTMLTextAreaElement>("textarea")!;
      fireEvent.change(box, { target: { value: text } });
      fireEvent.submit(box.closest("form")!);
    };
    say("hello");
    expect(onChat).toHaveBeenLastCalledWith(roomChannel(AWAY), "hello");
    fireEvent.click(screen.getByRole("button", { name: /Your room/ }));
    expect(feed()).toContain("lab talk");
    expect(feed()).not.toContain("refectory talk");
    say("hi");
    expect(onChat).toHaveBeenLastCalledWith(roomChannel(HOME), "hi");
    fireEvent.click(screen.getByRole("button", { name: /^Refectory/ }));
    expect(feed()).toContain("refectory talk");
  });

  it("names the real sender when the view does, as an all-seeing replay's", () => {
    const names = { equipment: () => "Camera", character: (c: string) => c } as never;
    expect(senderName({ from: "p0", viaCamera: true }, "chun", names)).toBe("chun");
    expect(senderName({ from: null, viaCamera: true }, undefined, names)).toBe("Camera");
    expect(senderName({ from: "p0" }, "chun", names)).toBe("chun");
  });

  it("announces the attack that ends the watching, however much was heard there", () => {
    const c = watching();
    const s = structuredClone(c.s);
    const { seen } = freshIn(null, viewFor(s, c.me));
    for (let i = 0; i < 5; i++) logPublic(s, AWAY, "shipDestroyed");
    const heard = freshIn(seen, viewFor(s, c.me));
    expect(heard.log.map((e) => e.room)).toEqual(Array(5).fill(AWAY));
    const hit = viewFor(ok(applyAction(s, c.mate, { type: "punch", target: c.me })), c.me);
    expect(hit.watching).toBeNull();
    const log = freshIn(heard.seen, hit).log;
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((e) => e.room !== AWAY)).toBe(true);
  });

  it("signs a message sent through the camera with the camera, for its readers and its sender", () => {
    const c = watching();
    const s = ok(sendChat(c.s, c.me, roomChannel(AWAY), "I see you"));
    for (const id of [c.other, c.me]) {
      const { container, unmount } = trackie(viewFor(s, id));
      const row = [...container.querySelectorAll("li.entry")].find((li) => li.textContent?.includes("I see you"))!;
      expect(row.querySelector("strong")?.textContent).toBe("Camera");
      expect(row.querySelector("img.entry-camera")?.getAttribute("src")).toBe(CAMERA_ICON);
      expect(row.querySelector(".entry-avatar")).toBeNull();
      unmount();
    }
  });
});
