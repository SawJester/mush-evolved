// Keeps account names out of the replay history (#968). A replay's files are public and never change, so they hold no
// names: each player's `name` is blank, and the viewer looks the account's current name up by seat.
//
// `fullViewFor` blanks the names as it records. `blankStepNames` does the same to steps recorded before that. Bots'
// names are blank too: a bot is shown as a bot. Only types are imported, so plain node can load this file.

import type { HistoryStep } from "./viewHistory.ts";
import type { ViewDiff } from "./viewDiff.ts";

/** A blank name, not a missing one: every build's normalizer needs `PlayerState.name`. */
const BLANK = "";

/** `players` with every name blank. */
export function blankPlayerNames<T extends { name: string }>(players: readonly T[]): T[] {
  return players.map((p) => ({ ...p, name: BLANK }));
}

function blankView<T extends { players: { name: string }[] }>(view: T): T {
  return { ...view, players: blankPlayerNames(view.players) };
}

/** A change to one player: a whole new one, or only some fields (a takeover or a name reset changes `name`). */
function blankPlayerDiff(diff: ViewDiff): ViewDiff {
  if (diff.k === "s") return { k: "s", v: { ...(diff.v as object), name: BLANK } };
  if (diff.k !== "o" || !diff.c?.name) return diff;
  return { ...diff, c: { ...diff.c, name: { k: "s", v: BLANK } } };
}

/** A change to the list of players: the whole list, or players patched and added. */
function blankPlayersDiff(diff: ViewDiff): ViewDiff {
  if (diff.k === "s") return { k: "s", v: blankPlayerNames(diff.v as { name: string }[]) };
  if (diff.k !== "a") return diff;
  const patched = diff.e && Object.fromEntries(Object.entries(diff.e).map(([i, change]) => [i, blankPlayerDiff(change)]));
  const added = diff.a && blankPlayerNames(diff.a as { name: string }[]);
  return { ...diff, ...(patched && { e: patched }), ...(added && { a: added }) };
}

/** A step's change to the whole view. */
function blankDiff(diff: ViewDiff): ViewDiff {
  if (diff.k !== "o" || !diff.c?.players) return diff;
  return { ...diff, c: { ...diff.c, players: blankPlayersDiff(diff.c.players) } };
}

/** `step` without account names, in its full copies and in its change. Rebuilds to the same views with blank names. */
export function blankStepNames(step: HistoryStep): HistoryStep {
  if ("full" in step) return { ...step, full: blankView(step.full) };
  const change = step.diff && { diff: blankDiff(step.diff) };
  if ("base" in step) return { ...step, base: blankView(step.base), ...change };
  return { ...step, ...change };
}
