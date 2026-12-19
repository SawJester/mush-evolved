// @vitest-environment jsdom
//
// The post-game Stats tab on a phone: one seat at a time, picked from a portrait button's drop-down.

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  it("shows your seat first, headed by the given name, and switches seats from the picker", async () => {
    render(<EndStats crew={crew} shipStats={undefined} youId="p1" fmt={fmt} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent).slice(0, 2)).toEqual(["Stat", "Kuan Ti"]);
    expect(screen.getByRole("cell", { name: "9" })).toBeTruthy();
    expect(screen.queryByRole("cell", { name: "3" })).toBeNull();

    await userEvent.click(screen.getByRole("combobox", { name: "Character: Kuan Ti" }));
    await userEvent.click(await screen.findByRole("option", { name: "Jin Su" }));
    expect(screen.getByRole("cell", { name: "3" })).toBeTruthy();
    expect(screen.queryByRole("cell", { name: "9" })).toBeNull();
  });

  it("starts on the first seat when you aren't in the crew (a replay)", () => {
    render(<EndStats crew={crew} shipStats={undefined} youId="spectator" fmt={fmt} />);
    expect(screen.getByRole("cell", { name: "3" })).toBeTruthy();
  });
});
