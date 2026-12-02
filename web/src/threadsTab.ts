// What the iTrackie's Threads tab has open (a feature like Botany, or a global chat thread), or nothing for the list,
// remembered per device in localStorage like `pressMode.ts`, so it doesn't reset on a reload. Purely a client
// convenience. A feature is remembered across games. A thread is remembered with who started it and when, since thread
// ids restart every game: a saved `th-3` only opens the `th-3` it was (`resolveOpen`), never a later game's.

import { FEATURE_CHANNELS, type ChatThread, type FeatureChannel, type PlayerId, type ThreadId } from "@mush2/shared";

export type OpenItem = { kind: "feature"; feature: FeatureChannel } | { kind: "thread"; id: ThreadId; by: PlayerId; cycle: number };

/** A feature is saved as its plain name, as before threads were remembered too, so an older save still opens it. */
const KEY = "mush2.featureTab";

function parse(saved: string | null): OpenItem | null {
  if (!saved) return null;
  const feature = FEATURE_CHANNELS.find((f) => f === saved);
  if (feature) return { kind: "feature", feature };
  try {
    const raw = JSON.parse(saved) as Partial<Extract<OpenItem, { kind: "thread" }>>;
    if (raw.kind === "thread" && typeof raw.id === "string" && raw.id.startsWith("th-") && typeof raw.by === "string" && typeof raw.cycle === "number") {
      return { kind: "thread", id: raw.id as ThreadId, by: raw.by, cycle: raw.cycle };
    }
  } catch {
    // not JSON: nothing saved we understand
  }
  return null;
}

/** What was open when the iTrackie was last used, or null for the list (also with nothing saved). */
export function loadThreadsTab(): OpenItem | null {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return null; // storage blocked: the list
  }
}

export function saveThreadsTab(open: OpenItem | null): void {
  try {
    if (!open) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, open.kind === "feature" ? open.feature : JSON.stringify(open));
  } catch {
    // storage blocked: remembered for this page only
  }
}

/** `thread` as an `OpenItem`. */
export function openThreadItem(thread: Pick<ChatThread, "id" | "createdBy" | "cycle">): OpenItem {
  return { kind: "thread", id: thread.id, by: thread.createdBy, cycle: thread.cycle };
}

/** The thread `open` names, if it is one of `threads` (same id, starter and cycle); otherwise none. */
export function resolveThread<T extends Pick<ChatThread, "id" | "createdBy" | "cycle">>(open: OpenItem | null, threads: readonly T[]): T | undefined {
  if (open?.kind !== "thread") return undefined;
  return threads.find((th) => th.id === open.id && th.createdBy === open.by && th.cycle === open.cycle);
}
