import { describe, expect, it } from "vitest";
import { crewGroups, type CrewProps } from "./CrewBar.tsx";

const other = (character: CrewProps["players"][number]["character"], extra: Partial<CrewProps["players"][number]> = {}) =>
  ({ character, alive: true, ...extra }) as CrewProps["players"][number];

const base: CrewProps = { players: [other("chun")], you: { character: "ian", role: "human", alive: true }, seats: 4, preselection: true };

describe("crewGroups", () => {
  it("lists the sleepers among the cryo characters when they fill the empty seats", () => {
    const { characters, cryo } = crewGroups({ ...base, players: [other("chun"), other("hua", { unclaimed: true })], sleepers: ["paola"] });
    expect(characters.cryo).toEqual(["hua", "paola"]);
    expect(cryo).toBe(2);
  });

  it("keeps the empty seats anonymous when the lineup has more sleepers than seats", () => {
    const { characters, cryo } = crewGroups({ ...base, sleepers: ["paola", "hua", "roland"] });
    expect(characters.cryo).toEqual([]);
    expect(cryo).toBe(2);
  });

  it("shows no sleepers once the Mush are chosen", () => {
    expect(crewGroups({ ...base, preselection: false, sleepers: ["paola", "hua"] }).characters.cryo).toEqual([]);
  });
});
