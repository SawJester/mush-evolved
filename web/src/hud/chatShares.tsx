// Reports shared into chat: a NERON project share (`ChatLine.projects`) and a merchant trade share (`ChatLine.trade`).
// Every surface that draws a chat line (the iTrackie feeds through `MessageEntry` in Thread.tsx, the chat export) asks
// `shareOf` whether the line is a share and draws it from `SHARES`, so no surface checks the fields itself.
//
// To add a kind of share: add its field to `ChatLine`, a case to `Share` and `shareOf`, and its entry in `SHARES` (a
// title and a body). The `SHARES` type makes a missing entry a type error. The layout is the same for every kind: a
// full-width row with the title and its recency stamp on top, the body under them and the "Shared by" caption last
// (`ShareEntry`, FeedEntry's `wide` layout).

import type { ComponentType, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ChatLine, SharedProjectCard, SharedTrade } from "@mush2/shared";
import { LogText } from "../emotes/LogText.tsx";
import { FeedEntry } from "./FeedEntry.tsx";
import { ProjectShareCards } from "./ProjectShareCards.tsx";
import { ShareIcon } from "./ShareButton.tsx";
import { DealList } from "./SignalConversation.tsx";
import { useSignalName } from "./Signals.tsx";
import "./dialogs.css";

/** A chat line's shared report, by kind. */
export type Share = { kind: "projects"; cards: readonly SharedProjectCard[] } | { kind: "trade"; trade: SharedTrade };

/** The report a chat line carries, or undefined for any other line. Only the rules set these fields. */
export function shareOf(m: ChatLine): Share | undefined {
  if (m.projects) return { kind: "projects", cards: m.projects };
  if (m.trade) return { kind: "trade", trade: m.trade };
  return undefined;
}

type ShareOf<K extends Share["kind"]> = Extract<Share, { kind: K }>;

/** How each kind draws: its title (before the recency stamp) and its body (under it). */
const SHARES: { [K in Share["kind"]]: { Title: ComponentType<{ share: ShareOf<K> }>; Body: ComponentType<{ share: ShareOf<K> }> } } = {
  projects: {
    Title: function ProjectsTitle() {
      const { t } = useTranslation();
      return <>{t(($) => $.projects.title)}</>;
    },
    Body: ({ share }) => <ProjectShareCards cards={share.cards} />,
  },
  trade: {
    // The deals as they stood when shared, drawn as at the Com center without the Deal! column.
    Title: ({ share }) => <>{useSignalName(share.trade)}</>,
    Body: ({ share }) => <DealList deals={share.trade.deals} />,
  },
};

/** `share`'s entry. TypeScript can't tie `SHARES[share.kind]` to `share`'s own case, hence the cast. */
function kindOf(share: Share) {
  return SHARES[share.kind] as { Title: ComponentType<{ share: Share }>; Body: ComponentType<{ share: Share }> };
}

/** A share's title: the share buttons' message icon, then the project list's name, or the merchant's. */
export function ShareTitle({ share }: { share: Share }) {
  const { Title } = kindOf(share);
  return (
    <>
      <ShareIcon />
      <Title share={share} />
    </>
  );
}

/** A share's report: the project cards, or the deals. */
export function ShareBody({ share }: { share: Share }) {
  const { Body } = kindOf(share);
  return <Body share={share} />;
}

/**
 * A share in a feed: the full row, with the title and its recency stamp on top (`tools`, a replay's badge and jump, at
 * the right), then the report and the "Shared by" caption. No marker: the title says what it is.
 */
export function ShareEntry({
  share,
  message: m,
  tools,
  className,
  seq,
  pos,
  unread,
}: {
  share: Share;
  message: ChatLine;
  tools?: ReactNode;
  className?: string | undefined;
  seq?: number | undefined;
  pos?: string | undefined;
  unread?: boolean;
}) {
  return (
    <FeedEntry
      layout="wide"
      name={
        <strong>
          <ShareTitle share={share} />
        </strong>
      }
      at={m.at}
      tools={tools}
      className={[className, "entry-share"].filter(Boolean).join(" ")}
      seq={seq}
      pos={pos}
      unread={unread}
    >
      <ShareBody share={share} />
      {m.system && (
        <p className="sub share-caption">
          <LogText entry={m.system} />
        </p>
      )}
    </FeedEntry>
  );
}
