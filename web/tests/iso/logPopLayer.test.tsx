// @vitest-environment jsdom
//
// Where `RoomView` draws each popping log line (#927): over the sprite it came from, or at the fixed spot.

import { cleanup, render } from "@testing-library/react";
import type { EquipmentView, RoomId, RoomLayout, ShipLayout } from "@mush2/shared";
import { placedEquipment } from "@mush2/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import shipMapJson from "../../../Mush/derived/ship-map.json?raw";
import { shipArt } from "./shipArt.ts";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
vi.mock("../../src/iso/pixi/PixiScene.tsx", () => ({ default: () => null }));

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { RoomView } from "../../src/iso/RoomView.tsx";
import type { LogPop, PopSource } from "../../src/scene/logPops.ts";
import { changed, quietRoom } from "./roomView.ts";

const layout = { ...shipArt(), ...(JSON.parse(shipMapJson) as { rooms: RoomLayout[] }) } as ShipLayout;
const A = "LABORATORY" as RoomId;
const machine = placedEquipment(layout.rooms.find((r) => r.id === A)!)[0]!;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pop = (id: number, source: PopSource | null, level?: LogPop["entry"]["level"]): LogPop => ({ id, source, at: performance.now(), entry: { key: "cooked", params: { name: "chun", item: "ration" }, ...(level && { level }) } });
const show = (logPops: LogPop[]) => {
  const props = changed(quietRoom(layout, A), {
    room: {
      occupants: [{ id: "me", name: "Chun", isBot: false, character: "chun", you: true, statuses: [] }],
      corpses: [{ id: "body", character: "paola", of: "p2" }],
      drones: [{ id: "d1" }],
      hostiles: [{ id: "h1", kind: "intruder" }],
      equipment: [{ id: machine.id, type: machine.type }] as unknown as EquipmentView[],
      logPops,
    },
  });
  return render(<RoomView {...props} />).container;
};
const stacks = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(".log-pop-stack")].map((s) => [s.dataset.over, s.children.length]);

it("draws each line over its own source, a dead person's over their body", () => {
  const sources: PopSource[] = [{ kind: "person", id: "me" }, { kind: "person", id: "p2" }, { kind: "drone", id: "d1" }, { kind: "hostile", id: "h1" }, { kind: "equipment", id: machine.id }];
  expect(stacks(show([...sources.map((s, i) => pop(i, s)), pop(9, sources[0]!)]))).toEqual([["person:me", 2], ["person:p2", 1], ["drone:d1", 1], ["hostile:h1", 1], [`equipment:${machine.id}`, 1]]);
});

it("puts lines with no source, or one not drawn, at the fixed spot, a few at most", () => {
  expect(stacks(show([pop(0, null), pop(1, { kind: "person", id: "gone" })]))).toEqual([["", 2]]);
  cleanup();
  expect(stacks(show(["a", "b", "c", "d"].map((id, i) => pop(i, { kind: "person", id }))))).toEqual([["", 3]]);
});

it("marks warnings with an icon, and is hidden from screen readers", () => {
  const el = show([pop(0, null), pop(1, null, "warning"), pop(2, null, "danger")]);
  expect([...el.querySelectorAll(".log-pop")].map((p) => [p.className, !!p.querySelector("img")])).toEqual([["log-pop", false], ["log-pop warning", true], ["log-pop danger", true]]);
  expect(el.querySelector(".log-pops")!.getAttribute("aria-hidden")).toBe("true");
});
