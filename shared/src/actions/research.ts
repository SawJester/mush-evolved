import { Action, type ActionCost, type ActionVisibility, DIRTY, isString } from "./action.ts";
import { canWorkResearch, friendCpuBonus, neronFriendsAboard } from "../bios.ts";
import { ANTI_MUSH_RESEARCH, ANY_CONSUMABLE, RESEARCH_COMPLETE, RESEARCH_GLORY, RESEARCH_IDS, RESEARCH_REQUIRES, RESEARCH_SKILLS, type ResearchId, researchBonus, researchNeedOrder, researchProgressConfig } from "../research.ts";
import { grantGlory } from "../glory.ts";
import { logPrivate, logPublic } from "../log.ts";
import { recordPublicMoment } from "../moments.ts";
import { hasMushDied } from "../death.ts";
import { resetDrugDispenser } from "../drugs.ts";
import { equipmentHere } from "../equipment.ts";
import { ITEM_TYPES } from "../itemTypes.ts";
import { ANTI_MUSH_SERUM_ITEM, NCC_LENS_ITEM, PHEROMODEM_ITEM, SPORE_SUCKER_ITEM, STEROIDS_ITEM, SUPER_SOAP_ITEM } from "../itemIds.ts";
import { removeItem, spawnInRoom } from "../items.ts";
import { xylophFound } from "../comms.ts";
import { makeToken, type ResearchPool, type Sample, tokenBase } from "../relay.ts";
import { assayDue, researchBatches, researchProgress, runAssay } from "../assay.ts";
import { removeStatus } from "../statuses.ts";
import { dropMycoAlarms } from "../mycoalarm.ts";
import { buildForResearch } from "../builtEquipment.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import type { SkillStatId } from "../statIds.ts";
import { recordStat } from "../stats.ts";
import type { GameState, ItemState, PlayerState, RoomId } from "../types.ts";

export { canWorkResearch };

/** Items in the room, on the floor or carried by someone alive there: what counts as "in the lab" for a research's items. */
function labItems(state: Readonly<GameState>, room: RoomId): ItemState[] {
  const here = new Set(state.players.filter((p) => p.alive && p.room === room).map((p) => p.id));
  return state.items.filter((i) => (i.at.kind === "room" ? i.at.id === room : here.has(i.at.id)));
}

const matches = (item: Readonly<ItemState>, need: string) => (need === ANY_CONSUMABLE ? ITEM_TYPES[item.type]?.consume !== undefined : item.type === need);

/**
 * Which of a research's requirements (RESEARCH_REQUIRES) the lab meets, in `researchNeedOrder`'s order: each item, then
 * Chun, then post-selection, then dead Mush. Empty when it has none.
 */
export function researchNeedsMet(state: Readonly<GameState>, room: RoomId, research: ResearchId): boolean[] {
  const needs = RESEARCH_REQUIRES[research];
  if (!needs) return [];
  const items = labItems(state, room);
  return researchNeedOrder(needs).map((need) => {
    if (need === "chun") return xylophFound(state, "ZONG_CHUN_SAMPLE") || state.players.some((p) => p.alive && p.room === room && p.character === "chun");
    if (need === "postSelection") return !state.preselection;
    if (need === "deadMush") return hasMushDied(state);
    return items.some((item) => matches(item, need.item));
  });
}

/** `researchNeedsMet` for every research that has requirements: what the terminal's checklist shows (`PlayerView.researchNeeds`). */
export function researchNeedsView(state: Readonly<GameState>, room: RoomId): Record<string, boolean[]> {
  return Object.fromEntries(RESEARCH_IDS.filter((id) => RESEARCH_REQUIRES[id]).map((id) => [id, researchNeedsMet(state, room, id)]));
}

