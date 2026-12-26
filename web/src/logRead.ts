// Room log read state on the client (#513).
//
// Each line in `view.log` carries a per-scope monotonic `seq` (`r:<room>`, `"ship"`, or `"private"`), mirroring chat's
// per-channel `seq` (chatRead.ts). Lines are unread until hovered, tapped, focused, or cleared by Mark all read — even
// when they arrive while online or while the Room tab is open and focused (owner, 2026-11-28). Lines from your own
// actions (`own: true`) are auto-read.
//
// Two parts:
// - **Read counts** (`read`): one high-water count per scope (`seq < read[scope]` is read), kept in localStorage and on
//   the server (`logRead` / `logUnread`), sent batched at most every 5 s and on hide, close, reconnect, or moving rooms.
// - **Local reads** (`local`): individual `seq`s read one at a time past `read[scope]`, kept per device in localStorage.
//   When the oldest unread line in a scope is read, `read[scope]` advances past the run of read (and own / missing)
//   lines and drops the local entries it passes.

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import {
  isLogScope,
  logLineKey,
  logScope,
  parseLogKey,
  type GameClientMessage,
  type LogLine,
  type LogReadMap,
  type LogScope,
  type PlayerId,
  type PlayerView,
  type RoomId,
} from "@mush2/shared";
import { defaultStorage, fnv1a, pruneOld, SEND_EVERY_MS, type StorageLike } from "./chatRead.ts";

const PREFIX = "mush2.logRead.";

/** The localStorage key for one seat's room log state in one game, next to chat's (`chatReadKey`). */
export const logReadKey = (roomId: string, token: string): string => `${PREFIX}${roomId}.${fnv1a(token)}`;

/** The view parts the room log state reads. */
export type LogViewPart = Pick<PlayerView, "log"> & {
  you: Pick<PlayerView["you"], "id" | "room" | "alive">;
  /** The room you watch through a camera (#713): its lines are read and counted beside your own room's. */
  watching?: Pick<NonNullable<PlayerView["watching"]>, "room"> | null;
};

/** Individual `seq`s read one at a time past `read[scope]`, per scope, kept per device. */
export type LogLocalReads = Partial<Record<LogScope, readonly number[]>>;

export interface LogReadState {
  /** The body the counts belong to; null before the first view. */
  body: PlayerId | null;
  /** High-water count per scope; null until the server sends `logUnread` (nothing is unread meanwhile). */
  read: Readonly<LogReadMap> | null;
  /** Individual `seq`s read one at a time past `read[scope]`, per scope. */
  local: Readonly<LogLocalReads>;
}

const EMPTY_LOCAL: Readonly<LogLocalReads> = {};
const NO_SEQS: readonly number[] = [];
export const INITIAL_LOG_READ: LogReadState = { body: null, read: null, local: EMPTY_LOCAL };

// ---- Pure parts ----------------------------------------------------------------

/** Whether the Room tab shows `line` while you stand in `room`: ship-wide lines and the room's own. */
export const shownIn = (line: Pick<LogLine, "room">, room: RoomId): boolean => line.room === undefined || line.room === room;

/** The rooms whose lines you can read: yours, and the one you watch through a camera (#713). */
const roomsOf = (view: LogViewPart): RoomId[] => [view.you.room, ...(view.watching ? [view.watching.room] : [])];
const shownInAny = (line: Pick<LogLine, "room">, view: LogViewPart): boolean => roomsOf(view).some((room) => shownIn(line, room));
/** Whether the Room tab counts `line`: your private lines, and those of the rooms you read. */
const counted = (line: Pick<LogLine, "room" | "visibleTo">, view: LogViewPart): boolean => isPrivateLine(line) || shownInAny(line, view);

/**
 * What the Room tab shows (#578), picked with its Room, Personal and Both chips: `room` is room lines and ship-wide public lines,
 * `mine` is all your private lines from any room, `both` is the room's lines with your private lines from this room.
 */
export type LogMode = "room" | "mine" | "both";

const isPrivateLine = (line: Pick<LogLine, "visibleTo">): boolean => line.visibleTo !== "all";

/** Whether the Room tab shows `line` in `mode` while you stand in `room`. */
export function shownInMode(line: Pick<LogLine, "room" | "visibleTo">, room: RoomId, mode: LogMode): boolean {
  if (isPrivateLine(line)) return mode === "mine" || (mode === "both" && shownIn(line, room));
  return mode !== "mine" && shownIn(line, room);
}

