// What a player sees of the relay state (relay.ts; docs/plans/archive/relay-tokens.md; research's samples, assay.ts):
// research and PILGRED token pools and progress, plus the currently offered NERON projects' progress, gain ranges, relay
// sessions and waiting tokens (projectRelay.ts). All progress, `waiting`, gains and tokens go only to the living in the target's room until
// complete; completion reaches every room (owner, 2026-10-31). Rolls and contamination never go out.

import { researchBatches, type ResearchBatch } from "./assay.ts";
import { canWorkProject, canWorkResearch, cpuPriorityBonus, neronFriendAboard } from "./bios.ts";
import { equipmentHere } from "./equipment.ts";
import { dayOf } from "./helpers.ts";
import { PILGRED_SKILLS, pilgredTerminalsHere, pilgredWork, type PilgredStageWork } from "./pilgred.ts";
import { offeredProjects, retiredProjects } from "./projectEffects.ts";
import { planContribution, plannedGain, sessionProject, type RelayBatch } from "./projectRelay.ts";
import { PROJECT_COMPLETE, projectProgressConfig, projectSkillsFor, type ProjectId } from "./projects.ts";
import {
  contributionGain,
  poolProgress,
  repeatPenalized,
  TOP_ROLL,
  tokenWith,
  type RelayProgressConfig,
  type RelayToken,
  type ResearchPool,
  type TokenWorth,
} from "./relay.ts";
import { RESEARCH_COMPLETE, RESEARCH_IDS, RESEARCH_SKILLS, researchBonus, researchProgressConfig } from "./research.ts";
import type { GameState, PlayerState, ProjectSessionView, RelayTargetView, ResearchBatchView } from "./types.ts";

const EMPTY_RESEARCH: ResearchPool = { tokens: [], pending: [], batches: [] };

// --- Tokens and dates ---

/** A token as players see it: who made it, its value, and its penalty when it has one. Never its roll or contamination. */
function tokenView({ token, value, penalty }: TokenWorth) {
  if (penalty > 0) return { by: token.by, value, penalty };
  return { by: token.by, value };
}

/** A token's `day` field for the view: the day it was made, or nothing for a token made before that was recorded. */
function madeOn(state: Readonly<GameState>, token: Readonly<RelayToken>): { day?: number } {
  if (token.cycle === undefined) return {};
  return { day: dayOf({ cycle: token.cycle, config: state.config }).day };
}

/** `tokenView` with the day the token was made. */
function datedTokenView(state: Readonly<GameState>, worth: TokenWorth) {
  return { ...tokenView(worth), ...madeOn(state, worth.token) };
}

/** When a batch ended, as its view's `at`. */
function batchDate(state: Readonly<GameState>, cycle: number): { day: number; cycle: number } {
  const { day, cycleOfDay } = dayOf({ cycle, config: state.config });
  return { day, cycle: cycleOfDay };
}

// --- Research ---

/**
 * A research as seen from the lab (docs/plans/archive/research-sabotage.md): its verified samples in their assay batches
 * (#721/#722), each worth its value in its own batch; `waiting`, the gain and the pending samples' values and penalties
 * come from the pending samples alone, since only they pair with a new sample; `pending` is the striped segment. Nothing
 * says whether a sample is contaminated, or why one spoiled.
 */
function researchView(state: Readonly<GameState>, you: Readonly<PlayerState>, id: string): RelayTargetView {
  const config = researchProgressConfig(state.config.research.progress, id);
  const pool = state.relay.research[id] ?? EMPTY_RESEARCH;
  const batches = researchBatches(pool, config, RESEARCH_COMPLETE);
  const verified = batches.reduce((total, batch) => total + batch.percent, 0);
  const left = RESEARCH_COMPLETE - verified;

  const pendingPool = { tokens: pool.pending };
  const pending = poolProgress(pendingPool, config, left);
  const flat = researchBonus(state);
  const yourToken = tokenWith(0, config, you, RESEARCH_SKILLS, 0, flat);
  const penalized = repeatPenalized(pool.pending, config, yourToken);

  return {
    waiting: pending.waiting,
    gain: contributionGain(pendingPool, config, you, RESEARCH_SKILLS, left, 0, flat),
    ...(penalized && { penalized }),
    pending: pending.progress,
    tokens: pending.tokens.map((worth) => ({ ...datedTokenView(state, worth), pending: true })),
    batches: batches.map((batch) => researchBatchView(state, batch)),
  };
}

function researchBatchView(state: Readonly<GameState>, batch: ResearchBatch): ResearchBatchView {
  const { number, record, percent, samples } = batch;
  const spoiled = record?.spoiled ?? [];
  return {
    number,
    ...(record && { at: batchDate(state, record.cycle) }),
    percent,
    tokens: samples.map(tokenView),
    spoiled: spoiled.map(({ by }) => ({ by })),
  };
}

