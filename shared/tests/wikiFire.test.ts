import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { projectStatus } from "../src/projects.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiFireActions, wikiFireNumbers } from "../src/wikiFire.ts";

const editedConfig = () => structuredClone(DEFAULT_CONFIG) as GameConfig;
const { extinguish } = DEFAULT_CONFIG;

describe("fighting a fire, on the wiki (#952)", () => {
  it("reads each way to put one out from the rules", () => {
    const { ap } = extinguish.cost;
    const { dirtyChance, injuryChance, manual } = extinguish;
    expect(wikiFireActions(DEFAULT_CONFIG)).toEqual([
      { action: "extinguish", ap, chance: extinguish.chance, dirtyChance, injuryChance },
      { action: "extinguish", skill: "fireman", ap, chance: 1, dirtyChance, injuryChance },
      {
        action: "extinguish_manually",
        skill: "fireman",
        ap,
        chance: manual.chance,
        dirtyChance: manual.dirtyChance,
        injuryChance: manual.injuryChance,
      },
    ]);
    const config = editedConfig();
    config.extinguish.chance = 0.3;
    config.project.autoWatering.extinguishChance = 0.4;
    expect(wikiFireActions(config)[0]!.chance).toBe(0.3);
    expect(wikiFireNumbers(config).sprinklersChance).toBe(0.4);
  });

  it("is right that a miss raises the next chance alike for both actions", () => {
    expect(extinguish.manual.failureMultiplier).toBe(DEFAULT_CONFIG.failureMultiplier);
  });

  it("names projects that are built", () => {
    for (const id of ["FIRE_SENSOR", "AUTO_WATERING"] as const) expect(projectStatus(id), id).toBe("full");
  });
});
