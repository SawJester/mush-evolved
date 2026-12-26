// Answers a seat's chat reads outside `act()`: older pages (#355), search (#617), a channel export (#701), and the
// ticks on an old message (`chatEdit`). Reads only: nothing here changes the game, records an input or sends a view.

import type { Connection } from "partyserver";
import {
  chatExportHeld,
  chatExportPages,
  chatExportView,
  chatExportWanted,
  chatMarkKey,
  chatPageKey,
  chatPageSource,
  chatPageView,
  chatSearchResults,
  chatSearchScan,
  inReadableBounds,
  isRoomChannel,
  readableFrom,
  spectatorReader,
  spectatorSearchResults,
  spectatorState,
  type ChannelId,
  type ChatMessage,
  type ChatSearchFilter,
  type GameServerMessage,
  type GameState,
  type PlayerId,
} from "@mush2/shared";
import { logWarn } from "./log.ts";
import { RateLimiter } from "./rateLimit.ts";

/** The one refusal for a `chatPage` request (#355), whatever the reason. */
export const CHAT_PAGE_UNAVAILABLE = "chat_page_unavailable";
/** The one refusal for a `chatExport` request (#701), whatever the reason. */
const CHAT_EXPORT_UNAVAILABLE = "chat_export_unavailable";

/** What chat reads use of their room. Nothing here can change the game. */
export interface ChatReadsHost {
  roomId(): string;
  game(): Readonly<GameState> | null;
  /** The body a seat plays now; a Transfer moves it. */
  body(seat: PlayerId): PlayerId | undefined;
  /** The body a seat watches now (#514), if it still may. */
  watchedBody(seat: PlayerId): PlayerId | undefined;
  allow(limiter: RateLimiter, seat: PlayerId): boolean;
  send(connection: Connection, msg: GameServerMessage): void;
  /** Every live open connection, with its seat. */
  connections(): Iterable<{ conn: Connection; seat: PlayerId }>;
  storage(): Pick<DurableObjectStorage, "get">;
}

export class ChatReads {
  /** Per seat, chat pages asked for (#355): chat's numbers, but apart from it, so reading back never stops you posting. */
  private pageLimiter = new RateLimiter(5, 10_000);
  /** Per seat, chat searches (#617): one per 10 s, since one may read every stored page of the game. */
  private searchLimiter = new RateLimiter(1, 10_000);
  /** Per seat, chat exports (#701): one per 30 s, since one reads a whole channel's stored pages. */
  private exportLimiter = new RateLimiter(1, 30_000);

  constructor(private readonly host: ChatReadsHost) {}

  /** The room's game now. Always read through here, never kept across an `await`: access is checked again after one. */
  private get game(): Readonly<GameState> | null {
    return this.host.game();
  }

  /**
   * Who reads `channel` for `seat`, playing `body` (now, by default), and the game as they may know it: the only way to
   * read a channel here. For a watcher (#514) that is whom `spectatorReader` says, their own graveyard or the
   * teammate's channels, without the room the teammate watches through a camera (`spectatorState`, #713).
   */
  private reader(seat: PlayerId, channel: ChannelId, body: PlayerId | undefined = this.host.body(seat)): { game: Readonly<GameState>; by: PlayerId } | null {
    const game = this.game;
    if (!game || !body) return null;
    const watched = this.host.watchedBody(seat);
    return watched ? { game: spectatorState(game, watched), by: spectatorReader(game, body, watched, channel) } : { game, by: body };
  }

  /**
   * A checklist ticked on a message no view carries any more (two or more pages back, #355): its ticks go to every
   * connection whose body reads the channel, for a copy the client fetched. A message still in the state is in the
   * views just sent.
   */
  sendChatEdit(channel: ChannelId, seq: number): void {
    const game = this.game;
    const mark = game?.chatMarks[chatMarkKey(channel, seq)];
    if (!game || !mark || game.chat.some((m) => m.channel === channel && m.seq === seq)) return;
    const msg: GameServerMessage = { type: "chatEdit", channel, seq, mark: { tasks: [...mark.tasks], checked: [...mark.checked] } };
    for (const { conn, seat } of this.host.connections()) {
      const reader = this.reader(seat, channel);
      const body = reader?.game.players.find((p) => p.id === reader.by);
      if (reader && body && (body.alive || !isRoomChannel(channel)) && inReadableBounds(readableFrom(reader.game, body).get(channel), seq)) this.host.send(conn, msg);
    }
  }

  /**
   * Answers a `chatPage` (#355): the access check (`chatPageSource`, for the body the seat plays now) comes before any
   * storage read, and `chatPageView` checks again after it. Every refusal is the same error. Not an input: nothing is
   * recorded and no view changes.
   */
  async sendChatPage(conn: Connection, seat: PlayerId, by: PlayerId, channel: ChannelId, page: number): Promise<void> {
    if (!this.host.allow(this.pageLimiter, seat)) {
      this.host.send(conn, { type: "error", message: "too_many_messages" });
      return;
    }
    const asked = this.reader(seat, channel, by);
    const source = asked && chatPageSource(asked.game, asked.by, channel, page);
    const stored = source === "stored" ? await this.host.storage().get<ChatMessage[]>(chatPageKey(channel, page)) : undefined;
    // Not the channel: a private channel's existence is hidden.
    if (source === "stored" && !stored) logWarn("chat_page_missing", { roomId: this.host.roomId(), page });
    // The body again: a Transfer may have moved the seat, or the watched teammate (#514), while storage was read.
    const now = this.reader(seat, channel);
    const messages = now && chatPageView(now.game, now.by, channel, page, stored);
    this.host.send(conn, messages ? { type: "chatPage", channel, page, messages } : { type: "error", message: CHAT_PAGE_UNAVAILABLE });
  }

