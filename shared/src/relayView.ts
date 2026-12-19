// What a player sees of the relay state (relay.ts; docs/plans/archive/relay-tokens.md; research's samples, assay.ts):
// research and PILGRED token pools and progress, plus the currently offered NERON projects' progress and relay streak gain
// ranges (projects use no tokens). All progress, `waiting`, gains and tokens go only to the living in the target's room until
// complete; completion reaches every room (owner, 2026-10-31). Rolls and contamination never go out.

import { canWorkProject, canWorkResearch, cpuPriorityBonus, neronFriendAboard } from "./bios.ts";
import { equipmentHere } from "./equipment.ts";
import { dayOf } from "./helpers.ts";
import { PILGRED_COMPLETE, PILGRED_SKILLS, pilgredTerminalsHere } from "./pilgred.ts";
import { offeredProjects } from "./projectEffects.ts";
import { PROJECT_COMPLETE, PROJECT_IDS, projectDone, projectProgressConfig, projectSkillsFor } from "./projects.ts";
import { researchBatches } from "./assay.ts";
import { contributionGain, poolProgress, relayGainRange, type RelayPool, type RelayProgressConfig, type RelayToken, type RelayStreak, type ResearchPool } from "./relay.ts";
import { RESEARCH_COMPLETE, RESEARCH_IDS, RESEARCH_SKILLS, researchBonus, researchProgressConfig } from "./research.ts";
import type { SkillId } from "./skills.ts";
import type { GameState, PlayerState, RelayTargetView } from "./types.ts";

const EMPTY: RelayPool = { tokens: [] };
const EMPTY_RESEARCH: ResearchPool = { tokens: [], pending: [], batches: [] };

/** A token's `day` field for the view: the day it was made, or nothing for a token made before that was recorded. */
function madeOn(state: Readonly<GameState>, token: Readonly<RelayToken>): { day?: number } {
  return token.cycle === undefined ? {} : { day: dayOf({ cycle: token.cycle, config: state.config }).day };
}

/**
 * A research as seen from the lab (docs/plans/archive/research-sabotage.md): its verified samples in their assay batches
 * (#721/#722), each worth its value in its own batch; `waiting`, the gain and the pending samples' values and penalties
 * come from the pending samples alone, since only they pair with a new sample; `pending` is the striped segment. Nothing
 * says whether a sample is contaminated, or why one spoiled.
 */
function researchView(state: Readonly<GameState>, pool: Readonly<ResearchPool> | undefined, config: Readonly<RelayProgressConfig>, you: Readonly<PlayerState>, bonus: number, flat: number): RelayTargetView {
  const p = pool ?? EMPTY_RESEARCH;
  const batches = researchBatches(p, config, RESEARCH_COMPLETE);
  const verified = batches.reduce((n, b) => n + b.percent, 0);
  const left = RESEARCH_COMPLETE - verified;
  const pendingPool = { tokens: p.pending };
  const { progress, waiting, values, penalties } = poolProgress(pendingPool, config, left);
  const withPenalty = <T extends object>(token: T, penalty: number) => (penalty > 0 ? { ...token, penalty } : token);
  return {
    waiting,
    gain: contributionGain(pendingPool, config, you, RESEARCH_SKILLS, left, bonus, flat),
    pending: progress,
    tokens: p.pending.map((t, i) => withPenalty({ by: t.by, value: values[i]!, pending: true as const, ...madeOn(state, t) }, penalties[i]!)),
    batches: batches.map((b) => {
      const at = b.record && dayOf({ cycle: b.record.cycle, config: state.config });
      return {
        number: b.number,
        ...(at && { at: { day: at.day, cycle: at.cycleOfDay } }),
        percent: b.percent,
        tokens: b.samples.map(({ index, value, penalty }) => withPenalty({ by: p.tokens[index]!.by, value }, penalty)),
        spoiled: (b.record?.spoiled ?? []).map(({ by }) => ({ by })),
      };
    }),
  };
}

