// @vitest-environment jsdom
//
// The server taking you away from a terminal closes its window (a turret's view too), on both layouts (#861).

import { act, cleanup, render } from "@testing-library/react";
import { applyAction, viewFor, type Action, type GameClientMessage, type GameState, type RoomId } from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ on: false }));
vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: phone.on && query.includes("max-width"), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { sampleState } from "../../src/designKit/sampleView.ts";
import { GameView } from "../../src/GameView.tsx";
import type { RoomViewProps } from "../../src/iso/roomViewProps.ts";

const room = vi.hoisted(() => ({ props: null as RoomViewProps | null }));
vi.mock("../../src/iso/RoomView.tsx", () => ({
  RoomView: (props: RoomViewProps) => {
    room.props = props;
    return <div data-testid="scene" />;
  },
}));
vi.mock(import("../../src/iso/shipLayout.ts"), async (original) => ({ ...(await original()), useShipLayout: () => ({ rooms: [], sheets: {} }) as never }));

afterEach(cleanup);

const ok = (r: { ok: true; state: GameState } | { ok: false; error: string }): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

for (const layout of ["desktop", "phone"] as const) {
  describe(layout, () => {
    it("an attack closes the turret view, with no walk back to the turret", async () => {
      phone.on = layout === "phone";
      const TURRET = "LASER_TURRET_A_0:TURRET_COMMAND";
      const s = structuredClone(sampleState());
      const [you, mate] = s.players.filter((p) => p.alive);
      for (const p of s.players) p.room = "NEXUS_ROOM" as RoomId;
      you!.room = mate!.room = "LASER_TURRET_A_0" as RoomId;
      Object.assign(you!, { statuses: [], current: null, queue: [] });
      delete you!.spot;
      delete you!.lyingIn;
      const sent: GameClientMessage[] = [];
      const send = (m: GameClientMessage) => void sent.push(m);
      const el = (st: GameState) => <GameView view={viewFor(st, you!.id)} send={send as never} onLeave={() => {}} />;
      const r = render(el(s));
      const scene = () => r.queryByTestId("scene");
      expect(scene()).toBeTruthy();

      const access: Action = { type: "access", equipment: TURRET };
      await act(async () => void room.props!.on.sitAtTerminal!(TURRET));
      expect(sent).toContainEqual(expect.objectContaining({ type: "action", action: access }));
      expect(scene()).toBeNull();
      const seated = ok(applyAction(s, you!.id, access));
      r.rerender(el(seated));
      expect(scene()).toBeNull();

      mate!.ap = 10;
      const ready = structuredClone(seated);
      Object.assign(ready.players.find((p) => p.id === mate!.id)!, { ap: 10, statuses: [] });
      const punched = ok(applyAction(ready, mate!.id, { type: "punch", target: you!.id }));
      expect(punched.players.find((p) => p.id === you!.id)!.spot?.kind).not.toBe("occupancy");
      r.rerender(el(punched));
      expect(scene()).toBeTruthy();
      expect(room.props!.you.atTerminal).toBe(false);
      expect(room.props!.you.actingOn).toBeNull();
      expect(sent.filter((m) => m.type === "walk")).toEqual([]);
    });
  });
}
