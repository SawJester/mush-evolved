// The layout of the end screen's graph of humans left (#912, HumansGraph.tsx): pure, in its own units, drawn by the
// component as percentages of `width`.
//
// The x axis is game time, one column per cycle from Mush selection to the end. A column is as wide as its points need
// to be tapped apart, so a busy cycle is wider than a quiet one; the graph scrolls sideways when it doesn't fit.

import type { CharacterId, HumansLeft, HumansMomentKind, PlayerId } from "@mush2/shared";

/** The least room between two points, in CSS px: a finger's target (WCAG 2.5.8's 24px). */
export const POINT_WIDTH = 24;
/** A cycle with nothing in it. */
const CYCLE_WIDTH = 6;
/** The least room for a day's label. */
const LABEL_WIDTH = 56;

/** The order a point's changes are told in. */
export const MOMENT_KINDS = ["chosen", "converted", "died", "cured"] as const satisfies readonly HumansMomentKind[];

/** One point: everything that moved the count in one replay step. */
export interface GraphPoint {
  x: number;
  /** Humans left before and after it. */
  before: number;
  humans: number;
  cycle: number;
  /** The replay step, unless it was never stamped. */
  input: number | undefined;
  /** The seat the replay follows: the first one affected. */
  mind: PlayerId;
  changes: { kind: HumansMomentKind; characters: CharacterId[] }[];
}

export interface HumansGraphLayout {
  width: number;
  points: GraphPoint[];
  /** Where each day that fits a label begins. */
  days: { x: number; day: number }[];
}

export function humansGraph({ start, moments }: HumansLeft, endCycle: number, cyclesPerDay: number): HumansGraphLayout {
  const steps: HumansLeft["moments"][] = [];
  for (const m of moments) {
    const last = steps.at(-1);
    if (last && m.input !== undefined && last[0]!.input === m.input) last.push(m);
    else steps.push([m]);
  }

  const first = moments[0]?.cycle ?? endCycle;
  const points: GraphPoint[] = [];
  const days: HumansGraphLayout["days"] = [];
  let width = 0;
  let humans = start;
  for (let cycle = first; cycle <= endCycle; cycle++) {
    if (cycle === first || (cycle - 1) % cyclesPerDay === 0) days.push({ x: width, day: Math.floor((cycle - 1) / cyclesPerDay) + 1 });
    const here = steps.filter((s) => s[0]!.cycle === cycle);
    for (const [i, step] of here.entries()) {
      const before = humans;
      for (const m of step) humans += m.kind === "cured" ? 1 : -1;
      points.push({
        x: width + (i + 0.5) * POINT_WIDTH,
        before,
        humans,
        cycle,
        input: step[0]!.input,
        mind: step[0]!.mind,
        changes: MOMENT_KINDS.flatMap((kind) => {
          const characters = step.filter((m) => m.kind === kind).map((m) => m.character);
          return characters.length > 0 ? [{ kind, characters }] : [];
        }),
      });
    }
    width += Math.max(CYCLE_WIDTH, here.length * POINT_WIDTH);
  }
  // From the end back, so a short first day gives way to the full one after it; none runs past the right edge.
  let limit = width;
  const labelled = days.reverse().filter(({ x }) => {
    if (limit - x < LABEL_WIDTH) return false;
    limit = x;
    return true;
  });
  return { width, points, days: labelled.reverse() };
}
