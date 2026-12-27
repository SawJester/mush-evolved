// The view a dead Mush gets while watching a living Mush teammate (#514), and the chat reads that go with it. Who may
// watch whom is spectator.ts.

import { CHAT_SEARCH_HITS, chatSearchResults, type ChatSearchResults } from "./chatSearch.ts";
import { findPlayer } from "./helpers.ts";
import { readableFrom } from "./radioPiracy.ts";
import { viewFor } from "./rules.ts";
import { canWatch, watchTargets, type SpectatorLevel } from "./spectator.ts";
import { GRAVEYARD_CHANNEL, MUSH_CHANNEL } from "./types/chat.ts";
import type { ChannelId, ChatMessage, GameState, PlayerId } from "./types.ts";
import type { PlayerView } from "./types/view.ts";

/** The watcher's own channels, always theirs while watching: the graveyard (read and post) and the Mush channel (read). */
const OWN_CHANNELS: readonly ChannelId[] = [GRAVEYARD_CHANNEL, MUSH_CHANNEL];

/**
 * `state` as a watcher of `target` may know it: without the room `target` watches through a camera (Watchman, #713),
 * which no other seat learns of, a teammate's included. Build the watched view, and check what the watcher may read of
 * `target`'s chat, on this.
 */
export function spectatorState<S extends Readonly<GameState>>(state: S, target: PlayerId): S {
  if (findPlayer(state, target)?.watching === undefined) return state;
  return {
    ...state,
    players: state.players.map((p) => {
      if (p.id !== target) return p;
      const { watching: _watching, ...rest } = p;
      return rest;
    }),
  };
}

/**
 * Which body reads `channel` for a watcher (chat pages and exports): the watcher's own graveyard is theirs, the Mush
 * channel is theirs only when the watched teammate can't read it, and everything else is the teammate's. Matches what
 * `spectatorViewFor` carries, so a page never reaches further than the view.
 */
export function spectatorReader(state: Readonly<GameState>, viewer: PlayerId, target: PlayerId, channel: ChannelId): PlayerId {
  if (channel === GRAVEYARD_CHANNEL) return viewer;
  const them = findPlayer(state, target);
  if (channel === MUSH_CHANNEL && !(them && readableFrom(state, them).has(MUSH_CHANNEL))) return viewer;
  return target;
}

/**
 * The view a dead Mush (`viewer`) gets while watching `target`, or null when they may not (`canWatch`). At level
 * "teammate": `target`'s own `viewFor`, private log, channels, glory and `logSeen` included, except that
 * - the room they watch through a camera is left out (`spectatorState`);
 * - whether they used `@everyone` this cycle is left out: it may have gone through a camera;
 * - nothing can be done: no actions, no posting anywhere but the watcher's graveyard, no Radio Piracy posting, no
 *   sharing or announcing;
 * - the teammate's pop-ups are gone (Transfer and conversion notices), and the announcement pop-up is the watcher's own;
 * - the watcher's own graveyard and (if the teammate can't read it) Mush channel are merged in;
 * - `spectating` says who watches and whom else they may watch.
 */
