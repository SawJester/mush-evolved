// @vitest-environment jsdom
//
// The tracker panel's tabs (#673) are their terminals' screens, read-only (#674): the research lab's and NERON's core's
// lists, the Com center's rebel bases, and the Hydroponics center's and PILGRED's screens filled from their latest
// shared status, and Astrophysics' planet cards (#675). Plus the iTrackie's Open tracker buttons and the panel's gating.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import {
  characterGivenName,
  PROJECT_COMPLETE,
  PROJECT_IDS,
  projectStatus,
  REBEL_BASES,
  RESEARCH_COMPLETE,
  RESEARCH_IDS,
  researchStatus,
  type ActionOption,
  type EquipmentView,
  type PlayerView,
  type SharedPlanetId,
} from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { saveThreadsTab } from "../../src/threadsTab.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { TrackersOverlay } from "../../src/hud/TrackersOverlay.tsx";
import { FinalResearchScreen, TerminalBody } from "../../src/hud/TerminalDialog.tsx";
import { OpenTrackerContext, type TrackedFeature } from "../../src/hud/trackers.ts";
import { SAMPLE_SEAT, sampleState, sampleView } from "../../src/designKit/sampleView.ts";

afterEach(() => {
  cleanup();
  saveThreadsTab(null);
});

function makeView(overrides: Partial<PlayerView> = {}): PlayerView {
  return { ...sampleView(sampleState()), ...overrides };
}

function renderTab(view: PlayerView, tab: TrackedFeature, planet: SharedPlanetId | null = null, onOpenPlanet?: (id: SharedPlanetId) => void) {
  return render(
    <I18nextProvider i18n={i18n}>
      <TrackersOverlay view={view} open onOpenChange={() => {}} tab={tab} onTab={() => {}} planet={planet} onOpenPlanet={onOpenPlanet} />
    </I18nextProvider>,
  );
}

const rowName = (li: HTMLElement) => li.querySelector(".research-title")?.textContent;

describe("Research tracker", () => {
  const implemented = RESEARCH_IDS.filter((id) => researchStatus(id) !== "none");

  it("is the research lab's list, completed first, the rest not complete, without tabs", () => {
    const view = makeView({ research: { MYCOSCAN: RESEARCH_COMPLETE, PATULINE_SCRAMBLER: 40 }, relay: { research: {}, projects: {}, pilgred: null } });
    renderTab(view, "research");
    expect(screen.queryByRole("tablist", { name: "Research" })).toBeNull();
    const items = within(screen.getByRole("list", { name: "Research" })).getAllByRole("listitem");
    expect(items).toHaveLength(implemented.length);
    expect(items[0]!.className).toContain("research-item-done");
    expect(within(items[0]!).getByText("Complete")).toBeTruthy();
    // Progress away from the lab is not in the view (40% here is only in the test's state): no bar or percent, just "Not complete".
    const list = screen.getByRole("list", { name: "Research" });
    expect(within(list).queryByRole("progressbar")).toBeNull();
    expect(within(list).queryByText("40%")).toBeNull();
    expect(within(list).getAllByText("Not complete")).toHaveLength(implemented.length - 1);
  });

  it("shows progress where the view has it (at the lab) and never offers a button", () => {
    const option = { action: { type: "research", equipment: "LABORATORY:RESEARCH_LAB", research: "MYCOSCAN" }, cost: 1, chance: 1 } as unknown as ActionOption;
    const view = makeView({
      research: { MYCOSCAN: 45 },
      relay: { research: { MYCOSCAN: { waiting: 0, gain: [6, 9], tokens: [] } }, projects: {}, pilgred: null },
      actions: [option],
    });
    renderTab(view, "research");
    const list = screen.getByRole("list", { name: "Research" });
    expect(within(list).getByRole("progressbar", { name: /Mycoscan/ }).getAttribute("aria-valuenow")).toBe("45");
    expect(within(list).queryByRole("button", { name: /Progress/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Spoil/i })).toBeNull();
  });

  it("opens the research's description from its name", () => {
    renderTab(makeView(), "research");
    fireEvent.click(within(screen.getByRole("list", { name: "Research" })).getAllByRole("button", { name: "Mycoscan creation" })[0]!);
    expect(document.querySelector(".resource-card")?.textContent).toContain("are in their own body.");
  });
});

