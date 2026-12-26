// One row of an iTrackie feed:
// - Chat messages (with a sender name): the sender's crew sprite on the left,
//   the name and recency caption on top, and the body below.
// - Ship and room log messages (no sender): marker (info/warning icon, or visibility
//   badge for secret/covert actions) with the recency caption beside it on the left,
//   and the body beside it.
// - Speech (`layout="speech"`, a line a character spoke): the sprite on the left, then a speech bubble holding the
//   name row and the body, its tail pointing at the sprite. A `continued` one (#818) is joined under the bubble above:
//   no sprite or name, and its recency caption is in the left column, shown on hover, focus or a tap.
// - Wide (`layout="wide"`, a report shared into chat, chatShares.tsx): no marker column; a card the row's full width
//   holding the name (the report's title) and recency caption, centred, and the body under them.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isNeronMessage, NERON_MESSAGE_KEYS, type CharacterId } from "@mush2/shared";
import { CAMERA_ICON, INFO_ICON, NERON_EYE_ICON, RECENT_ICON, WARNING_ICON, spriteStrip, standingSprite, standsOnStrip } from "../art/assets.ts";
import { useKeyedSprite } from "../art/keyedSprite.ts";
import { RecencyStamp } from "./RecencyStamp.tsx";

export function FeedEntry({
  marker,
  name,
  layout,
  at,
  stamp,
  tools,
  className,
  seq,
  pos,
  unread = false,
  continued = false,
  children,
}: {
  /** Not drawn in the wide layout. */
  marker?: ReactNode;
  name?: ReactNode;
  /**
   * `wide`: no marker column, the head and body in a card the full row wide (needs `name`). `speech`: the head and body inside a
   * speech bubble beside the marker (needs `name`).
   */
  layout?: "wide" | "speech" | undefined;
  at: number | undefined;
  /** Shown in place of the recency caption in the name row (entries with a name only), e.g. an unsent message's sending icon. */
  stamp?: ReactNode;
  /** Small buttons at the right of the name row (entries with a name only). */
  tools?: ReactNode;
  className?: string | undefined;
  /**
   * A chat message's `seq`: the row becomes focusable (not a tab stop) and its feed marks it read on focus or click
   * (`useReadMarking` in Thread.tsx, #400).
   */
  seq?: number | undefined;
  /**
   * A room log line's key (`logLineKey` in shared/src/logRead.ts): the row becomes focusable (not a tab stop) and the
   * Room tab marks it read on hover, tap or focus (RoomLog.tsx, #513).
   */
  pos?: string | undefined;
  /** Shows the unread icon (#513). It is hidden from screen readers: the counts and unread bar say what is new. */
  unread?: boolean;
  /** Speech only: continues the entry above, from the same speaker (`continuesEntry`). The name is still read out. */
  continued?: boolean;
  children: ReactNode;
}) {
  const wide = layout === "wide";
  const speech = layout === "speech" && name !== undefined;
  const joined = speech && continued;
  const head = !joined && name !== undefined && (
    <div className="entry-head">
      <span className="entry-name">
        {name}
        {stamp ?? <RecencyStamp at={at} />}
      </span>
      {tools}
    </div>
  );
  const body = <div className="entry-body">{children}</div>;
  return (
    <li
      className={["entry", wide ? "entry-wide" : speech ? "entry-speech" : name === undefined && "entry-inline", joined && "entry-continued", unread && "unread", className].filter(Boolean).join(" ")}
      data-seq={seq}
      data-pos={pos}
      tabIndex={seq === undefined && pos === undefined ? undefined : -1}
    >
      {unread && <img className="entry-unread" src={RECENT_ICON} width={16} height={16} alt="" aria-hidden="true" />}
      {!wide && (
        <div className="entry-marker">
          {!joined && marker}
          {joined ? (stamp ?? <RecencyStamp at={at} />) : name === undefined && <RecencyStamp at={at} />}
        </div>
      )}
      {speech || wide ? (
        <div className={speech ? "entry-bubble" : "entry-wide-card"}>
          {joined && <span className="sr-only">{name}</span>}
          {head}
          {body}
          {joined && tools}
        </div>
      ) : (
        <>
          {head}
          {body}
        </>
      )}
    </li>
  );
}

export function InfoMarker() {
  const { t } = useTranslation();
  return <img className="entry-info info" src={INFO_ICON} alt={t(($) => $.itrackie.shipMessage)} />;
}

export function WarningMarker() {
  const { t } = useTranslation();
  return <img className="entry-info" src={WARNING_ICON} alt={t(($) => $.itrackie.warning)} />;
}

/** The sender as they look standing still in the isometric view: their walk strip's first frame, or their cast-sheet pose. */
export function CrewAvatar({ character }: { character: CharacterId | undefined }) {
  const url = useKeyedSprite(spriteStrip(character, "face"));
  if (!standsOnStrip(character)) return <div className="entry-avatar" style={standingSprite(character)} aria-hidden="true" />;
  return <div className="entry-avatar" style={{ backgroundImage: url ? `url(${url})` : undefined }} aria-hidden="true" />;
}

/** The room's camera, beside a message written through it (Watchman, #713). */
export function CameraAvatar() {
  return <img className="entry-camera" src={CAMERA_ICON} alt="" />;
}

export { isNeronMessage, NERON_MESSAGE_KEYS };

/** NERON eye icon beside NERON announcements: neron_b.png (89x90) scaled down smoothly to a crew sprite's 32px width. */
export function NeronAvatar() {
  return <img className="entry-neron" src={NERON_EYE_ICON} width={32} height={32} alt="" />;
}

/** Name row label for NERON announcements. */
export function NeronName() {
  return <strong>{/* i18n-ignore: proper name of the ship AI */}NERON</strong>;
}