/**
 * Whether Mark all read in `mode` covers `line` (owner, 2026-12-02, #578): Room covers room and ship-wide lines, Personal
 * all your private lines, Both both, private lines from other rooms included though Both doesn't show them.
 */
export function coveredBy(line: Pick<LogLine, "room" | "visibleTo">, room: RoomId, mode: LogMode): boolean {
  if (isPrivateLine(line)) return mode !== "room";
  return mode !== "mine" && shownIn(line, room);
}

/** Whether `line` is unread in `state`. Own actions (`own: true`) are never unread. */
export function isLineUnread(state: LogReadState, line: Pick<LogLine, "room" | "visibleTo" | "seq" | "own">): boolean {
  if (state.read === null || line.own) return false;
  const scope = logScope(line);
  const from = state.read[scope] ?? 0;
  return line.seq >= from && !(state.local[scope] ?? NO_SEQS).includes(line.seq);
}

const counting = (view: LogViewPart, state: LogReadState): boolean => state.read !== null && state.body === view.you.id;

/**
 * The unread lines the Room tab counts, as `logLineKey` strings, oldest first: the room's lines and your private lines
 * from every room (#578, and frozen at death for the dead, #605).
 */
export function unreadKeys(view: LogViewPart, state: LogReadState): string[] {
  if (!counting(view, state)) return [];
  const out: string[] = [];
  for (const line of view.log) {
    if (counted(line, view) && isLineUnread(state, line)) out.push(logLineKey(line));
  }
  return out;
}

/**
 * Unread log lines per chip (#578): `room` for room and ship-wide lines, `mine` for your private lines from every room.
 * `roomDanger` and `mineDanger` say whether any of those unread lines is a danger line (`hasUnreadDanger` per chip).
 */
export function unreadByChip(
  view: LogViewPart,
  state: LogReadState,
): { room: number; mine: number; mineHere: number; roomDanger: boolean; mineDanger: boolean; mineHereDanger: boolean } {
  const out = { room: 0, mine: 0, mineHere: 0, roomDanger: false, mineDanger: false, mineHereDanger: false };
  if (!counting(view, state)) return out;
  for (const line of view.log) {
    if (!isLineUnread(state, line)) continue;
    const danger = line.level === "danger";
    if (isPrivateLine(line)) {
      out.mine += 1;
      out.mineDanger ||= danger;
      if (shownIn(line, view.you.room)) {
        out.mineHere += 1;
        out.mineHereDanger ||= danger;
      }
    } else if (shownIn(line, view.you.room)) {
      out.room += 1;
      out.roomDanger ||= danger;
    }
  }
  return out;
}

/** Whether any unread line the Room tab counts (`unreadKeys`) has `level === "danger"`. */
export function hasUnreadDanger(view: LogViewPart, state: LogReadState): boolean {
  if (!counting(view, state)) return false;
  return view.log.some((line) => line.level === "danger" && counted(line, view) && isLineUnread(state, line));
}

/**
 * Advances each scope visible in `view` past every line that is read, `own`, or no longer in `view.log` (pruned,
 * defaced, or missed in coma), stopping at the oldest unread line in that scope (or one past the newest line when
 * none is unread). For `"private"`, all private lines in `view.log` (any room) are checked so we never advance past
 * an unread private line in another room.
 */
export function advance(view: LogViewPart, state: LogReadState): LogReadState {
  if (state.read === null || state.body !== view.you.id) return state;
  const byScope = new Map<LogScope, LogLine[]>();
  for (const line of view.log) {
    const scope = logScope(line);
    if (scope !== "private" && !shownInAny(line, view)) continue;
    let list = byScope.get(scope);
    if (!list) {
      list = [];
      byScope.set(scope, list);
    }
    list.push(line);
  }
  let nextRead: LogReadMap | null = null;
  let nextLocal: LogLocalReads | null = null;
  for (const [scope, lines] of byScope) {
    const currentFrom = state.read[scope] ?? 0;
    const local = state.local[scope] ?? NO_SEQS;
    let minUnread = Number.POSITIVE_INFINITY;
    let maxSeq = -1;
    for (const line of lines) {
      if (line.seq > maxSeq) maxSeq = line.seq;
      if (!line.own && line.seq >= currentFrom && !local.includes(line.seq) && line.seq < minUnread) {
        minUnread = line.seq;
      }
    }
    const target = minUnread < Number.POSITIVE_INFINITY ? minUnread : maxSeq + 1;
    if (target <= currentFrom) continue;
    nextRead ??= { ...state.read };
    nextRead[scope] = target;
    if (local.length > 0) {
      const kept = local.filter((s) => s >= target);
      nextLocal ??= { ...state.local };
      if (kept.length > 0) nextLocal[scope] = kept;
      else delete nextLocal[scope];
    }
  }
  if (!nextRead) return state;
  return { ...state, read: nextRead, local: nextLocal ?? state.local };
}

