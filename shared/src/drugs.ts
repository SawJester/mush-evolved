// Drugs: 12 item types whose effects are drawn once per ship, at launch (`createGame`), and never change after.
// Every disease in `config.diseases.allDiseases` is treated by at least one drug.

import { DRUG_ITEMS, type ItemTypeId } from "./itemIds.ts";
import { spawnInRoom } from "./items.ts";
import { changeAP, changeMP, gainMorale } from "./adjustStats.ts";
import { treatDisease } from "./diseases.ts";
import { drugTaken } from "./modifiers.ts";
import { hasSkill, type SkillId, skillsOf, withoutSkill } from "./skills.ts";
import type { SkillStatId } from "./statIds.ts";
import { recordStat } from "./stats.ts";
import { type HasRng, rollInt, rollShuffle } from "./rng.ts";
import type { DeepReadonly, GameConfig, GameState, PlayerState } from "./types.ts";

export interface DrugEffect {
  /** Morale gained (negative: lost); 0 for none. */
  morale: number;
  /** AP gained; 0 for none. */
  ap: number;
  /** MP gained; 0 for none. */
  mp: number;
  /** The diseases it treats (`treatDisease`), 1 to `MAX_TREATED`. */
  treats: string[];
}

export const MORALE_EFFECTS: readonly number[] = [-2, 1, 2, 3];
export const BOOST_EFFECTS: readonly { ap: number; mp: number }[] = [
  { ap: 1, mp: 0 },
  { ap: 2, mp: 0 },
  { ap: 3, mp: 0 },
  { ap: 0, mp: 2 },
  { ap: 0, mp: 4 },
];
export const MAX_TREATED = 4;

/**
 * Draws every drug's effects: 0-1 morale effect, 0-1 AP or MP effect, and 1-4 treated diseases. Advances `state.rng`;
 * `createGame` passes its own `"drugs"` stream (`streamFor`), not the game's.
 */
export function drawDrugs(state: Pick<GameState, "rng"> & { config: Pick<GameState["config"], "diseases"> }): Record<string, DrugEffect> {
  const diseases = state.config.diseases.allDiseases;
  // Deal the diseases out in turn so each is treated by at least one drug (up to 12 * 4 of them fit).
  const treats: string[][] = DRUG_ITEMS.map(() => []);
  for (const [i, disease] of rollShuffle(state, diseases).entries()) treats[i % DRUG_ITEMS.length]!.push(disease);
  const out: Record<string, DrugEffect> = {};
  DRUG_ITEMS.forEach((id, i) => {
    const wanted = Math.min(diseases.length, 1 + rollInt(state, MAX_TREATED));
    const mine = treats[i]!;
    for (const disease of rollShuffle(state, diseases)) {
      if (mine.length >= wanted) break;
      if (!mine.includes(disease)) mine.push(disease);
    }
    // Index 0 of each list means "no effect".
    const moraleRoll = rollInt(state, MORALE_EFFECTS.length + 1);
    const boostRoll = rollInt(state, BOOST_EFFECTS.length + 1);
    const boost = boostRoll === 0 ? { ap: 0, mp: 0 } : BOOST_EFFECTS[boostRoll - 1]!;
    out[id] = { morale: moraleRoll === 0 ? 0 : MORALE_EFFECTS[moraleRoll - 1]!, ap: boost.ap, mp: boost.mp, treats: mine };
  });
  return out;
}

/** Distinct drug types in the starting Medlab, one of each (matching eMush's `createMedication`, owner 2026-11-22). */
export const START_DRUG_TYPES = 8;
/** Extra drugs in the starting Medlab, each drawn with replacement from those types (eMush, owner 2026-11-22). */
export const START_DRUG_EXTRAS = 4;

/**
 * Stocks the Medlab's floor as eMush does: `START_DRUG_TYPES` distinct drug types, one of each, then
 * `START_DRUG_EXTRAS` more drawn with replacement from those same types (12 drugs, some types missing). Rolls on
 * `rng` (`createGame` passes its own `"medlab-stock"` stream, so `state.rng` doesn't move). Mutates a state the
 * caller already cloned.
 */
export function stockMedlab(state: GameState, rng: HasRng): void {
  const types = rollShuffle(rng, DRUG_ITEMS).slice(0, START_DRUG_TYPES);
  for (const drug of types) spawnInRoom(state, "SICK_BAY", drug);
  for (let i = 0; i < START_DRUG_EXTRAS; i++) spawnInRoom(state, "SICK_BAY", types[rollInt(rng, types.length)]!);
}

/** The skills that reveal the drugs' effects: Biologist, Skilful (counts as Biologist), Medic and Nurse (`first_aid`). Mush see them too. */
export const DRUG_LORE_SKILLS: readonly string[] = ["biologist", "skilful", "medic", "first_aid"];

