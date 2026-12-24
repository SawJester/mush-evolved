import { Action, type ActionCost, isString } from "./action.ts";
import { canWorkProject, cpuPriorityBonus, friendCpuBonus, neronFriendsAboard } from "../bios.ts";
import { equipmentHere } from "../equipment.ts";
import { PROJECT_COMPLETE, PROJECT_IDS, projectDone, projectProgressConfig, projectSkillsFor, type ProjectId } from "../projects.ts";
import { applyPlan, gainShares, planContribution, plannedGain } from "../projectRelay.ts";
import { makeToken, tokenWith, TOP_ROLL, type RelayToken } from "../relay.ts";
import { logPublic } from "../log.ts";
import { removeStatus } from "../statuses.ts";
import { completeProject, offeredProjects } from "../projectEffects.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export { canWorkProject };
export type ProjectActionData = { type: "project"; equipment: string; project: string };

/**
 * Work on a NERON project at NERON's core (2 AP; free with a Designer or Computer point, which is spent; the Designer
 * point goes first since it works nowhere else, owner 2026-10-24). Only 3 randomly drawn projects are offered at a time
 * (or all unfinished ones with unrestricted terminals). Each contribution is a relay token in the project's session in the
 * Nexus; from an auxiliary terminal with no session open it waits, adding nothing yet (projectRelay.ts; owner,
 * 2026-12-23). Completing one offered project retires the other two offered alongside it. On completion the project's effects start (projectEffects.ts). Public room log.
 */
export class ProjectAction extends Action<ProjectActionData> {
  override terminal = true;

  constructor() {
    super("project", { equipment: isString, project: isString });
  }

  /** Designer points (`resources.core`, projects only) or Computer points (`resources.comp`) make one project action free (owner, 2026-10-18 and 2026-10-24). */
  /** The Designer point goes first, since it works nowhere else. */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    if (player.resources.core > 0) return { ap: 0, mp: 0, paidBy: "core" };
    if (player.resources.comp > 0) return { ap: 0, mp: 0, paidBy: "comp" };
    return { ap: state.config.project.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ProjectActionData[] {
    if (!canWorkProject(state, player)) return [];
    const offered = offeredProjects(state, player);
    return equipmentHere(state, player, "NERON_CORE").flatMap((core) =>
      offered.map((project): ProjectActionData => ({ type: "project", equipment: core.id, project })),
    );
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ProjectActionData): string | null {
    if (!equipmentHere(state, player, "NERON_CORE").some((core) => core.id === target.equipment)) return "cant_project";
    if (!canWorkProject(state, player)) return "crew_lock";
    if (!(PROJECT_IDS as readonly string[]).includes(target.project)) return "no_such_project";
    if (projectDone(state, target.project as ProjectId)) return "project_done";
    if (!offeredProjects(state, player).includes(target.project as ProjectId)) return "invalid_project";
    if (player.statuses.includes("dirty")) return "dirty";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: ProjectActionData, cost?: ActionCost): void {
    if (cost) recordStat(state, player, "projects_ap_contributed", cost.ap);
    const project = target.project as ProjectId;
    const batch = offeredProjects(state);
    // Genius (owner, 2026-11-05): the next project finishes at once, and the status is used up.
    const genius = player.statuses.includes("genius");
    if (genius) removeStatus(player, "genius");
    // Pooled in the project's relay session, or waiting for one (projectRelay.ts; #830, owner, 2026-12-23).
    const config = projectProgressConfig(state.config.project.progress, project);
    const skills = projectSkillsFor(project, player);
    const plan = planContribution(state.relay.projects[project], player.id, player.room);
    const waits = !genius && plan.batch.status === "waiting";
    const before = state.projects[project] ?? 0;
    const left = PROJECT_COMPLETE - before;
    // NERON's Only Friend aboard: every new token gets the top roll (owner, 2026-12-08).
    const friends = genius ? [] : neronFriendsAboard(state);
    // BIOS CPU priority adds a flat +1% per point after the roll (owner, 2026-12-08).
    const flat = cpuPriorityBonus(state, "projects");
    let gain = left;
    let shares = new Map([[player.id, gain]]);
    if (!genius) {
      const token = makeToken(state, config, player, skills, 0, flat, friends.length > 0 ? TOP_ROLL : undefined);
      gain = plannedGain(plan, config, token, left);
      shares = gainShares(plan, config, token, gain);
      applyPlan(state, project, plan, token);
    }
    const progress = before + gain;
    // Waiting tokens that count now credit whoever made them, not the player who opened the session (owner, 2026-12-24).
    for (const p of state.players) recordStat(state, p, "projects_progress_added", shares.get(p.id) ?? 0);
    if (friends.length > 0 && !waits) {
      // #761 (owner, 2026-12-20): with no roll to compare, the Friend is credited the progress over the middle of the
      // range the contribution would have had without it (its CPU priority bonus left out). Waiting tokens it gave the top
      // roll are compared the same way now that they count (owner, 2026-12-24).
      const plain = (t: RelayToken, roll: number): RelayToken =>
        t.roll === TOP_ROLL ? { ...t, roll, ...(t.flat !== undefined && { flat: t.flat - state.config.bios.friendCpuPriorityBonus }) } : t;
      const without = (roll: number) => plannedGain({ ...plan, absorbed: plan.absorbed.map((t) => plain(t, roll)) }, config, tokenWith(roll, config, player, skills, 0, flat - friendCpuBonus(state, "projects")), left);
      const typical = before + Math.floor((without(0) + without(TOP_ROLL)) / 2);
      for (const holder of friends) recordStat(state, holder, "skill_neron_only_friend_projects_progress", progress - typical);
    }
    if (waits) {
      logPublic(state, player.room, "projectWaiting", { name: player.character, project });
      return;
    }
    logPublic(state, player.room, progress >= PROJECT_COMPLETE ? "projectCompleted" : "projectWorked", { name: player.character, project, percent: progress });
    if (progress >= PROJECT_COMPLETE) {
      recordStat(state, player, "projects_completed");
      // Retire the 3 offered projects when one of them finishes; completing an unoffered project via cheat retires only itself.
      completeProject(state, project, batch.includes(project) ? batch : [project]);
    } else {
      state.projects[project] = progress;
    }
  }
}