// --- PILGRED ---

/**
 * PILGRED as seen from its terminal: the finished stages as `batches`, each repair at its value in its own stage. The
 * chips, `waiting` and the gain come from the current stage's repairs alone, since only they pair with a new one. While
 * progress is held at a mark, `banked` is what the repairs are worth past it.
 */
function pilgredView(state: Readonly<GameState>, you: Readonly<PlayerState>): RelayTargetView {
  const config = state.config.pilgred.progress;
  const { done, run, left, total } = pilgredWork(state);
  const current = poolProgress(run, config, left);
  const yourToken = tokenWith(0, config, you, PILGRED_SKILLS);
  const penalized = repeatPenalized(run.tokens, config, yourToken);

  return {
    waiting: current.waiting,
    gain: contributionGain(run, config, you, PILGRED_SKILLS, left),
    ...(penalized && { penalized }),
    tokens: current.tokens.map((worth) => datedTokenView(state, worth)),
    batches: done.map((work, i) => pilgredStageView(state, work, i + 1)),
    ...(state.pilgred.held && { banked: total - state.pilgred.progress }),
  };
}

function pilgredStageView(state: Readonly<GameState>, work: PilgredStageWork, number: number): ResearchBatchView {
  return {
    number,
    at: batchDate(state, work.stage.cycle),
    percent: work.percent,
    tokens: work.tokens.map(tokenView),
    spoiled: [],
  };
}

// --- NERON projects ---

/** A project batch's worth on its own, not capped at what the project has left. */
function batchWorth<T extends RelayToken>(tokens: readonly T[], config: Readonly<RelayProgressConfig>) {
  return poolProgress({ tokens }, config, Number.POSITIVE_INFINITY);
}

type ProjectSession = RelayBatch & { status: ProjectSessionView["status"] };

/** The ship's open session, or your own paused one. Someone else's paused session is not shown. */
function isYourSession(state: Readonly<GameState>, you: Readonly<PlayerState>, id: ProjectId, batch: RelayBatch): batch is ProjectSession {
  if (batch.status === "open") return sessionProject(state) === id;
  return batch.status === "paused" && batch.holders.includes(you.id);
}

/**
 * A project as seen from a NERON core (#830): your gain, with any progress won back, its session, its ended sessions
 * (`batches`) and its waiting tokens, at what they are worth together (owner, 2026-12-23). With no session on it, the
 * gain is what you would add in one you started or resumed.
 */
function projectView(state: Readonly<GameState>, you: Readonly<PlayerState>, id: ProjectId, offeredToCrew: boolean): RelayTargetView {
  const config = projectProgressConfig(state.config.project.progress, id);
  const percent = state.projects[id] ?? 0;
  const left = PROJECT_COMPLETE - percent;
  const relay = state.relay.projects[id];
  const batches = relay?.batches ?? [];
  const sessions = batches.filter((batch) => isYourSession(state, you, id, batch));
  const ended = batches.filter((batch) => batch.status === "ended");
  const waiting = sessions.reduce((total, session) => total + batchWorth(session.tokens, config).waiting, 0);

  const plan = planContribution(relay, you.id, you.room);
  const skills = projectSkillsFor(id, you);
  const flat = cpuPriorityBonus(state, "projects");
  const yourToken = (roll: number) => tokenWith(roll, config, you, skills, 0, flat);
  const gainAt = (roll: number) => plannedGain(plan, config, yourToken(roll), left);
  // NERON's Only Friend aboard pins the gain to its top (owner, 2026-12-08).
  const lowestRoll = neronFriendAboard(state) ? TOP_ROLL : 0;
  const penalized = repeatPenalized([...plan.batch.tokens, ...plan.absorbed], config, yourToken(0));

  return {
    waiting: Math.min(left, waiting),
    gain: { min: gainAt(lowestRoll), max: gainAt(TOP_ROLL) },
    ...(penalized && { penalized }),
    // Here only through your unrestricted terminals, or the open session of someone who has them.
    ...(!offeredToCrew && { cheat: true }),
    tokens: [],
    sessions: sessions.map((session) => sessionView(state, session, config, percent)),
    batches: ended.map((batch, i) => endedSessionView(state, batch, config, i + 1)),
    waitingTokens: waitingTokensView(state, batches, config),
  };
}

