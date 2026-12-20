import { characterUsername, type CharacterId, type PlayerId } from "@mush2/shared";
import type { TFunction } from "i18next";

/** Each body's character, from a view's `you` and `players`, for naming a channel by its members. */
export type CharacterOf = (id: PlayerId) => CharacterId | undefined;

export function characterLookup(view: { you?: { id: PlayerId; character: CharacterId }; players: readonly { id: PlayerId; character: CharacterId }[] }): CharacterOf {
  return (id) => (view.you?.id === id ? view.you.character : view.players.find((p) => p.id === id)?.character);
}

/**
 * A channel's name. One without a name goes by its members' usernames, comma separated ("prinaldo, kyuan"), so the
 * label follows invites and departures; with no member the view knows, by the day and cycle it was opened.
 */
export function channelLabel(t: TFunction, c: { name: string; members: readonly PlayerId[]; day: number; cycleOfDay: number }, characterOf: CharacterOf): string {
  if (c.name) return c.name;
  const members = c.members.flatMap((id) => {
    const character = characterOf(id);
    return character ? [characterUsername(character)] : [];
  });
  return members.length ? members.join(", ") : t(($) => $.channels.defaultName, { day: c.day, cycle: c.cycleOfDay });
}
