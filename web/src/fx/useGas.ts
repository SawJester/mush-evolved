// When the gas of a Mass Mushification started (`iso/gas.ts`), as the page's own time (`performance.now()`), or null with none.
// It goes by the log line's time, so a reload or a walk into another room picks it up where it was.

import { useLayoutEffect, useRef, useState } from "react";
import type { LogLine } from "@mush2/shared";
import { type ServerClock, serverTime } from "../hud/serverClock.ts";
import { GAS_MS, gasSince } from "../iso/gas.ts";

/** `snap`: a replay's jump, which starts no gas and clears any there is. */
export function useGas(log: readonly LogLine[], clock: ServerClock, snap: boolean): number | null {
  const [start, setStart] = useState<number | null>(null);
  // The line (by its time) already acted on, so later views don't restart its gas.
  const handled = useRef<number | null>(null);
  useLayoutEffect(() => {
    const now = serverTime(clock, Date.now());
    const since = gasSince(log, now);
    if (snap) {
      handled.current = since;
      setStart(null);
    } else if (since !== null && since !== handled.current) {
      handled.current = since;
      setStart(performance.now() - Math.max(0, now - since));
    }
  }, [log, clock, snap]);
  useLayoutEffect(() => {
    if (start === null) return;
    const timer = setTimeout(() => setStart(null), Math.max(0, start + GAS_MS - performance.now()));
    return () => clearTimeout(timer);
  }, [start]);
  return start;
}