/** Merges server read counts into `state`, taking the higher count per scope and pruning passed local reads. */
function mergeFromServer(state: LogReadState, incoming: Readonly<LogReadMap>): LogReadState {
  const base = state.read ?? {};
  let changed = state.read === null;
  const read: LogReadMap = { ...base };
  let local: LogLocalReads | null = null;
  for (const [scope, count] of Object.entries(incoming) as [LogScope, number][]) {
    if (!isLogScope(scope) || !Number.isSafeInteger(count) || count < 0) continue;
    if (count > (read[scope] ?? 0)) {
      read[scope] = count;
      changed = true;
      const cur = state.local[scope];
      if (cur && cur.length > 0) {
        const kept = cur.filter((s) => s >= count);
        local ??= { ...state.local };
        if (kept.length > 0) local[scope] = kept;
        else delete local[scope];
      }
    }
  }
  return changed ? { ...state, read, local: local ?? state.local } : state;
}

// ---- Store ---------------------------------------------------------------------

/** One game's entry in localStorage. */
interface Stored {
  at: number;
  body: PlayerId;
  read: LogReadMap;
  local?: LogLocalReads;
}

export interface LogReadStore {
  /** The current state; a new object whenever it changes. */
  state: () => LogReadState;
  /** Calls `fn` on every change. Returns the unsubscribe. */
  subscribe: (fn: () => void) => () => void;
  /** Every view the socket brings. */
  onView: (view: LogViewPart) => void;
  /** The server's counts (`logUnread`): each scope takes the higher of the two, and higher local counts go back. */
  fromServer: (read: Readonly<LogReadMap>) => void;
  /** The line with `logLineKey` `key` was hovered, tapped or focused. */
  markRead: (key: string) => void;
  /** Marks read every line Mark all read covers in `mode` (`coveredBy`), with `room` on the Room tab (yours by default). */
  markAll: (mode: LogMode, room?: RoomId) => void;
  /** Sends raised counts now (page hidden, closed, reconnected, or before moving rooms). */
  flush: () => void;
  /** Sends what is pending; the store stays usable. */
  dispose: () => void;
}

function load(storage: StorageLike | undefined, key: string): LogReadState {
  try {
    if (!storage) return INITIAL_LOG_READ;
    pruneOld(storage, Date.now(), PREFIX);
    const raw = JSON.parse(storage.getItem(key) ?? "null") as Partial<Stored> | null;
    if (!raw || typeof raw.body !== "string" || !raw.read || typeof raw.read !== "object") return INITIAL_LOG_READ;
    const read: LogReadMap = {};
    for (const [scope, count] of Object.entries(raw.read)) {
      if (isLogScope(scope) && Number.isSafeInteger(count) && (count as number) > 0) read[scope] = count as number;
    }
    const local: LogLocalReads = {};
    if (raw.local && typeof raw.local === "object") {
      for (const [scope, seqs] of Object.entries(raw.local)) {
        if (!isLogScope(scope) || !Array.isArray(seqs)) continue;
        const from = read[scope] ?? 0;
        const kept = seqs.filter((s): s is number => Number.isSafeInteger(s) && s >= from);
        if (kept.length > 0) local[scope] = kept;
      }
    }
    return { body: raw.body, read, local };
  } catch {
    return INITIAL_LOG_READ;
  }
}