/** Whether the lab meets a research's requirements (RESEARCH_REQUIRES; owner, 2026-10-25), or unrestricted terminals bypasses them. */
export function researchAllowed(state: Readonly<GameState>, room: RoomId, research: ResearchId, player?: Readonly<Pick<PlayerState, "cheats">>): boolean {
  if (player?.cheats.includes("freeHacking")) return true;
  return researchNeedsMet(state, room, research).every(Boolean);
}

export type ResearchActionData = { type: "research"; equipment: string; research: string };

/** A research's pool, made on first use. */
export function researchPool(state: GameState, research: string): ResearchPool {
  return (state.relay.research[research] ??= { tokens: [], pending: [], batches: [] });
}

/**
 * Adds `player`'s pending sample to a research (docs/plans/archive/research-sabotage.md), contaminated by themselves when `spoiled`
 * (a Mush's own spoil), then runs an assay if one is due and completes the research if it leaves it at 100.
 */
export function addSample(state: GameState, player: PlayerState, research: ResearchId, spoiled: boolean): void {
  const config = state.config.research;
  const progress = researchProgressConfig(config.progress, research);
  const pool = researchPool(state, research);
  const prev = researchProgress(pool, progress, RESEARCH_COMPLETE);
  pool.pending.push({ ...makeToken(state, progress, player, RESEARCH_SKILLS, 0, researchBonus(state)), ...(spoiled && { contaminatedBy: player.id }) });
  const before = researchProgress(pool, progress, RESEARCH_COMPLETE);
  if (!spoiled) {
    const added = before.verified + before.pending - (prev.verified + prev.pending);
    if (added > 0) recordStat(state, player, "research_progress_added", added);
    recordResearchSkillStats(state, player, pool, research, prev.verified + prev.pending, added);
  }
  // Owner, 2026-10-30: research is private; the sample list and the assay lines are the record of who worked.
  logPrivate(state, player.id, "researched", { name: player.character, research, percent: before.verified + before.pending });
  if (!assayDue(pool, progress, config.assayMarks, RESEARCH_COMPLETE)) return;
  const { spoiled: lost } = runAssay(state, pool, config.spoilChance);
  const batches = researchBatches(pool, progress, RESEARCH_COMPLETE);
  const verified = batches.reduce((n, b) => n + b.percent, 0);
  state.research[research] = verified;
  // #722: the line reports the batch (what it added and how many of its samples spoiled), never who or why; the lab's
  // batch popover names them. Stored lines under the old keys (`assayPassed`, `assaySpoiled`) still render.
  const percent = batches.at(-1)!.percent;
  const spoiledCount = lost.reduce((n, [, c]) => n + c, 0);
  if (spoiledCount === 0) logPublic(state, player.room, "assayBatch", { research, percent });
  else logPublic(state, player.room, "assayBatchSpoiled", { research, percent, count: spoiledCount });
  if (verified >= RESEARCH_COMPLETE) {
    recordStat(state, player, "research_completed");
    completeResearch(state, player.room, research);
  }
}

/** Each research skill's progress stat (#761). */
const RESEARCH_SKILL_STATS: Readonly<Record<(typeof RESEARCH_SKILLS)[number], SkillStatId>> = {
  biologist: "skill_biologist_research_progress",
  medic: "skill_medic_research_progress",
  skilful: "skill_skilful_research_progress",
};

/**
 * What the sample just added took from each of `player`'s research skills, and from NERON's Only Friend's CPU priority
 * bonus (credited to each holder aboard; #761): `added` less what the same sample, same roll, would have added without
 * it, from the same `prevTotal` (verified plus pending).
 */
