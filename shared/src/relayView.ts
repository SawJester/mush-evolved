// What a player sees of the relay state (relay.ts; docs/plans/archive/relay-tokens.md; research's samples, assay.ts):
// research and PILGRED token pools and progress, plus the currently offered NERON projects' progress, gain ranges, relay
// sessions and waiting tokens (projectRelay.ts). All progress, `waiting`, gains and tokens go only to the living in the target's room until
// complete; completion reaches every room (owner, 2026-10-31). Rolls and contamination never go out.

import { canWorkProject, canWorkResearch, cpuPriorityBonus, neronFriendAboard } from "./bios.ts";
import { equipmentHere } from "./equipment.ts";
import { dayOf } from "./helpers.ts";
import { PILGRED_SKILLS, pilgredStages, pilgredTerminalsHere } from "./pilgred.ts";
import { offeredProjects, retiredProjects } from "./projectEffects.ts";
import { PROJECT_COMPLETE, projectProgressConfig, projectSkillsFor, type ProjectId } from "./projects.ts";
import { researchBatches } from "./assay.ts";
import { contributionGain, poolProgress, repeatPenalized, TOP_ROLL, tokenWith, type RelayPool, type RelayProgressConfig, type RelayToken, type ResearchPool } from "./relay.ts";
import { planContribution, plannedGain, sessionProject } from "./projectRelay.ts";
import { RESEARCH_COMPLETE, RESEARCH_IDS, RESEARCH_SKILLS, researchBonus, researchProgressConfig } from "./research.ts";
import type { GameState, PlayerState, ProjectSessionView, RelayTargetView } from "./types.ts";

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
    ...(repeatPenalized(p.pending, config, tokenWith(0, config, you, RESEARCH_SKILLS, bonus, flat)) && { penalized: true as const }),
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

/**
 * PILGRED as seen from its terminal: the finished stages as `batches`, each repair at its value in its own stage. The
 * chips, `waiting` and the gain come from the current stage's repairs alone, since only they pair with a new one.
 */
function pilgredView(state: Readonly<GameState>, you: Readonly<PlayerState>): RelayTargetView {
  const config = state.config.pilgred.progress;
  const { done, run, left } = pilgredStages(state);
  const { waiting, values } = poolProgress(run, config, left);
  return {
    waiting,
    gain: contributionGain(run, config, you, PILGRED_SKILLS, left),
    ...(repeatPenalized(run.tokens, config, tokenWith(0, config, you, PILGRED_SKILLS)) && { penalized: true as const }),
    tokens: run.tokens.map((t, i) => ({ by: t.by, value: values[i]!, ...madeOn(state, t) })),
    batches: done.map(({ stage, tokens, percent, arranged }, i) => {
      const at = dayOf({ cycle: stage.cycle, config: state.config });
      return {
        number: i + 1,
        at: { day: at.day, cycle: at.cycleOfDay },
        percent,
        tokens: tokens.map((t, n) => ({ by: t.by, value: arranged.values[n]!, ...(arranged.penalties[n]! > 0 && { penalty: arranged.penalties[n]! }) })),
        spoiled: [],
      };
    }),
  };
}

/**
 * A project as seen from a NERON core (#830): your gain, with any progress won back, its session, its ended sessions
 * (`batches`) and its waiting tokens, at what they are worth together (owner, 2026-12-23). With no session on it, the
 * gain is what you would add in one you started or resumed. NERON's Only Friend aboard
 * (`maxed`) pins the gain to its top (owner, 2026-12-08). A paused session is shown only to its own contributor.
 * `cheat`: not offered to the crew, only through your unrestricted terminals or the open session of someone who has them.
 */