export function createLogReadStore({
  key,
  send,
  storage = defaultStorage(),
}: {
  /** `logReadKey(roomId, token)`. */
  key: string;
  /** Whether the message went out (#609). */
  send: (msg: GameClientMessage) => boolean;
  storage?: StorageLike | undefined;
}): LogReadStore {
  let state = load(storage, key);
  let last: LogViewPart | null = null;
  let seenView = false;
  /** Highest counts the server is known to have (sent by it, or sent to it). */
  let serverRead: LogReadMap = {};
  const listeners = new Set<() => void>();
  let lastSent = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const save = () => {
    if (state.body === null || state.read === null) return;
    try {
      storage?.setItem(key, JSON.stringify({ at: Date.now(), body: state.body, read: state.read, local: state.local } satisfies Stored));
    } catch {
      // Full or blocked: the server still has it once sent.
    }
  };
  const pendingDiff = (): LogReadMap | null => {
    if (!state.read || !last) return null;
    const allowed: LogScope[] = ["ship", "private", ...roomsOf(last).map((room): LogScope => `r:${room}`)];
    const diff: LogReadMap = {};
    let any = false;
    for (const scope of allowed) {
      const count = state.read[scope] ?? 0;
      if (count > (serverRead[scope] ?? 0)) {
        diff[scope] = count;
        any = true;
      }
    }
    return any ? diff : null;
  };
  const flush = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const diff = pendingDiff();
    if (!diff) return;
    // A send that didn't go out (socket down, #609) leaves the server's counts as they were: the reconnect's flush sends it.
    if (!send({ type: "logRead", read: diff })) return;
    serverRead = { ...serverRead, ...diff };
    lastSent = Date.now();
  };
  const schedule = () => {
    if (timer !== undefined || !pendingDiff()) return;
    timer = setTimeout(flush, Math.max(0, lastSent + SEND_EVERY_MS - Date.now()));
  };
  const set = (next: LogReadState) => {
    if (next === state) return;
    state = next;
    save();
    schedule();
    for (const fn of listeners) fn();
  };
  const advanced = (next: LogReadState) => (last ? advance(last, next) : next);

  return {
    state: () => state,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onView: (view) => {
      last = view;
      if (state.body !== view.you.id) {
        // First view for a fresh storage, or a body change (Transfer / swapCharacter):
        // if we were already connected (`seenView`), start empty at once; on initial connect, wait for `logUnread`.
        serverRead = {};
        set(advanced({ body: view.you.id, read: seenView ? {} : null, local: EMPTY_LOCAL }));
      } else {
        set(advanced(state));
      }
      seenView = true;
    },
    fromServer: (read) => {
      // `logUnread` always sends the server's full map, so replace `serverRead` (not only raise it) — reads flushed
      // while offline or dropped on pagehide will be detected by `pendingDiff` and re-sent.
      const nextServer: LogReadMap = {};
      for (const [scope, count] of Object.entries(read) as [LogScope, number][]) {
        if (isLogScope(scope) && Number.isSafeInteger(count) && count > 0) nextServer[scope] = count;
      }
      serverRead = nextServer;
      if (state.body === null) return;
      set(advanced(mergeFromServer(state, read)));
      schedule();
    },
    markRead: (lineKey) => {
      if (state.read === null) return;
      const parsed = parseLogKey(lineKey);
      if (!parsed) return;
      const { scope, seq } = parsed;
      const from = state.read[scope] ?? 0;
      const cur = state.local[scope] ?? NO_SEQS;
      if (seq < from || cur.includes(seq)) return;
      const nextLocal: LogLocalReads = { ...state.local, [scope]: [...cur, seq].sort((a, b) => a - b) };
      set(advanced({ ...state, local: nextLocal }));
    },
    markAll: (mode, room = last?.you.room) => {
      if (!last || room === undefined || state.read === null) return;
      const local: LogLocalReads = { ...state.local };
      let changed = false;
      for (const line of last.log) {
        if (!coveredBy(line, room, mode) || !isLineUnread(state, line)) continue;
        const scope = logScope(line);
        const cur = local[scope] ?? NO_SEQS;
        if (!cur.includes(line.seq)) {
          local[scope] = [...cur, line.seq].sort((a, b) => a - b);
          changed = true;
        }
      }
      if (changed) set(advance(last, { ...state, local }));
    },
    flush,
    // Only flushes: React's StrictMode runs effect cleanups and then the effects again on the same store.
    dispose: flush,
  };
}

// ---- React -------------------------------------------------------------------

const LogReadContext = createContext<LogReadStore | null>(null);

/** Provides the store to the iTrackie. GameScreen owns it (it owns the socket); with none, nothing is unread. */
export const LogReadProvider = LogReadContext.Provider;

/** The store, or null in a view with no socket (a replay, the design kit). */
export const useLogReadStore = (): LogReadStore | null => useContext(LogReadContext);

const noop = () => () => {};

/** The state, redrawing when it changes; `INITIAL_LOG_READ` (nothing unread) with no store. */
export function useLogRead(): LogReadState {
  const store = useLogReadStore();
  const subscribe = useCallback((fn: () => void) => (store ? store.subscribe(fn) : noop()), [store]);
  return useSyncExternalStore(subscribe, () => (store ? store.state() : INITIAL_LOG_READ));
}
