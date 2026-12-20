// @vitest-environment jsdom
import type { OtherPlayerView } from "@mush2/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CREW_ICONS } from "../../src/art/assets.ts";
import { CrewBar, crewGroups } from "../../src/hud/CrewBar.tsx";

vi.hoisted(() => {
  Element.prototype.getAnimations = () => [];
});

afterEach(cleanup);

vi.mock("react-i18next", async () => {
  const { keyFromSelector } = await import("i18next");
  return {
    useTranslation: () => ({
      t: (key: string | (($: never) => unknown), o?: { count?: number; summary?: string }) =>
        `${typeof key === "function" ? keyFromSelector(key as never) : key}:${o?.count ?? o?.summary ?? ""}`,
      i18n: { language: "en" },
    }),
  };
});
vi.mock("../../src/i18n/names.ts", () => ({ useNames: () => ({ characterGiven: (id: string) => id }) }));

const other = (character: string, alive: boolean, mush = false) =>
  ({ id: character, isBot: false, character, alive, ready: false, statuses: [], skills: [], ...(mush ? { mush: true } : {}) }) as OtherPlayerView;

describe("crewGroups", () => {
  it("groups by the view's mush flag, you included, and counts empty seats as cryo", () => {
    const players = [other("chun", true), other("hua", true, true), other("ian", false), other("kuanti", false, true)];
    const groups = crewGroups({ players, you: { character: "jinsu", role: "mush", alive: true }, seats: 8, preselection: false });
    expect(groups).toEqual({
      characters: { alive: ["chun"], mush: ["jinsu", "hua"], cryo: [], dead: ["ian"], deadMush: ["kuanti"] },
      cryo: 3,
    });
  });

  it("shows a human alive, dead, and any dead alpha Mush flagged by the view", () => {
    const players = [other("chun", true), other("ian", false), other("kuanti", false, true)];
    const groups = crewGroups({ players, you: { character: "jinsu", role: "human", alive: false }, seats: 4, preselection: false });
    expect(groups.characters).toEqual({ alive: ["chun"], mush: [], cryo: [], dead: ["jinsu", "ian"], deadMush: ["kuanti"] });
    expect(groups.cryo).toBe(0);
  });
});

describe("crewGroups with unclaimed bodies (#529)", () => {
  const players = [other("chun", true), { ...other("hua", true), unclaimed: true as const }];
  it("shows them as cryo, by name, before the Mush are chosen: they take no seat", () => {
    const groups = crewGroups({ players, you: { character: "jinsu", role: "human", alive: true }, seats: 5, preselection: true });
    expect(groups.characters).toEqual({ alive: ["jinsu", "chun"], mush: [], cryo: ["hua"], dead: [], deadMush: [] });
    expect(groups.cryo).toBe(3);
  });

  it("shows them alive once the Mush are chosen", () => {
    const groups = crewGroups({ players, you: { character: "jinsu", role: "human", alive: true }, seats: 3, preselection: false });
    expect(groups.characters.alive).toEqual(["jinsu", "chun", "hua"]);
    expect(groups.cryo).toBe(0);
  });
});

describe("crewGroups without a you", () => {
  it("adds no phantom crewmate and counts empty seats from players alone", () => {
    const players = [other("chun", true), other("hua", true, true), other("ian", false)];
    const groups = crewGroups({ players, seats: 5, preselection: false });
    expect(groups.characters).toEqual({ alive: ["chun"], mush: ["hua"], cryo: [], dead: ["ian"], deadMush: [] });
    expect(groups.cryo).toBe(2);
  });
});

describe("CrewBar", () => {
  it("draws one figure per seat, grouped alive, Mush, cryo, dead, dead Mush", () => {
    const out = renderToStaticMarkup(
      <CrewBar
        players={[other("ian", false), other("chun", true), other("kuanti", false, true)]}
        you={{ character: "jinsu", role: "human", alive: true }}
        seats={5}
        preselection={false}
        livingAlphaMush={1}
      />,
    );
    const icons = [...out.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
    // A human's anonymous living alpha Mush keeps the Mush icon in the bar; the unknown crew member is popover-only.
    expect(icons).toEqual([CREW_ICONS.alive, CREW_ICONS.mush, CREW_ICONS.cryo, CREW_ICONS.dead, CREW_ICONS.deadMush]);
    expect(out).not.toContain("unknown-figure");
    expect(out).toContain('aria-label="crew.label:crew.count.alive:1, crew.count.mush:1, crew.count.cryo:1, crew.count.dead:1, and crew.count.deadMush:1"');
  });

  it("for humans, lists all living crew under the alive heading, unknown figures for living alpha Mush, and dead alpha Mush under dead Mush", () => {
    render(
      <CrewBar
        players={[other("chun", true), other("hua", true), other("ian", false), other("kuanti", false, true)]}
        you={{ character: "jinsu", role: "human", alive: true }}
        seats={5}
        preselection={false}
        livingAlphaMush={1}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    const sections = [...document.querySelectorAll(".crew-group")].map((s) => ({
      heading: s.querySelector("h3 span")?.textContent,
      names: [...s.querySelectorAll(".crew-figure-name")].map((n) => n.textContent),
      unknowns: s.querySelectorAll('.unknown-figure[role="img"]').length,
    }));
    expect(sections).toEqual([
      { heading: "crew.count.alive:3", names: ["jinsu", "chun", "hua"], unknowns: 0 },
      { heading: "crew.count.mush:1", names: [], unknowns: 1 },
      { heading: "crew.count.dead:1", names: ["ian"], unknowns: 0 },
      { heading: "crew.count.deadMush:1", names: ["kuanti"], unknowns: 0 },
    ]);
    expect(screen.getByRole("img", { name: "crew.unknown:" })).toBeTruthy();
  });

  it("for Mush, lists all living and dead Mush with their character sprites regardless of livingAlphaMush", () => {
    render(
      <CrewBar
        players={[other("chun", true), other("hua", true, true), other("kuanti", false, true)]}
        you={{ character: "jinsu", role: "mush", alive: true }}
        seats={4}
        preselection={false}
        livingAlphaMush={1}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    const sections = [...document.querySelectorAll(".crew-group")].map((s) => ({
      heading: s.querySelector("h3 span")?.textContent,
      names: [...s.querySelectorAll(".crew-figure-name")].map((n) => n.textContent),
    }));
    expect(sections).toEqual([
      { heading: "crew.count.alive:1", names: ["chun"] },
      { heading: "crew.count.mush:2", names: ["jinsu", "hua"] },
      { heading: "crew.count.deadMush:1", names: ["kuanti"] },
    ]);
  });

  it("without a you, shows the flagged Mush by name rather than an anonymous count", () => {
    render(<CrewBar players={[other("chun", true), other("hua", true, true)]} seats={2} preselection={false} livingAlphaMush={2} />);
    fireEvent.click(screen.getByRole("button"));
    const sections = [...document.querySelectorAll(".crew-group")].map((s) => ({
      heading: s.querySelector("h3 span")?.textContent,
      names: [...s.querySelectorAll(".crew-figure-name")].map((n) => n.textContent),
    }));
    expect(sections).toEqual([
      { heading: "crew.count.alive:1", names: ["chun"] },
      { heading: "crew.count.mush:1", names: ["hua"] },
    ]);
    expect(document.querySelector(".unknown-figure")).toBeNull();
  });
});
