// ---- Room log read state (#513) -----------------------------------------------
// How far a seat has read each room log scope: one high-water count per scope (per room `r:<room>`, ship-wide `"ship"`,
// and private `"private"`), mirroring chat's `ChatRead` (chatRead.ts). Lines with `seq < read[scope]` are read; lines
// from `read[scope]` on are unread until hovered, tapped, focused, or cleared by Mark all read (even while online or in
// the room; owner, 2026-11-28, reversing the earlier offline-only rule). Lines from your own actions (`own: true`) are
// auto-read.
//
// Not game state: the server keeps one `LogRead` per seat in its own storage (beside chat's, chatRead.ts), outside
// the snapshot, the input log and every view. It names the body it counts for: on a body change (Transfer,
// `swapCharacter`), the record starts over empty so old positions can't reveal what the body's previous mind read.

import { isComatose } from "./statuses.ts";
import type { GameState, LogLine, PlayerId, PlayerState, RoomId } from "./types.ts";
import { perceives } from "./watching.ts";

/** One stream of room log sequence numbers: public lines in a room, ship-wide lines, or private lines. */
export type LogScope = "ship" | "private" | `r:${RoomId}`;

/** Counts read per scope: `3` means `seq` 0 to 2 are read. Missing means 0. */
export type LogReadMap = Partial<Record<LogScope, number>>;

export interface LogRead {
  /** The body the counts belong to. */
  body: PlayerId;
  /** High-water count per scope. */
  read: LogReadMap;
}

/** Most scopes a `logRead` message may name (27 rooms + ship + private = 29, with generous headroom). */
export const MAX_LOG_READ_ENTRIES = 64;

/** The scope a log line's `seq` counts in. */
export function logScope(line: Pick<LogLine, "room" | "visibleTo">): LogScope {
  if (line.visibleTo !== "all") return "private";
  return line.room === undefined ? "ship" : `r:${line.room}`;
}

/** Stable unique key for one log line in the Room tab DOM (`data-pos`). */
export function logLineKey(line: Pick<LogLine, "room" | "visibleTo" | "seq">): string {
  return `${logScope(line)}:${line.seq}`;
}

/** Parses a `logLineKey` back into its scope and `seq`, or null. */
export function parseLogKey(key: string): { scope: LogScope; seq: number } | null {
  const cut = key.lastIndexOf(":");
  if (cut <= 0) return null;
  const scope = key.slice(0, cut);
  const seq = Number(key.slice(cut + 1));
  if (!isLogScope(scope) || !Number.isSafeInteger(seq) || seq < 0) return null;
  return { scope, seq };
}

/** Whether `value` is a syntactically valid `LogScope` (non-empty room id after `r:`, or `"ship"` / `"private"`). */
export function isLogScope(value: string): value is LogScope {
  return value === "ship" || value === "private" || (value.startsWith("r:") && value.length > 2 && value.length <= 64);
}

/** The max valid read count for `scope` visible to `body` right now, or null if `body` cannot read that scope. */
function maxForScope(state: Readonly<GameState>, body: Readonly<PlayerState>, scope: LogScope): number | null {
  if (isComatose(body)) return null;
  if (scope === "ship") return state.logSeq.ship ?? 0;
  if (!body.alive) {
    const cutoff = body.deathCutoff;
    if (!cutoff) return null;
    if (scope === "private") {
      let max = 0;
      for (const e of state.log) {
        if (e.id >= cutoff.log || e.visibleTo === "all") continue;
        const seq = e.privateSeq?.[body.id];
        if (seq !== undefined && seq + 1 > max) max = seq + 1;
      }
      return max;
    }
    const room = scope.slice(2);
    if (room !== cutoff.room) return null;
    let max = 0;
    for (const e of state.log) {
      if (e.id >= cutoff.log || e.visibleTo !== "all" || e.room !== cutoff.room) continue;
      if (e.seq + 1 > max) max = e.seq + 1;
    }
    return max;
  }
  if (scope === "private") return body.privateLogSeq;
  const room = scope.slice(2);
  if (!perceives(state, body, room)) return null;
  return state.logSeq[room] ?? 0;
}

/**
 * The seat's record for `body`: the stored one if it belongs to `body` (with the readable scopes clamped), or a fresh
 * empty record when there is none, it is from an older shape, or it counted for another body.
 */
export function logReadFor(stored: Readonly<LogRead> | undefined, state: Readonly<GameState>, body: Readonly<PlayerState>): LogRead {
  if (!stored || stored.body !== body.id || !stored.read || typeof stored.read !== "object") {
    return { body: body.id, read: {} };
  }
  const read: LogReadMap = {};
  for (const [scope, count] of Object.entries(stored.read) as [LogScope, number][]) {
    if (!isLogScope(scope) || !Number.isSafeInteger(count) || count <= 0) continue;
    const cap = maxForScope(state, body, scope);
    // Scopes for other rooms stay as stored (they were clamped when `body` was in those rooms); clamping them against
    // `state.logSeq` here is unnecessary and avoids touching unseen rooms.
    const next = cap === null ? count : Math.min(count, cap);
    if (next > 0) read[scope] = next;
  }
  return { body: body.id, read };
}

/**
 * Merges `incoming` into `record` for the scopes `body` can currently read (`ship`, `private`, and the rooms they perceive),
 * clamping each to the lines written in that scope so a client can never probe another room's `logSeq`. Counts only
 * rise. Returns `{ record, raised }` where `raised` holds the entries that went up (empty when nothing did).
 */
export function mergeLogRead(
  state: Readonly<GameState>,
  body: Readonly<PlayerState>,
  record: Readonly<LogRead>,
  incoming: Readonly<LogReadMap>,
): { record: LogRead; raised: LogReadMap } {
  const read: LogReadMap = { ...record.read };
  const raised: LogReadMap = {};
  for (const [scope, count] of Object.entries(incoming) as [LogScope, number][]) {
    if (!isLogScope(scope)) continue;
    const cap = maxForScope(state, body, scope);
    if (cap === null) continue;
    const next = Math.min(count, cap);
    if (next <= (read[scope] ?? 0)) continue;
    read[scope] = next;
    raised[scope] = next;
  }
  return { record: { body: body.id, read }, raised };
}

/** A `logRead` body from untrusted input: valid scopes to safe non-negative counts, at most `MAX_LOG_READ_ENTRIES`. */
export function parseLogRead(value: unknown): LogReadMap | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length > MAX_LOG_READ_ENTRIES) return null;
  const read: LogReadMap = {};
  for (const key of keys) {
    const count = obj[key];
    if (!isLogScope(key) || !Number.isSafeInteger(count) || (count as number) < 0) return null;
    read[key] = count as number;
  }
  return read;
}
