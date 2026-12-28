// What the wiki's title pages show (#904): the lines of succession and the numbers behind how a title moves, what a hack
// gives and what the Commander can do, read from the config and the rules' own tables. What a trip or a launch does is
// code (`jump` in actions/travel.ts, actions/leave_orbit.ts, launch.ts), so the wiki words it by hand (`wiki.title.*` in
// wiki/src/content/i18n/), with every number filled from here. Pure: no state, no RNG.

import { EQUIPMENT_TYPES, SUPER_CALC_EQUIPMENT } from "./equipment.ts";
import type { CharacterId } from "./characters.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { STATUS_NUMBERS } from "./modifiers/status/numbers.ts";
import { SUCCESSION, TITLE_IDS, type TitleId } from "./titles.ts";
import { HUNTER_TYPES, type GameConfig, type HunterType, type RoomId } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";
import { wikiUrl } from "./wiki.ts";

/** The titles with a page of their own. */
export const WIKI_TITLE_PAGES = ["commander"] as const satisfies readonly TitleId[];
export type WikiTitleId = (typeof WIKI_TITLE_PAGES)[number];

/** The titles with no page yet, and why. Every title is here or in `WIKI_TITLE_PAGES` (wikiTitles.test.ts). */
export const WIKI_TITLES_WITHOUT_PAGE: Readonly<Partial<Record<TitleId, string>>> = {
  neron_admin: "Its page is a separate story, after #904.",
  comms_officer: "Its page is a separate story, after #904.",
};

/** A title's wiki page, or undefined while it has none (the overview then names it without a link). */
export const wikiTitlePage = (lang: string, id: TitleId): string | undefined =>
  (WIKI_TITLE_PAGES as readonly TitleId[]).includes(id) ? wikiUrl(lang, "titles", id) : undefined;

/** The rooms that start with this equipment. */
const roomsWith = (config: DeepReadonly<GameConfig>, type: string): RoomId[] =>
  Object.keys(config.equipment).filter((room) => config.equipment[room]!.some((e) => e.type === type));

export interface WikiTitle {
  id: TitleId;
  /** Its line of succession, first in line first. */
  line: readonly CharacterId[];
  /** The terminal it unlocks. */
  terminal: string;
}

export interface WikiTitlesFacts {
  titles: WikiTitle[];
  /** Hours without connecting before a holder goes inactive. */
  inactiveAfterHours: number;
  coup: { ap: number; dirtyChance: number; rooms: RoomId[] };
  anathemaAp: number;
  /** `failureFactor`: per miss in a row; `computerFactor`: with the IT Expert skill. */
  hack: { ap: number; chance: number; failureFactor: number; computerFactor: number };
}

export function wikiTitlesFacts(config: DeepReadonly<GameConfig>): WikiTitlesFacts {
  return {
    titles: TITLE_IDS.map((id) => ({ id, line: SUCCESSION[id], terminal: Object.keys(EQUIPMENT_TYPES).find((type) => EQUIPMENT_TYPES[type]!.title === id)! })),
    inactiveAfterHours: config.inactivity.inactiveAfterHours,
    coup: { ap: config.coup.cost.ap, dirtyChance: config.coup.dirtyChance, rooms: roomsWith(config, "NERON_CORE") },
    anathemaAp: config.anathema.cost.ap,
    hack: { ap: config.hack.cost.ap, chance: config.hack.successChance, failureFactor: config.failureMultiplier, computerFactor: config.hack.computerFactor },
  };
}

export interface WikiCommanderFacts {
  /** The rooms with a Command terminal. */
  rooms: RoomId[];
  turnAp: number;
  travelAp: number;
  leaveOrbit: { ap: number; fuel: number };
  /** The most fuel the Combustion chamber holds, so the longest trip. */
  maxDistance: number;
  /** Which hunters come along on a trip, by `HunterStats.follows`; `share` is the part of the first kind that does. */
  hunters: { share: number; reducedShare: number; some: HunterType[]; all: HunterType[]; never: HunterType[] };
  /** What a trip costs a human with Extreme Tinnitus. */
  tinnitus: { hp: number; morale: number };
  solAp: number;
  edenAp: number;
  /** What computing Eden's coordinates takes, and the equipment it is done at. */
  compute: { fragments: number; item: ItemTypeId; equipment: string };
  /** `devotedAp`: what a holder of Devotion gets in all. */
  mission: { ap: number; granted: number; devotedAp: number };
}

export function wikiCommanderFacts(config: DeepReadonly<GameConfig>): WikiCommanderFacts {
  const { navigation, commanderMission: mission, hunters } = config;
  const following = (follows: "share" | "all" | "never") => HUNTER_TYPES.filter((type) => hunters.types[type].follows === follows);
  const { hpLoss, moraleLoss } = STATUS_NUMBERS.extreme_tinnitus_disease;
  return {
    rooms: roomsWith(config, "PILOT_MODULE"),
    turnAp: navigation.turn.cost.ap,
    travelAp: navigation.travel.cost.ap,
    leaveOrbit: { ap: navigation.leaveOrbit.cost.ap, fuel: navigation.leaveOrbit.fuel },
    maxDistance: config.ship.combustion.max,
    hunters: {
      share: hunters.followShare,
      reducedShare: hunters.followShare * config.project.trailReducer.followMultiplier,
      some: following("share"),
      all: following("all"),
      never: following("never"),
    },
    tinnitus: { hp: hpLoss, morale: moraleLoss },
    solAp: config.pilgred.returnCost.ap,
    edenAp: config.pilgred.edenCost.ap,
    compute: { fragments: config.eden.compute.fragments, item: config.eden.compute.fragmentItem as ItemTypeId, equipment: SUPER_CALC_EQUIPMENT },
    mission: { ap: mission.cost.ap, granted: mission.apGranted, devotedAp: mission.apGranted + mission.devotedBonusAp },
  };
}
