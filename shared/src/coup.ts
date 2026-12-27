// The Politician's coup (owner, 2026-11-12; any title, 2026-12-06), resolved at a cycle change.

import { neronAnnounce } from "./chat.ts";
import { recordPublicMoment } from "./moments.ts";
import { eligibleForTitle, setTitleHolder, successionLine, TITLE_IDS, type TitleId } from "./titles.ts";
import type { GameState, PlayerState } from "./types.ts";

/**
 * Called at each cycle change, after the inactivity check. Every pending coup is cleared. For each title, if any
 * Politician who targeted it is still eligible for a title (alive, not inactive), the first of them in that title's
 * succession line takes the title and the usual crew-chat `titlePassed` follows; otherwise nothing happens. Mutates a
 * state the caller already cloned.
 */
export function coupCycle(state: GameState): void {
  const byTitle = new Map<TitleId, PlayerState[]>();
  for (const p of state.players) {
    const title = p.coupPending;
    delete p.coupPending;
    if (!title || !eligibleForTitle(p)) continue;
    const list = byTitle.get(title) ?? [];
    list.push(p);
    byTitle.set(title, list);
  }
  if (byTitle.size === 0 || state.preselection) return;
  for (const title of TITLE_IDS) {
    const plotters = byTitle.get(title);
    if (!plotters?.length) continue;
    const line = successionLine(state, title); // an Outcast plotter still plots, but ranks last among plotters
    const winner = [...plotters].sort((a, b) => line.indexOf(a.character) - line.indexOf(b.character))[0]!;
    if (state.titles[title] === winner.id) continue;
    setTitleHolder(state, title, winner.id);
    neronAnnounce(state, "titlePassed", { name: winner.character, title });
    recordPublicMoment(state, "titlePassed", { character: winner.character, title });
  }
}
