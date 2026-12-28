import { Action, AT_CAPACITY, type ActionVisibility, isBoolean, isString } from "./action.ts";
import {
  actopiUnlocked,
  biosFrozenFor,
  biosTerminalsHere,
  BIOS_OPTIONS,
  canAccessTerminal,
  canChangeBios,
  CPU_PRIORITIES,
  CREW_LOCKS,
  FOOD_DESTRUCTIONS,
  isBiosOption,
  isCpuPriority,
  isCrewLock,
  isFoodDestruction,
  type BiosOption,
  type CpuPriority,
  type CrewLock,
  type FoodDestruction,
} from "../bios.ts";
import { hasSkill } from "../skills.ts";
import { neronAnnounce } from "../chat.ts";
import { announceUnknownDeaths } from "../death.ts";
import { recordAnnouncedMoment } from "../moments.ts";
import { logPrivate } from "../log.ts";
import { isToggleableProject, toggleableProjects } from "../projectEffects.ts";
import { PROJECT_IDS, projectActive, projectDone, type ProjectId } from "../projects.ts";
import { leaveTerminal } from "../spot.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type SetBiosActionData =
  | { type: "set_bios"; equipment: string; option: BiosOption; value: boolean }
  | { type: "set_bios"; equipment: string; option: "cpu_priority"; value: CpuPriority }
  | { type: "set_bios"; equipment: string; option: "crew_lock"; value: CrewLock }
  | { type: "set_bios"; equipment: string; option: "food_destruction"; value: FoodDestruction }
  | { type: "set_bios"; equipment: string; option: "project"; project: ProjectId; value: boolean };

const isProjectId = (value: unknown): value is ProjectId => PROJECT_IDS.some((id) => id === value);

/**
 * Change one of NERON's BIOS settings at the BIOS terminal (owner, 2026-10-21, 2026-11-21): free, NERON Admin only
 * (bios.ts), Mush included. Private: only the actor gets a log line; the settings themselves show to anyone at the
 * terminal (`cpu_priority` is also visible ship-wide to living players). Changing `cpu_priority` is limited to once per
 * player per day (`AT_CAPACITY`), except for NERON's Only Friend (owner, 2026-12-08); `crew_lock`, `food_destruction` (#461) and the boolean switches have no daily limit. `option: "project"` switches a
 * finished ongoing project's effect off (`value: false`) or back on (#539); only `isToggleableProject` ones.
 * Nothing can be changed while NERON's Depression freezes the BIOS (`biosFrozenFor`; owner, 2026-12-25).
 */
export class SetBiosAction extends Action<SetBiosActionData> {
  override terminal = true;

  override visibility: ActionVisibility = "private";

  // BIOS changes are left out of the action history, as in eMush (owner, 2026-10-24).
  override recorded = false;

  constructor() {
    super("set_bios", {
      equipment: isString,
      option: (v) => isBiosOption(v) || v === "cpu_priority" || v === "crew_lock" || v === "food_destruction" || v === "project",
      value: (v) => isBoolean(v) || isCpuPriority(v) || isCrewLock(v) || isFoodDestruction(v),
    });
  }

