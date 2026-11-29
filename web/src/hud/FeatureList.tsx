// The Features tab's list, like the Threads tab's: one row per feature, each opening that feature's tracker and thread.

import { useTranslation } from "react-i18next";
import { FEATURE_CHANNELS, type FeatureChannel } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { Scroller } from "./Scroller.tsx";
import { ThreadRow } from "./ThreadRow.tsx";
import { UnreadCount } from "./UnreadChip.tsx";

const FEATURE_ICONS: Record<FeatureChannel, string> = {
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

export function FeatureList({
  hidden,
  counts,
  unread = {},
  onOpen,
}: {
  /** A feature is open: the list stays mounted, hidden with CSS. */
  hidden: boolean;
  /** Messages in each feature's own thread (`PlayerView.chatCounts`). */
  counts: Partial<Record<string, number>>;
  /** Unread per feature, its shared entries included (#400). */
  unread?: Partial<Record<FeatureChannel, number>>;
  onOpen: (feature: FeatureChannel) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="threads-list" hidden={hidden}>
      <Scroller items={FEATURE_CHANNELS.length} top>
        <ul className="thread-rows" aria-label={t("itrackie.featureList")}>
          {FEATURE_CHANNELS.map((f) => (
            <ThreadRow
              key={f}
              icon={FEATURE_ICONS[f]}
              name={t(`itrackie.features.${f}`)}
              detail={t("itrackie.threads.messages", { count: counts[f] ?? 0 })}
              unread={<UnreadCount count={unread[f] ?? 0} />}
              onOpen={() => onOpen(f)}
            />
          ))}
        </ul>
      </Scroller>
    </div>
  );
}
