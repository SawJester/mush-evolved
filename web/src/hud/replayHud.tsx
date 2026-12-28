// What the HUD adds in a replay (#371, docs/plans/replay-viewer.md, story 5), read through one context so the live
// game passes nothing down: `GameView` provides it only when given a `replayHud`, which only the replay page builds.
// Live, `useReplayHud()` is null and every overlay here draws nothing.
//
// - All-seeing (`reveal` set): a role icon before the inspected player's name, anyone's hidden stats, statuses and
//   inventory in the inspect panel, and on every line or message that wasn't public a badge saying who saw it.
// - Any replay: on each log line and message, an item in its ⋯ menu (`MessageMenu`) that jumps to the step that wrote it.

import type { ChannelId, CharacterId, LogLine, PlayerId, Reveal, SeatReveal } from "@mush2/shared";
import { characterGivenName, logLineKey, MUSH_CHANNEL } from "@mush2/shared";
import { Popover } from "@base-ui/react/popover";
import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";
import { CREW_ICONS } from "../art/assets.ts";
import { channelLabel, type CharacterOf } from "./channelLabel.ts";
import { VisibilityBadge } from "./VisibilityBadge.tsx";

export interface ReplayHud {
  /** All-seeing's extra data; null in a seat's own view or room-public view. */
  reveal: Reveal | null;
  /** Moderated player names by body id (`null` for bots or when nothing survives), for room-public occupant rows (#652). */
  playerNames?: Readonly<Record<PlayerId, string | null>> | undefined;
  /** Every private channel at this step, for naming a message's channel. */
  channels: readonly { id: ChannelId; name: string; members: readonly PlayerId[]; day: number; cycleOfDay: number }[];
  /** Each body's character at this step, for naming an unnamed channel by its members. */
  characterOf: CharacterOf;
  /** Moves the replay to the step that wrote log line or message `id` (`at`: its server time, if stamped). Stable. */
  jump: (kind: "log" | "chat", id: number, at: number | undefined) => void;
  /** Moves the replay to step `input`, all-seeing, following `seat`: a point on the end screen's graph (#912). Stable. */
  openMoment?: (input: number, seat: PlayerId) => void;
  /**
   * A channel for the iTrackie to open, at message `seq` (#653: the followed seat posted there in this step). It opens
   * once per `key`, so browsing other channels while the step stays on screen isn't undone. Only the iTrackie's own
   * tabs change: on a phone the bottom nav stays where it is.
   */
  openChannel?: { channel: ChannelId; seq: number; key: string } | null;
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

/**
 * A log row's key: a replay line's unique `id` where it has one (#727), since lines added from the raw stream (an
 * all-seeing seat's roommates' private lines) keep the stored `seq` 0 and would all be `private:0`; else its
 * `logLineKey`, which is also what marking it read takes (replays have no read store).
 */
export const logRowPos = (entry: LogLine): string => {
  const id = entryId(entry);
  return id === undefined ? logLineKey(entry) : `id:${id}`;
};

/** Human, alpha Mush or beta Mush. */
export function roleKey(seat: Pick<SeatReveal, "you">): "human" | "alpha" | "beta" {
  return seat.you.role !== "mush" ? "human" : seat.you.alpha ? "alpha" : "beta";
}

/** The role icon for a revealed body, left of its name in the inspect panel: the crew bar's human or Mush figure, named (and in a tooltip) human, alpha or beta Mush. */
export function RoleIcon({ seat }: { seat: SeatReveal }) {
  const { t } = useTranslation();
  const role = roleKey(seat);
  const label = t(($) => $.replay.role[role]);
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} nativeButton={false} render={<span role="button" tabIndex={0} />} className="replay-role" aria-label={label}>
        <img src={role === "human" ? CREW_ICONS.alive : CREW_ICONS.mush} alt="" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip">{label}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** "Kuan Ti, Paola": the bodies that saw a line, by their characters at this step. */
function seenByNames(reveal: Reveal, ids: readonly PlayerId[], lang: string): string {
  const names = ids.map((id) => reveal.seats[id]?.you.character).filter((c): c is CharacterId => c !== undefined).map(characterGivenName);
  return new Intl.ListFormat(lang, { type: "conjunction" }).format(names);
}

/** The meaning of a line's badge in all-seeing, with who saw it: the live meaning plus "Seen by: …". */
export function useLogSeenBy(id: number | undefined): string | undefined {
  const { t, i18n } = useTranslation();
  const reveal = useReplayHud()?.reveal;
  if (!reveal || id === undefined) return undefined;
  const ids = reveal.seenBy.log[id];
  if (!ids) return undefined;
  return ids.length ? t(($) => $.replay.seenByList, { names: seenByNames(reveal, ids, i18n.language) }) : t(($) => $.replay.seenByNobody);
}

/**
 * A message's badge in a replay: in all-seeing, the private icon on a message of a channel not everyone reads (a private
 * channel, named, or the Mush channel), saying who could read it.
 */
export function MessageReplayBadge({ id, channel }: { id: number; channel: ChannelId }) {
  const { t, i18n } = useTranslation();
  const hud = useReplayHud();
  const ids = hud?.reveal?.seenBy.chat[id];
  if (!hud?.reveal || !ids) return null;
  const private_ = hud.channels.find((c) => c.id === channel);
  const where = channel === MUSH_CHANNEL ? t(($) => $.itrackie.tabs.mush) : private_ ? channelLabel(t, private_, hud.characterOf) : null;
  const seen = ids.length ? t(($) => $.replay.seenByList, { names: seenByNames(hud.reveal, ids, i18n.language) }) : t(($) => $.replay.seenByNobody);
  return <VisibilityBadge kind="private" leaked={false} text={where ? t(($) => $.replay.channelSeenBy, { channel: where, seen }) : seen} />;
}
