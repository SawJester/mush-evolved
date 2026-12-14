import { describe, expect, it } from "vitest";
import { PROJECT_COMPLETE } from "@mush2/shared";
import { unbuiltScenery } from "../../src/iso/IsoRoom.tsx";

describe("unbuiltScenery", () => {
  const sprinklers = ["auto_watering", "auto_watering_2", "auto_watering_2_bay"];
  const icarusReturn = ["auto_return_icarus", "auto_return_icarus2"];
  const magneticNet = ["magnetic_net", "magnetic_net_2"];
  const all = [...icarusReturn, ...magneticNet, ...sprinklers].sort();

  it("hides the sprinklers, the Icarus return gear and the magnetic net until their projects are complete", () => {
    expect([...unbuiltScenery(undefined)].sort()).toEqual(all);
    expect([...unbuiltScenery({ AUTO_WATERING: 99, AUTO_RETURN_ICARUS: 50, MAGNETIC_NET: 99 })].sort()).toEqual(all);
  });

  it("shows each project's scenery once that project completes", () => {
    expect([...unbuiltScenery({ AUTO_WATERING: PROJECT_COMPLETE })].sort()).toEqual([...icarusReturn, ...magneticNet].sort());
    expect([...unbuiltScenery({ AUTO_RETURN_ICARUS: PROJECT_COMPLETE })].sort()).toEqual([...magneticNet, ...sprinklers].sort());
    expect([...unbuiltScenery({ MAGNETIC_NET: PROJECT_COMPLETE })].sort()).toEqual([...icarusReturn, ...sprinklers].sort());
    expect(unbuiltScenery({ AUTO_WATERING: PROJECT_COMPLETE, AUTO_RETURN_ICARUS: PROJECT_COMPLETE, MAGNETIC_NET: PROJECT_COMPLETE }).size).toBe(0);
  });
});
