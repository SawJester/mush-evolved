import { describe, expect, it } from "vitest";
import { CHARACTERS } from "../src/characters.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { CHARACTER_SKILLS } from "../src/skills.ts";
import {
  WIKI_INCIDENT_URGENCIES,
  compareUrgency,
  wikiBreakableUrgency,
  wikiCharacterIncidents,
  wikiIncidentResponse,
} from "../src/wikiIncidentResponse.ts";
import { WIKI_INCIDENTS, wikiBreakables } from "../src/wikiIncidents.ts";

describe("who responds to an incident, on the wiki (#949)", () => {
  it("gives every incident and every breakable type an urgency", () => {
    for (const id of WIKI_INCIDENTS) expect(WIKI_INCIDENT_URGENCIES, id).toContain(wikiIncidentResponse(id)?.urgency);
    for (const { type } of wikiBreakables(DEFAULT_CONFIG)) expect(() => wikiBreakableUrgency(type), type).not.toThrow();
    expect(() => wikiBreakableUrgency("NOT_A_TYPE")).toThrow();
  });

  it("puts a broken oxygen tank before a broken fuel tank", () => {
    expect(compareUrgency(wikiBreakableUrgency("OXYGEN_TANK"), wikiBreakableUrgency("FUEL_TANK"))).toBeLessThan(0);
    expect(compareUrgency(wikiIncidentResponse("oxygen_leak").urgency, wikiIncidentResponse("fuel_leak").urgency)).toBeLessThan(0);
  });

  it("lists an incident for every character who can have one of its skills, and nobody else", () => {
    for (const id of WIKI_INCIDENTS) {
      const { skills } = wikiIncidentResponse(id);
      for (const { id: character } of CHARACTERS) {
        const helpful = skills.filter((skill) => CHARACTER_SKILLS[character].includes(skill));
        const listed = wikiCharacterIncidents(character).find((incident) => incident.id === id);
        expect(listed?.skills ?? [], `${character} ${id}`).toEqual(helpful);
      }
    }
  });

  it("lists a character's incidents most urgent first, and none for a character whose skills don't help", () => {
    const raluca = wikiCharacterIncidents("raluca").map(({ id }) => id);
    expect(raluca[0]).toBe("oxygen_leak");
    expect(raluca.indexOf("oxygen_leak")).toBeLessThan(raluca.indexOf("fuel_leak"));
    expect(wikiCharacterIncidents("andie")).toEqual([]);
  });
});
