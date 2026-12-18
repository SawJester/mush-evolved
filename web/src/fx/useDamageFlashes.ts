// Feeds each new view through `flashStep` (damageFlash.ts) and keeps the per-actor flash counts the scene draws from
// (`SceneInput.flashes`). The counts only rise, so a renderer plays one flash for each rise and none for a count it
// first sees (a remount replays nothing). With the "Damage flash" setting off, lines are read but nothing flashes.

import { useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "@mush2/shared";
import { addFlashes, type FlashSeen, flashStep, NO_FLASHES } from "./damageFlash.ts";
import { useDamageFlashPref } from "./prefs.ts";

/** `observer`: the view has no self (#652), so `view.you` is never flashed. */
export function useDamageFlashes(view: PlayerView, snap: boolean, observer = false): ReadonlyMap<string, number> {
  const on = useDamageFlashPref();
  const seen = useRef<FlashSeen | null>(null);
  const [flashes, setFlashes] = useState(NO_FLASHES);
  useLayoutEffect(() => {
    const step = flashStep(seen.current, view, snap, observer);
    seen.current = step.seen;
    if (!on || step.hit.size === 0) return;
    const now = performance.now();
    setFlashes((prev) => addFlashes(prev, step.hit, now));
  }, [view, snap, on, observer]);
  return flashes.counts;
}
