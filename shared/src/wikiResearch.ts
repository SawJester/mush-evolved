// What the wiki's research pages show (#899): what each research needs, what a sample is worth, what completing it leaves
// aboard and the glory it gives, plus the numbers of the overview page (samples, assays, the Mush's sabotage). All read
// from the rules' own tables and formula; what completing one leaves is found by completing it on the wiki's probe ship,
// so a new reward shows up by itself. How samples, assays and sabotage work is worded by hand (`wiki.research.*` in
// wiki/src/content/i18n/), so a change to actions/research.ts, assay.ts, relay.ts, actions/spoil_research.ts or
// actions/contaminate.ts must update it. Nothing here is drawn per game (wikiResearch.test.ts).

import { ResearchAction } from "./actions/research.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { contributionGain, type RelayProgressConfig } from "./relay.ts";
import { ANTI_MUSH_RESEARCH, RESEARCH_GLORY, RESEARCH_IDS, RESEARCH_REQUIRES, RESEARCH_SKILLS, type ResearchId, type ResearchNeed, researchEfficiency, researchNeedOrder, researchProgressConfig, researchStatus } from "./research.ts";
import type { GameConfig, PlayerState, RoomId } from "./types.ts";
import { WIKI_BASE, wikiLanguage, wikiUrl } from "./wiki.ts";
import { wikiEquipmentFacts, wikiProbeShip } from "./wikiCatalog.ts";

/** The researches with a page: every one with an effect in the game. */
export const WIKI_RESEARCH_IDS: readonly ResearchId[] = RESEARCH_IDS.filter((id) => researchStatus(id) !== "none");

/** A research's page slug: its id lower-cased, like an equipment type's (`MYCOSCAN` → `mycoscan`). */
export const wikiResearchSlug = (id: ResearchId): string => id.toLowerCase();

/** A research's wiki page, or undefined for one that isn't built. */
export const wikiResearchPage = (lang: string, id: ResearchId): string | undefined =>
  WIKI_RESEARCH_IDS.includes(id) ? wikiUrl(lang, "research", wikiResearchSlug(id)) : undefined;

/** The research overview page. */
export const wikiResearchUrl = (lang: string): string => `${WIKI_BASE}/${wikiLanguage(lang)}/research/`;

/** What one contribution adds with this many of the skills that help, before any penalty for repeated work. */
export interface WikiSampleGain {
  skills: number;
  min: number;
  max: number;
}

/**
 * What a first contribution adds, for a worker with none of `skills`, then one of them, and so on. The rules' own
 * formula (relay.ts), for any target that uses it.
 */
export function wikiSampleGains(config: Readonly<RelayProgressConfig>, player: Readonly<PlayerState>, skills: Parameters<typeof contributionGain>[3]): WikiSampleGain[] {
  return [0, ...skills.map((_, i) => i + 1)].map((count) => ({
    skills: count,
    ...contributionGain({ tokens: [] }, config, { ...player, skills: skills.slice(0, count) }, skills),
  }));
}

export interface WikiResearchFacts {
  needs: ResearchNeed[];
  /** Of the items needed, the ones used up when it completes. */
  consumes: readonly string[];
  efficiency: number;
  gains: WikiSampleGain[];
  /** The items completing it leaves on the floor of `room`, and the equipment it installs there. */
  items: { type: ItemTypeId; count: number; room: RoomId }[];
  equipment: { type: string; room: RoomId }[];
  /** `points` to every living human; `chun` and `finola` to that character alone. */
  glory: { points?: number; chun?: number; finola?: number };
}

const LAB = "RESEARCH_LAB";

/** The room with the research terminal. */
const labRoom = (config: Readonly<GameConfig>): RoomId => Object.keys(config.equipment).find((room) => config.equipment[room]!.some((e) => e.type === LAB))!;

/** What completing a research adds to the ship: it is completed at once (Genius) on the probe ship, before and after compared. */
function completionAdds(config: Readonly<GameConfig>, id: ResearchId, seed: number): Pick<WikiResearchFacts, "items" | "equipment"> {
  const { state, player } = wikiProbeShip(config, { kind: "equipment", type: LAB }, seed);
  const room = labRoom(config);
  player.room = room;
  player.statuses.push("genius");
  const hadItems = new Set(state.items.map((i) => i.id));
  const hadEquipment = new Set(Object.values(state.equipment).flatMap((list) => list.map((e) => e.id)));
  new ResearchAction().apply(state, player, { type: "research", equipment: LAB, research: id });
  const items: WikiResearchFacts["items"] = [];
  for (const item of state.items) {
    if (hadItems.has(item.id) || item.at.kind !== "room") continue;
    const at = item.at.id;
    const same = items.find((i) => i.type === item.type && i.room === at);
    if (same) same.count += 1;
    else items.push({ type: item.type as ItemTypeId, count: 1, room: at });
  }
  const equipment = Object.entries(state.equipment).flatMap(([at, list]) => list.filter((e) => !hadEquipment.has(e.id)).map((e) => ({ type: e.type, room: at })));
  return { items, equipment };
}

export function wikiResearchFacts(config: Readonly<GameConfig>, id: ResearchId, seed = 1): WikiResearchFacts {
  const requires = RESEARCH_REQUIRES[id] ?? {};
  const { player } = wikiProbeShip(config, { kind: "equipment", type: LAB }, seed);
  const category = RESEARCH_GLORY[id];
  return {
    needs: researchNeedOrder(requires),
    consumes: requires.consumes ?? [],
    efficiency: researchEfficiency(id),
    gains: wikiSampleGains(researchProgressConfig(config.research.progress, id), player, RESEARCH_SKILLS),
    ...completionAdds(config, id, seed),
    glory: {
      ...(category ? { points: config.glory[category].points } : {}),
      ...(requires.chun ? { chun: config.glory.PRECIOUS_BODY.points } : {}),
      ...(ANTI_MUSH_RESEARCH.has(id) ? { finola: config.glory.MUSH_SPECIALIST.points } : {}),
    },
  };
}

/** The overview page's numbers. */
export interface WikiResearchBasics {
  room: RoomId;
  terminal: string;
  ap: number;
  dirtyChance: number;
  skillBoost: number;
  repeatPenalty: number;
  assayMarks: readonly number[];
  spoilChance: number;
  contaminateAp: number;
  /** Added to each sample by the BIOS CPU priority, more with NERON's Only Friend aboard, and per jelly on `jellyRoom`'s floor. */
  cpuBonus: number;
  friendBonus: number;
  jellyBonus: number;
  jellyRoom: RoomId;
  /** Sabotaging the terminal itself. */
  sabotageAp: number;
}

export function wikiResearchBasics(config: Readonly<GameConfig>): WikiResearchBasics {
  const { research, bios, circuitJelly } = config;
  return {
    room: labRoom(config),
    terminal: LAB,
    ap: research.cost.ap,
    dirtyChance: research.dirtyChance,
    skillBoost: research.progress.skillBoost,
    repeatPenalty: research.progress.relayPenalty,
    assayMarks: research.assayMarks,
    spoilChance: research.spoilChance,
    contaminateAp: research.contaminate.cost.ap,
    cpuBonus: bios.cpuPriorityBonus,
    friendBonus: bios.friendCpuPriorityBonus,
    jellyBonus: circuitJelly.researchBonus,
    jellyRoom: circuitJelly.room,
    sabotageAp: wikiEquipmentFacts(config, LAB).sabotage!.ap,
  };
}
