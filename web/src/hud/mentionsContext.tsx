// Crew usernames for highlighting `@username` mentions and rows that mention you (#637), `@everyone` (#639),
// and the crew list for `@` autocomplete in chat composers (#638).
// Memoized on the set of character ids, their alive flags, and your own character so the context value keeps its
// identity across every normal game update (keeping `memo` on Thread, ChatRow and RoomChatRow quiet).

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { characterGivenName, characterName, characterUsername, type CharacterId, type PlayerView } from "@mush2/shared";

export interface MentionCrewMember {
  character: CharacterId;
  name: string;
  given: string;
  surname: string;
  username: string;
  alive: boolean;
}

export interface MentionsInfo {
  /** Lower-case comms usernames of every crew member in this game (dead or alive). */
  usernames: ReadonlySet<string>;
  /** Every crew member in this game (dead or alive), living first then alphabetical by full name (#638). */
  crew: readonly MentionCrewMember[];
  /** Your own lower-case comms username, or "" outside a game view. */
  self: string;
  /** Whether you are alive: only the living are alerted by `@everyone` (#639) and offered it in autocomplete (#638). */
  alive: boolean;
}

const EMPTY: MentionsInfo = { usernames: new Set(), crew: [], self: "", alive: false };

const MentionsContext = createContext<MentionsInfo>(EMPTY);

export function useMentions(): MentionsInfo {
  return useContext(MentionsContext);
}

/** Provides the game's crew usernames, crew list, and your own username to `<Markdown>`, `<MessageEntry>`, and chat composers. */
export function MentionsProvider({
  view,
  observer = false,
  children,
}: {
  view: {
    you: Pick<PlayerView["you"], "character"> & { alive?: boolean };
    players: readonly ({ character: CharacterId; alive?: boolean })[];
  };
  /** The view has no self (an observer, #652): `view.you` is a placeholder, so it is no crew member, `self` is "" and `alive` false. */
  observer?: boolean;
  children: ReactNode;
}) {
  const selfChar = observer ? null : view.you.character;
  const alive = observer ? false : (view.you.alive ?? true);
  const byChar = new Map<CharacterId, boolean>();
  if (selfChar !== null) byChar.set(selfChar, alive);
  for (const p of view.players) byChar.set(p.character, p.alive ?? true);
  const crewKey = [...byChar.entries()]
    .map(([c, a]) => `${c}:${a ? 1 : 0}`)
    .sort()
    .join(",");
  const value = useMemo<MentionsInfo>(() => {
    const usernames = new Set<string>();
    const crew: MentionCrewMember[] = [];
    for (const part of crewKey.split(",")) {
      if (!part) continue;
      const [charId, aliveFlag] = part.split(":");
      const character = charId as CharacterId;
      const username = characterUsername(character);
      const name = characterName(character);
      const given = characterGivenName(character);
      const surname = name.replace(given, "").trim();
      usernames.add(username.toLowerCase());
      crew.push({ character, name, given, surname, username, alive: aliveFlag === "1" });
    }
    crew.sort((a, b) => (a.alive === b.alive ? a.name.localeCompare(b.name) : a.alive ? -1 : 1));
    return { usernames, crew, self: selfChar === null ? "" : characterUsername(selfChar).toLowerCase(), alive };
  }, [crewKey, selfChar, alive]);
  return <MentionsContext.Provider value={value}>{children}</MentionsContext.Provider>;
}