function recordResearchSkillStats(state: GameState, player: PlayerState, pool: ResearchPool, research: ResearchId, prevTotal: number, added: number): void {
  const progress = researchProgressConfig(state.config.research.progress, research);
  const last = pool.pending.at(-1)!;
  const addedWith = (sample: Sample) => {
    const p = researchProgress({ ...pool, pending: [...pool.pending.slice(0, -1), sample] }, progress, RESEARCH_COMPLETE);
    return p.verified + p.pending - prevTotal;
  };
  for (const skill of RESEARCH_SKILLS) {
    if (!hasSkill(player, skill)) continue;
    const base = tokenBase(progress, withoutSkill(player, skill), RESEARCH_SKILLS, 0);
    recordStat(state, player, RESEARCH_SKILL_STATS[skill], added - addedWith({ ...last, base }));
  }
  const friend = friendCpuBonus(state, "research");
  if (friend === 0) return;
  const without = addedWith({ ...last, flat: (last.flat ?? 0) - friend });
  for (const holder of neronFriendsAboard(state)) recordStat(state, holder, "skill_neron_only_friend_research_progress", added - without);
}

/** Genius (owner, 2026-11-05): uses up the status and completes the research now, skipping the assay. Requirements were already checked. */
function finishAtOnce(state: GameState, player: PlayerState, research: ResearchId): void {
  removeStatus(player, "genius");
  const prev = state.research[research] ?? 0;
  if (RESEARCH_COMPLETE > prev) recordStat(state, player, "research_progress_added", RESEARCH_COMPLETE - prev);
  recordStat(state, player, "research_completed");
  logPrivate(state, player.id, "researched", { name: player.character, research, percent: RESEARCH_COMPLETE });
  state.research[research] = RESEARCH_COMPLETE;
  completeResearch(state, player.room, research);
}

/** Completion's effects (owner, 2026-10-25/31), at the assay that leaves the research at 100. Its lines name nobody. */
function completeResearch(state: GameState, room: RoomId, research: ResearchId): void {
  logPublic(state, room, "researchCompleted", { research });
  recordPublicMoment(state, "researchDone", { research });
  // Its glory category's points to every living human (#544).
  const glory = RESEARCH_GLORY[research];
  if (glory) grantGlory(state, glory, "humans");
  // Character glory (#547): Chun for a research that needs her, Finola for an anti-Mush one, whoever did it.
  if (RESEARCH_REQUIRES[research]?.chun) grantGlory(state, "PRECIOUS_BODY", "all");
  if (ANTI_MUSH_RESEARCH.has(research)) grantGlory(state, "MUSH_SPECIALIST", "all");
  // `kill_sample`: completing it uses up one of these from the lab, the floor first.
  for (const type of RESEARCH_REQUIRES[research]?.consumes ?? []) {
    const items = labItems(state, room).filter((i) => i.type === type);
    const used = items.find((i) => i.at.kind === "room") ?? items[0];
    if (used) removeItem(state, used.id);
  }
  if (research === "MYCO_ALARM") {
    dropMycoAlarms(state, room);
    logPublic(state, room, "mycoAlarmsBuilt", { count: state.config.research.mycoAlarmYield });
  }
  // #518 (owner, 2026-11-28): completing it leaves the Pheromodem on the lab floor (query_pheromodem.ts).
  if (research === "PHEROMODEM") {
    spawnInRoom(state, room, PHEROMODEM_ITEM);
    logPublic(state, room, "pheromodemBuilt");
  }
  // Equipment it builds for good (the MycoScan, Drug Dispenser, Super Calculator): builtEquipment.ts.
  buildForResearch(state, research, room);
  if (research === "MYCOSCAN") logPublic(state, room, "mycoscanBuilt");
  // Owner, 2026-10-25: completing it leaves one serum on the lab floor.
  if (research === "ANTI_MUSH_SERUM") {
    spawnInRoom(state, room, ANTI_MUSH_SERUM_ITEM);
    logPublic(state, room, "serumBuilt");
  }
  // Owner, 2026-11-01: completing it spawns `research.steroidsYield` anabolic steroids on the lab floor (no extra log line).
  // Owner, 2026-11-20: completing it leaves one Spore Sucker on the lab floor (no extra log line).
  if (research === "SPORE_EXTRACTOR") spawnInRoom(state, room, SPORE_SUCKER_ITEM);
  // Owner, 2026-11-24: completing NCC_LENS spawns `research.nccLensYield` pairs of NCC lenses on the lab floor (no extra log line).
  if (research === "STEROIDS") spawnInRoom(state, room, STEROIDS_ITEM, state.config.research.steroidsYield);
  if (research === "NCC_LENS") spawnInRoom(state, room, NCC_LENS_ITEM, state.config.research.nccLensYield);
  // Owner, 2026-11-24: completing MUSHICIDE_SOAP spawns 1 Super Soap on the lab floor and converts any remaining soaps on the ship into Super Soap (no extra log line).
  if (research === "MUSHICIDE_SOAP") {
    for (const item of state.items) {
      if (item.type === "soap") item.type = SUPER_SOAP_ITEM;
    }
    spawnInRoom(state, room, SUPER_SOAP_ITEM);
  }
  // Owner, 2026-11-28 (eMush's replace_1_laboratory_by_natamy_rifle): the blaster used up above becomes one Natamy Rifle on the lab floor (no extra log line).
  if (research === "NATAMY_GUN") spawnInRoom(state, room, "natamy_riffle");
  // The Drug Dispenser (built above) starts stocked.
  if (research === "DRUG_DISPENSER") resetDrugDispenser(state);
  // Owner, 2026-11-24: completing WHOS_WHO switches ACTOPI on and unlocks its BIOS toggle (standard researchCompleted line only).
  if (research === "WHOS_WHO") state.bios.actopi = true;
}

