// The pure part of `cleanReplayNames.ts` (#968): takes the account names out of one replay chunk and checks the result.

import { blankPlayerNames, blankStepNames } from "../../../shared/src/replayNames.ts";
import { applyDiff, jsonEqual } from "../../../shared/src/viewDiff.ts";
import type { ChunkEntry } from "../../../shared/src/replayChunks.ts";
import type { FullView } from "../../../shared/src/fullView.ts";
import type { HistoryStep } from "../../../shared/src/viewHistory.ts";

/** The format this can read, as shared/src/viewHistory.ts `HISTORY_VERSION` (that file doesn't load in plain node). */
const FORMAT = 1;

/** The view after `step`, as `rebuildHistory` (shared/src/viewHistory.ts) builds it. */
function viewAfter(prev: FullView | null, step: HistoryStep): FullView {
  if ("v" in step && step.v !== FORMAT) throw new Error(`history format ${step.v}`);
  if ("full" in step) return step.full;
  const base = "base" in step ? step.base : prev;
  if (base === null) throw new Error("a change with nothing before it");
  return applyDiff(base, step.diff) as FullView;
}

/** `entries` without names, and whether that changed anything. Throws unless they rebuild to the same views, but for the names. */
export function cleanChunk(entries: readonly ChunkEntry[]): { entries: ChunkEntry[]; changed: boolean } {
  const cleaned = entries.map((e) => ({ ...e, history: blankStepNames(e.history) }));
  let before: FullView | null = null;
  let after: FullView | null = null;
  for (const [i, entry] of entries.entries()) {
    before = viewAfter(before, entry.history);
    after = viewAfter(after, cleaned[i]!.history);
    const expected = { ...before, players: blankPlayerNames(before.players) };
    if (!jsonEqual(expected, after)) throw new Error(`entry ${i} rebuilds differently`);
  }
  return { entries: cleaned, changed: !jsonEqual(entries, cleaned) };
}

/** Whether a failed `wrangler r2 object get` says the object isn't there, and not that the bucket is missing or anything else went wrong. */
export function isMissingObject(output: string): boolean {
  return output.includes("The specified key does not exist");
}
