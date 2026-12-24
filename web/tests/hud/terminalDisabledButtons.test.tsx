// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { viewFor } from "@mush2/shared";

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
import { CommsCenter } from "../../src/hud/CommsCenter.tsx";
import { PlanetList } from "../../src/hud/PlanetList.tsx";
import { ShipNavigation } from "../../src/hud/ShipNavigation.tsx";
import { sampleState } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

function makeBridgeState() {
  const s = sampleState();
  const [bridgeRoom, bridgeEq] = Object.entries(s.equipment).find(([, list]) => list.some((e) => e.type === "PILOT_MODULE"))!;
  const [comRoom, comEq] = Object.entries(s.equipment).find(([, list]) => list.some((e) => e.type === "COM_CENTER"))!;
  const terminal = bridgeEq.find((e) => e.type === "PILOT_MODULE")!;
  const comTerminal = comEq.find((e) => e.type === "COM_CENTER")!;
  return { s, bridgeRoom, comRoom, terminal, comTerminal };
}

describe("Command terminal and Comms center disabled buttons", () => {
  it("disables ShipNavigation buttons when not commander, hiding Leave orbit in open space and Travel in orbit", () => {
    const { s, bridgeRoom, terminal } = makeBridgeState();
    s.players[0]!.room = bridgeRoom;
    s.titles.commander = "p1";
    const openSpaceView = viewFor(s, "p0");
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <ShipNavigation terminal={{ id: terminal.id, type: terminal.type, broken: false, room: bridgeRoom }} view={openSpaceView} onAction={() => {}} />
      </I18nextProvider>,
    );
    for (const label of ["Turn left", "Turn right", "Travel"]) {
      const button = screen.getByRole("button", { name: new RegExp(label) });
      expect(button.getAttribute("aria-disabled")).toBe("true");
    }
    expect(screen.queryByRole("button", { name: /Leave orbit/ })).toBeNull();

    s.navigation.orbit = "planet-1";
    const orbitView = viewFor(s, "p0");
    rerender(
      <I18nextProvider i18n={i18n}>
        <ShipNavigation terminal={{ id: terminal.id, type: terminal.type, broken: false, room: bridgeRoom }} view={orbitView} onAction={() => {}} />
      </I18nextProvider>,
    );
    for (const label of ["Turn left", "Turn right", "Leave orbit"]) {
      const button = screen.getByRole("button", { name: new RegExp(label) });
      expect(button.getAttribute("aria-disabled")).toBe("true");
    }
    expect(screen.queryByRole("button", { name: /Travel/ })).toBeNull();
  });

  it("hides Leave orbit in open space and Travel in orbit for the Commander", () => {
    const { s, bridgeRoom, terminal } = makeBridgeState();
    s.players[0]!.room = bridgeRoom;
    s.titles.commander = "p0";
    const openSpaceView = viewFor(s, "p0");
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <ShipNavigation terminal={{ id: terminal.id, type: terminal.type, broken: false, room: bridgeRoom }} view={openSpaceView} onAction={() => {}} />
      </I18nextProvider>,
    );
    expect(screen.getByRole("button", { name: /Travel/ }).getAttribute("aria-disabled")).toBeNull();
    expect(screen.queryByRole("button", { name: /Leave orbit/ })).toBeNull();

    s.navigation.orbit = "planet-1";
    const orbitView = viewFor(s, "p0");
    rerender(
      <I18nextProvider i18n={i18n}>
        <ShipNavigation terminal={{ id: terminal.id, type: terminal.type, broken: false, room: bridgeRoom }} view={orbitView} onAction={() => {}} />
      </I18nextProvider>,
    );
    expect(screen.queryByRole("button", { name: /Travel/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Leave orbit/ }).getAttribute("aria-disabled")).toBeNull();
  });

  it("never hides the Connect to Sol button in CommsCenter when already linked", () => {
    const { s, comRoom, comTerminal } = makeBridgeState();
    s.players[0]!.room = comRoom;
    s.comms.linked = true;
    const view = viewFor(s, "p0");
    render(
      <I18nextProvider i18n={i18n}>
        <CommsCenter terminal={{ id: comTerminal.id, type: comTerminal.type, broken: false, room: comRoom }} view={view} onAction={() => {}} />
      </I18nextProvider>,
    );
    const button = screen.getByRole("button", { name: /Establish link with Sol/ });
    expect(button.getAttribute("aria-disabled")).toBe("true");
  });

  it("shows NERON's update as PILGRED's repair: the percent in the bar, and what an update adds last on the button", () => {
    const { s, comRoom, comTerminal } = makeBridgeState();
    s.players[0]!.room = comRoom;
    s.comms.linked = true;
    s.comms.neron = { version: 2, progress: 30 };
    s.titles.comms_officer = "p0";
    render(
      <I18nextProvider i18n={i18n}>
        <CommsCenter terminal={{ id: comTerminal.id, type: comTerminal.type, broken: false, room: comRoom }} view={viewFor(s, "p0")} onAction={() => {}} />
      </I18nextProvider>,
    );
    const bar = screen.getByRole("progressbar", { name: "NERON update" });
    expect(bar.parentElement!.querySelector(".progress-badge")!.textContent).toBe("30%");
    const label = screen.getByRole("button", { name: /Upgrade/ }).querySelector(".action-label")!;
    expect(label.lastElementChild!.className).toBe("relay-badge");
    expect(label.lastElementChild!.textContent).toBe("+1–50%");
  });

  it("disables Scan and Delete with reasons in the Astro terminal while traveling to a planet or orbiting", () => {
    const s = sampleState();
    const [astroRoom, astroEq] = Object.entries(s.equipment).find(([, list]) => list.some((e) => e.type === "ASTRO_MODULE"))!;
    const astroTerminal = astroEq.find((e) => e.type === "ASTRO_MODULE")!;
    s.players[0]!.room = astroRoom;
    s.planets.p0 = [
      {
        id: "planet-1",
        name: "Fugu Alpha",
        direction: "north",
        distance: 2,
        sectors: [
          { tag: "FOREST", known: true },
          { tag: "OCEAN", known: false },
        ],
      },
    ];
    s.navigation.arriving = { planet: "planet-1" };

    const travelingView = viewFor(s, "p0");
    const terminalView = { id: astroTerminal.id, type: astroTerminal.type, broken: false, room: astroRoom };
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <PlanetList terminal={terminalView} view={travelingView} onAction={() => {}} />
      </I18nextProvider>,
    );

    // On the planet tab: Analyse stays enabled, Delete is disabled with the traveling reason.
    expect(screen.getByRole("button", { name: /Analyse/ }).getAttribute("aria-disabled")).toBeNull();
    const deleteBtn = screen.getByRole("button", { name: /Delete/ });
    expect(deleteBtn.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(deleteBtn);
    expect(screen.getByText("Can't delete the planet the ship is traveling to.")).toBeTruthy();

    // Switch to the New planet tab: Scan is disabled with the traveling reason.
    fireEvent.click(screen.getByRole("tab", { name: "New planet" }));
    const scanBtn = screen.getByRole("button", { name: /Scan/ });
    expect(scanBtn.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(scanBtn);
    expect(screen.getByText("Can't scan while the ship is traveling.")).toBeTruthy();

    // Once arrived in orbit: Scan and Delete show the orbiting reasons.
    s.navigation.arriving = null;
    s.navigation.orbit = "planet-1";
    const orbitView = viewFor(s, "p0");
    rerender(
      <I18nextProvider i18n={i18n}>
        <PlanetList terminal={terminalView} view={orbitView} onAction={() => {}} />
      </I18nextProvider>,
    );
    const orbitScanBtn = screen.getByRole("button", { name: /Scan/ });
    expect(orbitScanBtn.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(orbitScanBtn);
    expect(screen.getByText("Can't scan while in orbit. Leave orbit first.")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Fugu Alpha" }));
    const orbitDeleteBtn = screen.getByRole("button", { name: /Delete/ });
    expect(orbitDeleteBtn.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(orbitDeleteBtn);
    expect(screen.getByText("Can't delete the planet the ship is orbiting.")).toBeTruthy();
  });
  it("shows a known sector's description in its popover in the Astro terminal (#577)", () => {
    const s = sampleState();
    const [astroRoom, astroEq] = Object.entries(s.equipment).find(([, list]) => list.some((e) => e.type === "ASTRO_MODULE"))!;
    const astroTerminal = astroEq.find((e) => e.type === "ASTRO_MODULE")!;
    s.players[0]!.room = astroRoom;
    s.planets.p0 = [{ id: "planet-1", name: "Fugu Alpha", direction: "north", distance: 2, sectors: [{ tag: "FOREST", known: true }] }];
    render(
      <I18nextProvider i18n={i18n}>
        <PlanetList terminal={{ id: astroTerminal.id, type: astroTerminal.type, broken: false, room: astroRoom }} view={viewFor(s, "p0")} onAction={() => {}} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Forest" }));
    expect(screen.getByText("This planet is partly covered in forest.")).toBeTruthy();
  });
});
