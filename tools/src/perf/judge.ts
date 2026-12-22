// How `npm run perf` turns measured moves into a verdict. Pure, so it is tested without a browser.

export interface Move {
  layout: string;
  /** A walk over the floor of the full room, or a door out of it or back into it. */
  kind: "floor" | "leave" | "enter";
  /** Every React update of the game screen the move caused, in ms. */
  updates: number[];
}

export interface Row {
  layout: string;
  kind: Move["kind"];
  moves: number;
  updates: number;
  /** Median over the moves of each one's slowest update: what the budget judges. */
  median: number;
  /** The slowest update of all. */
  worst: number;
  budget: number;
  over: boolean;
}

export function median(xs: readonly number[]): number {
  if (!xs.length) throw new Error("median of nothing");
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * One row per layout and kind of move. A move causes many updates, most of them small (a walker's step, a hover), so a
 * median over all updates would hide a slow one: each move counts as its slowest update. Kinds are judged
 * apart, since they cost very different amounts and a median over all would sit between them.
 */
export function judge(moves: readonly Move[], budgets: Record<Move["kind"], number>): Row[] {
  if (!moves.length) throw new Error("no moves were measured");
  const groups = new Map<string, Move[]>();
  for (const move of moves) {
    if (!move.updates.length) throw new Error(`a ${move.kind} move in ${move.layout} caused no update: nothing was measured`);
    const key = `${move.layout}\n${move.kind}`;
    groups.set(key, [...(groups.get(key) ?? []), move]);
  }
  return [...groups.values()].map((group) => {
    const slowest = group.map((m) => Math.max(...m.updates));
    const mid = median(slowest);
    const budget = budgets[group[0]!.kind];
    return {
      layout: group[0]!.layout,
      kind: group[0]!.kind,
      moves: group.length,
      updates: group.reduce((n, m) => n + m.updates.length, 0),
      median: mid,
      worst: Math.max(...slowest),
      budget,
      over: mid > budget,
    };
  });
}