/** The drugs' effects, for a living Biologist, Medic, Nurse or Mush; null for everyone else (they learn by trying). */
export function drugEffectsSeenBy(state: Readonly<GameState>, player: Readonly<PlayerState>): Record<string, DrugEffect> | null {
  if (!player.alive) return null;
  if (player.role !== "mush" && !DRUG_LORE_SKILLS.some((skill) => skillsOf(player).includes(skill))) return null;
  return Object.fromEntries(Object.entries(state.drugs).map(([type, d]) => [type, { ...d, treats: [...d.treats] }]));
}

/** The private line that tells a player how a drug worked on them (#864). */
export type DrugLine = "drugTreatsDisease" | "drugNoEffect";

/**
 * A human takes the drug: its AP, MP and morale effects, and it treats its diseases. Mutates a state the caller already
 * cloned. Returns the line to log privately: the drug treats a disease they have, or it changed nothing at all; null
 * when all it did was change their AP, MP or morale, or calm a disorder (which has its own line).
 */
export function applyDrug(state: GameState, player: PlayerState, type: string): DrugLine | null {
  const drug = state.drugs[type];
  if (!drug) return null;
  const before = { ap: player.ap, mp: player.mp, morale: player.morale, calmed: calmedCount(player) };
  drugTaken(state, player);
  changeAP(state, player, drug.ap);
  changeMP(state, player, drug.mp);
  gainMorale(state, player, drug.morale);
  for (const disease of drug.treats) treatDisease(state, player, disease);
  if (drug.treats.some((disease) => player.modifiers.includes(disease))) return "drugTreatsDisease";
  const statsChanged = player.ap !== before.ap || player.mp !== before.mp || player.morale !== before.morale;
  const disorderCalmed = calmedCount(player) !== before.calmed;
  return statsChanged || disorderCalmed ? null : "drugNoEffect";
}

const calmedCount = (player: Readonly<PlayerState>): number => Object.keys(player.calmedDisorders ?? {}).length;

/** The Drug Dispenser's list for this reset (all drug types in a random order) and whether its one drug is taken. */
export interface DrugDispenserState {
  list: ItemTypeId[];
  used: boolean;
}

/** Drug options an alive player is shown (`config.drugOptions`): the base, more with Nurse (`first_aid`), more with Biologist or Skilful (who counts as one; they don't stack), stacking (owner, 2026-11-11). */
export function drugOptionCount(config: DeepReadonly<GameConfig>, player: Readonly<PlayerState>): number {
  const skills = skillsOf(player);
  const { base, nurse, biologist } = config.drugOptions;
  return base + (skills.includes("first_aid") ? nurse : 0) + (skills.includes("biologist") || skills.includes("skilful") ? biologist : 0);
}

/** Each skill that adds Drug Dispenser options, with its "options picked" stat (#761). */
const DRUG_OPTION_SKILL_STATS = [
  ["first_aid", "skill_first_aid_drug_options_picked"],
  ["biologist", "skill_biologist_drug_options_picked"],
  ["skilful", "skill_skilful_drug_options_picked"],
] as const satisfies readonly (readonly [SkillId, SkillStatId])[];

/**
 * #761: a drug picked past what `player` would be shown without one of their option skills counts for that skill.
 * Biologist and Skilful don't stack, so each is measured without both: options they share count for each, as
 * overlapping savings do (#760).
 */
export function recordDrugOptionPicked(state: GameState, player: PlayerState, drug: ItemTypeId): void {
  const index = state.drugDispenser.list.indexOf(drug);
  for (const [skill, stat] of DRUG_OPTION_SKILL_STATS) {
    if (!hasSkill(player, skill)) continue;
    const without = skill === "first_aid" ? withoutSkill(player, skill) : withoutSkill(withoutSkill(player, "biologist"), "skilful");
    if (index >= drugOptionCount(state.config, without)) recordStat(state, player, stat);
  }
}

/** The first `drugOptionCount` drugs of the dispenser's list: what this player may choose from. */
export function drugOptions(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemTypeId[] {
  return state.drugDispenser.list.slice(0, drugOptionCount(state.config, player));
}

/** A new random list of every drug type, the same for all players, and the dispenser unused. Mutates a state the caller cloned. */
export function resetDrugDispenser(state: GameState): void {
  state.drugDispenser = { list: rollShuffle(state, DRUG_ITEMS), used: false };
}

/** Whether the Drug Dispenser has been built (the research is done). */
export function hasDrugDispenser(state: Readonly<GameState>): boolean {
  return Object.values(state.equipment).some((list) => list.some((e) => e.type === "DRUG_DISP"));
}