  override parse(raw: Readonly<Record<string, unknown>>): SetBiosActionData | null {
    if (!isString(raw.equipment)) return null;
    if (isBiosOption(raw.option) && isBoolean(raw.value)) {
      return { type: "set_bios", equipment: raw.equipment, option: raw.option, value: raw.value };
    }
    if (raw.option === "cpu_priority" && isCpuPriority(raw.value)) {
      return { type: "set_bios", equipment: raw.equipment, option: "cpu_priority", value: raw.value };
    }
    if (raw.option === "crew_lock" && isCrewLock(raw.value)) {
      return { type: "set_bios", equipment: raw.equipment, option: "crew_lock", value: raw.value };
    }
    if (raw.option === "food_destruction" && isFoodDestruction(raw.value)) {
      return { type: "set_bios", equipment: raw.equipment, option: "food_destruction", value: raw.value };
    }
    if (raw.option === "project" && isProjectId(raw.project) && isBoolean(raw.value)) {
      return { type: "set_bios", equipment: raw.equipment, option: "project", project: raw.project, value: raw.value };
    }
    return null;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): SetBiosActionData[] {
    if (!canChangeBios(state, player)) return [];
    return biosTerminalsHere(state, player).flatMap((terminal): SetBiosActionData[] => [
      ...BIOS_OPTIONS.filter((option) => option !== "actopi" || actopiUnlocked(state)).map((option): SetBiosActionData => ({ type: "set_bios", equipment: terminal.id, option, value: !state.bios[option] })),
      ...CPU_PRIORITIES.filter((value) => value !== state.bios.cpu_priority).map(
        (value): SetBiosActionData => ({ type: "set_bios", equipment: terminal.id, option: "cpu_priority", value }),
      ),
      ...CREW_LOCKS.filter((value) => value !== state.bios.crew_lock).map(
        (value): SetBiosActionData => ({ type: "set_bios", equipment: terminal.id, option: "crew_lock", value }),
      ),
      ...FOOD_DESTRUCTIONS.filter((value) => value !== state.bios.food_destruction).map(
        (value): SetBiosActionData => ({ type: "set_bios", equipment: terminal.id, option: "food_destruction", value }),
      ),
      ...toggleableProjects(state).map(
        (project): SetBiosActionData => ({ type: "set_bios", equipment: terminal.id, option: "project", project, value: !projectActive(state, project) }),
      ),
    ]);
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: SetBiosActionData): string | null {
    if (!biosTerminalsHere(state, player).some((terminal) => terminal.id === target.equipment)) return "cant_use_bios";
    if (!canChangeBios(state, player)) return "not_neron_admin";
    if (biosFrozenFor(state) > 0) return "bios_frozen";
    if (target.option === "project") {
      if (!isToggleableProject(target.project)) return "project_not_toggleable";
      if (!projectDone(state, target.project)) return "project_not_done";
      return projectActive(state, target.project) === target.value ? "bios_unchanged" : null;
    }
    if (target.option === "actopi" && !actopiUnlocked(state)) return "actopi_locked";
    if (state.bios[target.option] === target.value) return "bios_unchanged";
    // NERON's Only Friend changes the CPU priority any number of times (owner, 2026-12-08); BIOS access is still needed.
    if (target.option === "cpu_priority" && player.cpuPriorityChangedToday && !hasSkill(player, "neron_only_friend")) return AT_CAPACITY;
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: SetBiosActionData): void {
    recordStat(state, player, "bios_changes");
    if (target.option === "project") {
      const others = state.bios.disabledProjects.filter((id) => id !== target.project);
      state.bios.disabledProjects = target.value ? others : [...others, target.project];
      logPrivate(state, player.id, target.value ? "biosProjectOn" : "biosProjectOff", { project: target.project });
      return;
    }
    if (target.option === "cpu_priority") {
      // #761: a change past the daily one is NERON's Only Friend's.
      if (player.cpuPriorityChangedToday) recordStat(state, player, "skill_neron_only_friend_bios_changes");
      state.bios.cpu_priority = target.value;
      player.cpuPriorityChangedToday = true;
      logPrivate(state, player.id, CPU_PRIORITY_LOG_KEYS[target.value]);
      return;
    }
    if (target.option === "crew_lock") {
      state.bios.crew_lock = target.value;
      for (const p of state.players) {
        const spot = p.spot;
        if (spot?.kind !== "occupancy") continue;
        const eq = state.equipment[p.room]?.find((e) => e.id === spot.equipment);
        if (eq && !canAccessTerminal(state, p, eq)) leaveTerminal(state, p);
      }
      logPrivate(state, player.id, CREW_LOCK_LOG_KEYS[target.value]);
      return;
    }
    if (target.option === "food_destruction") {
      state.bios.food_destruction = target.value;
      logPrivate(state, player.id, FOOD_DESTRUCTION_LOG_KEYS[target.value]);
      return;
    }
    state.bios[target.option] = target.value;
    logPrivate(state, player.id, LOG_KEYS[target.option][target.value ? "on" : "off"]);
    if (target.option === "death_announcements" && target.value) announceUnknownDeaths(state);
    // NERON reacts to its AI inhibitors in the announcements (NERON_TRANSITION, #555), without naming who did it.
    if (target.option === "ai_inhibitors") {
      const kind = target.value ? "neronInhibited" : "neronUninhibited";
      neronAnnounce(state, kind);
      recordAnnouncedMoment(state, kind);
    }
  }
}

/** One whole sentence per option and value (i18n rule 2), rather than a translated option name in a shared line. */
const LOG_KEYS: Record<BiosOption, { on: string; off: string }> = {
  actopi: { on: "biosActopiOn", off: "biosActopiOff" },
  death_announcements: { on: "biosDeathsOn", off: "biosDeathsOff" },
  plasma_shield: { on: "biosShieldOn", off: "biosShieldOff" },
  ai_inhibitors: { on: "biosInhibitorsOn", off: "biosInhibitorsOff" },
};

const CPU_PRIORITY_LOG_KEYS: Record<CpuPriority, string> = {
  none: "biosCpuNone",
  astronavigation: "biosCpuAstronavigation",
  projects: "biosCpuProjects",
  research: "biosCpuResearch",
};

const CREW_LOCK_LOG_KEYS: Record<CrewLock, string> = {
  piloting: "biosLockPiloting",
  projects: "biosLockProjects",
  research: "biosLockResearch",
};

const FOOD_DESTRUCTION_LOG_KEYS: Record<FoodDestruction, string> = {
  never: "biosFoodNever",
  decomposing: "biosFoodDecomposing",
  hazardous: "biosFoodHazardous",
  unstable: "biosFoodUnstable",
};
