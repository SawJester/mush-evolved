// The tracker panel's features (#673): the feature threads that have a tracker, in tab order. One list drives both the
// panel's tabs (TrackersOverlay) and the iTrackie's open-tracker buttons (FeatureView), so adding a tracker adds both.
// The last tab picked is remembered per device in localStorage, like `threadsTab.ts`. Astrophysics' tab holds the planet
// cards; each planet's thread opens it on its own card (#675).

import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";
import type { FeatureChannel, PlayerView, SharedPlanetId } from "@mush2/shared";
import { useNames } from "../i18n/names.ts";

export const TRACKED_FEATURES = ["research", "neron", "comms", "botany", "pilgred", "astrophysics"] as const satisfies readonly FeatureChannel[];
export type TrackedFeature = (typeof TRACKED_FEATURES)[number];

export const isTracked = (feature: FeatureChannel): feature is TrackedFeature => (TRACKED_FEATURES as readonly FeatureChannel[]).includes(feature);

const KEY = "mush2.trackerTab";

export function loadTrackerTab(): TrackedFeature {
  try {
    const saved = localStorage.getItem(KEY);
    return TRACKED_FEATURES.find((f) => f === saved) ?? TRACKED_FEATURES[0];
  } catch {
    return TRACKED_FEATURES[0]; // storage blocked: the first tab
  }
}

export function saveTrackerTab(tab: TrackedFeature): void {
  try {
    localStorage.setItem(KEY, tab);
  } catch {
    // storage blocked: remembered for this page only
  }
}

/**
 * Opens the tracker panel on a feature's tab (GameView provides it); null where there is no panel to open. `planet`
 * names the Astrophysics card to scroll to and highlight.
 */
export const OpenTrackerContext = createContext<((feature: TrackedFeature, planet?: SharedPlanetId) => void) | null>(null);
export const useOpenTracker = () => useContext(OpenTrackerContext);

/**
 * Who shared a Botany, NERON or PILGRED status and when ("Jin Su, day 2, cycle 3", by given name), for their trackers
 * (#674); or "Final report" once the post-game final trackers replace shares (#767).
 */
export function useSharedBy(
  shared: { by: string; day: number; cycleOfDay: number } | null,
  view: Pick<PlayerView, "you" | "players">,
  final = false,
): string {
  const { t } = useTranslation();
  const names = useNames();
  if (final) return t(($) => $.trackers.finalReport);
  if (!shared) return "";
  const sharer = shared.by === view.you.id ? view.you : view.players.find((p) => p.id === shared.by);
  return t(($) => $.itrackie.sharedPlanets.by, { name: names.characterGiven(sharer?.character ?? shared.by), day: shared.day, cycle: shared.cycleOfDay });
}