/**
 * Work on a research at the laboratory's research terminal (decided 2026-10-16): 2 AP (free with a Computer point, which is spent)
 * adds a pending sample to the research's pool (relay.ts: 6-9%, +4 per Biologist or Medic skill, the pool arranged for the least relay penalty; owner, 2026-10-30), tested at the next assay (assay.ts). Anyone alive who is not dirty can help, while the lab meets the research's
 * RESEARCH_REQUIRES. Private log line; assays and completion go in the room's history.
 */
export class ResearchAction extends Action<ResearchActionData> {
  override terminal = true;
  override visibility: ActionVisibility = "private";

  constructor() {
    super("research", { equipment: isString, research: isString });
  }

  /** Computer points (`resources.comp`) make one research free (0 AP, like care points for a heal) (owner, 2026-10-16). */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.comp > 0 ? { ap: 0, mp: 0, paidBy: "comp" } : { ap: state.config.research.cost.ap, mp: 0 };
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.research.dirtyChance;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ResearchActionData[] {
    if (!canWorkResearch(state, player)) return [];
    return equipmentHere(state, player, "RESEARCH_LAB").flatMap((lab) =>
      RESEARCH_IDS.filter((id) => (state.research[id] ?? 0) < RESEARCH_COMPLETE && researchAllowed(state, player.room, id, player)).map((research): ResearchActionData => ({ type: "research", equipment: lab.id, research })),
    );
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ResearchActionData): string | null {
    if (!equipmentHere(state, player, "RESEARCH_LAB").some((lab) => lab.id === target.equipment)) return "cant_research";
    if (!canWorkResearch(state, player)) return "crew_lock";
    if (!(RESEARCH_IDS as readonly string[]).includes(target.research)) return "no_such_research";
    if ((state.research[target.research] ?? 0) >= RESEARCH_COMPLETE) return "research_done";
    if (!researchAllowed(state, player.room, target.research as ResearchId, player)) return "research_needs";
    if (player.statuses.includes("dirty")) return DIRTY;
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: ResearchActionData, cost?: ActionCost): void {
    if (cost) recordStat(state, player, "research_ap_contributed", cost.ap);
    if (player.statuses.includes("genius")) finishAtOnce(state, player, target.research as ResearchId);
    else addSample(state, player, target.research as ResearchId, false);
  }
}
