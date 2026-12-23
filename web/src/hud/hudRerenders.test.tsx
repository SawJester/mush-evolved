// @vitest-environment jsdom
import { CHARACTERS, createGame, DEFAULT_CONFIG, viewFor, type PlayerView } from "@mush2/shared";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  window.matchMedia = ((query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList) as typeof window.matchMedia;
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

import i18n, { loadGameLocale } from "../i18n/index.ts";
import { GameTransportProvider } from "../gameTransportContext.tsx";
import type { GameTransport } from "../gameTransport.ts";
import { GameView } from "../GameView.tsx";
import { shareUnchanged } from "../shareView.ts";
import { allPeople } from "../viewPeople.ts";
import { Acknowledgements } from "./Acknowledgements.tsx";
import { BottomNav } from "./BottomNav.tsx";
import { ChatSearchPanel } from "./ChatSearch.tsx";
import { InspectPanel } from "./InspectPanel.tsx";
import { InventoryOverlay } from "./InventoryOverlay.tsx";
import { ITrackie } from "./ITrackie.tsx";
import { LaunchDialog } from "./LaunchDialog.tsx";
import { NotesOverlay } from "./NotesOverlay.tsx";
import { PeekBar } from "./PeekBar.tsx";
import { RoomList } from "./RoomList.tsx";
import { SelfHud } from "./SelfHud.tsx";
import { ShipOverlay } from "./ShipOverlay.tsx";
import { TerminalDialog } from "./TerminalDialog.tsx";
import { Thread } from "./Thread.tsx";
import { TipCard } from "./TipCard.tsx";
import { TopBar } from "./TopBar.tsx";
import { TrackersOverlay } from "./TrackersOverlay.tsx";
import {
  sameCrewState,
  sameMinimapPeople,
  samePlayersExceptSpot,
  sameRoomListPeople,
  sameRoster,
  sameViewExceptSpots,
  sameYouExceptSpot,
} from "./viewCompare.ts";
import { ZoomControls } from "./ZoomControls.tsx";
import { Minimap } from "../scene/Minimap.tsx";

await loadGameLocale();

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fakeTransport: GameTransport = {
  send: () => true,
  request: () => true,
  isOpen: () => true,
  subscribe: () => () => {},
  onAck: () => () => {},
};

function makeView(): PlayerView {
  const crew = CHARACTERS.filter((c) => !(c.id in DEFAULT_CONFIG.alternateCharacters));
  const players = crew.slice(0, 16).map((c, i) => ({ id: `p${i}`, name: `Player ${i}`, isBot: i > 0, character: c.id }));
  const state = createGame(players, DEFAULT_CONFIG, 42);
  return viewFor(state, "p0");
}

/** Clones `prev`, mutates `edit` on the clone, and passes it through `shareUnchanged` just like a live server view. */
function nextView(prev: PlayerView, edit: (v: PlayerView) => void): PlayerView {
  const copy = JSON.parse(JSON.stringify(prev)) as PlayerView;
  edit(copy);
  return shareUnchanged(prev, copy);
}

describe("viewCompare (#785)", () => {
  it("ignores you.spot and players[i].spot while noticing any other change", () => {
    const v0 = makeView();
    const vSelfStep = nextView(v0, (v) => {
      v.you.spot = { kind: "cell", x: 4, y: 5 };
    });
    const vOtherStep = nextView(v0, (v) => {
      v.players[0]!.spot = { kind: "cell", x: 6, y: 7 };
    });
    const vApChange = nextView(v0, (v) => {
      v.you.ap = Math.max(0, v.you.ap - 1);
    });
    const vOtherRoom = nextView(v0, (v) => {
      v.players[0]!.room = "BRIDGE";
    });

    expect(vSelfStep.you).not.toBe(v0.you);
    expect(sameYouExceptSpot(v0.you, vSelfStep.you)).toBe(true);
    expect(sameViewExceptSpots(v0, vSelfStep)).toBe(true);

    expect(vOtherStep.players).not.toBe(v0.players);
    expect(samePlayersExceptSpot(v0.players, vOtherStep.players)).toBe(true);
    expect(sameViewExceptSpots(v0, vOtherStep)).toBe(true);

    expect(sameYouExceptSpot(v0.you, vApChange.you)).toBe(false);
    expect(sameViewExceptSpots(v0, vApChange)).toBe(false);

    expect(samePlayersExceptSpot(v0.players, vOtherRoom.players)).toBe(false);
    expect(sameRoster(v0.players, vOtherRoom.players)).toBe(true);
    expect(sameCrewState(v0.players, vOtherRoom.players)).toBe(true);
    expect(sameMinimapPeople(v0.players, vOtherStep.players)).toBe(true);
    expect(sameMinimapPeople(v0.players, vOtherRoom.players)).toBe(false);
    expect(sameRoomListPeople(v0.players, vOtherStep.players, v0.you.room, v0.you.id)).toBe(true);
  });
});

describe("HUD components skip re-renders on room-only updates (#785)", () => {
  let host: HTMLDivElement | null = null;
  let root: ReturnType<typeof createRoot> | null = null;

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    host?.remove();
    host = null;
  });

  function mount(render: (view: PlayerView) => ReactNode) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    return (v: PlayerView) => {
      act(() => {
        root!.render(<GameTransportProvider value={fakeTransport}>{render(v)}</GameTransportProvider>);
      });
    };
  }

  it("makes zero i18n.t calls across all mounted HUD components when only you.spot or another player's spot changes", () => {
    const v0 = makeView();
    const noop = () => undefined;
    const noopVoid = () => {};
    const holdEscape = { current: false };
    const reachable = new Set(v0.doors.map((d) => d.to));
    const target = { kind: "player" as const, id: v0.you.id };

    const show = mount((view) => (
      <>
        <TopBar
          view={view}
          strip={false}
          canReady={false}
          nextCycleAt={null}
          botsPaused={null}
          cheatsAllowed={false}
          onReady={noopVoid}
          onLeave={noopVoid}
          onCheat={noopVoid}
          onRoleCheat={noopVoid}
        />
        <SelfHud view={view} onInspect={noopVoid} />
        <InspectPanel view={view} target={target} onAction={noop} onSelect={noopVoid} />
        <ITrackie view={view} roomLogRequest={0} onChat={noopVoid} onCreateThread={noop} onToggle={noopVoid} />
        <RoomList view={view} layout={undefined} reachable={reachable} onSelect={noopVoid} onMove={noopVoid} />
        <Minimap
          here={view.you.room}
          youId={view.you.id}
          people={allPeople(view, false)}
          unidentified={view.unidentified}
          invalidMarkers={view.invalidMarkers}
          reachable={reachable}
          burningRooms={view.burningRooms}
          brokenDoors={view.brokenDoors}
          open={false}
          onOpenChange={noopVoid}
          hoverable
        />
        <InventoryOverlay view={view} selected={target} onAction={noopVoid} onSelect={noopVoid} open={false} onOpenChange={noopVoid} />
        <TrackersOverlay view={view} open={false} onOpenChange={noopVoid} tab="research" onTab={noopVoid} />
        <NotesOverlay open={false} onOpenChange={noopVoid} holdEscape={holdEscape} />
        <ShipOverlay view={view} open={false} onOpenChange={noopVoid} />
        <TipCard view={view} />
        <ZoomControls zoom={1} onZoom={noopVoid} />
        <BottomNav panel="room" onChange={noopVoid} view={view} />
        <PeekBar view={view} target={target} reachable={reachable} onAction={noop} onMove={noopVoid} onMore={noopVoid} />
        <TerminalDialog terminal={null} view={view} onAction={noopVoid} onClose={noopVoid} />
        <LaunchDialog action={null} view={view} onSend={noopVoid} onCancel={noopVoid} />
        <Acknowledgements view={view} />
        <Thread view={view} channel="global" onToggle={noopVoid} active={false} />
        <ChatSearchPanel
          threads={view.threads}
          privateChannels={view.privateChannels}
          players={view.players}
          readChannels={view.readChannels}
          youId={view.you.id}
          youCharacter={view.you.character}
          cyclesPerDay={view.config.cyclesPerDay}
          quiet={false}
          onOpen={noopVoid}
        />
      </>
    ));

    show(v0);

    const tSpy = vi.spyOn(i18n, "t");
    tSpy.mockClear();

    // 1. Your own walker step.
    const v1 = nextView(v0, (v) => {
      v.you.spot = { kind: "cell", x: 2, y: 3 };
    });
    show(v1);

    // 2. Another player walking in the room.
    const v2 = nextView(v1, (v) => {
      v.players[0]!.spot = { kind: "cell", x: 5, y: 6 };
    });
    show(v2);

    expect(tSpy).not.toHaveBeenCalled();

    // 3. A real stat change DOES re-render SelfHud / InspectPanel / PeekBar / TipCard.
    const v3 = nextView(v2, (v) => {
      v.you.ap = Math.max(0, v.you.ap - 1);
    });
    show(v3);
    expect(tSpy).toHaveBeenCalled();

    tSpy.mockRestore();
  });

  it("keeps GameView i18n.t calls minimal on walker steps (no HUD cascade)", () => {
    const v0 = makeView();
    const noopVoid = () => {};
    const show = mount((view) => <GameView view={view} send={noopVoid} onLeave={noopVoid} />);

    const tSpy = vi.spyOn(i18n, "t");
    show(v0);
    const mountCalls = tSpy.mock.calls.length;
    expect(mountCalls).toBeGreaterThan(50);

    tSpy.mockClear();
    const v1 = nextView(v0, (v) => {
      v.you.spot = { kind: "cell", x: 2, y: 3 };
    });
    show(v1);
    const selfStepCalls = tSpy.mock.calls.length;

    tSpy.mockClear();
    const v2 = nextView(v1, (v) => {
      v.players[0]!.spot = { kind: "cell", x: 5, y: 6 };
    });
    show(v2);
    const otherStepCalls = tSpy.mock.calls.length;

    // Only GameView's own direct room-title / wake-up / loading strings run; every HUD child bails out.
    expect(selfStepCalls).toBeLessThan(10);
    expect(otherStepCalls).toBeLessThan(10);

    tSpy.mockRestore();
  });
});
