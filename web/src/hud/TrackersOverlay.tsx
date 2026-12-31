// The tracker panel (#673): a button in the room view's lower-right corner (left of the notes button) that opens the
// feature trackers in the room overlays' band, one tab per feature with a tracker (TRACKED_FEATURES), each its feature's
// icon (FEATURE_ICONS) with its name as tooltip and label, styled like the notes panel (the iTrackie's tabs over a card).
// Shown exactly while global chat is readable, the dead included. The trackers only read the view, so a replay shows
// them too. GameView owns whether it is open (useRoomFocus) and the
// picked tab, so the iTrackie's feature threads can open it on their tab. Each tab is its terminal's screen, read-only
// (#674): the research lab's and NERON's core's lists, the Com center's rebel bases, and the Hydroponics center's and
// PILGRED's screens filled from their latest shared status, and Astrophysics' planet cards (#675), whose arrows open each
// planet's thread in the iTrackie. On a phone a sideways swipe on the card moves between tabs, as in the iTrackie.

import { memo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Tabs } from "@base-ui/react/tabs";
import type { CharacterId, FinalTrackers, PlayerView, RebelStatuses, SharedPlanetId } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { CloseButton } from "./CloseButton.tsx";
import { FEATURE_ICONS } from "./FeatureRow.tsx";
import { Hint, IconTab } from "./IconButton.tsx";
import { RebelBasesScreen } from "./CommsCenter.tsx";
import { FinalPlantsScreen, SharedPlantsScreen } from "./PlantTerminal.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";
import { PlanetCardList, PlanetCards } from "./SharedPlanets.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { FinalPilgredScreen, FinalProjectScreen, FinalResearchScreen, ProjectScreen, ResearchScreen, SharedPilgredScreen } from "./TerminalDialog.tsx";
import { TRACKED_FEATURES, type TrackedFeature } from "./trackers.ts";
import { useSwipeTabs } from "./useSwipeTabs.ts";
import { useMobile } from "../useMobile.ts";
import { sameViewExceptSpots } from "./viewCompare.ts";

/** Whether this view has the tracker panel: exactly while global chat is readable. */
export const hasTrackers = (view: Pick<PlayerView, "readChannels">) => view.readChannels.includes("global");

export const TrackersOverlay = memo(function TrackersOverlay({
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
  const label = t(($) => $.trackers.button);
  return (
    <RoomOverlay
      name="trackers"
      label={label}
      open={open}
      onOpenChange={onOpenChange}
      panel={(closePanel) => (
        <TrackersPanel view={view} tab={tab} onTab={onTab} planet={planet} onOpenPlanet={onOpenPlanet} onClose={closePanel} />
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
}, (a, b) => {
  if (a.open !== b.open || a.onOpenChange !== b.onOpenChange) return false;
  const aHas = hasTrackers(a.view);
  if (aHas !== hasTrackers(b.view)) return false;
  if (!a.open || !aHas) return true;
  return (
    a.tab === b.tab &&
    a.onTab === b.onTab &&
    a.planet === b.planet &&
    a.onOpenPlanet === b.onOpenPlanet &&
    sameViewExceptSpots(a.view, b.view)
  );
});

/** The panel's tabs and card. Its own component so the phone's swipe (useSwipeTabs, #715) attaches when the card mounts. */
function TrackersPanel({
  view,
  tab,
  onTab,
  planet,
  onOpenPlanet,
  onClose,
}: {
  view: PlayerView;
  tab: TrackedFeature;
  onTab: (tab: TrackedFeature) => void;
  planet: SharedPlanetId | null;
  onOpenPlanet: ((id: SharedPlanetId) => void) | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const mobile = useMobile();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const slideRef = useRef<HTMLDivElement | null>(null);
  useSwipeTabs({ enabled: mobile, cardRef, slideRef, tabs: TRACKED_FEATURES, activeTab: tab, onSelect: onTab });
  return (
    <Tabs.Root className="tabbed-view notes-tabs-root" value={tab} onValueChange={(v) => onTab(v as TrackedFeature)}>
      <div className="notes-top-row">
        <div className="notes-tabs-row">
          <Tabs.List className="notes-tabs" aria-label={t(($) => $.trackers.tabs)}>
            {TRACKED_FEATURES.map((f) => (
              <IconTab key={f} value={f} src={FEATURE_ICONS[f]} label={t(($) => $.itrackie.features[f])} className="notes-tab" />
            ))}
          </Tabs.List>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      <Tabs.Panel className="cut-card outlined-card notes-card trackers-card" value={tab} ref={cardRef}>
        {/* The slide moves with the finger on a phone while the card and its outline stay put. */}
        <div className="trackers-slide" ref={slideRef}>
          {/* The card stays put inside its outline (TabOutline), so an inner box scrolls instead of the card. */}
          <div className="trackers-scroll">
            <TrackerBody feature={tab} view={view} planet={planet} onOpenPlanet={onOpenPlanet} />
          </div>
        </div>
      </Tabs.Panel>
      <TabOutline />
    </Tabs.Root>
  );
}

/** One feature's tracker: its terminal's screen, read-only (#674). Also the post-game page's Trackers tab (EndScreen). */
export function TrackerBody({
  feature,
  view,
  planet,
  onOpenPlanet,
}: {
  feature: TrackedFeature;
  view: PlayerView;
  planet?: SharedPlanetId | null;
  onOpenPlanet?: ((id: SharedPlanetId) => void) | undefined;
}) {
  switch (feature) {
    case "research":
      return <ResearchScreen view={view} />;
    case "neron":
      return <ProjectScreen view={view} />;
    case "comms":
      return <RebelBasesScreen rebels={view.comms.rebels} />;
    case "botany":
      return <SharedPlantsScreen view={view} />;
    case "pilgred":
      return <SharedPilgredScreen view={view} />;
    case "astrophysics":
      return <PlanetCards view={view} focus={planet ?? null} onOpenThread={onOpenPlanet} />;
  }
}

/**
 * One feature's final tracker from plain data, with no view (#792, the finished game page): what TrackerBody shows
 * once ended. The Com center's rebel bases are the ship-wide statuses an iTrackie holder sees.
 */
export function FinalTrackerBody({
  feature,
  final,
  rebels,
  characterOf,
}: {
  feature: TrackedFeature;
  final: FinalTrackers;
  rebels: RebelStatuses;
  /** The character of a body id, for a planet's sharer. */
  characterOf: (id: string) => CharacterId | undefined;
}) {
  switch (feature) {
    case "research":
      return <FinalResearchScreen research={final.research} />;
    case "neron":
      return <FinalProjectScreen projects={final.projects} discarded={final.discardedProjects} />;
    case "comms":
      return <RebelBasesScreen rebels={rebels} />;
    case "botany":
      return <FinalPlantsScreen plants={final.plants} />;
    case "pilgred":
      return <FinalPilgredScreen percent={final.pilgred} />;
    case "astrophysics":
      return <PlanetCardList planets={final.planets} characterOf={characterOf} focus={null} />;
  }
}
