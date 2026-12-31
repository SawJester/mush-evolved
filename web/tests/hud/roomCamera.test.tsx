// @vitest-environment jsdom
//
// #652: Replay room camera view (observer mode) — RoomOccupants list in both all-seeing and room-public modes,
// selection/deselection & target leaving/dying, InventoryPanel hiding Carried zone, generic hidden-item tooltip in
// replay views, CrewBar room-public anonymous Mush count, and GameView hiding all "you" surfaces.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fullViewFor, roomViewFor, replayPlayerNames, seatStarts, startGame, DEFAULT_CONFIG, type GameSetup, type PlayerView, type Reveal, withSeatNames } from "@mush2/shared";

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
import { bustIcon } from "../../src/art/assets.ts";
import { CrewBar, crewProps } from "../../src/hud/CrewBar.tsx";
import { InventoryPanel } from "../../src/hud/InventoryPanel.tsx";
import { ItemAttrIcons } from "../../src/hud/ItemAttrIcons.tsx";
import { ReplayHudProvider, type ReplayHud } from "../../src/hud/replayHud.tsx";
import { RoomOccupants } from "../../src/hud/RoomOccupants.tsx";
import { resolveTarget } from "../../src/hud/targets.ts";
import { GameView } from "../../src/GameView.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const setup: GameSetup = {
  seats: [
    { id: "p0", name: "Alice", isBot: false, character: "chun" },
    { id: "p1", name: "Bob", isBot: false, character: "hua" },
    { id: "p2", name: "BotCarl", isBot: true, character: "ian" },
    { id: "p3", name: "Dana", isBot: false, character: "paola" },
  ],
  config: { ...DEFAULT_CONFIG, manualCycles: true },
  seed: 652,
  rulesVersion: "test",
};

function makeRoomCamera(room: string, allSeeing: boolean) {
  const state = startGame(setup);
  const full = fullViewFor(state, seatStarts(state));
  // Put p0 (human or mush), p1, p2 in `room`, and p3 elsewhere.
  const placed = {
    ...full,
    players: full.players.map((p) => ({
      ...p,
      room: p.id === "p3" ? (room === "BRIDGE" ? "LABORATORY" : "BRIDGE") : room,
    })),
    items: [
      {
        id: "i-hid",
        type: "cooked_ration" as const,
        at: { kind: "room" as const, id: room },
        hiddenBy: "p0",
      },
      {
        id: "i-vis",
        type: "cooked_ration" as const,
        at: { kind: "room" as const, id: room },
      },
    ],
  };
  const names = Object.fromEntries(setup.seats.map((s) => [s.id, { name: s.name }]));
  const { view, reveal } = withSeatNames(roomViewFor(placed, room, allSeeing), placed, names);
  const playerNames = replayPlayerNames(placed, names);
  const replayHud: ReplayHud = {
    reveal,
    playerNames,
    channels: view.privateChannels,
    characterOf: (id) => view.players.find((p) => p.id === id)?.character,
    jump: () => {},
  };
  return { view: view as unknown as PlayerView, reveal, replayHud, placed };
}

