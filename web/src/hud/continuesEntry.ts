// Merging consecutive chat messages from one speaker (#818): whether a message continues the entry above it, so its row
// leaves out the sprite and name. Display only: each message keeps its own row. Pure, so it is tested alone.

import type { ChatLine } from "@mush2/shared";

/** A message this long after the one above it starts a new entry, even in the same cycle. */
export const ENTRY_GAP_MS = 7 * 60_000;

/** What decides it: only fields every reader is shown, so a Radio Piracy spoof merges exactly as a real message would. */
export type EntryPart = Pick<ChatLine, "from" | "cycle" | "at" | "system" | "announcement">;

/**
 * Whether `m` continues the entry of `prev`, the row drawn right above it (undefined when that is not a chat message of
 * the same channel, or a divider stands between them). A gap in `seq` is ignored: it means a message the reader
 * couldn't hear, which the feed doesn't show.
 */
export function continuesEntry(prev: EntryPart | undefined, m: EntryPart): boolean {
  if (!prev || m.from === null || prev.from !== m.from || prev.cycle !== m.cycle) return false;
  // The game's own messages, shared reports (they carry `system` too) and general announcements stand alone.
  if (prev.system || m.system || prev.announcement !== undefined || m.announcement !== undefined) return false;
  // Games from before timestamps have no times to compare.
  return prev.at === undefined || m.at === undefined || m.at - prev.at <= ENTRY_GAP_MS;
}
