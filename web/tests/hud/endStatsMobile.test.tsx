// @vitest-environment jsdom
//
// The post-game Stats tab on a phone: every seat in its own column, as on desktop (no seat picker).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CrewReveal } from "@mush2/shared";
import { loadGameLocale } from "../../src/i18n/index.ts";
import { EndStats } from "../../src/hud/EndStats.tsx";

vi.mock("../../src/useMobile.ts", () => ({ useMobile: () => true }));
await loadGameLocale();

afterEach(cleanup);

const seat = (id: string, character: CrewReveal["character"], moved: number) => ({ id, character, alive: true, stats: { rooms_moved: moved } }) as unknown as CrewReveal;
const crew = [seat("p0", "jinsu", 3), seat("p1", "kuanti", 9)];
const fmt = new Intl.NumberFormat("en");

describe("EndStats on a phone", () => {
  it("shows every seat's column, with no seat picker", () => {
    render(<EndStats crew={crew} shipStats={undefined} youId="p1" fmt={fmt} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent).slice(0, 3)).toEqual(["Stat", "Jin Su", "Kuan Ti"]);
    expect(screen.getByRole("cell", { name: "3" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "9" })).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("leaves a seat's cell blank in the skills section when it has no value", () => {
    const skillCrew = [
      { id: "p0", character: "paola", alive: true, stats: { skill_astrophysician_ap_saved: 4 } } as unknown as CrewReveal,
      { id: "p1", character: "kuanti", alive: true, stats: {} } as unknown as CrewReveal,
    ];
    render(<EndStats crew={skillCrew} shipStats={undefined} youId="p1" fmt={fmt} />);
    expect(screen.getByRole("rowheader", { name: "AP saved (scans)" })).toBeTruthy();
    expect(screen.getAllByRole("cell").map((c) => c.textContent)).toEqual(["4", ""]);
  });
});
