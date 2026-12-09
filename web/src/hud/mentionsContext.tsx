// Crew usernames for highlighting `@username` mentions and rows that mention you (#637).
// Memoized on the set of character ids and your own character so the context value keeps its
// identity across every normal game update (keeping `memo` on Thread, ChatRow and RoomChatRow quiet).

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { characterUsername, type CharacterId, type PlayerView } from "@mush2/shared";

export interface MentionsInfo {
  /** Lower-case comms usernames of every crew member in this game (dead or alive). */
  usernames: ReadonlySet<string>;
  /** Your own lower-case comms username, or "" outside a game view. */
  self: string;
}

const EMPTY: MentionsInfo = { usernames: new Set(), self: "" };

const MentionsContext = createContext<MentionsInfo>(EMPTY);

export function useMentions(): MentionsInfo {
  return useContext(MentionsContext);
}

/** Provides the game's crew usernames and your own username to `<Markdown>` and `<MessageEntry>`. */
export function MentionsProvider({
  view,
  children,
}: {
  view: { you: Pick<PlayerView["you"], "character">; players: readonly { character: CharacterId }[] };
  children: ReactNode;
}) {
  const selfChar = view.you.character;
  const crewKey = [selfChar, ...view.players.map((p) => p.character)].sort().join(",");
  const value = useMemo<MentionsInfo>(() => {
    const usernames = new Set<string>();
    for (const c of crewKey.split(",")) {
      if (c) usernames.add(characterUsername(c as CharacterId).toLowerCase());
    }
    return { usernames, self: characterUsername(selfChar).toLowerCase() };
  }, [crewKey, selfChar]);
  return <MentionsContext.Provider value={value}>{children}</MentionsContext.Provider>;
}
