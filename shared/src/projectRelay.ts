// NERON project relay sessions (#830; owner, 2026-12-23 and 2026-12-26). One session is open at a time, ship-wide, on the
// project someone chose in the Nexus (`start_project_session`), and only that project can be worked on. Contributions made
// in it pool as relay tokens (relay.ts). It lasts while anyone who started it or contributed to it there is still there.
// The state stores what happened (`RelayBatch`). `state.projects` stays the source of truth for progress: a contribution
// adds what its session gained, and an ended session's batch is kept only to show it.

import type { ProjectId } from "./projects.ts";
import { poolProgress, type RelayProgressConfig, type RelayToken } from "./relay.ts";
import type { GameState, PlayerId, RoomId } from "./types.ts";

/**
 * Tokens for one project that belong together. `open`: the session, started in `room` and held by the bodies in `holders`,
 * who started it or contributed there; it has no tokens until someone contributes. `paused`: a session whose only
 * contributor left; `holders` is them, and only they can resume it. `ended`: a final session, kept until the project
 * completes so the core can show who contributed what (owner, 2026-12-23). `waiting`: made at an auxiliary terminal in
 * `room` with no session open, worth nothing until the project's next session; only in games from before sessions were
 * started by hand (owner, 2026-12-26).
 */
export type RelayBatch = { room: RoomId; status: "waiting" | "open" | "paused" | "ended"; holders: PlayerId[]; tokens: RelayToken[] };

/** One project's ended sessions in the order they ended, its session, if any, and its waiting tokens. At most one batch is open or paused. */
export type ProjectRelay = { batches: RelayBatch[] };

/** The room whose core starts sessions, and where contributing makes you a holder. */
export const SESSION_ROOM: RoomId = "NEXUS_ROOM";

/**
 * The project with the open session, the only one that can be worked on, or null. A game from before sessions were
 * started by hand can have several open: the first is the session until it closes, then the next.
 */
export function sessionProject(state: Readonly<Pick<GameState, "relay">>): ProjectId | null {
  const open = Object.entries(state.relay.projects).find(([, relay]) => relay.batches.some((b) => b.status === "open"));
  return open ? (open[0] as ProjectId) : null;
}

/** Where a contribution goes: `batch` as it stands before the new token, the waiting tokens it brings in, and the other batches kept. */
export interface ContributionPlan {
  batch: RelayBatch;
  absorbed: RelayToken[];
  rest: RelayBatch[];
}

/**
 * A project's batches as `by` in `room` contributes to it (pure): into the open session, else their own paused one
 * resumed, else a new one. It brings in every waiting token. Someone else's paused session is ended: it is final. In the
 * Nexus it makes them a holder.
 */
export function planContribution(relay: Readonly<ProjectRelay> | undefined, by: PlayerId, room: RoomId): ContributionPlan {
  const batches = (relay?.batches ?? []).map((b): RelayBatch => (b.status === "paused" && !b.holders.includes(by) ? { ...b, status: "ended", holders: [] } : b));
  const session = batches.find((b) => b.status === "open") ?? batches.find((b) => b.status === "paused");
  const holders = session?.holders ?? [];
  return {
    batch: {
      room: SESSION_ROOM,
      status: "open",
      holders: room !== SESSION_ROOM || holders.includes(by) ? [...holders] : [...holders, by],
      tokens: [...(session?.tokens ?? [])],
    },
    absorbed: batches.filter((b) => b.status === "waiting").flatMap((b) => b.tokens),
    rest: batches.filter((b) => b !== session && b.status !== "waiting"),
  };
}

/** Opens `project`'s session for `by`, in the Nexus, or resumes their paused one. Waiting tokens stay so until a contribution brings them in. */
export function startSession(state: GameState, project: ProjectId, by: PlayerId): void {
  const relay = state.relay.projects[project];
  const { batch, rest } = planContribution(relay, by, SESSION_ROOM);
  const waiting = (relay?.batches ?? []).filter((b) => b.status === "waiting");
  state.relay.projects[project] = { batches: [...rest, ...waiting, batch] };
}

/**
 * How much `token` adds to a project with `left` percent to go: what its session is worth with it and the waiting
 * tokens it brings in, over what it was worth before. So it includes progress a partner wins back.
 */
export function plannedGain(plan: Readonly<ContributionPlan>, config: Readonly<RelayProgressConfig>, token: Readonly<RelayToken>, left: number): number {
  const worth = (tokens: RelayToken[]) => poolProgress({ tokens }, config, Number.POSITIVE_INFINITY).progress;
  return Math.min(left, worth([...plan.batch.tokens, ...plan.absorbed, token]) - worth(plan.batch.tokens));
}

/**
 * Who added how much of a contribution's `gain` (owner, 2026-12-24): each waiting token it brings in credits its maker
 * with its value in the session, and the contributor gets the rest: their own token and any progress they won back.
 * Adds up to `gain`; near 100%, the waiting tokens, made first, are credited first.
 */
export function gainShares(plan: Readonly<ContributionPlan>, config: Readonly<RelayProgressConfig>, token: Readonly<RelayToken>, gain: number): Map<PlayerId, number> {
  const session = { tokens: [...plan.batch.tokens, ...plan.absorbed, token] };
  const { tokens } = poolProgress(session, config, Number.POSITIVE_INFINITY);
  const firstAbsorbed = plan.batch.tokens.length;
  const absorbed = tokens.slice(firstAbsorbed, firstAbsorbed + plan.absorbed.length);
  const shares = new Map<PlayerId, number>();
  let left = gain;
  const credit = (by: PlayerId, n: number) => {
    shares.set(by, (shares.get(by) ?? 0) + n);
    left -= n;
  };
  for (const worth of absorbed) credit(worth.token.by, Math.min(left, worth.value));
  credit(token.by, left);
  return shares;
}

/** Stores `plan` with its new `token`. */
export function applyPlan(state: GameState, project: ProjectId, plan: Readonly<ContributionPlan>, token: RelayToken): void {
  const batch = { ...plan.batch, tokens: [...plan.batch.tokens, ...plan.absorbed, token] };
  state.relay.projects[project] = { batches: [...plan.rest, batch] };
}

/** The bodies holding `batch` open now: living holders in its room, online or not. */
export function holdersHere(state: Readonly<GameState>, batch: Readonly<RelayBatch>): PlayerId[] {
  return batch.holders.filter((id) => state.players.some((p) => p.id === id && p.alive && p.room === batch.room));
}

/**
 * Ends every open session nobody holds any more; run whenever someone leaves a room or dies, so a holder who comes back
 * finds it already ended. With one contributor it is paused for them instead, so stepping out doesn't clear their
 * penalty; with none it leaves no trace.
 */
export function closeSessions(state: GameState): void {
  for (const [project, relay] of Object.entries(state.relay.projects)) {
    for (const batch of relay.batches) {
      if (batch.status !== "open" || holdersHere(state, batch).length > 0) continue;
      const contributors = [...new Set(batch.tokens.map((t) => t.by))];
      batch.status = contributors.length === 1 ? "paused" : "ended";
      batch.holders = contributors.length === 1 ? contributors : [];
    }
    relay.batches = relay.batches.filter((b) => b.status === "open" || b.tokens.length > 0);
    if (relay.batches.length === 0) delete state.relay.projects[project];
  }
}
