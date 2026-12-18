// Private notes on the client (#503, shared/src/notes.ts): the seat's tabs of free text, kept on the server and sent to
// this seat only. Edits apply here at once and go to the server about a second after typing stops (`SAVE_AFTER_MS`),
// and at once on `flush` (switching tabs, closing the popover, hiding the page).
//
// Until the server's copy arrives on (re)connect, edits wait: the server's `notes` comes first on every connect, so an
// edit sent before it would be overwritten by that older copy. When it comes, tabs not yet saved here win over it and
// are sent; the rest take the server's text (last write wins across a seat's devices).
//
// A tab is saved only once the server acks its latest edit (#591). Each tab has three revisions, `acked <= sent <=
// edit`: an edit bumps `edit`, a send sets `sent` to it, and a success ack raises `acked` to the revision it covered.
// So typing while a save is in flight leaves the tab unsaved (and sent again), a dropped socket (`disconnected`) puts
// `sent` back to `acked` so every unsaved tab is sent once on the new one, and another device's copy never overwrites a
// tab with `acked < edit`. A `slow_down` refusal sends again after a backoff; any other refusal waits for the next
// edit or reconnect rather than looping.
//
// A move (#723) is sent as writes: every tab whose position changed is marked edited and sent with its new content, so
// it needs no message of its own and rides the same unsaved / resend / server-copy handling as typing.
//
// A delete shows at once and is sent at once when connected; otherwise it waits, and on reconnect it is applied to the
// server's copy first (so the indexes of tabs edited meanwhile, which count from after the delete, still match) and
// sent before those edits.

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { applyNoteDelete, MAX_NOTE_LENGTH, MAX_NOTE_TABS, MAX_NOTE_TITLE_LENGTH, type AckedClientMessage, type Note } from "@mush2/shared";
import { newReqId } from "./reqId.ts";

/** How long after the last keystroke a tab is saved. */
export const SAVE_AFTER_MS = 1_000;
/** After a `slow_down`, unsaved tabs are sent again after this, doubling up to `SLOW_DOWN_MAX_MS` until one is saved. */
export const SLOW_DOWN_RETRY_MS = 2_000;
export const SLOW_DOWN_MAX_MS = 30_000;

export interface NotesState {
  /** The tabs, at least one (an empty first tab until the player writes in it). */
  notes: readonly Note[];
  /** Whether the server's copy has arrived since this store was made. Editing waits for it. */
  loaded: boolean;
}

/** Sends a message with a request id, so the server acks it (gameTransport.ts `request`); whether it went out. */
export type NotesRequest = (msg: AckedClientMessage, reqId: string) => boolean;

export interface NotesStore {
  /** The current state, one object that keeps its identity until something changes. */
  snapshot: () => NotesState;
  subscribe: (fn: () => void) => () => void;
  /** Sets tab `tab`'s text (clamped to MAX_NOTE_LENGTH). `tab` one past the last adds a tab, up to MAX_NOTE_TABS. */
  edit: (tab: number, text: string) => void;
  /** Sets tab `tab`'s icon (an emote id), or clears it with undefined. Only for a tab that exists. */
  setIcon: (tab: number, icon: string | undefined) => void;
  /** Sets tab `tab`'s title (trimmed and clamped to MAX_NOTE_TITLE_LENGTH), or clears it when blank. Only for a tab that exists. */
  setTitle: (tab: number, title: string) => void;
  /** Deletes tab `tab`; the later tabs move up one. Deleting the only tab leaves one empty tab. */
  remove: (tab: number) => void;
  /** Moves tab `from` to position `to` (#723); the tabs between shift one place toward `from`. Only for tabs that exist. */
  move: (from: number, to: number) => void;
  /** The server's copy: on connect, and when another device of this seat saves. */
  fromServer: (notes: readonly Note[]) => void;
  /** The server's answer to one of this store's requests; false when `reqId` isn't one of them. */
  ack: (reqId: string, error?: string) => boolean;
  /** The socket closed: hold edits until the server's copy arrives again. */
  disconnected: () => void;
  /** Sends unsent edits now, if connected. */
  flush: () => void;
  /** Whether any tab has an edit the server hasn't acked. */
  unsaved: () => boolean;
  /** Sends what is pending; the store stays usable. */
  dispose: () => void;
}

const EMPTY: readonly Note[] = [{ text: "" }];

