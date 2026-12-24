// NERON project relay sessions (#830; owner, 2026-12-23). Contributions to a project made while people overlap in the
// Nexus pool as relay tokens (relay.ts) in one session, which lasts while anyone who contributed to it there is still
// there. The state stores what happened (`RelayBatch`), and `planContribution` alone decides what a contribution's room
// means, so changing which terminals open, join or hold sessions needs no new STATE_VERSION. `state.projects` stays the
// source of truth for progress: a contribution adds what its session gained, and an ended session's batch is kept only to show it.

import type { ProjectId } from "./projects.ts";
import { poolProgress, type RelayProgressConfig, type RelayToken } from "./relay.ts";
import type { GameState, PlayerId, RoomId } from "./types.ts";

/**
 * Tokens for one project that belong together. `waiting`: made in `room` with no session open, worth nothing yet.
 * `open`: a session opened in `room`, held by the bodies in `holders` who contributed there. `paused`: a session whose
 * only contributor left; `holders` is still them, and only they can reopen it. `ended`: a final session, kept until the
 * project completes so the core can show who contributed what (owner, 2026-12-23).
 */
export type RelayBatch = { room: RoomId; status: "waiting" | "open" | "paused" | "ended"; holders: PlayerId[]; tokens: RelayToken[] };

/** One project's ended sessions in the order they ended, its session, if any, and its waiting tokens. At most one batch is open or paused. */
export type ProjectRelay = { batches: RelayBatch[] };

/** The room whose core opens sessions, and where contributing makes you a holder. */
const SESSION_ROOM: RoomId = "NEXUS_ROOM";

/** Where a contribution goes: `batch` as it stands before the new token, the waiting tokens it brings in, and the other batches kept. */
export interface ContributionPlan {
  batch: RelayBatch;
  absorbed: RelayToken[];
  rest: RelayBatch[];
}

/**
 * What a contribution by `by` in `room` does to a project's batches (pure). In the Nexus it joins the open session, else
 * reopens the player's own paused one, else opens one, and brings in every waiting token. Elsewhere it joins the open
 * session, else waits with that room's tokens. Either way, someone else's paused session is ended: it is final.
 */
export function planContribution(relay: Readonly<ProjectRelay> | undefined, by: PlayerId, room: RoomId): ContributionPlan {
  const batches = (relay?.batches ?? []).map((b): RelayBatch => (b.status === "paused" && !b.holders.includes(by) ? { ...b, status: "ended", holders: [] } : b));
  const open = batches.find((b) => b.status === "open");
  if (room === SESSION_ROOM) {
    const session = open ?? batches.find((b) => b.status === "paused");
    const holders = session?.holders ?? [];
    return {
      batch: { room: session?.room ?? room, status: "open", holders: holders.includes(by) ? [...holders] : [...holders, by], tokens: [...(session?.tokens ?? [])] },
      absorbed: batches.filter((b) => b.status === "waiting").flatMap((b) => b.tokens),
      rest: batches.filter((b) => b !== session && b.status !== "waiting"),
    };
  }
  const target = open ?? batches.find((b) => b.status === "waiting" && b.room === room);
  return {
    batch: target ? { ...target, holders: [...target.holders], tokens: [...target.tokens] } : { room, status: "waiting", holders: [], tokens: [] },
    absorbed: [],
    rest: batches.filter((b) => b !== target),
  };
}

/**
 * How much `token` adds to a project with `left` percent to go: what its session is worth with it and the waiting
 * tokens it brings in, over what it was worth before. So it includes progress a partner wins back. 0 while it waits.
 */
export function plannedGain(plan: Readonly<ContributionPlan>, config: Readonly<RelayProgressConfig>, token: Readonly<RelayToken>, left: number): number {
  if (plan.batch.status === "waiting") return 0;
  const worth = (tokens: RelayToken[]) => poolProgress({ tokens }, config, Number.POSITIVE_INFINITY).progress;
  return Math.min(left, worth([...plan.batch.tokens, ...plan.absorbed, token]) - worth(plan.batch.tokens));
}

/**
 * How much `token` would add to a project with `left` percent to go beside its `waiting` tokens, once someone opens a
 * session for them: what a contribution that only waits is shown as worth (owner, 2026-12-23).
 */
export function waitingGain(waiting: readonly RelayToken[], config: Readonly<RelayProgressConfig>, token: Readonly<RelayToken>, left: number): number {
  const worth = (tokens: RelayToken[]) => poolProgress({ tokens }, config, left).progress;
  return worth([...waiting, token]) - worth([...waiting]);
}

/**
 * Who added how much of a contribution's `gain` (owner, 2026-12-24): each waiting token it brings in credits its maker
 * with its value in the session, and the contributor gets the rest: their own token and any progress they won back.
 * Adds up to `gain`; near 100%, the waiting tokens, made first, are credited first.
 */
export function gainShares(plan: Readonly<ContributionPlan>, config: Readonly<RelayProgressConfig>, token: Readonly<RelayToken>, gain: number): Map<PlayerId, number> {
  const { values } = poolProgress({ tokens: [...plan.batch.tokens, ...plan.absorbed, token] }, config, Number.POSITIVE_INFINITY);
  const shares = new Map<PlayerId, number>();
  let left = gain;
  const credit = (by: PlayerId, n: number) => {
    shares.set(by, (shares.get(by) ?? 0) + n);
    left -= n;
  };
  for (const [i, t] of plan.absorbed.entries()) credit(t.by, Math.min(left, values[plan.batch.tokens.length + i]!));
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
 * finds it already ended. With one contributor it is paused instead, so stepping out doesn't clear their penalty.
 */
export function closeSessions(state: GameState): void {
  for (const relay of Object.values(state.relay.projects)) {
    for (const batch of relay.batches) {
      if (batch.status !== "open" || holdersHere(state, batch).length > 0) continue;
      if (new Set(batch.tokens.map((t) => t.by)).size > 1) {
        batch.status = "ended";
        batch.holders = [];
      } else batch.status = "paused";
    }
  }
}