function sessionView(
  state: Readonly<GameState>,
  session: ProjectSession,
  config: Readonly<RelayProgressConfig>,
  projectPercent: number,
): ProjectSessionView {
  const worth = batchWorth(session.tokens, config);
  return {
    room: session.room,
    status: session.status,
    percent: Math.min(projectPercent, worth.progress),
    tokens: worth.tokens.map((token) => datedTokenView(state, token)),
  };
}

/** An ended session, dated by its last contribution. */
function endedSessionView(
  state: Readonly<GameState>,
  batch: Readonly<RelayBatch>,
  config: Readonly<RelayProgressConfig>,
  number: number,
): ResearchBatchView {
  const worth = batchWorth(batch.tokens, config);
  const lastCycle = Math.max(...batch.tokens.map((token) => token.cycle ?? 0));
  return {
    number,
    ...(lastCycle > 0 && { at: batchDate(state, lastCycle) }),
    percent: worth.progress,
    tokens: worth.tokens.map((token) => datedTokenView(state, token)),
    spoiled: [],
  };
}

/** Every waiting token with the room it was made in, valued as one pool. */
function waitingTokensView(state: Readonly<GameState>, batches: readonly RelayBatch[], config: Readonly<RelayProgressConfig>) {
  const waitingBatches = batches.filter((batch) => batch.status === "waiting");
  const tokens = waitingBatches.flatMap(({ room, tokens }) => tokens.map((token) => ({ ...token, room })));
  const worth = batchWorth(tokens, config);
  return worth.tokens.map((entry) => ({ ...datedTokenView(state, entry), room: entry.token.room }));
}

/** The projects `you` can work on at a core: those offered to you, and the session's, which everyone can work on. */
function workableProjects(state: Readonly<GameState>, you: Readonly<PlayerState>): ProjectId[] {
  const offered = offeredProjects(state, you);
  const session = sessionProject(state);
  if (session === null || offered.includes(session)) return offered;
  return [...offered, session];
}

// --- The whole view ---

/** Each target's percent for this viewer: the completed ones, and those `isVisible` says they can see unfinished. */
function progressView(
  progress: Readonly<Record<string, number>>,
  complete: number,
  isVisible: (id: string) => boolean,
): Record<string, number> {
  const visible = Object.entries(progress).filter(([id, percent]) => percent >= complete || isVisible(id));
  return Object.fromEntries(visible);
}

function countBy(tokens: readonly RelayToken[], you: Readonly<PlayerState>): number {
  return tokens.filter((token) => token.by === you.id).length;
}

/** How many samples you made on each research you worked on, verified and pending. */
function yourSampleCounts(state: Readonly<GameState>, you: Readonly<PlayerState>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [id, pool] of Object.entries(state.relay.research)) {
    const count = countBy(pool.tokens, you) + countBy(pool.pending, you);
    if (count > 0) counts[id] = count;
  }
  return counts;
}

/** The view's research, project and PILGRED fields for `you`. `readsNeron`: whether they can read the NERON feature. */
export function relayView(state: Readonly<GameState>, you: Readonly<PlayerState>, readsNeron: boolean) {
  const inLab = you.alive && canWorkResearch(state, you) && equipmentHere(state, you, "RESEARCH_LAB").length > 0;
  const atCore = you.alive && canWorkProject(state, you) && equipmentHere(state, you, "NERON_CORE").length > 0;
  const atPilgred = you.alive && pilgredTerminalsHere(state, you).length > 0;

  const researchIds = inLab ? RESEARCH_IDS : [];
  const projectIds = atCore ? workableProjects(state, you) : [];
  const workable = new Set<string>(projectIds);
  const crewOffer = new Set<string>(offeredProjects(state));

  // Unfinished projects out of the proposal deck for good (a completed project's batch-mates, or taken by a merchant),
  // to whoever reads the NERON feature or works at the core; ids only, so a retired project's partial progress stays hidden.
  const seesDiscarded = atCore || readsNeron;
  const discardedProjects = seesDiscarded ? retiredProjects(state).filter((id) => !workable.has(id)) : [];

  return {
    research: progressView(state.research, RESEARCH_COMPLETE, () => inLab),
    projects: progressView(state.projects, PROJECT_COMPLETE, (id) => workable.has(id)),
    discardedProjects,
    pilgred: atPilgred ? state.pilgred.progress : null,
    relay: {
      research: Object.fromEntries(researchIds.map((id) => [id, researchView(state, you, id)])),
      projects: Object.fromEntries(projectIds.map((id) => [id, projectView(state, you, id, crewOffer.has(id))])),
      pilgred: atPilgred ? pilgredView(state, you) : null,
    },
    // Your own tokens, wherever you are: your own information.
    yourTokens: { research: yourSampleCounts(state, you), pilgred: countBy(state.pilgred.pool.tokens, you) },
  };
}