describe("RoomOccupants (#652)", () => {
  it("shows empty message when nobody is in the room", () => {
    const { view, replayHud } = makeRoomCamera("ALPHA_BAY", true);
    const empty: PlayerView = { ...view, players: view.players.map((p) => ({ ...p, room: "BRIDGE" })) };
    render(
      <ReplayHudProvider value={replayHud}>
        <RoomOccupants view={empty} onSelect={() => {}} />
      </ReplayHudProvider>,
    );
    expect(screen.getByText("Nobody is in this room.")).toBeTruthy();
  });

  it("all-seeing mode shows bust, moderated player name (falling back to character name for bots), role name, and accessible character name", () => {
    const { view, replayHud } = makeRoomCamera("BRIDGE", true);
    const onSelect = vi.fn();
    render(
      <ReplayHudProvider value={replayHud}>
        <RoomOccupants view={view} onSelect={onSelect} />
      </ReplayHudProvider>,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    // Human player p0 ("Alice", Chun): shows moderated player name, character in aria-label, bust icon.
    const aliceBtn = buttons.find((b) => b.textContent?.includes("Alice"))!;
    expect(aliceBtn).toBeTruthy();
    expect(aliceBtn.getAttribute("aria-label")).toContain("Chun");
    expect(aliceBtn.querySelector("img")?.getAttribute("src")).toBe(bustIcon("chun"));
    // Bot p2 (Ian): falls back to character name ("Ian"), not "BotCarl".
    const ianBtn = buttons.find((b) => b.textContent?.includes("Ian"))!;
    expect(ianBtn).toBeTruthy();
    expect(ianBtn.textContent).not.toContain("BotCarl");
    fireEvent.click(aliceBtn);
    expect(onSelect).toHaveBeenCalledWith({ kind: "player", id: "p0" });
  });

  it("room public mode shows bust, character name on top, and moderated player name on bottom (omitted for bots)", () => {
    const { view, replayHud } = makeRoomCamera("BRIDGE", false);
    render(
      <ReplayHudProvider value={replayHud}>
        <RoomOccupants view={view} onSelect={() => {}} />
      </ReplayHudProvider>,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    const chunBtn = buttons.find((b) => b.querySelector(".room-occupant-name")?.textContent?.includes("Chun"))!;
    expect(chunBtn.querySelector(".room-occupant-sub")?.textContent).toBe("Alice");
    // Bot p2 (Ian): no subtitle.
    const ianBtn = buttons.find((b) => b.querySelector(".room-occupant-name")?.textContent?.includes("Ian"))!;
    expect(ianBtn.querySelector(".room-occupant-sub")).toBeNull();
  });
});

describe("resolveTarget in observer mode (#652)", () => {
  it("rejects placeholder you and clears a player who leaves the room or dies", () => {
    const { view } = makeRoomCamera("BRIDGE", false);
    expect(resolveTarget(view, { kind: "player", id: view.you.id }, true)).toBeNull();
    expect(resolveTarget(view, { kind: "player", id: "p0" }, true)?.kind).toBe("player");
    // Player p3 is in another room -> null in observer mode.
    expect(resolveTarget(view, { kind: "player", id: "p3" }, true)).toBeNull();
    // Player p0 dies -> null in observer mode.
    const deadView: PlayerView = { ...view, players: view.players.map((p) => (p.id === "p0" ? { ...p, alive: false } : p)) };
    expect(resolveTarget(deadView, { kind: "player", id: "p0" }, true)).toBeNull();
  });
});

describe("InventoryPanel & ItemAttrIcons in observer/replay mode (#652)", () => {
  it("hides the personal Carried zone when observer is true", () => {
    const { view, replayHud } = makeRoomCamera("BRIDGE", true);
    const { container } = render(
      <ReplayHudProvider value={replayHud}>
        <InventoryPanel view={view} selected={null} onAction={() => {}} onSelect={() => {}} observer />
      </ReplayHudProvider>,
    );
    expect(container.querySelector('[data-zone="room"]')).not.toBeNull();
    expect(container.querySelector('[data-zone="inventory"]')).toBeNull();
  });

  it("uses generic non-you tooltip for hidden items in room-camera and all-seeing replays", () => {
    const { replayHud } = makeRoomCamera("BRIDGE", true);
    const { unmount } = render(
      <ReplayHudProvider value={replayHud}>
        <ItemAttrIcons item={{ type: "cooked_ration", hidden: true }} mpPenalty={1} observer />
      </ReplayHudProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hidden" }));
    expect(document.querySelector(".status-card")?.textContent).toContain("This item is hidden in the room");
    expect(document.querySelector(".status-card")?.textContent).not.toContain("You hid");
    unmount();

    // A seat's all-seeing replay (reveal present, observer false) marks everyone's hidden items: generic wording too.
    const second = render(
      <ReplayHudProvider value={replayHud}>
        <ItemAttrIcons item={{ type: "cooked_ration", hidden: true }} mpPenalty={1} />
      </ReplayHudProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hidden" }));
    expect(document.querySelector(".status-card")?.textContent).toContain("This item is hidden in the room");
    second.unmount();

    // A seat's own replay view (reveal null) only marks that seat's own hidden items: keeps "You hid".
    render(
      <ReplayHudProvider value={{ ...replayHud, reveal: null }}>
        <ItemAttrIcons item={{ type: "cooked_ration", hidden: true }} mpPenalty={1} />
      </ReplayHudProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hidden" }));
    expect(document.querySelector(".status-card")?.textContent).toContain("You hid this item in the room");
  });
});

describe("CrewBar in room public observer mode (#652)", () => {
  it("shows living crew and anonymous living alpha Mush count without a you", () => {
    const { view } = makeRoomCamera("BRIDGE", false);
    render(<CrewBar {...crewProps(view, true, true)} />);
    fireEvent.click(screen.getByRole("button"));
    expect(document.querySelectorAll('.unknown-figure[role="img"]').length).toBe(view.livingAlphaMush);
  });
});

describe("GameView observer mode (#652)", () => {
  it("hides self HUD, notes, and personal carried row; selects and deselects occupants in the left panel", () => {
    const { view, replayHud } = makeRoomCamera("BRIDGE", true);
    const { container, rerender } = render(
      <GameView view={view} onLeave={() => {}} replayHud={replayHud} observer />,
    );
    // No self HUD, no notes overlay, no peek bar.
    expect(container.querySelector(".self-hud")).toBeNull();
    expect(container.querySelector(".notes-overlay")).toBeNull();
    expect(container.querySelector(".peek-bar")).toBeNull();
    // Left panel starts as RoomOccupants.
    expect(container.querySelector(".room-occupants")).not.toBeNull();

    // Clicking an occupant switches left panel to InspectPanel.
    const aliceBtn = [...container.querySelectorAll<HTMLButtonElement>(".room-occupant-row")].find((b) => b.textContent?.includes("Alice"))!;
    fireEvent.click(aliceBtn);
    expect(container.querySelector(".room-occupants")).toBeNull();
    expect(container.querySelector(".inspect")).not.toBeNull();

    // Clicking × deselects and returns to RoomOccupants.
    fireEvent.click(screen.getByRole("button", { name: "Deselect" }));
    expect(container.querySelector(".room-occupants")).not.toBeNull();

    // Re-select Alice, then Alice leaves the room -> automatically returns to RoomOccupants.
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>(".room-occupant-row")].find((b) => b.textContent?.includes("Alice"))!);
    expect(container.querySelector(".room-occupants")).toBeNull();
    const movedView: PlayerView = { ...view, players: view.players.map((p) => (p.id === "p0" ? { ...p, room: "LABORATORY" } : p)) };
    rerender(<GameView view={movedView} onLeave={() => {}} replayHud={replayHud as Reveal extends never ? never : ReplayHud} observer />);
    expect(container.querySelector(".room-occupants")).not.toBeNull();
  });
});
