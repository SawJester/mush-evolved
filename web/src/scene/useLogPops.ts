// The room log lines popping up in the room view (#927): feeds each new view through `popStep` (logPops.ts) and drops
// each line `POP_MS` after it came, whatever a replay's speed. With them switched off, lines are read but none pops up.

import { useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "@mush2/shared";
import { capPops, popSource, popStep, type LogPop, type PopSeen } from "./logPops.ts";

/** How long a line stays up. */
export const POP_MS = 5000;

const NONE: readonly LogPop[] = [];
let nextId = 0;

/** `view`: the one the room on screen is drawn from (`seenView`). `observer`: it has no real self. `snap`, `landedAt`: a replay's jump, or its next stop (`popStep`). */
export function useLogPops(view: PlayerView, on: boolean, snap: boolean, observer: boolean, landedAt?: number): readonly LogPop[] {
  const [pops, setPops] = useState(NONE);
  const seen = useRef<PopSeen | null>(null);
  // Whether any is up: with none, there is nothing to clear, and setting state would draw the whole game screen again.
  const showing = useRef(false);
  useLayoutEffect(() => {
    showing.current = pops.length > 0;
  }, [pops]);
  useLayoutEffect(() => {
    const step = popStep(seen.current, view, snap, landedAt);
    seen.current = step.seen;
    const at = performance.now();
    const fresh = on ? step.fresh.map((entry): LogPop => ({ id: nextId++, entry, source: popSource(entry, view, observer), at })) : [];
    const clear = step.clear || !on;
    if (fresh.length === 0 && !(clear && showing.current)) return;
    setPops((prev) => {
      const next = capPops([...(clear ? [] : prev), ...fresh]);
      return next.length === 0 ? NONE : next;
    });
  }, [view, on, snap, observer, landedAt]);
  // The oldest one's end; the next is waited for once it is gone.
  const oldest = pops[0]?.at;
  useLayoutEffect(() => {
    if (oldest === undefined) return;
    const timer = setTimeout(() => setPops((prev) => prev.filter((p) => p.at > oldest)), Math.max(0, oldest + POP_MS - performance.now()));
    return () => clearTimeout(timer);
  }, [oldest]);
  return pops;
}
