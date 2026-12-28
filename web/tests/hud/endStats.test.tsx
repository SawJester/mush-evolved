// @vitest-environment jsdom
//
// The post-game Stats tab on desktop (#567, #764): crew stats, skill stats grouped from SKILL_STATS (empty seats blank,
// shared counters shown in both places), and ship stats.

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CrewReveal, StatId } from "@mush2/shared";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
import { EndStats } from "../../src/hud/EndStats.tsx";

vi.mock("../../src/useMobile.ts", () => ({ useMobile: () => false }));
await loadGameLocale();

afterEach(async () => {
  cleanup();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
});

const seat = (id: string, character: CrewReveal["character"], stats: Partial<Record<StatId, number>> = {}) =>
  ({ id, character, alive: true, stats }) as unknown as CrewReveal;
const fmt = new Intl.NumberFormat("en");

describe("EndStats skill section (#764)", () => {
  it("groups recorded skill stats by skill, omits unrecorded skills/stats, and leaves empty seats blank", () => {
    const crew = [
      seat("p0", "paola", { skill_astrophysician_ap_saved: 4 }),
      seat("p1", "kuanti", { skill_engineer_points_granted: 6 }),
      seat("p2", "jinsu", {}),
    ];
    render(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={fmt} />);

    // Only the Skills section renders (no general crew stats and no ship stats).
    expect(screen.queryByRole("heading", { name: "Crew" })).toBeNull();
    const skillsHeading = screen.getByRole("heading", { name: "Skills" });
    const section = skillsHeading.closest("section")!;
    const table = within(section).getByRole("table");

    // Only skills with at least one recorded stat appear, with their skill icons.
    expect(within(table).getByText("Astrophysicist")).toBeTruthy();
    expect(within(table).getByText("Technician")).toBeTruthy();
    expect(within(table).queryByText("Shrink")).toBeNull();

    // Recorded stat rows appear; unrecorded stats of the same skill do not.
    const apSavedRow = within(table).getByRole("rowheader", { name: "AP saved (scans)" }).closest("tr")!;
    expect(within(apSavedRow).getAllByRole("cell").map((c) => c.textContent)).toEqual(["4", "", ""]);
    expect(within(table).queryByRole("rowheader", { name: "Extra sectors revealed" })).toBeNull();

    const engRow = within(table).getByRole("rowheader", { name: "Engineering points granted" }).closest("tr")!;
    expect(within(engRow).getAllByRole("cell").map((c) => c.textContent)).toEqual(["", "6", ""]);
  });

  it("shows stats shared with the general catalog in both Crew and Skills tables from the one counter", () => {
    const crew = [
      seat("p0", "janice", { comforts_given: 3, skill_shrink_morale_generated: 9 }),
      seat("p1", "kuanti", { items_dismantled: 2 }),
    ];
    render(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={fmt} />);

    const crewSection = screen.getByRole("heading", { name: "Crew" }).closest("section")!;
    const skillsSection = screen.getByRole("heading", { name: "Skills" }).closest("section")!;

    // Crew table shows 0 for empty seats; Skills table leaves empty seats blank.
    const crewComforts = within(crewSection).getByRole("rowheader", { name: "Comforts given" }).closest("tr")!;
    expect(within(crewComforts).getAllByRole("cell").map((c) => c.textContent)).toEqual(["3", "0"]);

    const skillComforts = within(skillsSection).getByRole("rowheader", { name: "Comforts given" }).closest("tr")!;
    expect(within(skillComforts).getAllByRole("cell").map((c) => c.textContent)).toEqual(["3", ""]);

    const crewDismantles = within(crewSection).getByRole("rowheader", { name: "Items dismantled" }).closest("tr")!;
    expect(within(crewDismantles).getAllByRole("cell").map((c) => c.textContent)).toEqual(["0", "2"]);

    const skillDismantles = within(skillsSection).getByRole("rowheader", { name: "Items dismantled" }).closest("tr")!;
    expect(within(skillDismantles).getAllByRole("cell").map((c) => c.textContent)).toEqual(["", "2"]);
  });

  it("renders skill headings and stat labels in French and Spanish", async () => {
    const crew = [seat("p0", "janice", { comforts_given: 2, skill_shrink_morale_generated: 6 })];

    await i18n.changeLanguage("fr");
    const { rerender } = render(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={new Intl.NumberFormat("fr")} />);
    const frSection = screen.getByRole("heading", { name: "Compétences" }).closest("section")!;
    expect(within(frSection).getByText("Psy")).toBeTruthy();
    expect(within(frSection).getByRole("rowheader", { name: "Réconforts donnés" })).toBeTruthy();

    await i18n.changeLanguage("es");
    rerender(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={new Intl.NumberFormat("es")} />);
    const esSection = screen.getByRole("heading", { name: "Habilidades" }).closest("section")!;
    expect(within(esSection).getByText("Psicólogo")).toBeTruthy();
    expect(within(esSection).getByRole("rowheader", { name: "Consuelos dados" })).toBeTruthy();
  });

  it("renders Mush skill stats in the Skills section across en, fr, and es (#765)", async () => {
    const crew = [
      seat("p0", "paola", { skill_pyromane_fires_caused: 3, delogs_performed: 1, skill_defacer_lines_hidden: 5 }),
      seat("p1", "kuanti", { doors_sabotaged: 2, skill_doorman_ap_spent: 2 }),
    ];

    const { rerender } = render(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={fmt} />);
    const enSection = screen.getByRole("heading", { name: "Skills" }).closest("section")!;
    expect(within(enSection).getByText("Pyromaniac")).toBeTruthy();
    expect(within(enSection).getByText("Defacer")).toBeTruthy();
    expect(within(enSection).getByText("Doorman")).toBeTruthy();
    expect(within(enSection).getByRole("rowheader", { name: "Fires caused" })).toBeTruthy();
    expect(within(enSection).getByRole("rowheader", { name: "Log lines hidden" })).toBeTruthy();

    await i18n.changeLanguage("fr");
    rerender(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={new Intl.NumberFormat("fr")} />);
    const frSection = screen.getByRole("heading", { name: "Compétences" }).closest("section")!;
    expect(within(frSection).getByText("Pyromane")).toBeTruthy();
    expect(within(frSection).getByRole("rowheader", { name: "Incendies provoqués" })).toBeTruthy();

    await i18n.changeLanguage("es");
    rerender(<EndStats crew={crew} shipStats={undefined} youId="p0" fmt={new Intl.NumberFormat("es")} />);
    const esSection = screen.getByRole("heading", { name: "Habilidades" }).closest("section")!;
    expect(within(esSection).getByText("Pirómano")).toBeTruthy();
    expect(within(esSection).getByRole("rowheader", { name: "Incendios provocados" })).toBeTruthy();
  });
});
