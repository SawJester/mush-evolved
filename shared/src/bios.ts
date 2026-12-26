// NERON's BIOS (owner, 2026-10-21): ship-wide switches at the BIOS terminal in the Nexus. Only the NERON Admin can
// change them (`hasTitleAccess`), for free, and only the actor gets a log line. Anyone alive at the terminal can read
// them. Options from the original's `neronAdmin` table: ACTOPI, NERON's death announcements, and the plasma shield
// (owner, 2026-10-24).

import type { ProjectId } from "./projects.ts";
import { RESEARCH_COMPLETE } from "./research.ts";
import { awayFromShip } from "./patrol.ts";
import { hasSkill } from "./skills.ts";
import { hasTitleAccess } from "./titles.ts";
import type { Equipment, GameState, PlayerState, SpoilStage } from "./types.ts";

export const BIOS_OPTIONS = ["actopi", "death_announcements", "plasma_shield", "ai_inhibitors"] as const;
export type BiosOption = (typeof BIOS_OPTIONS)[number];
export const isBiosOption = (value: unknown): value is BiosOption => BIOS_OPTIONS.some((o) => o === value);

export const CPU_PRIORITIES = ["none", "astronavigation", "projects", "research"] as const;
export type CpuPriority = (typeof CPU_PRIORITIES)[number];
export const isCpuPriority = (value: unknown): value is CpuPriority => CPU_PRIORITIES.some((p) => p === value);

export const CREW_LOCKS = ["piloting", "projects", "research"] as const;
export type CrewLock = (typeof CREW_LOCKS)[number];
export const isCrewLock = (value: unknown): value is CrewLock => CREW_LOCKS.some((l) => l === value);

/** Foodstuff destruction levels (#461, owner, 2026-12-11), eMush's four: each destroys its stage and every later one. */
export const FOOD_DESTRUCTIONS = ["never", "decomposing", "hazardous", "unstable"] as const;
export type FoodDestruction = (typeof FOOD_DESTRUCTIONS)[number];
export const isFoodDestruction = (value: unknown): value is FoodDestruction => FOOD_DESTRUCTIONS.some((l) => l === value);

/** The spoil stages NERON destroys at `level`. */
export const FOOD_DESTRUCTION_STAGES: Readonly<Record<FoodDestruction, readonly SpoilStage[]>> = {
  never: [],
  decomposing: ["decomposing"],
  hazardous: ["hazardous", "decomposing"],
  unstable: ["unstable", "hazardous", "decomposing"],
};

/**
 * - `actopi`: starts off (owner, 2026-11-24). Completing the `WHOS_WHO` research switches it on and unlocks the BIOS
 *   toggle. While on, everyone sees who is in which room; while off, only how many people are in each other room.
 * - `death_announcements`: while on, a death is announced in global chat with the dead player's role. The room's
 *   own log line is written either way (death.ts).
 * - `plasma_shield`: starts off (owner, 2026-11-23). While off or while the `PLASMA_SHIELD` equipment is broken, the
 *   shield absorbs nothing, doesn't regenerate and shows as 0 (ship.ts, hunters.ts). Toggling it off preserves stored
 *   points; breaking the equipment resets them to 0 (breakage.ts).
 * - `ai_inhibitors`: starts on (owner, 2026-12-05, #555). While on, NERON is neutral, with a chance of a crazy line per
 *   announcement; while off, NERON is uninhibited (neronMood.ts). Switching it posts NERON's transition line.
 * - `cpu_priority`: boosts astronavigation, NERON projects, or lab research (owner, 2026-11-21). Visible ship-wide to
 *   living players (`PlayerView.cpuPriority`).
 * - `food_destruction`: which spoil stages NERON destroys at each day change, right after food spoils (#461, spoilage.ts).
 *   Starts `never`.
 * - `crew_lock`: restricts piloting, NERON projects, or lab research to qualified crew (owner, 2026-11-21).
 * - `disabledProjects`: finished ongoing projects the NERON Admin switched off (#539). A finished project is on until
 *   switched off; switching it off stops its effect (`projectActive`) but it stays finished. Only toggleable projects
 *   (`isToggleableProject`) are ever listed.
 */
export type BiosState = Record<BiosOption, boolean> & {
  cpu_priority: CpuPriority;
  crew_lock: CrewLock;
  food_destruction: FoodDestruction;
  disabledProjects: ProjectId[];
};

/** Death announcements and AI inhibitors start on; ACTOPI (until WHOS_WHO research completes; owner, 2026-11-24) and plasma shield (owner, 2026-11-23) start off; CPU priority none, crew lock piloting, foodstuff destruction never (#461). */
export const newBios = (): BiosState => ({
  actopi: false,
  death_announcements: true,
  plasma_shield: false,
  ai_inhibitors: true,
  cpu_priority: "none",
  crew_lock: "piloting",
  food_destruction: "never",
  disabledProjects: [],
});

/** Whether the ACTOPI BIOS switch is unlocked (the `WHOS_WHO` research has completed; owner, 2026-11-24). */
export const actopiUnlocked = (state: Readonly<GameState>): boolean => (state.research.WHOS_WHO ?? 0) >= RESEARCH_COMPLETE;

