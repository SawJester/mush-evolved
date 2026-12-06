// What the HUD adds in a replay (#371, docs/plans/replay-viewer.md, story 5), read through one context so the live
// game passes nothing down: `GameView` provides it only when given a `replayHud`, which only the replay page builds.
// Live, `useReplayHud()` is null and every overlay here draws nothing.
//
// - All-seeing (`reveal` set): a role badge on portraits and in the room list, anyone's hidden stats, statuses and
//   inventory in the inspect panel, and on every line or message that wasn't public a badge saying who saw it.
// - Any replay: a button on each log line and message that jumps to the step that wrote it (`lineStep`).

import type { ChannelId, CharacterId, PlayerId, Reveal, SeatReveal } from "@mush2/shared";
import { characterGivenName, MUSH_CHANNEL } from "@mush2/shared";
import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";
import { CYCLE_CLOCK_ICON } from "../art/assets.ts";
import { IconButton } from "./IconButton.tsx";
import { channelLabel } from "./PrivateChannels.tsx";
import { VisibilityBadge } from "./VisibilityBadge.tsx";

export interface ReplayHud {
  /** All-seeing's extra data; null in a seat's own view. */
  reveal: Reveal | null;
  /** Every private channel at this step, for naming a message's channel. */
  channels: readonly { id: ChannelId; name: string; day: number; cycleOfDay: number }[];
  /** Moves the replay to the step that wrote log line or message `id` (`at`: its server time, if stamped). Stable. */
  jump: (kind: "log" | "chat", id: number, at: number | undefined) => void;
}

const ReplayHudContext = createContext<ReplayHud | null>(null);
export const ReplayHudProvider = ReplayHudContext.Provider;

/** The replay's additions, or null in the live game. */
export function useReplayHud(): ReplayHud | null {
  return useContext(ReplayHudContext);
}

/** The hidden side of body `id` in all-seeing, or undefined. */
export function useSeatReveal(id: PlayerId): SeatReveal | undefined {
  return useReplayHud()?.reveal?.seats[id];
}

/**
 * A replay's line or message id. A replay's view is a `SeatView`, whose lines keep their ids; the HUD types them as
 * the live `LogLine` and `ChatLine`, which have none, so it is read at run time. Live lines never carry one.
 */
export function entryId(entry: object): number | undefined {
  const id = (entry as { id?: unknown }).id;
  return typeof id === "number" ? id : undefined;
}

/** Human, alpha Mush or beta Mush. */
export function roleKey(seat: Pick<SeatReveal, "you">): "human" | "alpha" | "beta" {
  return seat.you.role !== "mush" ? "human" : seat.you.alpha ? "alpha" : "beta";
}

/** The role badge for a revealed body: on its portrait in the inspect panel. */
export function RoleBadge({ seat }: { seat: SeatReveal }) {
  const { t } = useTranslation();
  const role = roleKey(seat);
  return <span className={`replay-role ${role === "human" ? "human" : "mush"}`}>{t(`replay.role.${role}`)}</span>;
}

/** "Kuan Ti, Paola": the bodies that saw a line, by their characters at this step. */
function seenByNames(reveal: Reveal, ids: readonly PlayerId[], lang: string): string {
  const names = ids.map((id) => reveal.seats[id]?.you.character).filter((c): c is CharacterId => c !== undefined).map(characterGivenName);
  return new Intl.ListFormat(lang, { type: "conjunction" }).format(names);
}

/** The jump button on a log line or message, in any replay. */
export function JumpButton({ kind, id, at }: { kind: "log" | "chat"; id: number; at: number | undefined }) {
  const { t } = useTranslation();
  const hud = useReplayHud();
  if (!hud) return null;
  return (
    <span className="replay-jump">
      <IconButton src={CYCLE_CLOCK_ICON} label={t("replay.jumpTo")} onClick={() => hud.jump(kind, id, at)} />
    </span>
  );
}

/** The meaning of a line's badge in all-seeing, with who saw it: the live meaning plus "Seen by: …". */
export function useLogSeenBy(id: number | undefined): string | undefined {
  const { t, i18n } = useTranslation();
  const reveal = useReplayHud()?.reveal;
  if (!reveal || id === undefined) return undefined;
  const ids = reveal.seenBy.log[id];
  if (!ids) return undefined;
  return ids.length ? t("replay.seenByList", { names: seenByNames(reveal, ids, i18n.language) }) : t("replay.seenByNobody");
}

/**
 * A message's badge and jump button in a replay: in all-seeing, a padlock on a message of a channel not everyone
 * reads (a private channel, named, or the Mush channel), saying who could read it.
 */
export function MessageReplayTools({ id, channel, at }: { id: number; channel: ChannelId; at: number | undefined }) {
  const { t, i18n } = useTranslation();
  const hud = useReplayHud();
  if (!hud) return null;
  const ids = hud.reveal?.seenBy.chat[id];
  let badge = null;
  if (hud.reveal && ids) {
    const private_ = hud.channels.find((c) => c.id === channel);
    const where = channel === MUSH_CHANNEL ? t("itrackie.tabs.mush") : private_ ? channelLabel(t, private_) : null;
    const seen = ids.length ? t("replay.seenByList", { names: seenByNames(hud.reveal, ids, i18n.language) }) : t("replay.seenByNobody");
    badge = <VisibilityBadge kind="private" leaked={false} text={where ? t("replay.channelSeenBy", { channel: where, seen }) : seen} />;
  }
  return (
    <>
      {badge}
      <JumpButton kind="chat" id={id} at={at} />
    </>
  );
}
