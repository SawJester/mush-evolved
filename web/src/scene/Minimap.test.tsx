// @vitest-environment jsdom
import type { RoomId } from "@mush2/shared";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadGameLocale } from "../i18n/index.ts";
import { Minimap } from "./Minimap.tsx";
import type { MinimapPerson } from "./ShipPlanMap.tsx";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const people: MinimapPerson[] = [
  { id: "me", isBot: false, character: "chun", room: "LABORATORY" },
  { id: "a", isBot: false, character: "jinsu", room: "NEXUS_ROOM" },
  { id: "b", isBot: false, character: "ian", room: "NEXUS_ROOM" },
];

let unmount = () => {};
afterEach(() => unmount());
beforeAll(() => loadGameLocale());

async function show() {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  await act(async () =>
    root.render(
      <Minimap
        here="LABORATORY"
        youId="me"
        people={people}
        unidentified={[]}
        invalidMarkers={[]}
        reachable={new Set<RoomId>()}
        burningRooms={["NEXUS_ROOM"]}
        brokenEquipment={[{ id: "LABORATORY:GRAVITY_SIMULATOR", room: "LABORATORY", equipment: "GRAVITY_SIMULATOR" }]}
        open
        onOpenChange={() => {}}
        hoverable
      />,
    ),
  );
  return host;
}

const point = (host: HTMLElement, label: string) => act(async () => host.querySelector<SVGPathElement>(`[aria-label^="${label}"]`)!.focus());
const lines = () => [...document.querySelectorAll(".tooltip li")].map((li) => li.textContent);

describe("the minimap's room tooltip", () => {
  it("lists fire and each person on a line of their own", async () => {
    const host = await show();
    expect(document.querySelector(".tooltip")).toBeNull();
    await point(host, "Nexus");
    expect(document.querySelector(".tooltip strong")?.textContent).toBe("Nexus");
    expect(lines()).toEqual(["On fire", "Jin Su", "Ian"]);
  });

  it("follows the pointed room, and lists its broken equipment", async () => {
    const host = await show();
    await point(host, "Nexus");
    await point(host, "Laboratory");
    expect(document.querySelectorAll(".tooltip")).toHaveLength(1);
    expect(lines()).toEqual(["Gravity simulator (broken)", "You are here"]);
  });

  it("lets Escape through to the room view, which closes the map", async () => {
    const host = await show();
    await point(host, "Nexus");
    const onKey = vi.fn((e: KeyboardEvent) => e.defaultPrevented);
    window.addEventListener("keydown", onKey);
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    window.removeEventListener("keydown", onKey);
    expect(onKey).toHaveReturnedWith(false);
  });
});