/** Cycles left of a freeze or cooldown lasting `cycles` from NERON's Depression's last use; 0 when it is over or was never used. */
const sinceFreeze = (state: Readonly<GameState>, cycles: number): number =>
  state.biosFrozenOn === null ? 0 : Math.max(0, cycles - (state.cycle - state.biosFrozenOn));

/** Cycles left before the BIOS settings can be changed by hand again after NERON's Depression (owner, 2026-12-25); 0 when not frozen. */
export const biosFrozenFor = (state: Readonly<GameState>): number => sinceFreeze(state, state.config.neronDepress.freezeCycles);

/** Cycles left before any Mush can use NERON's Depression again; 0 when ready. */
export const biosFreezeCooldown = (state: Readonly<GameState>): number => sinceFreeze(state, state.config.neronDepress.cooldownCycles);

/** BIOS terminals in the player's room. */
export function biosTerminalsHere(state: Readonly<GameState>, player: Readonly<PlayerState>) {
  return (state.equipment[player.room] ?? []).filter((equipment) => equipment.type === "NERON_BIOS_TERM");
}

export const canChangeBios = (state: Readonly<GameState>, player: Readonly<PlayerState>) => hasTitleAccess(state, player, "neron_admin");

/**
 * Whether NERON's Only Friend (`neron_only_friend`) is in effect (owner, 2026-12-08): someone with the skill is alive and
 * aboard the Daedalus (not on a planet, nor in space after ejecting, #390). It counts for a Mush holder too.
 */
export const neronFriendAboard = (state: Readonly<GameState>): boolean => neronFriendsAboard(state).length > 0;

/** The holders of NERON's Only Friend who put it in effect (`neronFriendAboard`): each gets its skill stats (#761). */
export const neronFriendsAboard = (state: Readonly<GameState>): PlayerState[] =>
  state.players.filter((p) => p.alive && hasSkill(p, "neron_only_friend") && !awayFromShip(state, p));

/** NERON's Only Friend's part of `cpuPriorityBonus`: `config.bios.friendCpuPriorityBonus` while it is in effect and the priority matches. */
export const friendCpuBonus = (state: Readonly<GameState>, target: "projects" | "research"): number =>
  state.bios.cpu_priority === target && neronFriendAboard(state) ? state.config.bios.friendCpuPriorityBonus : 0;

/**
 * Flat progress added to each contribution after its roll when BIOS CPU priority matches `"projects"` or `"research"`
 * (owner, 2026-11-21; flat, not on `tokenBase`, since 2026-12-08), plus
 * `config.bios.friendCpuPriorityBonus` while NERON's Only Friend is aboard (owner, 2026-12-08).
 */
export const cpuPriorityBonus = (state: Readonly<GameState>, target: "projects" | "research"): number =>
  state.bios.cpu_priority === target ? state.config.bios.cpuPriorityBonus + friendCpuBonus(state, target) : 0;

/** Extra sectors one remote analysis reveals with the BIOS Astronavigation priority, before NERON's Only Friend's roll. */
export const astroPrioritySectors = (state: Readonly<GameState>): number =>
  state.bios.cpu_priority === "astronavigation" ? state.config.bios.astroExtraSectors : 0;

/** Whether an analysis rolls for NERON's Only Friend's extra sector: Astronavigation priority with the holder aboard (owner, 2026-12-08). */
export const friendAstroRolls = (state: Readonly<GameState>): boolean => state.bios.cpu_priority === "astronavigation" && neronFriendAboard(state);

/**
 * Whether `player` may access and work at NERON's core (including auxiliary terminals) under the current BIOS crew lock
 * (owner, 2026-11-21, 2026-11-24): anyone unless the lock is on projects, in which case only Designers (or `freeHacking`).
 */
export const canWorkProject = (state: Readonly<GameState>, player: Readonly<PlayerState>): boolean =>
  state.bios.crew_lock !== "projects" || hasSkill(player, "designer") || player.cheats.includes("freeHacking");

/**
 * Whether `player` may access and work at the research lab terminal under the current BIOS crew lock (owner, 2026-11-21,
 * 2026-11-24): anyone unless the lock is on research, in which case only Biologists, Medics, Polyvalent (`skilful`), or
 * `freeHacking`.
 */
export const canWorkResearch = (state: Readonly<GameState>, player: Readonly<PlayerState>): boolean =>
  state.bios.crew_lock !== "research" ||
  hasSkill(player, "biologist") ||
  hasSkill(player, "medic") ||
  hasSkill(player, "skilful") ||
  player.cheats.includes("freeHacking");

/** Whether `player` is allowed past NERON's crew lock to open `equipment`'s terminal window (matches eMush; owner, 2026-11-24). */
export const canAccessTerminal = (
  state: Readonly<GameState>,
  player: Readonly<PlayerState>,
  equipment: Readonly<Pick<Equipment, "type">>,
): boolean => {
  if (equipment.type === "NERON_CORE") return canWorkProject(state, player);
  if (equipment.type === "RESEARCH_LAB") return canWorkResearch(state, player);
  return true;
};