  /**
   * Answers a `chatSearch` (#617, chatSearch.ts), echoing its whole filter (query and author, #619). The scan copies the pages
   * held in the state before the first read, so a page sealing meanwhile is neither lost nor read twice; stored pages are read in rounds, 128 keys a call. The
   * hits are then checked again for the body the seat plays now (`chatSearchResults`). Not an input: nothing is
   * recorded and no view changes. The only error is the rate limit (a bad query fails to parse).
   */
  async sendChatSearch(conn: Connection, seat: PlayerId, by: PlayerId, filter: ChatSearchFilter): Promise<void> {
    if (!this.host.allow(this.searchLimiter, seat)) {
      this.host.send(conn, { type: "error", message: "too_many_searches" });
      return;
    }
    const candidates = await this.searchCandidates(by, filter);
    // A watcher (#514) also searches what the teammate reads; `spectatorSearchResults` keeps each side to its channels.
    let watched = this.host.watchedBody(seat);
    let scanned: PlayerId | undefined;
    let watchedCandidates: ChatMessage[] = [];
    // Scanned again if the watched teammate changed during the read, a few times at most.
    for (let round = 0; round < 4 && watched !== scanned; round++) {
      scanned = watched;
      watchedCandidates = watched ? await this.searchCandidates(watched, filter, true) : [];
      watched = this.host.watchedBody(seat);
    }
    // The body again: a Transfer may have moved the seat while storage was read. No await from here to the answer, so
    // the hits are checked against the game, body and watched teammate of this moment.
    const now = this.host.body(seat);
    const { hits, more } =
      !this.game || !now
        ? { hits: [], more: false }
        : watched
          ? spectatorSearchResults(this.game, now, watched, candidates, watchedCandidates)
          : chatSearchResults(this.game, now, candidates);
    this.host.send(conn, { type: "chatSearch", ...filter, hits, more });
  }

  /** A chat search's candidates for one body (`chatSearchScan`; `spectated`: for a watcher of it, as `reader`), reading stored pages in rounds of 128 keys. */
  private async searchCandidates(by: PlayerId, filter: ChatSearchFilter, spectated = false): Promise<ChatMessage[]> {
    const game = this.game && spectated ? spectatorState(this.game, by) : this.game;
    const body = game?.players.find((p) => p.id === by);
    // No body, no channels: the same empty answer as a search that found nothing.
    if (!game || !body) return [];
    const scan = chatSearchScan(game, body, filter);
    let step = scan.next();
    while (!step.done) {
      const keys = step.value;
      const got = new Map<string, ChatMessage[]>();
      for (let i = 0; i < keys.length; i += 128) {
        for (const [key, page] of await this.host.storage().get<ChatMessage[]>(keys.slice(i, i + 128))) got.set(key, page);
      }
      step = scan.next(got);
    }
    return step.value;
  }

  /**
   * Answers a `chatExport` (#701, chatExport.ts): whether the body the seat plays now may read the channel is checked
   * before any storage read. Full pages held in the state are copied first; then the stored pages still wanted are read
   * in rounds, 128 keys a call, asking again after each round since pages may seal meanwhile. The answer is built for
   * the body the seat plays at the end (`chatExportView`). Every refusal is the same error; the rate limit has its own.
   * Not an input: nothing is recorded and no view changes.
   */
  async sendChatExport(conn: Connection, seat: PlayerId, by: PlayerId, channel: ChannelId): Promise<void> {
    if (!this.host.allow(this.exportLimiter, seat)) {
      this.host.send(conn, { type: "error", message: "too_many_exports" });
      return;
    }
    const asked = this.reader(seat, channel, by);
    if (!asked || !chatExportPages(asked.game, asked.by, channel)) {
      this.host.send(conn, { type: "error", message: CHAT_EXPORT_UNAVAILABLE });
      return;
    }
    const have: Map<number, readonly ChatMessage[]> = chatExportHeld(asked.game, channel);
    // Each round reads every page wanted then; a later round only meets pages sealed during the reads.
    for (let round = 0; round < 4; round++) {
      const now = this.reader(seat, channel);
      const wanted = now ? chatExportWanted(now.game, now.by, channel, have) : [];
      if (wanted.length === 0) break;
      for (let i = 0; i < wanted.length; i += 128) {
        const pages = wanted.slice(i, i + 128);
        const got = await this.host.storage().get<ChatMessage[]>(pages.map((page) => chatPageKey(channel, page)));
        for (const page of pages) {
          const messages = got.get(chatPageKey(channel, page));
          // Not the channel: a private channel's existence is hidden.
          if (!messages) logWarn("chat_export_missing", { roomId: this.host.roomId(), page });
          have.set(page, messages ?? []);
        }
      }
    }
    // The body again: a Transfer may have moved the seat, or the watched teammate (#514), while storage was read.
    const now = this.reader(seat, channel);
    const messages = now && chatExportView(now.game, now.by, channel, have);
    this.host.send(conn, messages ? { type: "chatExport", channel, messages } : { type: "error", message: CHAT_EXPORT_UNAVAILABLE });
  }
}
