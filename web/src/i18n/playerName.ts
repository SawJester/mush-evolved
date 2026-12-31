// A player's account name as a finished game shows it (#968). Names are never translated; what stands in for one is.

import type { SeatName } from "@mush2/shared";
import type { TFunction } from "i18next";

/** The name, or that its account was deleted; null when there is nothing to show (a bot, or a name moderation hid). */
export function knownName(t: TFunction, seat: SeatName): string | null {
  return seat.deleted ? t(($) => $.gameOver.nameDeleted) : seat.name;
}

/** The name, or what is shown in its place. */
export function playerName(t: TFunction, seat: SeatName & { isBot: boolean }): string {
  const known = knownName(t, seat);
  if (known !== null) return known;
  return seat.isBot ? t(($) => $.common.ai) : t(($) => $.gameOver.nameHidden);
}
