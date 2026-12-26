import { describe, expect, it } from "vitest";
import { CAMERA_EQUIPMENT, DYNARCADE_EQUIPMENT, PROJECT_COMPLETE, RESEARCH_COMPLETE, SUPER_CALC_EQUIPMENT, type EquipmentView, type ProjectId, type RoomLayout } from "@mush2/shared";
import { shipArt } from "./shipArt.ts";
import { CAMERA_SLICES } from "../../src/iso/equipmentTiles.ts";
import { HIDDEN, LOOKS, roomAppearance } from "../../src/iso/roomAppearance.ts";
import { HUMAN_TANK_FULL_SLICE } from "../../src/iso/shipLayout.ts";

type Input = Parameters<typeof roomAppearance>[0];

const appearance = (input: Partial<Input> = {}) =>
  roomAppearance({ room: undefined, equipment: [], presumed: [], projects: undefined, research: undefined, pilgredRepaired: false, humanTankFull: undefined, ...input });
const done = (...ids: ProjectId[]) => ({ projects: Object.fromEntries(ids.map((id) => [id, PROJECT_COMPLETE])) });
const machine = (type: string): EquipmentView => ({ id: type, type });
const roomWith = (...slices: string[]) => ({ id: "NEXUS_ROOM", tiles: slices.map((slice) => ({ slice })) }) as unknown as RoomLayout;

describe("roomAppearance: looks", () => {
  const GUARANA = { research: { GUARANA_CAPUCCINO: RESEARCH_COMPLETE } };

  it("changes nothing on a new ship", () => {
    expect(appearance().looks.size).toBe(0);
  });

  it.each<[string, Partial<Input>, Record<string, string>]>([
    ["PILGRED repaired", { pilgredRepaired: true }, { core_pilgred: "core_pilgred_upgrade" }],
    ["a dead Mush", { humanTankFull: true }, { human_tank: "human_tank_full" }],
    ["auxiliary terminals", done("AUXILIARY_TERMINAL"), { auxiliary_terminal_neron: "auxiliary_terminal_neron_upgrade_a" }],
    ["auxiliary terminals with the NERON thread", done("AUXILIARY_TERMINAL", "NERON_PROJECT_THREAD"), { auxiliary_terminal_neron: "auxiliary_terminal_neron_upgrade_b" }],
    ["the NERON thread alone", done("NERON_PROJECT_THREAD"), {}],
    ["Bay Door XXL", done("BAY_DOOR_XXL"), { bay_window: "bay_window_upgrade" }],
    ["Plasma Shield", done("PLASMA_SHIELD"), { plasma_shield: "plasma_shield_upgrade" }],
    ["the patrol ship launcher", done("PATROL_SHIP_LAUNCHER"), { bay_alpha_platform: "bay_alpha_platform_upgrade", bay_beta_platform: "bay_beta_platform_upgrade" }],
    ["extra ammo", done("PATROLSHIP_EXTRA_AMMO"), { spaceship: "spaceship_upgrade_a" }],
    ["the blaster gun", done("PATROLSHIP_BLASTER_GUN"), { spaceship: "spaceship_upgrade_b" }],
    ["extra ammo and the blaster gun", done("PATROLSHIP_EXTRA_AMMO", "PATROLSHIP_BLASTER_GUN"), { spaceship: "spaceship_upgrade_ab" }],
    ["the fission roaster", done("FISSION_COFFEE_ROASTER"), { coffee: "coffee_upgrade_a" }],
    ["guarana", GUARANA, { coffee: "coffee_upgrade_b" }],
    ["the fission roaster and guarana", { ...done("FISSION_COFFEE_ROASTER"), ...GUARANA }, { coffee: "coffee_upgrade_ab" }],
    ["the incubator", done("HYDROPONIC_INCUBATOR"), { garden: "garden_upgrade_a" }],
    ["the heat lamp", done("HEAT_LAMP"), { garden: "garden_upgrade_b" }],
    ["the incubator and the heat lamp", done("HYDROPONIC_INCUBATOR", "HEAT_LAMP"), { garden: "garden_upgrade_ab" }],
    ["the antigrav propeller", done("ICARUS_ANTIGRAV_PROPELLER"), { icarus: "icarus_upgrade_a" }],
    ["the larger bay", done("ICARUS_LARGER_BAY"), { icarus: "icarus_upgrade_b" }],
    ["the antigrav propeller and the larger bay", done("ICARUS_ANTIGRAV_PROPELLER", "ICARUS_LARGER_BAY"), { icarus: "icarus_upgrade_ab" }],
  ])("%s", (_, input, looks) => {
    expect(Object.fromEntries(appearance(input).looks)).toEqual(looks);
  });

  it("waits for 100%", () => {
    expect(appearance({ projects: { PLASMA_SHIELD: 99 }, research: { GUARANA_CAPUCCINO: 99 } }).looks.size).toBe(0);
  });

  it("reads the Super Calculator from the room's own equipment in its room, and as presumed elsewhere", () => {
    const superCalc = [machine(SUPER_CALC_EQUIPMENT)];
    for (const slice of ["server", "server_active"]) {
      expect(appearance({ room: roomWith(slice), equipment: superCalc }).looks.get("server")).toBe("server_active");
      // Dismantled: its research is complete, but you can see it is gone.
      expect(appearance({ room: roomWith(slice), presumed: superCalc }).looks.has("server")).toBe(false);
    }
    expect(appearance({ room: roomWith("bed"), presumed: superCalc }).looks.get("server")).toBe("server_active");
    expect(appearance({ room: roomWith("bed"), equipment: superCalc }).looks.has("server")).toBe(false);
  });
});