export function spectatorViewFor(state: GameState, target: PlayerId, viewer: PlayerId, level: SpectatorLevel): PlayerView | null {
  if (!canWatch(state, viewer, target)) return null;
  // Only "teammate" exists; a restricted level (#733) would strip private information here.
  void level;
  const view = viewFor(spectatorState(state, target), target);
  const own = viewFor(state, viewer);
  const merged = OWN_CHANNELS.filter((c) => own.readChannels.includes(c) && !view.readChannels.includes(c));
  const ownChat = own.chat.filter((m) => merged.includes(m.channel));
  const ownCounts = Object.fromEntries(merged.flatMap((c) => (own.chatCounts[c] !== undefined ? [[c, own.chatCounts[c]]] : [])));
  const ownUnheard = Object.fromEntries(merged.flatMap((c) => (own.chatUnheard?.[c] ? [[c, own.chatUnheard[c]]] : [])));
  const ownMentions = Object.fromEntries(merged.flatMap((c) => (own.you.mentions[c] ? [[c, own.you.mentions[c]]] : [])));
  const unheard = { ...view.chatUnheard, ...ownUnheard };
  const { bodyTakenBy: _bodyTakenBy, convertedNotice: _convertedNotice, announcementSeen: _announcementSeen, everyoneCycle: _everyoneCycle, ...you } = view.you;
  const { radioHack: _radioHack, chatUnheard: _chatUnheard, ...rest } = view;
  const comms = view.comms.terminal?.minigame
    ? {
        ...view.comms,
        terminal: {
          ...view.comms.terminal,
          minigame: { ...view.comms.terminal.minigame, canSchedule: false, canCancel: false },
        },
      }
    : view.comms;
  const running = view.minigame.running;
  const minigame = running
    ? {
        ...view.minigame,
        running: {
          ...running,
          ...(running.hangman && {
            hangman: { ...running.hangman, canGuessLetter: false, canGuessWord: false },
          }),
          ...(running.shipNaming && {
            shipNaming: { ...running.shipNaming, canSubmit: false, canVote: false },
          }),
        },
      }
    : view.minigame;
  return {
    ...rest,
    comms,
    minigame,
    you: {
      ...you,
      ...(own.you.announcementSeen !== undefined && { announcementSeen: own.you.announcementSeen }),
      mentions: { ...view.you.mentions, ...ownMentions },
    },
    chat: [...view.chat, ...ownChat],
    chatCounts: { ...view.chatCounts, ...ownCounts },
    ...(Object.keys(unheard).length > 0 && { chatUnheard: unheard }),
    chatChannels: own.chatChannels.filter((c) => c === GRAVEYARD_CHANNEL),
    readChannels: [...view.readChannels, ...merged],
    announceFrom: { itrackie: false, megaphone: false },
    canSharePlanets: false,
    canSharePlants: false,
    canSharePilgred: false,
    canShareProjects: false,
    canShareTrades: false,
    actions: [],
    spectating: { level, viewer, targets: watchTargets(state, viewer) },
  };
}

/**
 * A watcher's chat search (#617) answer: the watched teammate's hits plus the watcher's own graveyard and (as in
 * `spectatorReader`) Mush channel hits, each checked again for its reader, newest first, capped like any search.
 * `viewerCandidates` and `targetCandidates` are each body's `chatSearchScan` result.
 */
export function spectatorSearchResults(
  state: Readonly<GameState>,
  viewer: PlayerId,
  target: PlayerId,
  viewerCandidates: readonly ChatMessage[],
  targetCandidates: readonly ChatMessage[],
): ChatSearchResults {
  const own = viewerCandidates.filter((m) => spectatorReader(state, viewer, target, m.channel) === viewer);
  const theirs = targetCandidates.filter((m) => spectatorReader(state, viewer, target, m.channel) === target);
  const a = chatSearchResults(state, viewer, own);
  const b = chatSearchResults(spectatorState(state, target), target, theirs);
  return mergeHits(a, b, own, theirs);
}

/**
 * Merges two capped answers newest first. Hits carry no `id`, so the order comes from each side's candidates (`id` is
 * the game-wide order); both sides are already newest first and capped.
 */
function mergeHits(a: ChatSearchResults, b: ChatSearchResults, aFrom: readonly ChatMessage[], bFrom: readonly ChatMessage[]): ChatSearchResults {
  const ids = new Map<string, number>();
  for (const m of [...aFrom, ...bFrom]) ids.set(`${m.channel}:${m.seq}`, m.id);
  const id = (h: ChatSearchResults["hits"][number]) => ids.get(`${h.channel}:${h.seq}`) ?? 0;
  const all = [...a.hits, ...b.hits].sort((x, y) => id(y) - id(x));
  return { hits: all.slice(0, CHAT_SEARCH_HITS), more: a.more || b.more || all.length > CHAT_SEARCH_HITS };
}
