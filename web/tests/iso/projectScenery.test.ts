import { describe, expect, it } from "vitest";
import { PROJECT_COMPLETE } from "@mush2/shared";
import { unbuiltScenery } from "../../src/iso/IsoRoom.tsx";

describe("unbuiltScenery", () => {
  const sprinklers = ["auto_watering", "auto_watering_2", "auto_watering_2_bay"];
  const icarusReturn = ["auto_return_icarus", "auto_return_icarus2"];

  it("hides the sprinklers and the Icarus return gear until their projects are complete", () => {
    expect([...unbuiltScenery(undefined)].sort()).toEqual([...icarusReturn, ...sprinklers].sort());
    expect([...unbuiltScenery({ AUTO_WATERING: 99, AUTO_RETURN_ICARUS: 50 })].sort()).toEqual([...icarusReturn, ...sprinklers].sort());
  });

  it("shows each project's scenery once that project completes", () => {
    expect([...unbuiltScenery({ AUTO_WATERING: PROJECT_COMPLETE })].sort()).toEqual(icarusReturn.sort());
    expect([...unbuiltScenery({ AUTO_RETURN_ICARUS: PROJECT_COMPLETE })].sort()).toEqual(sprinklers.sort());
    expect(unbuiltScenery({ AUTO_WATERING: PROJECT_COMPLETE, AUTO_RETURN_ICARUS: PROJECT_COMPLETE }).size).toBe(0);
  });
});