describe("roomAppearance: hidden scenery", () => {
  const sprinklers = ["auto_watering", "auto_watering_2", "auto_watering_2_bay"];
  const icarusReturn = ["auto_return_icarus", "auto_return_icarus2"];
  const magneticNet = ["magnetic_net", "magnetic_net_2"];
  const cameras = [...CAMERA_SLICES];
  const both = (input: Partial<Input>) => {
    const { hidden, hiddenElsewhere } = appearance(input);
    return [[...hidden].sort(), [...hiddenElsewhere].sort()];
  };
  const inBoth = (...slices: string[]) => [slices.sort(), slices];

  it("hides the sprinklers, the Icarus return gear and the magnetic net until their projects are complete", () => {
    const all = inBoth(...sprinklers, ...icarusReturn, ...magneticNet, ...cameras);
    expect(both({})).toEqual(all);
    expect(both({ projects: { AUTO_WATERING: 99, AUTO_RETURN_ICARUS: 50, MAGNETIC_NET: 99 } })).toEqual(all);
  });

  it("shows each project's scenery once that project completes", () => {
    expect(both(done("AUTO_WATERING"))).toEqual(inBoth(...icarusReturn, ...magneticNet, ...cameras));
    expect(both(done("AUTO_RETURN_ICARUS"))).toEqual(inBoth(...sprinklers, ...magneticNet, ...cameras));
    expect(both(done("MAGNETIC_NET"))).toEqual(inBoth(...sprinklers, ...icarusReturn, ...cameras));
    expect(both(done("AUTO_WATERING", "AUTO_RETURN_ICARUS", "MAGNETIC_NET"))).toEqual(inBoth(...cameras));
  });

  it("hides the broken patrol ship once the Dynarcade is known in either list", () => {
    const dynarcade = [machine(DYNARCADE_EQUIPMENT)];
    const wreckHidden = (input: Partial<Input>) => [appearance(input).hidden.has("spaceship_broken"), appearance(input).hiddenElsewhere.has("spaceship_broken")];
    expect(wreckHidden({})).toEqual([false, false]);
    expect(wreckHidden({ equipment: dynarcade })).toEqual([true, true]);
    // Dismantled, seen from its own room: the wreck doesn't come back.
    expect(wreckHidden({ room: roomWith("spaceship_broken"), presumed: dynarcade })).toEqual([true, true]);
  });

  it("shows a camera only in this room, once installed, and never one in another room", () => {
    const camera = [machine(CAMERA_EQUIPMENT)];
    for (const slice of cameras) {
      expect(appearance().hidden.has(slice)).toBe(true);
      expect(appearance({ equipment: camera }).hidden.has(slice)).toBe(false);
      expect(appearance({ equipment: camera, presumed: camera }).hiddenElsewhere.has(slice)).toBe(true);
    }
  });
});

it("names only slices the ship art has", () => {
  const slices = { ...shipArt().slices, human_tank_full: HUMAN_TANK_FULL_SLICE };
  const named = [...LOOKS.flatMap((l) => [l.slice, l.as]), ...HIDDEN.flatMap((h) => h.slices), ...CAMERA_SLICES];
  expect(named.filter((s) => !(s in slices))).toEqual([]);
});
