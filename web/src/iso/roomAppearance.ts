// What the ship's scenery looks like right now: which tiles are drawn as another slice, and which aren't drawn at
// all. Every project, research and machine that changes scenery is named here, never in IsoRoom, so a new one is an
// entry in LOOKS or HIDDEN plus its test. Pure: it reads only what the view already gives everyone in the room.
//
// A look that animates on its own also needs its slice in AMBIENT_SLICES (scene.ts).

import { CAMERA_EQUIPMENT, DYNARCADE_EQUIPMENT, PROJECT_COMPLETE, RESEARCH_COMPLETE, SUPER_CALC_EQUIPMENT, type EquipmentView, type ProjectId, type ResearchId, type RoomLayout } from "@mush2/shared";
import { CAMERA_SLICES } from "./equipmentTiles.ts";

/** Ship-wide facts, public to everyone, that scenery depends on. */
interface ShipFlags {
  /** PILGRED works. */
  pilgredRepaired: boolean;
  /** A Mush has died on the ship. */
  humanTankFull: boolean;
}

/** Something that holds or doesn't: a completed project or research, a machine that is aboard, a ship flag. */
type Condition = { project: ProjectId } | { research: ResearchId } | { machine: string } | { flag: keyof ShipFlags };

interface Look {
  slice: string;
  /** All must hold. */
  when: readonly Condition[];
  /** The slice drawn instead; it must be the same size. */
  as: string;
}

/** Slices drawn as another one. The first entry of a slice whose conditions all hold wins, so combinations come first. */
export const LOOKS: readonly Look[] = [
  { slice: "core_pilgred", when: [{ flag: "pilgredRepaired" }], as: "core_pilgred_upgrade" },
  { slice: "human_tank", when: [{ flag: "humanTankFull" }], as: "human_tank_full" },
  { slice: "server", when: [{ machine: SUPER_CALC_EQUIPMENT }], as: "server_active" },
  { slice: "auxiliary_terminal_neron", when: [{ project: "AUXILIARY_TERMINAL" }, { project: "NERON_PROJECT_THREAD" }], as: "auxiliary_terminal_neron_upgrade_b" },
  { slice: "auxiliary_terminal_neron", when: [{ project: "AUXILIARY_TERMINAL" }], as: "auxiliary_terminal_neron_upgrade_a" },
  { slice: "bay_window", when: [{ project: "BAY_DOOR_XXL" }], as: "bay_window_upgrade" },
  { slice: "plasma_shield", when: [{ project: "PLASMA_SHIELD" }], as: "plasma_shield_upgrade" },
  { slice: "bay_alpha_platform", when: [{ project: "PATROL_SHIP_LAUNCHER" }], as: "bay_alpha_platform_upgrade" },
  { slice: "bay_beta_platform", when: [{ project: "PATROL_SHIP_LAUNCHER" }], as: "bay_beta_platform_upgrade" },
  { slice: "spaceship", when: [{ project: "PATROLSHIP_EXTRA_AMMO" }, { project: "PATROLSHIP_BLASTER_GUN" }], as: "spaceship_upgrade_ab" },
  { slice: "spaceship", when: [{ project: "PATROLSHIP_EXTRA_AMMO" }], as: "spaceship_upgrade_a" },
  { slice: "spaceship", when: [{ project: "PATROLSHIP_BLASTER_GUN" }], as: "spaceship_upgrade_b" },
  { slice: "coffee", when: [{ project: "FISSION_COFFEE_ROASTER" }, { research: "GUARANA_CAPUCCINO" }], as: "coffee_upgrade_ab" },
  { slice: "coffee", when: [{ project: "FISSION_COFFEE_ROASTER" }], as: "coffee_upgrade_a" },
  { slice: "coffee", when: [{ research: "GUARANA_CAPUCCINO" }], as: "coffee_upgrade_b" },
  { slice: "garden", when: [{ project: "HYDROPONIC_INCUBATOR" }, { project: "HEAT_LAMP" }], as: "garden_upgrade_ab" },
  { slice: "garden", when: [{ project: "HYDROPONIC_INCUBATOR" }], as: "garden_upgrade_a" },
  { slice: "garden", when: [{ project: "HEAT_LAMP" }], as: "garden_upgrade_b" },
  { slice: "icarus", when: [{ project: "ICARUS_ANTIGRAV_PROPELLER" }, { project: "ICARUS_LARGER_BAY" }], as: "icarus_upgrade_ab" },
  { slice: "icarus", when: [{ project: "ICARUS_ANTIGRAV_PROPELLER" }], as: "icarus_upgrade_a" },
  { slice: "icarus", when: [{ project: "ICARUS_LARGER_BAY" }], as: "icarus_upgrade_b" },
];