function projectEntry(state: Readonly<GameState>, id: ProjectId, you: Readonly<PlayerState>, flat: number, maxed: boolean, cheat: boolean): RelayTargetView {
  const config = projectProgressConfig(state.config.project.progress, id);
  const relay = state.relay.projects[id];
  const percent = state.projects[id] ?? 0;
  const left = PROJECT_COMPLETE - percent;
  const plan = planContribution(relay, you.id, you.room);
  const batches = relay?.batches ?? [];
  const waitingBatches = batches.filter((b) => b.status === "waiting");
  const waitingPool = waitingBatches.flatMap((b) => b.tokens);
  const yours = (roll: number) => tokenWith(roll, config, you, projectSkillsFor(id, you), 0, flat);
  const gain = (roll: number) => plannedGain(plan, config, yours(roll), left);
  const current = sessionProject(state) === id;
  const withWorth = (tokens: readonly RelayToken[]) => {
    const { values, penalties } = poolProgress({ tokens: [...tokens] }, config, Number.POSITIVE_INFINITY);
    return tokens.map((t, i) => ({ by: t.by, value: values[i]!, ...(penalties[i]! > 0 && { penalty: penalties[i]! }), ...madeOn(state, t) }));
  };
  const waitingRooms = waitingBatches.flatMap((b) => b.tokens.map(() => b.room));
  let waiting = 0;
  const sessions = batches.flatMap((batch): ProjectSessionView[] => {
    if (batch.status === "waiting" || batch.status === "ended" || (batch.status === "paused" && !batch.holders.includes(you.id)) || (batch.status === "open" && !current)) return [];
    const worth = poolProgress(batch, config, Number.POSITIVE_INFINITY);
    waiting += worth.waiting;
    return [{
      room: batch.room,
      status: batch.status,
      percent: Math.min(percent, worth.progress),
      tokens: withWorth(batch.tokens),
    }];
  });
  return {
    waiting: Math.min(left, waiting),
    gain: { min: gain(maxed ? TOP_ROLL : 0), max: gain(TOP_ROLL) },
    ...(repeatPenalized([...plan.batch.tokens, ...plan.absorbed], config, yours(0)) && { penalized: true as const }),
    ...(cheat && { cheat: true as const }),
    tokens: [],
    sessions,
    batches: batches
      .filter((b) => b.status === "ended")
      .map((b, i) => {
        // Dated by its last contribution.
        const last = Math.max(...b.tokens.map((t) => t.cycle ?? 0));
        const at = dayOf({ cycle: last, config: state.config });
        return {
          number: i + 1,
          ...(last > 0 && { at: { day: at.day, cycle: at.cycleOfDay } }),
          percent: poolProgress(b, config, Number.POSITIVE_INFINITY).progress,
          tokens: withWorth(b.tokens),
          spoiled: [],
        };
      }),
    waitingTokens: withWorth(waitingPool).map((t, i) => ({ ...t, room: waitingRooms[i]! })),
  };
}

/** Each target's percent for this viewer: all of them in its room, otherwise only the completed ones. */
function progressView(progress: Readonly<Record<string, number>>, here: boolean, complete: number): Record<string, number> {
  return Object.fromEntries(Object.entries(progress).filter(([, percent]) => here || percent >= complete));
}

/** The view's research, project and PILGRED fields for `you`. `readsNeron`: whether they can read the NERON feature. */
export function relayView(state: Readonly<GameState>, you: Readonly<PlayerState>, readsNeron: boolean) {
  const inLab = you.alive && canWorkResearch(state, you) && equipmentHere(state, you, "RESEARCH_LAB").length > 0;
  const atCore = you.alive && canWorkProject(state, you) && equipmentHere(state, you, "NERON_CORE").length > 0;
  const atPilgred = you.alive && pilgredTerminalsHere(state, you).length > 0;
  const research = state.config.research.progress;
  const researchFlat = researchBonus(state);
  const projectBonus = cpuPriorityBonus(state, "projects");
  const friendAboard = neronFriendAboard(state);
  // The session's project too, when only its starter's unrestricted terminals offered it: everyone can work on it.
  const session = sessionProject(state);
  const offered = atCore ? [...new Set([...offeredProjects(state, you), ...(session ? [session] : [])])] : [];
  const offeredSet = new Set<string>(offered);
  const onOffer = new Set<string>(atCore ? offeredProjects(state) : []);
  const count = (pool: Readonly<RelayPool | ResearchPool> | undefined) => (pool ? [...pool.tokens, ...("pending" in pool ? pool.pending : [])].filter((t) => t.by === you.id).length : 0);
  const counts = (pools: Readonly<Record<string, RelayPool | ResearchPool>>) => Object.fromEntries(Object.entries(pools).flatMap(([id, pool]) => (count(pool) ? [[id, count(pool)]] : [])));
  return {
    research: progressView(state.research, inLab, RESEARCH_COMPLETE),
    projects: Object.fromEntries(Object.entries(state.projects).filter(([id, percent]) => percent >= PROJECT_COMPLETE || (atCore && offeredSet.has(id)))),
    // Unfinished projects out of the proposal deck for good (a completed project's batch-mates, or taken by a merchant),
    // to whoever reads the NERON feature or works at the core; ids only, so a retired project's partial progress stays hidden.
    discardedProjects: atCore || readsNeron ? retiredProjects(state).filter((id) => !offeredSet.has(id)) : [],
    pilgred: atPilgred ? state.pilgred.progress : null,
    relay: {
      research: inLab ? Object.fromEntries(RESEARCH_IDS.map((id) => [id, researchView(state, state.relay.research[id], researchProgressConfig(research, id), you, 0, researchFlat)])) : {},
      projects: atCore ? Object.fromEntries(offered.map((id) => [id, projectEntry(state, id, you, projectBonus, friendAboard, !onOffer.has(id))])) : {},
      pilgred: atPilgred ? pilgredView(state, you) : null,
    },
    // Your own tokens, wherever you are: your own information.
    yourTokens: { research: counts(state.relay.research), pilgred: count(state.pilgred.pool) },
  };
}