function targetView(state: Readonly<GameState>, pool: Readonly<RelayPool> | undefined, config: Readonly<RelayProgressConfig>, you: Readonly<PlayerState>, skills: readonly SkillId[], complete: number, bonus = 0, flat = 0): RelayTargetView {
  const p = pool ?? EMPTY;
  const { waiting, values } = poolProgress(p, config, complete);
  return { waiting, gain: contributionGain(p, config, you, skills, complete, bonus, flat), tokens: p.tokens.map((t, i) => ({ by: t.by, value: values[i]!, ...madeOn(state, t) })) };
}

/** A project's gain range for `you`; NERON's Only Friend aboard (`maxed`) pins it to its top (owner, 2026-12-08). */
function streakEntry(streak: Readonly<RelayStreak> | undefined, config: Readonly<RelayProgressConfig>, you: Readonly<PlayerState>, skills: readonly SkillId[], flat = 0, maxed = false): RelayTargetView {
  const gain = relayGainRange(config, you, skills, streak, flat);
  return { waiting: 0, gain: maxed ? { min: gain.max, max: gain.max } : gain, tokens: [] };
}

/** Each target's percent for this viewer: all of them in its room, otherwise only the completed ones. */
function progressView(progress: Readonly<Record<string, number>>, here: boolean, complete: number): Record<string, number> {
  return Object.fromEntries(Object.entries(progress).filter(([, percent]) => here || percent >= complete));
}

/** The view's research, project and PILGRED fields for `you`. */
export function relayView(state: Readonly<GameState>, you: Readonly<PlayerState>) {
  const inLab = you.alive && canWorkResearch(state, you) && equipmentHere(state, you, "RESEARCH_LAB").length > 0;
  const atCore = you.alive && canWorkProject(state, you) && equipmentHere(state, you, "NERON_CORE").length > 0;
  const atPilgred = you.alive && pilgredTerminalsHere(state, you).length > 0;
  const research = state.config.research.progress;
  const project = state.config.project.progress;
  const researchFlat = researchBonus(state);
  const projectBonus = cpuPriorityBonus(state, "projects");
  const friendAboard = neronFriendAboard(state);
  const offered = atCore ? offeredProjects(state, you) : [];
  const offeredSet = new Set<string>(offered);
  const count = (pool: Readonly<RelayPool | ResearchPool> | undefined) => (pool ? [...pool.tokens, ...("pending" in pool ? pool.pending : [])].filter((t) => t.by === you.id).length : 0);
  const counts = (pools: Readonly<Record<string, RelayPool | ResearchPool>>) => Object.fromEntries(Object.entries(pools).flatMap(([id, pool]) => (count(pool) ? [[id, count(pool)]] : [])));
  return {
    research: progressView(state.research, inLab, RESEARCH_COMPLETE),
    projects: Object.fromEntries(Object.entries(state.projects).filter(([id, percent]) => percent >= PROJECT_COMPLETE || (atCore && offeredSet.has(id)))),
    // Unfinished projects out of the proposal deck for good (a completed project's batch-mates, or taken by a merchant),
    // to the same viewers as the offered ones; ids only, so a retired project's partial progress stays hidden.
    discardedProjects: atCore ? PROJECT_IDS.filter((id) => !projectDone(state, id) && !offeredSet.has(id) && !state.projectDeck.includes(id)) : [],
    pilgred: atPilgred ? state.pilgred.progress : null,
    relay: {
      research: inLab ? Object.fromEntries(RESEARCH_IDS.map((id) => [id, researchView(state, state.relay.research[id], researchProgressConfig(research, id), you, 0, researchFlat)])) : {},
      projects: atCore ? Object.fromEntries(offered.map((id) => [id, streakEntry(state.relay.projects[id], projectProgressConfig(project, id), you, projectSkillsFor(id, you), projectBonus, friendAboard)])) : {},
      pilgred: atPilgred ? targetView(state, state.pilgred.pool, state.config.pilgred.progress, you, PILGRED_SKILLS, PILGRED_COMPLETE, 0) : null,
    },
    // Your own tokens, wherever you are: your own information.
    yourTokens: { research: counts(state.relay.research), pilgred: count(state.pilgred.pool) },
  };
}
