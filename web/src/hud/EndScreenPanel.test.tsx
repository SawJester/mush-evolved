// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROJECT_COMPLETE, RESEARCH_COMPLETE, type PlayerView } from "@mush2/shared";

// jsdom has no matchMedia; the sample views pull in modules that read it at load.
vi.hoisted(() => {
  if (typeof window !== "undefined" && !window.matchMedia) {
    window.matchMedia = (() => ({
      matches: false,
      media: "",
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  }
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { MemoryRouter } from "react-router";
import { loadGameLocale } from "../i18n/index.ts";
await loadGameLocale();
import { edenView } from "../designKit/samples.ts";
import { EndScreen } from "./EndScreen.tsx";

afterEach(cleanup);

const show = (onClose?: () => void) =>
  render(
    <MemoryRouter>
      <EndScreen view={edenView} onClose={onClose} />
    </MemoryRouter>,
  );

describe("EndScreen as a panel (#748)", () => {
  it("is not a modal: no dialog role, and focus starts on its heading", () => {
    show();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Humans win: reached Eden" }));
  });

  it("a live game's end page has no ×", () => {
    show();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("the × goes back where there is one (the dead's early page, single player, replays)", () => {
    const onClose = vi.fn();
    show(onClose);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("EndScreen post-game final trackers (#767)", () => {
  const finalView: PlayerView = {
    ...edenView,
    readChannels: [], // even without global chat (e.g. no iTrackie), tracker tabs show when finalTrackers is set
    sharedPlants: {
      plants: [{ species: "fruit_banana", effects: "+99 AP", thirst: 0, sickCycles: null, young: false }],
      text: "Lying botany note",
      by: edenView.you.id,
      day: 1,
      cycleOfDay: 2,
    },
    sharedPilgred: { percent: 99, text: "Lying pilgred note", by: edenView.you.id, day: 1, cycleOfDay: 3 },
    sharedProjects: { cards: [{ project: "FIRE_SENSOR", percent: 90 }], by: edenView.you.id, day: 1, cycleOfDay: 4 },
    finalTrackers: {
      research: { MYCOSCAN: RESEARCH_COMPLETE, ANTI_MUSH_SERUM: 35 },
      projects: { PLASMA_SHIELD: PROJECT_COMPLETE, FIRE_SENSOR: 40 },
      discardedProjects: [],
      plants: [
        {
          species: "fruit_banana",
          thirst: 1,
          cyclesLeft: 2,
          young: false,
          deltas: { ap: 1, satiety: 1, hp: 1 },
        },
        {
          species: "fruit01",
          thirst: 0,
          cyclesLeft: null,
          young: true,
          deltas: { ap: 2, satiety: 1 },
          fruit: { buffs: ["energize"], diseases: [{ id: "acid_reflux_disease", odds: 0.4 }] },
        },
      ],
      pilgred: 42,
      planets: [
        {
          id: "sp-1",
          name: "Kepler",
          sectors: ["FOREST", "PREDATOR"],
          text: "Looks safe",
          by: edenView.you.id,
          day: 1,
          cycleOfDay: 5,
          stale: false,
          reports: [],
        },
      ],
    },
  };

  it("shows tracker tabs even without global chat and displays Final report with real values", () => {
    render(
      <MemoryRouter>
        <EndScreen view={finalView} />
      </MemoryRouter>,
    );

    // PILGRED tab: shows Final report and real 42%, not the lying 99% or note.
    fireEvent.click(screen.getByRole("tab", { name: "PILGRED repair" }));
    expect(screen.getByText("Final report")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "PILGRED repair" }).getAttribute("aria-valuenow")).toBe("42");
    expect(screen.queryByText("Lying pilgred note")).toBeNull();

    // Botany tab: shows Final report and real plants (including alien fruit buffs & disease odds), not the lying note.
    fireEvent.click(screen.getByRole("tab", { name: "Botany" }));
    expect(screen.getByText("Final report")).toBeTruthy();
    expect(screen.queryByText("Lying botany note")).toBeNull();
    const plantList = within(screen.getByRole("list", { name: "Greenhouse plants" }));
    expect(plantList.getByText("Banana")).toBeTruthy();
    expect(plantList.getByText("Creepnut")).toBeTruthy();
    expect(plantList.getByText("Energize")).toBeTruthy();
    expect(plantList.getByText("Acid Reflux (40%)")).toBeTruthy();

    // NERON tab: shows Final report and real 40% progress, not the lying 90%.
    fireEvent.click(screen.getByRole("tab", { name: "NERON projects" }));
    expect(screen.getByText("Final report")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Fire detectors" }).getAttribute("aria-valuenow")).toBe("40");

    // Research tab: shows unfinished research real progress (35%).
    fireEvent.click(screen.getByRole("tab", { name: "Research" }));
    expect(screen.getByRole("progressbar", { name: /Retro-fungal serum/i }).getAttribute("aria-valuenow")).toBe("35");

    // Astrophysics tab: shows real planet card with player's note preserved.
    fireEvent.click(screen.getByRole("tab", { name: "Astrophysics" }));
    expect(screen.getByText("Kepler")).toBeTruthy();
    expect(screen.getByText("Looks safe")).toBeTruthy();
  });
});