/** At least one tab, so there is always one to write in. */
const atLeastOne = (notes: readonly Note[]): readonly Note[] => (notes.length > 0 ? notes : EMPTY);

export function createNotesStore(request: NotesRequest): NotesStore {
  let state: NotesState = { notes: EMPTY, loaded: false };
  /** The last revision handed out: every edit takes the next, whatever its tab. */
  let rev = 0;
  /** Per tab: its latest edit, the latest sent on this socket, and the latest the server acked. */
  let editRev: number[] = [];
  let sentRev: number[] = [];
  let ackedRev: number[] = [];
  /** Note writes sent on this socket and not yet answered, by request id: the tab (as it is now) and revision. */
  const pending = new Map<string, { tab: number; rev: number }>();
  let connected = false;
  /** How many tabs the server is known to have (its copy, or acked writes), so a new tab's earlier ones go with it. */
  let serverLength = 0;
  /** Deletes not yet sent, in order, sent before the unsent tabs (whose indexes count from after them). */
  let deletes: number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = SLOW_DOWN_RETRY_MS;
  const listeners = new Set<() => void>();

  const at = (revs: number[], tab: number) => revs[tab] ?? 0;
  const isUnsaved = (tab: number) => at(ackedRev, tab) < at(editRev, tab);
  const markEdited = (tab: number) => {
    editRev[tab] = ++rev;
  };

  const set = (next: NotesState) => {
    state = next;
    for (const fn of listeners) fn();
  };
  const flush = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!connected) return;
    while (deletes.length > 0 && request({ type: "noteDelete", tab: deletes[0]! }, newReqId())) deletes.shift();
    // A delete that didn't go out would shift the indexes of what follows.
    if (deletes.length > 0) return;
    // In order, so a new tab's earlier tabs reach the server first (it refuses a gap and applies a seat's writes in
    // order); stop at the first that doesn't go out, so none jumps ahead of it.
    for (let tab = 0; tab < state.notes.length; tab++) {
      if (at(sentRev, tab) >= at(editRev, tab)) continue;
      const note = state.notes[tab]!;
      const reqId = newReqId();
      const message = { type: "note", tab, text: note.text, ...(note.icon !== undefined && { icon: note.icon }), ...(note.title !== undefined && { title: note.title }) } as const;
      if (!request(message, reqId)) return;
      pending.set(reqId, { tab, rev: at(editRev, tab) });
      sentRev[tab] = at(editRev, tab);
    }
  };
  /** Sets tab `tab` (one past the last adds it) to `note`, marking it and any tabs the server lacks before it unsaved. */
  const write = (tab: number, note: Note) => {
    const notes = state.notes.map((n, i) => (i === tab ? note : n));
    if (tab === notes.length) notes.push(note);
    // The server may not have the tabs before it yet (the first tab is shown before anything is written in it); one
    // already unsaved goes anyway, before this one.
    for (let i = serverLength; i < tab; i++) if (!isUnsaved(i)) markEdited(i);
    markEdited(tab);
    set({ ...state, notes });
    schedule();
  };
  const schedule = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, SAVE_AFTER_MS);
  };
  const retryLater = () => {
    if (retryTimer !== undefined) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      flush();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, SLOW_DOWN_MAX_MS);
  };

  return {
    snapshot: () => state,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    edit: (tab, text) => {
      if (!Number.isSafeInteger(tab) || tab < 0 || tab >= MAX_NOTE_TABS || tab > state.notes.length) return;
      const clamped = text.slice(0, MAX_NOTE_LENGTH);
      if (state.notes[tab]?.text === clamped) return;
      write(tab, { ...state.notes[tab], text: clamped });
    },
    setIcon: (tab, icon) => {
      const note = state.notes[tab];
      if (!state.loaded || !note || note.icon === icon) return;
      const { icon: _, ...rest } = note;
      write(tab, icon === undefined ? rest : { ...rest, icon });
      flush();
    },
    setTitle: (tab, raw) => {
      const note = state.notes[tab];
      // Clamped before trimming again, so a cut never leaves a trailing space the server would refuse.
      const title = raw.trim().slice(0, MAX_NOTE_TITLE_LENGTH).trim() || undefined;
      if (!state.loaded || !note || note.title === title) return;
      const { title: _, ...rest } = note;
      write(tab, title === undefined ? rest : { ...rest, title });
      flush();
    },
    remove: (tab) => {
      if (!state.loaded || !Number.isSafeInteger(tab) || tab < 0 || tab >= state.notes.length) return;
      // Unsent edits go first, at their indexes from before the delete.
      flush();
      // A tab the server has, or will have once a write in flight lands: tell it. One it never got just goes.
      const inFlight = [...pending.values()].some((p) => p.tab === tab);
      if (tab < serverLength || inFlight) deletes.push(tab);
      if (tab < serverLength) serverLength--;
      for (const [id, p] of pending) {
        if (p.tab === tab) pending.delete(id);
        else if (p.tab > tab) p.tab--;
      }
      for (const revs of [editRev, sentRev, ackedRev]) revs.splice(tab, 1);
      set({ ...state, notes: atLeastOne(state.notes.filter((_, i) => i !== tab)) });
      flush();
    },
    move: (from, to) => {
      const n = state.notes.length;
      const ok = (i: number) => Number.isSafeInteger(i) && i >= 0 && i < n;
      if (!state.loaded || !ok(from) || !ok(to) || from === to) return;
      const notes = [...state.notes];
      const [moved] = notes.splice(from, 1);
      notes.splice(to, 0, moved!);
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      // As write(): tabs the server may lack before the range go too, so there is no gap.
      for (let i = serverLength; i < lo; i++) if (!isUnsaved(i)) markEdited(i);
      for (let i = lo; i <= hi; i++) markEdited(i);
      set({ ...state, notes });
      flush();
    },
    fromServer: (copy) => {
      connected = true;
      // Deletes not yet sent apply to this copy first, as the server will apply them when they arrive.
      const server = deletes.reduce<readonly Note[]>((notes, tab) => applyNoteDelete(notes, tab) ?? notes, copy);
      serverLength = server.length;
      if (!state.loaded) {
        // Nothing could be edited before the first copy (the editor waits for it).
        editRev = [];
        sentRev = [];
        ackedRev = [];
        set({ notes: atLeastOne(server), loaded: true });
        return;
      }
      // Unsaved tabs win; a tab here past the server's last is sent too, so there is no gap.
      let length = server.length;
      for (let i = 0; i < state.notes.length; i++) if (isUnsaved(i)) length = Math.max(length, i + 1);
      const notes: Note[] = [];
      for (let i = 0; i < length; i++) {
        if (i >= server.length && !isUnsaved(i)) markEdited(i);
        notes.push(isUnsaved(i) ? (state.notes[i] ?? { text: "" }) : server[i]!);
      }
      for (const revs of [editRev, sentRev, ackedRev]) revs.length = Math.min(revs.length, length);
      set({ notes: atLeastOne(notes), loaded: true });
      flush();
    },
    ack: (reqId, error) => {
      const p = pending.get(reqId);
      if (!p) return false;
      pending.delete(reqId);
      if (error === undefined) {
        ackedRev[p.tab] = Math.max(at(ackedRev, p.tab), p.rev);
        serverLength = Math.max(serverLength, p.tab + 1);
        retryMs = SLOW_DOWN_RETRY_MS;
        return true;
      }
      // Not saved: unsent again, unless a later send of the tab is still waiting for its own answer.
      if (at(sentRev, p.tab) === p.rev) sentRev[p.tab] = at(ackedRev, p.tab);
      if (error === "slow_down") retryLater();
      return true;
    },
    disconnected: () => {
      connected = false;
      // No answer comes on a closed socket: every unsaved tab goes again on the next one.
      pending.clear();
      sentRev = [...ackedRev];
    },
    flush,
    unsaved: () => state.notes.some((_, i) => isUnsaved(i)) || deletes.length > 0,
    // Only flushes: React's StrictMode runs effect cleanups and then the effects again on the same store.
    dispose: flush,
  };
}

// ---- React -------------------------------------------------------------------

const NotesContext = createContext<NotesStore | null>(null);

/** Provides the store to the notes popover. GameScreen owns it (it owns the socket); a replay or the design kit has none. */
export const NotesProvider = NotesContext.Provider;

/** The store, or null in a view with no socket (a replay, the design kit): no notes there. */
export const useNotesStore = (): NotesStore | null => useContext(NotesContext);

const noop = () => () => {};
const NONE: NotesState = { notes: EMPTY, loaded: false };

/** The notes, redrawing when they change. */
export function useNotes(store: NotesStore | null): NotesState {
  const subscribe = useCallback((fn: () => void) => (store ? store.subscribe(fn) : noop()), [store]);
  return useSyncExternalStore(subscribe, () => (store ? store.snapshot() : NONE));
}
