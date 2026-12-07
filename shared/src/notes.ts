// ---- Private notes (#503) ---------------------------------------------------
// Each player's notepad: up to MAX_NOTE_TABS tabs of free text. Not game state: the server keeps a seat's notes in its
// own storage (like chat read state, chatRead.ts), outside the snapshot, the input log, replays and every view, and
// sends them to that seat only. Keyed by seat (the mind), they follow a Transfer and the swap-character cheat. Bots
// keep none. A tab can be deleted (the later tabs move up one) and can carry an emote as its icon.

import { markedText, taskLines } from "./chat.ts";
import { EMOTE_SPECS } from "./emoteTokens.ts";

/** One tab. */
export interface Note {
  text: string;
  /** An emote id (`EMOTE_SPECS`) shown on the tab in place of its number; absent for the number. */
  icon?: string;
}

const EMOTE_IDS: ReadonlySet<string> = new Set(EMOTE_SPECS.map((e) => e.id));

/** Whether `icon` may label a tab: an emote's id. */
export const isNoteIcon = (icon: unknown): icon is string => typeof icon === "string" && EMOTE_IDS.has(icon);

/** The most tabs a player may have. */
export const MAX_NOTE_TABS = 16;
/** The most characters (UTF-16 code units, as `String.length` and a textarea's `maxLength` count) in one tab. */
export const MAX_NOTE_LENGTH = 4000;

/** A tab with `text` and, when it is an emote id, `icon`. */
const noteOf = (text: string, icon: unknown): Note => (isNoteIcon(icon) ? { text, icon } : { text });

/**
 * `notes` with tab `tab` set to `text` and `icon` (no icon when absent). Writing `tab === notes.length` adds a tab.
 * Null for a tab out of range (more than one past the end, or past MAX_NOTE_TABS), text longer than MAX_NOTE_LENGTH or
 * an icon that isn't an emote id.
 */
export function applyNoteEdit(notes: readonly Note[], tab: number, text: string, icon?: string): Note[] | null {
  if (!Number.isSafeInteger(tab) || tab < 0 || tab > notes.length || tab >= MAX_NOTE_TABS || text.length > MAX_NOTE_LENGTH) return null;
  if (icon !== undefined && !isNoteIcon(icon)) return null;
  const next = notes.map((n) => ({ ...n }));
  next[tab] = noteOf(text, icon);
  return next;
}

/** `notes` without tab `tab` (the later tabs move up one). Null for a tab that doesn't exist. */
export function applyNoteDelete(notes: readonly Note[], tab: number): Note[] | null {
  if (!Number.isSafeInteger(tab) || tab < 0 || tab >= notes.length) return null;
  return notes.filter((_, i) => i !== tab).map((n) => ({ ...n }));
}

/**
 * Stored notes from storage of unknown age or shape: a list of at most MAX_NOTE_TABS tabs, each text clamped and an
 * icon that is no longer an emote id dropped.
 */
export function cleanNotes(raw: unknown): Note[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_NOTE_TABS).map((n: unknown) => {
    const note = n as Partial<Note> | null;
    return noteOf(typeof note?.text === "string" ? note.text.slice(0, MAX_NOTE_LENGTH) : "", note?.icon);
  });
}

/**
 * `text` with the markdown checkbox on 0-based line `line` ticked or unticked (the preview's clickable boxes). Unlike
 * a chat message's ticks (`chatMarks`), a note keeps them in its text. The text as it was when that line has no box.
 */
export function toggleNoteTask(text: string, line: number): string {
  const tasks = taskLines(text);
  if (!tasks.some((t) => t.line === line)) return text;
  const checked = tasks.filter((t) => (t.line === line ? !t.ticked : t.ticked)).map((t) => t.line);
  return markedText(text, { tasks: tasks.map((t) => t.line), checked });
}
