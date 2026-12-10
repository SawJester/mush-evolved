// A feature's row in the Threads tab, where features are threads like any other: interleaved with global chat's threads
// by activity and styled like them (name on top; message count, unread and when it was last posted in below). It opens
// the feature's thread.

import { useTranslation } from "react-i18next";
import type { FeatureChannel } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { ThreadRow } from "./ThreadRow.tsx";
import { UnreadCount } from "./UnreadChip.tsx";

/** Each feature's icon: its row here and its tab in the tracker panel (TrackersOverlay). */
export const FEATURE_ICONS: Record<FeatureChannel, string> = {
  botany: TAB_ICONS.botany,
  research: TAB_ICONS.research,
  inventory: TAB_ICONS.inventory,
  space_battle: TAB_ICONS.spaceCombat,
  comms: TAB_ICONS.comms,
  pilgred: TAB_ICONS.pilgred,
  neron: TAB_ICONS.neronProjects,
  astrophysics: TAB_ICONS.astrophysics,
  expeditions: TAB_ICONS.expeditions,
  dirtiness: TAB_ICONS.dirtiness,
};

export function FeatureRow({
  feature,
  count,
  unread,
  mention = false,
  when,
  onOpen,
}: {
  feature: FeatureChannel;
  /** Messages in the feature's own thread (`PlayerView.chatCounts`). */
  count: number;
  /** Unread in the feature, its shared entries included (#400). */
  unread: number;
  /** Whether the feature or any of its shared entries holds an unread mention (#637). */
  mention?: boolean;
  /** When it was last posted in, its shared entries included, like "Day 2 · Cycle 5". */
  when: string | undefined;
  onOpen: (feature: FeatureChannel) => void;
}) {
  const { t } = useTranslation();
  return (
    <ThreadRow
      icon={FEATURE_ICONS[feature]}
      stacked
      when={when}
      name={t(`itrackie.features.${feature}`)}
      detail={t("itrackie.threads.messages", { count })}
      unread={<UnreadCount count={unread} alert={mention} />}
      onOpen={() => onOpen(feature)}
    />
  );
}
