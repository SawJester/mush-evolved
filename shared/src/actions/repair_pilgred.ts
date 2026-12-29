import { Action, type ActionCost, type ActionVisibility, COOLDOWN, isString } from "./action.ts";
import { neronAnnounce } from "../chat.ts";
import { recordPublicMoment } from "../moments.ts";
import { logPrivate, logPublic } from "../log.ts";
import { poolProgress, tokenBase } from "../relay.ts";
import { addPilgredRepair, endPilgredStage, isPilgredRepaired, PILGRED_SKILLS, pilgredGlory, pilgredLockLeft, pilgredStages, pilgredTerminalsHere } from "../pilgred.ts";
import type { GameState, PlayerState } from "../types.ts";
import { rubellaBlocks } from "../diseases.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import type { SkillStatId } from "../statIds.ts";
import { recordStat } from "../stats.ts";

export type RepairPilgredActionData = { type: "repair_pilgred"; equipment: string };

/**
 * Take part in repairing PILGRED at its terminal in the engine room (owner, 2026-10-21): 2 AP (free with a PILGRED point,
 * which is spent), 25% chance to get dirty, open to anyone alive, Mush and the dirty included. The gain follows the
 * original's slow formula (pilgred.ts). Repairs are private (owner, 2026-10-21): only the repairer gets a log line, and
 * roommates see no busy bar. Completion is public: a room line plus a crew-wide system message. Each stage reached before it
 * (owner, 2026-12-28) is announced by NERON, naming nobody, and blocks every repair through the whole next cycle.
 */
export class RepairPilgredAction extends Action<RepairPilgredActionData> {
  override terminal = true;

  override visibility: ActionVisibility = "private";

  constructor() {
    super("repair_pilgred", { equipment: isString });
  }

  /** PILGRED points (`resources.pilgred`, from the Physicist) make one repair free. */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.pilgred > 0 ? { ap: 0, mp: 0, paidBy: "pilgred" } : { ap: state.config.pilgred.cost.ap, mp: 0 };
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.pilgred.dirtyChance;
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.pilgred.injuryChance;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): RepairPilgredActionData[] {
    if (isPilgredRepaired(state)) return [];
    return pilgredTerminalsHere(state, player).map((terminal): RepairPilgredActionData => ({ type: "repair_pilgred", equipment: terminal.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: RepairPilgredActionData): string | null {
    if (rubellaBlocks(player)) return "cant_repair";
    if (!pilgredTerminalsHere(state, player).some((terminal) => terminal.id === target.equipment)) return "cant_repair_pilgred";
    if (isPilgredRepaired(state)) return "pilgred_repaired";
    if (pilgredLockLeft(state) > 0) return COOLDOWN;
    return null;
  }

  override cooldownLeft(state: Readonly<GameState>): number {
    return pilgredLockLeft(state);
  }

  override apply(state: GameState, player: PlayerState, _target: RepairPilgredActionData, cost?: ActionCost): void {
    if (cost) recordStat(state, player, "pilgred_ap_contributed", cost.ap);
    const before = state.pilgred.progress;
    addPilgredRepair(state, player);
    if (state.pilgred.progress > before) recordStat(state, player, "pilgred_progress_added", state.pilgred.progress - before);
    recordPilgredSkillStats(state, player, before);
    pilgredGlory(state, before);
    const mark = endPilgredStage(state, before);
    if (!isPilgredRepaired(state)) {
      logPrivate(state, player.id, "pilgredRepaired");
      if (mark !== null) neronAnnounce(state, "pilgredStage", { percent: mark });
      return;
    }
    recordStat(state, player, "pilgred_repaired");
    logPublic(state, player.room, "pilgredDone", { name: player.character });
    neronAnnounce(state, "pilgredDoneCrew", { name: player.character });
    recordPublicMoment(state, "pilgredDone");
  }
}

/** Each PILGRED skill's progress stat (#761). */
const PILGRED_SKILL_STATS: Readonly<Record<(typeof PILGRED_SKILLS)[number], SkillStatId>> = {
  engineer: "skill_engineer_pilgred_progress",
  physicist: "skill_physicist_pilgred_progress",
};

/**
 * What the token just added took from each of `player`'s PILGRED skills (#761): the stage's progress less what it would
 * be with that token, same roll, made without the skill, from progress `before`.
 */
function recordPilgredSkillStats(state: GameState, player: PlayerState, before: number): void {
  const { run, left } = pilgredStages(state, before);
  const config = state.config.pilgred.progress;
  const last = run.tokens.at(-1)!;
  const withSkills = poolProgress(run, config, left).progress;
  for (const skill of PILGRED_SKILLS) {
    if (!hasSkill(player, skill)) continue;
    const base = tokenBase(config, withoutSkill(player, skill), PILGRED_SKILLS, 0);
    const without = poolProgress({ tokens: [...run.tokens.slice(0, -1), { ...last, base }] }, config, left).progress;
    recordStat(state, player, PILGRED_SKILL_STATS[skill], withSkills - without);
  }
}
