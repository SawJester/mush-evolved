// Private notes on the client (#503, shared/src/notes.ts): the seat's tabs of free text, kept on the server and sent to
// this seat only. Edits apply here at once and go to the server about a second after typing stops (`SAVE_AFTER_MS`),
// and at once on `flush` (switching tabs, closing the popover, hiding the page).
//
// Until the server's copy arrives on (re)connect, edits wait: the server's `notes` comes first on every connect, so an
// edit sent before it would be overwritten by that older copy. When it comes, tabs edited here and not yet sent win
// over it and are sent; the rest take the server's text (last write wins across a seat's devices).
//
// A delete shows at once and is sent at once when connected; otherwise it waits, and on reconnect it is applied to the
// server's copy first (so the indexes of tabs edited meanwhile, which count from after the delete, still match) and
// sent before those edits.

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { applyNoteDelete, MAX_NOTE_LENGTH, MAX_NOTE_TABS, type GameClientMessage, type Note } from "@mush2/shared";

/** How long after the last keystroke a tab is saved. */
export const SAVE_AFTER_MS = 1_000;

export interface NotesState {
  /** The tabs, at least one (an empty first tab until the player writes in it). */
  notes: readonly Note[];
  /** Whether the server's copy has arrived since this store was made. Editing waits for it. */
  loaded: boolean;
}

export interface NotesStore {
  /** The current state, one object that keeps its identity until something changes. */
  snapshot: () => NotesState;
  subscribe: (fn: () => void) => () => void;
  /** Sets tab `tab`'s text (clamped to MAX_NOTE_LENGTH). `tab` one past the last adds a tab, up to MAX_NOTE_TABS. */
  edit: (tab: number, text: string) => void;
  /** Sets tab `tab`'s icon (an emote id), or clears it with undefined. Only for a tab that exists. */
  setIcon: (tab: number, icon: string | undefined) => void;
  /** Deletes tab `tab`; the later tabs move up one. Deleting the only tab leaves one empty tab. */
  remove: (tab: number) => void;
  /** The server's copy: on connect, and when another device of this seat saves. */
  fromServer: (notes: readonly Note[]) => void;
  /** The socket closed: hold edits until the server's copy arrives again. */
  disconnected: () => void;
  /** Sends unsent edits now, if connected. */
  flush: () => void;
  /** Sends what is pending; the store stays usable. */
  dispose: () => void;
}

const EMPTY: readonly Note[] = [{ text: "" }];

/** At least one tab, so there is always one to write in. */
const atLeastOne = (notes: readonly Note[]): readonly Note[] => (notes.length > 0 ? notes : EMPTY);

export function createNotesStore(send: (msg: GameClientMessage) => void): NotesStore {
  let state: NotesState = { notes: EMPTY, loaded: false };
  /** Tabs edited here and not yet sent. */
  const dirty = new Set<number>();
  let connected = false;
  /** How many tabs the server is known to have, so a new tab's earlier ones are sent with it (it refuses a gap). */
  let serverLength = 0;
  /** Deletes made while disconnected, in order, sent before the dirty tabs (whose indexes count from after them). */
  let deletes: number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const set = (next: NotesState) => {
    state = next;
    for (const fn of listeners) fn();
  };
  const flush = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!connected) return;
    for (const tab of deletes) send({ type: "noteDelete", tab });
    deletes = [];
    // In order, so a new tab's earlier tabs reach the server first (it refuses a gap).
    for (const tab of [...dirty].sort((a, b) => a - b)) {
      const note = state.notes[tab];
      send({ type: "note", tab, text: note?.text ?? "", ...(note?.icon !== undefined && { icon: note.icon }) });
      serverLength = Math.max(serverLength, tab + 1);
    }
    dirty.clear();
  };
  /** Sets tab `tab` (one past the last adds it) to `note`, marking it and any tabs the server lacks before it unsent. */
  const write = (tab: number, note: Note) => {
    const notes = state.notes.map((n, i) => (i === tab ? note : n));
    if (tab === notes.length) notes.push(note);
    // The server may not have the tabs before it yet (the first tab is shown before anything is written in it).
    for (let i = Math.min(serverLength, tab); i <= tab; i++) dirty.add(i);
    set({ ...state, notes });
    schedule();
  };
  const schedule = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, SAVE_AFTER_MS);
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
    remove: (tab) => {
      if (!state.loaded || !Number.isSafeInteger(tab) || tab < 0 || tab >= state.notes.length) return;
      // Unsent edits go first, at their indexes from before the delete.
      flush();
      if (tab < serverLength) {
        // A tab the server has: tell it. One it never got (only shown here) just goes.
        deletes.push(tab);
        serverLength--;
      }
      const shifted = [...dirty].filter((i) => i !== tab).map((i) => (i > tab ? i - 1 : i));
      dirty.clear();
      for (const i of shifted) dirty.add(i);
      set({ ...state, notes: atLeastOne(state.notes.filter((_, i) => i !== tab)) });
      flush();
    },
    fromServer: (copy) => {
      connected = true;
      // Deletes made while away apply to this copy first, as the server will apply them when they arrive.
      const server = deletes.reduce<readonly Note[]>((notes, tab) => applyNoteDelete(notes, tab) ?? notes, copy);
      serverLength = server.length;
      if (!state.loaded) {
        // Nothing could be edited before the first copy (the editor waits for it).
        dirty.clear();
        set({ notes: atLeastOne(server), loaded: true });
        return;
      }
      // Tabs edited here and not sent win; a tab here past the server's last is sent too, so there is no gap.
      const length = Math.max(server.length, ...[...dirty].map((t) => t + 1));
      const notes: Note[] = [];
      for (let i = 0; i < length; i++) {
        if (i >= server.length) dirty.add(i);
        notes.push(dirty.has(i) ? (state.notes[i] ?? { text: "" }) : server[i]!);
      }
      set({ notes: atLeastOne(notes), loaded: true });
      flush();
    },
    disconnected: () => {
      connected = false;
    },
    flush,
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