describe("NERON projects tracker", () => {
  it("lists every implemented project, completed first, the rest not complete, with no share button", () => {
    const view = makeView({ projects: { PLASMA_SHIELD: PROJECT_COMPLETE }, relay: { research: {}, projects: {}, pilgred: null }, canShareProjects: true });
    renderTab(view, "neron");
    const items = within(screen.getByRole("list", { name: "NERON projects" })).getAllByRole("listitem");
    expect(items).toHaveLength(PROJECT_IDS.filter((id) => projectStatus(id) !== "none").length);
    expect(rowName(items[0]!)).toBe("Plasma shield");
    expect(items[0]!.className).toContain("research-item-done");
    expect(within(items[1]!).getByText("Not complete")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull();
  });

  it("shows progress for a project the view has it for", () => {
    const view = makeView({
      projects: { FIRE_SENSOR: 45 },
      relay: { research: {}, projects: { FIRE_SENSOR: { waiting: 0, gain: [6, 9], tokens: [] } }, pilgred: null },
    });
    renderTab(view, "neron");
    expect(screen.getByRole("progressbar", { name: "Fire detectors" }).getAttribute("aria-valuenow")).toBe("45");
  });

  it("shows the latest share's percentages, and who shared them, where the view has no live progress", () => {
    const view = makeView({
      projects: { PLASMA_SHIELD: PROJECT_COMPLETE },
      relay: { research: {}, projects: {}, pilgred: null },
      sharedProjects: { cards: [{ project: "FIRE_SENSOR", percent: 30 }, { project: "PLASMA_SHIELD", percent: 60 }], by: SAMPLE_SEAT, day: 2, cycleOfDay: 3 },
    });
    renderTab(view, "neron");
    expect(screen.getByRole("progressbar", { name: "Fire detectors" }).getAttribute("aria-valuenow")).toBe("30");
    // Completed since the share: the view's own progress wins.
    expect(screen.queryByRole("progressbar", { name: "Plasma shield" })).toBeNull();
    expect(screen.getByText(/^Progress last shared: .+, day 2, cycle 3$/)).toBeTruthy();
  });
});

describe("Comms tracker", () => {
  const sections = () =>
    within(screen.getByRole("region", { name: "Rebel base tracker" }))
      .getAllByRole("region")
      .map((r) => [within(r).getByRole("heading").textContent, within(r).getAllByRole("listitem").length]);

  it("lists every rebel base under its status: decoded, transmitting, still to call, lost", () => {
    const [first, second, third] = REBEL_BASES;
    renderTab(makeView({ comms: { ...makeView().comms, rebels: { [first!]: "lost", [second!]: "complete", [third!]: "transmitting" } } }), "comms");
    expect(sections()).toEqual([
      ["Complete", 1],
      ["Transmitting", 1],
      ["Not transmitting", REBEL_BASES.length - 3],
      ["Signal lost", 1],
    ]);
  });

  it("leaves out a section with no bases", () => {
    renderTab(makeView({ comms: { ...makeView().comms, rebels: {} } }), "comms");
    expect(sections()).toEqual([["Not transmitting", REBEL_BASES.length]]);
  });
});

describe("Botany tracker", () => {
  it("says nothing is shared yet, rather than the live plants", () => {
    renderTab(makeView({ sharedPlants: null }), "botany");
    expect(screen.getByText("Nothing shared yet.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Greenhouse plants" })).toBeNull();
  });

  it("is the Hydroponics center's list from the shared status: amounts, notes, who shared it and their note", () => {
    const view = makeView({
      sharedPlants: {
        by: SAMPLE_SEAT,
        day: 2,
        cycleOfDay: 3,
        text: "Water the banana",
        plants: [
          {
            species: "fruit_banana",
            effects: "+1 AP\n−2 Morale\n+1 Spores\nEnergize (+2 MP per AP conversion for 2 cycles)\nSpace Rabies (65%)",
            thirst: 0,
            sickCycles: null,
            young: false,
          },
        ],
      },
    });
    const { container } = renderTab(view, "botany");
    const items = [...container.querySelectorAll(".stat-amounts li")].map((li) => ({
      text: li.querySelector("span")?.textContent,
      icon: li.querySelector("img")?.getAttribute("alt") ?? null,
    }));
    expect(items).toEqual([
      { text: "+1", icon: "AP" },
      { text: "−2", icon: "Morale" },
      { text: "+1 Spores", icon: null },
    ]);
    expect([...container.querySelectorAll(".plant-row-notes li")].map((li) => li.textContent)).toEqual(["Energize", "Space Rabies (65%)"]);
    expect(container.querySelector(".plant-row-notes .plant-row-tip")?.textContent).toBe("Energize");
    expect(screen.getByText(`${characterGivenName(view.you.character)}, day 2, cycle 3`)).toBeTruthy();
    expect(screen.getByText("Water the banana")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share status" })).toBeNull();
  });
});

describe("a research's bar", () => {
  it("is divided at the ship's assay marks, each part as wide as the percent it covers", () => {
    render(
      <I18nextProvider i18n={i18n}>
        <FinalResearchScreen research={{ MYCOSCAN: 40 }} marks={[10, 70, 100]} />
      </I18nextProvider>,
    );
    const bar = screen.getAllByRole("progressbar").find((b) => b.getAttribute("aria-valuenow") === "40")!;
    const parts = [...bar.children] as HTMLElement[];
    expect(parts.map((p) => p.style.flexGrow)).toEqual(["10", "60", "30"]);
    expect(parts.map((p) => Number(p.style.getPropertyValue("--value")))).toEqual([1, 0.5, 0]);
    expect(bar.parentElement!.querySelector(".progress-badge")!.textContent).toBe("40%");
  });
});

describe("PILGRED tracker", () => {
  it("says nothing is shared yet, rather than the live progress", () => {
    renderTab(makeView({ sharedPilgred: null, pilgred: 50 }), "pilgred");
    expect(screen.getByText("Nothing shared yet.")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("is the PILGRED screen with the shared percent (not the live one), who shared it and their note", () => {
    const view = makeView({ pilgred: 10, canSharePilgred: true, sharedPilgred: { percent: 64, text: "Need 1 more Physicist", by: "p0", day: 2, cycleOfDay: 5 } });
    renderTab(view, "pilgred");
    const group = screen.getByRole("group", { name: "PILGRED repair" });
    const bar = within(group).getByRole("progressbar", { name: "PILGRED repair" });
    expect(bar.getAttribute("aria-valuenow")).toBe("64");
    expect(within(group).getByText("64%")).toBeTruthy();
    expect(within(group).getByText("Need 1 more Physicist")).toBeTruthy();
    expect(within(group).queryByRole("button", { name: /Share|Repair/ })).toBeNull();
  });

  it("has no tracker panel without global chat", () => {
    renderTab(makeView({ readChannels: [], sharedPilgred: { percent: 30, text: "", by: "p0", day: 1, cycleOfDay: 3 } }), "pilgred");
    expect(screen.queryByRole("button", { name: "Trackers" })).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("PILGRED terminal share form", () => {
  const terminal: EquipmentView = { id: "ENGINE_ROOM:PILGRED", type: "PILGRED", broken: false };

  it("prefills with real progress and submits edited percent and note", () => {
    const onShare = vi.fn();
    const view = makeView({ pilgred: 35, canSharePilgred: true });
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={view} onAction={() => {}} onSharePilgred={onShare} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Share status" }));
    const input = screen.getByLabelText("Progress (%)") as HTMLInputElement;
    expect(input.value).toBe("35");
    fireEvent.change(input, { target: { value: "80" } });
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "Almost done" } });
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(onShare).toHaveBeenCalledWith(80, "Almost done");
  });
});

describe("Astrophysics tracker (#675)", () => {
  type Entry = PlayerView["sharedPlanets"][number];
  const planet = (id: SharedPlanetId, name: string, extra: Partial<Entry> = {}): Entry => ({
    id,
    name,
    text: "",
    sectors: [],
    by: null,
    day: 1,
    cycleOfDay: 1,
    stale: false,
    reports: [],
    ...extra,
  });
  const planets = [planet("sp-0", "Alpha", { text: "Gas giant", by: SAMPLE_SEAT }), planet("sp-1", "Beta"), planet("sp-2", "Gamma", { stale: true })];
  const cardNames = () => within(screen.getByRole("list", { name: "Planets" })).getAllByRole("listitem").map((li) => li.querySelector(".shared-planet-name")?.textContent);

  it("lists the planets still applicable as cards, newest first, with the shared text, and hides lost ones behind a toggle", () => {
    renderTab(makeView({ sharedPlanets: planets }), "astrophysics");
    expect(cardNames()).toEqual(["Beta", "Alpha"]);
    expect(screen.getByText("Gas giant")).toBeTruthy();
    expect(screen.getByText("Not shared yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Show planets no longer applicable" }));
    expect(cardNames()).toEqual(["Gamma", "Beta", "Alpha"]);
  });

  it("highlights the planet it was opened for, showing a lost one, and its arrow opens the planet's thread", () => {
    const onOpenPlanet = vi.fn();
    renderTab(makeView({ sharedPlanets: planets }), "astrophysics", "sp-2", onOpenPlanet);
    const gamma = within(screen.getByRole("list", { name: "Planets" })).getAllByRole("listitem")[0]!;
    expect(gamma.className).toContain("focused");
    fireEvent.click(screen.getByRole("button", { name: "Open Alpha" }));
    expect(onOpenPlanet).toHaveBeenCalledWith("sp-0");
  });

  it("lists the expedition reports published under a planet, oldest first, each opening the report (#676)", () => {
    const report = (id: string, crew: Entry["reports"][number]["crew"]): Entry["reports"][number] => ({ id, crew, planet: "Alpha", events: [{ sector: "LANDING", kind: "nothing" }] });
    const published = [planet("sp-0", "Alpha", { reports: [report("ex-1", ["chun", "kuanti"]), report("ex-2", ["jinsu"])] }), planet("sp-1", "Beta")];
    renderTab(makeView({ sharedPlanets: published }), "astrophysics");
    const list = screen.getByRole("list", { name: "Expedition reports" });
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["Expedition 1: Chun and Kuan Ti", "Expedition 2: Jin Su"]);
    // Beta has none, so only one list.
    expect(screen.getAllByRole("list", { name: "Expedition reports" })).toHaveLength(1);
    fireEvent.click(within(list).getByRole("button", { name: "Expedition 2: Jin Su" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Expedition to Alpha")).toBeTruthy();
    expect(within(dialog).getByText("Crew: Jin Su")).toBeTruthy();
  });

  it("is opened on the planet's card from the planet's thread, which a card's request opens", () => {
    const openTracker = vi.fn();
    const view = makeView({ sharedPlanets: planets });
    const ui = (request: { id: SharedPlanetId; key: number } | null) => (
      <I18nextProvider i18n={i18n}>
        <OpenTrackerContext.Provider value={openTracker}>
          <ITrackie view={view} roomLogRequest={0} planetRequest={request} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />
        </OpenTrackerContext.Provider>
      </I18nextProvider>
    );
    const { rerender } = render(ui(null));
    expect(screen.queryByRole("heading", { name: "Alpha", hidden: true })).toBeNull();
    rerender(ui({ id: "sp-0", key: 1 }));
    expect(screen.getByRole("heading", { name: "Alpha" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open tracker" }));
    expect(openTracker).toHaveBeenCalledWith("astrophysics", "sp-0");
  });
});

describe("feature threads (#673)", () => {
  it("open the tracker panel on their tab instead of showing a tracker", () => {
    const openTracker = vi.fn();
    saveThreadsTab({ kind: "feature", feature: "neron" });
    render(
      <I18nextProvider i18n={i18n}>
        <OpenTrackerContext.Provider value={openTracker}>
          <ITrackie view={makeView()} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />
        </OpenTrackerContext.Provider>
      </I18nextProvider>,
    );
    expect(screen.queryByRole("list", { name: "NERON projects", hidden: true })).toBeNull();
    // The button is in the title row, which shows the active tab's controls only.
    expect(screen.queryByRole("button", { name: "Open tracker", hidden: true })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open tracker" }));
    expect(openTracker).toHaveBeenCalledWith("neron");
  });

  it("show no Open tracker button where there is no panel to open, or for a feature without a tracker", () => {
    const view = makeView();
    saveThreadsTab({ kind: "feature", feature: "neron" });
    const bare = render(
      <I18nextProvider i18n={i18n}>
        <ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    expect(screen.getByRole("heading", { name: "NERON projects" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open tracker", hidden: true })).toBeNull();
    bare.unmount();
    saveThreadsTab({ kind: "feature", feature: "dirtiness" });
    render(
      <I18nextProvider i18n={i18n}>
        <OpenTrackerContext.Provider value={() => {}}>
          <ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />
        </OpenTrackerContext.Provider>
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    expect(screen.queryByRole("button", { name: "Open tracker", hidden: true })).toBeNull();
  });
});
