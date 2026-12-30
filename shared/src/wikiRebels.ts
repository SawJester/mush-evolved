// What the wiki's rebel base pages show (#900): for each base, its place in the calling order, whether its bonus is given
// once or lasts, and the things the bonus affects; for the overview, every number of decoding. Read from the config. What
// a base gives is the game's own text (`comms.rebels.<id>.effect`); how decoding works is worded in `wiki.rebel.*`
// (wiki/src/content/i18n/), so a change to comms.ts or actions/decode_rebel.ts must update it. Pure: no state, no RNG.

import { centauriBlasters } from "./expeditions.ts";
import { ITRACKIE_ITEM, type ItemTypeId } from "./itemIds.ts";
import { STATUS_NUMBERS } from "./modifiers/status/numbers.ts";
import { PATROL_INTERFACE } from "./patrol.ts";
import { REBEL_BASES, type RebelBaseId } from "./rebelBases.ts";
import type { GameConfig } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";

type Config = DeepReadonly<GameConfig>;

/** Given once when the base is reached, in effect from then on, or some of each (`wiki.rebel.lasts.*`). */
export type WikiRebelLasts = "once" | "always" | "both";

const LASTS: Readonly<Record<RebelBaseId, WikiRebelLasts>> = {
  WOLF: "once",
  SIRIUS: "always",
  CENTAURI: "always",
  KALADAAN: "once",
  LUYTEN_CETI: "always",
  CYGNI: "both",
};

export interface WikiRebelBase {
  id: RebelBaseId;
  /** Its place in the calling order, from 1. The same every game. */
  order: number;
  lasts: WikiRebelLasts;
  /** What the bonus affects: the items and equipment its page links to. */
  items: readonly ItemTypeId[];
  equipment: readonly string[];
}

/** The items a base's bonus affects. */
function affectedItems(config: Config, id: RebelBaseId): readonly ItemTypeId[] {
  switch (id) {
    case "SIRIUS":
      return ["uncooked_ration", "cooked_ration"];
    case "CENTAURI":
      return centauriBlasters(config);
    case "LUYTEN_CETI":
      return [ITRACKIE_ITEM];
    default:
      return [];
  }
}

/** Every rebel base, in the order they call. */
export function wikiRebelBases(config: Config): WikiRebelBase[] {
  return REBEL_BASES.map((id, index) => ({
    id,
    order: index + 1,
    lasts: LASTS[id],
    items: affectedItems(config, id),
    equipment: id === "CYGNI" ? [PATROL_INTERFACE] : [],
  }));
}

/** Every number the overview's sentences fill in. Shares are raw (1 is 100%): the wiki formats them. */
export function wikiRebelNumbers(config: Config) {
  const { rebel } = config.comms;
  return {
    ap: rebel.cost.ap,
    antennaAp: config.antenna.brokenApSurcharge,
    /** Percent of the message one decode adds before any bonus. */
    gainMin: 1,
    gainMax: rebel.gainMax,
    windowMin: rebel.windowMin,
    windowMax: rebel.windowMax,
    betweenCalls: config.cyclesPerDay,
    expertRoom: rebel.radioExpertRoom,
    expertBonus: rebel.radioExpertBonus,
    kivancBonus: rebel.kivancBonus,
    migraineLoss: 1 - STATUS_NUMBERS.migraine_disease.commsFactor,
  };
}
