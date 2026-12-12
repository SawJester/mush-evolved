// The tracker panel (#673): a button in the room view's lower-right corner (left of the notes button) that opens the
// feature trackers in the room overlays' band, one tab per feature with a tracker (TRACKED_FEATURES), each its feature's
// icon (FEATURE_ICONS) with its name as tooltip and label, styled like the notes panel (the iTrackie's tabs over a card).
// Shown exactly while global chat is readable, the dead included. The trackers only read the view, so a replay shows
// them too. GameView owns whether it is open (useRoomFocus) and the
// picked tab, so the iTrackie's feature threads can open it on their tab. Each tab is its terminal's screen, read-only
// (#674): the research lab's and NERON's core's lists, the Com center's rebel bases, and the Hydroponics center's and
// PILGRED's screens filled from their latest shared status, and Astrophysics' planet cards (#675), whose arrows open each
// planet's thread in the iTrackie.

import { useTranslation } from "react-i18next";
import { Tabs } from "@base-ui/react/tabs";
import type { PlayerView, SharedPlanetId } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { FEATURE_ICONS } from "./FeatureRow.tsx";
import { Hint, IconTab } from "./IconButton.tsx";
import { RebelBasesScreen } from "./CommsCenter.tsx";
import { SharedPlantsScreen } from "./PlantTerminal.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";
import { PlanetCards } from "./SharedPlanets.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { ProjectScreen, ResearchScreen, SharedPilgredScreen } from "./TerminalDialog.tsx";
import { TRACKED_FEATURES, type TrackedFeature } from "./trackers.ts";

/** Whether this view has the tracker panel: exactly while global chat is readable. */
export const hasTrackers = (view: Pick<PlayerView, "readChannels">) => view.readChannels.includes("global");

export function TrackersOverlay({
  view,
  open,
  onOpenChange,
  tab,
  onTab,
  planet = null,
  onOpenPlanet,
}: {
  view: PlayerView;
  /** Controlled by the room view's focus (useRoomFocus): at most one overlay is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: TrackedFeature;
  onTab: (tab: TrackedFeature) => void;
  /** The Astrophysics card to scroll to and highlight: the planet whose thread opened the panel. */
  planet?: SharedPlanetId | null;
  /** Opens a planet's thread in the iTrackie. */
  onOpenPlanet?: ((id: SharedPlanetId) => void) | undefined;
}) {
  const { t } = useTranslation();
  if (!hasTrackers(view)) return null;
  const label = t("trackers.button");
  return (
    <RoomOverlay
      name="trackers"
      label={label}
      open={open}
      onOpenChange={onOpenChange}
      panel={() => (
        <Tabs.Root className="notes-tabs-root" value={tab} onValueChange={(v) => onTab(v as TrackedFeature)}>
          <div className="notes-tabs-row">
            <Tabs.List className="notes-tabs" aria-label={t("trackers.tabs")}>
              {TRACKED_FEATURES.map((f) => (
                <IconTab key={f} value={f} src={FEATURE_ICONS[f]} label={t(`itrackie.features.${f}`)} className="notes-tab" />
              ))}
            </Tabs.List>
          </div>
          <Tabs.Panel className="cut-card notes-card trackers-card" value={tab}>
            {/* The card's outline is an absolute ::after layer, so the card itself can't scroll or the outline
                scrolls with the contents: an inner box scrolls instead. */}
            <div className="trackers-scroll">
              <TrackerBody feature={tab} view={view} planet={planet} onOpenPlanet={onOpenPlanet} />
            </div>
          </Tabs.Panel>
          <TabOutline />
        </Tabs.Root>
      )}
      controls={(panelId) => (
        <Hint label={label}>
          <button type="button" className="inventory-toggle icon-regular" aria-label={label} aria-expanded={open} aria-controls={panelId} onClick={() => onOpenChange(!open)}>
            <img src={TAB_ICONS.trackers} alt="" />
          </button>
        </Hint>
      )}
    />
  );
}

/** One feature's tracker: its terminal's screen, read-only (#674). */
function TrackerBody({
  feature,
  view,
  planet,
  onOpenPlanet,
}: {
  feature: TrackedFeature;
  view: PlayerView;
  planet: SharedPlanetId | null;
  onOpenPlanet: ((id: SharedPlanetId) => void) | undefined;
}) {
  switch (feature) {
    case "research":
      return <ResearchScreen view={view} />;
    case "neron":
      return <ProjectScreen view={view} />;
    case "comms":
      return <RebelBasesScreen view={view} />;
    case "botany":
      return <SharedPlantsScreen view={view} />;
    case "pilgred":
      return <SharedPilgredScreen view={view} />;
    case "astrophysics":
      return <PlanetCards view={view} focus={planet} onOpenThread={onOpenPlanet} />;
  }
}