/** Slices the ship art draws that are left out `until` something completes, or `once` something replaces them. */
export const HIDDEN: readonly ({ slices: readonly string[] } & ({ until: Condition } | { once: Condition }))[] = [
  { slices: ["auto_watering", "auto_watering_2", "auto_watering_2_bay"], until: { project: "AUTO_WATERING" } },
  { slices: ["auto_return_icarus", "auto_return_icarus2"], until: { project: "AUTO_RETURN_ICARUS" } },
  { slices: ["magnetic_net", "magnetic_net_2"], until: { project: "MAGNETIC_NET" } },
  // The Dynarcade takes the broken patrol ship's place in Alpha Bay 2.
  { slices: ["spaceship_broken"], once: { machine: DYNARCADE_EQUIPMENT } },
];

interface AppearanceInput {
  /** The room you see, as drawn. */
  room: RoomLayout | undefined;
  /** Its equipment, from the view. */
  equipment: readonly EquipmentView[];
  /** What completed researches and projects built in rooms you aren't in (`presumedEquipment`, shared). */
  presumed: readonly EquipmentView[];
  /** Percent done, by id. */
  projects: Readonly<Record<string, number>> | undefined;
  research: Readonly<Record<string, number>> | undefined;
  pilgredRepaired: boolean;
  humanTankFull: boolean | undefined;
}

export interface RoomAppearance {
  /** Slices drawn as another slice, in every room. */
  looks: ReadonlyMap<string, string>;
  /** Slices not drawn in the room you see. */
  hidden: ReadonlySet<string>;
  /** Slices not drawn in the rooms around it. */
  hiddenElsewhere: ReadonlySet<string>;
}

export function roomAppearance({ room, equipment, presumed, projects, research, pilgredRepaired, humanTankFull }: AppearanceInput): RoomAppearance {
  const flags: ShipFlags = { pilgredRepaired, humanTankFull: !!humanTankFull };
  const holds = (c: Condition, machines: readonly EquipmentView[]): boolean => {
    if ("project" in c) return (projects?.[c.project] ?? 0) >= PROJECT_COMPLETE;
    if ("research" in c) return (research?.[c.research] ?? 0) >= RESEARCH_COMPLETE;
    if ("machine" in c) return machines.some((e) => e.type === c.machine);
    return flags[c.flag];
  };

  const looks = new Map<string, string>();
  for (const { slice, when, as } of LOOKS) {
    if (looks.has(slice)) continue;
    // Where you can see the tile, the room's own equipment says whether the machine is there; elsewhere it is presumed.
    const here = !!room?.tiles.some((t) => t.slice === slice || t.slice === as);
    if (when.every((c) => holds(c, here ? equipment : presumed))) looks.set(slice, as);
  }

  // What a machine replaced stays gone if it is known in either list: dismantling the machine doesn't bring it back.
  const known = [...equipment, ...presumed];
  const hiddenElsewhere = new Set(HIDDEN.flatMap((h) => (("until" in h ? !holds(h.until, known) : holds(h.once, known)) ? h.slices : [])));
  const hidden = new Set(hiddenElsewhere);
  // The layout has a camera tile in every room. It is drawn only here, and only once a camera is installed
  // (other rooms' cameras are hidden information, so they are never drawn).
  for (const s of CAMERA_SLICES) hiddenElsewhere.add(s);
  if (!equipment.some((e) => e.type === CAMERA_EQUIPMENT)) for (const s of CAMERA_SLICES) hidden.add(s);
  return { looks, hidden, hiddenElsewhere };
}
