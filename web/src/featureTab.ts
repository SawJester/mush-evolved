// The iTrackie's open feature (Botany, Research, ...), or none for the Features list, remembered per device in localStorage like `pressMode.ts`,
// so it doesn't reset on a reload or a new game. Purely a client convenience.

import { FEATURE_CHANNELS, type FeatureChannel } from "@mush2/shared";

const KEY = "mush2.featureTab";
/** The feature open when the iTrackie was last used, or null for the list (also with nothing saved). */
export function loadFeatureTab(): FeatureChannel | null {
  try {
    const saved = localStorage.getItem(KEY);
    return FEATURE_CHANNELS.find((f) => f === saved) ?? null;
  } catch {
    return null; // storage blocked: the list
  }
}

export function saveFeatureTab(feature: FeatureChannel | null): void {
  try {
    if (feature) localStorage.setItem(KEY, feature);
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked: remembered for this page only
  }
}
