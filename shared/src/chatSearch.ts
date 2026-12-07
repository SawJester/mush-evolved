// ---- Chat search (#617, epic #596) --------------------------------------------
// Finds player-written chat messages across every channel a seat reads now, the whole game's history included: the
// pages held in the state and the ones the server stored (#355). Pure: the scan is a generator that asks for stored
// pages by key, so the server drives it with storage reads and a test (or a replay, #606) with a map.
//
// A search is never an input: nothing is recorded and no view changes. The access rules are `chatPageView`'s
// (`readableFrom` and its start, `heardBy`), checked when the scan starts and again on the state the answer is built
// from (`chatSearchResults`), so a Transfer, a channel deleted or a hack ended during the reads can't leak a hit.

import { chatPageKey, chatPageOf, heardBy, type ChatSearchFilter } from "./chat.ts";
import { findPlayer } from "./helpers.ts";
import { inReadableBounds, readableCount, readableFrom, type ReadableBounds } from "./radioPiracy.ts";
import { messageView } from "./rules.ts";
import type { ChannelId, ChatLine, ChatMessage, GameState, PlayerId, PlayerState } from "./types.ts";

/** Most hits an answer carries: the newest, across channels. */
export const CHAT_SEARCH_HITS = 50;

/**
 * A message's text without its Markdown line syntax, roughly as `Markdown` draws it: no quote marks, heading hashes,
 * list bullets or task boxes, no rule lines, no backslash escapes. Emphasis markers (`*`, `_`, `~`, backticks) can't be
 * told from literal ones without a full parser, so `searchFold` drops them from the text and the query alike.
 */
export function plainText(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      /^\s{0,3}(?:[-*_]\s*){3,}$/.test(line)
        ? ""
        : line
            .replace(/^\s{0,3}(?:>\s?)+/, "")
            .replace(/^\s{0,3}#{1,6}(?:\s+|$)/, "")
            .replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\](?:\s+|$))?/, ""),
    )
    .join("\n")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

/**
 * Text folded for matching: lower case, accents stripped (NFD, marks dropped; `œ`→`oe`, `æ`→`ae`), emphasis markers
 * dropped, runs of whitespace as one space.
 */
export function searchFold(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** One channel a search reads: its readable bounds, and its pages newest first, each in the state or stored. */
export interface ChatSearchSource {
  channel: ChannelId;
  bounds: ReadableBounds;
  pages: { page: number; stored: boolean }[];
}

/**
 * The channels `body` reads now (`readableFrom`) with messages inside its bounds, and where each page is, newest first:
 * the last two in the state, the rest stored (as `chatPageSource` says). A channel read only before a Transfer, or a
 * private channel left, isn't here.
 */
export function chatSearchSources(state: Readonly<GameState>, body: Readonly<PlayerState>): ChatSearchSource[] {
  const out: ChatSearchSource[] = [];
  for (const [channel, bounds] of readableFrom(state, body)) {
    const visible = readableCount(state, channel, bounds);
    if (visible <= bounds.from) continue;
    const lastVisible = chatPageOf(visible - 1);
    const lastInState = chatPageOf((state.chatSeq[channel] ?? 0) - 1);
    const pages: ChatSearchSource["pages"] = [];
    for (let page = lastVisible; page >= chatPageOf(bounds.from); page--) pages.push({ page, stored: page < lastInState - 1 });
    out.push({ channel, bounds, pages });
  }
  return out;
}

/** What a scan matches: the folded text (empty with an author: everything they said), and the author if any. */
interface Matcher {
  needle: string;
  author: PlayerId | undefined;
}

/**
 * Whether `body` may see `m` as a hit: readable from `from` on, heard, and written by a player; then, only narrowing,
 * posted by `author` (the body, as the message shows it) and containing the needle.
 */
function isHit(body: Readonly<PlayerState>, bounds: ReadableBounds, m: Readonly<ChatMessage>, { needle, author }: Matcher): boolean {
  if (!(inReadableBounds(bounds, m.seq) && !m.system && m.text !== "" && heardBy(body, m))) return false;
  if (author !== undefined && m.from !== author) return false;
  return needle === "" || searchFold(plainText(m.text)).includes(needle);
}

/** What the scan asks for between rounds: stored page keys (`chatPageKey`). It is then given what storage holds for them. */
export type ChatSearchScan = Generator<string[], ChatMessage[], ReadonlyMap<string, readonly ChatMessage[] | undefined>>;

/**
 * Scans `body`'s readable channels for `filter` (a query, an author or both), newest pages first, and returns the candidate hits (full messages,
 * `id` included, for the server only). The pages held in the state are copied now, before the first read: a page that
 * seals while storage is read leaves the state, and would otherwise be in neither place. Each round asks for the next
 * stored page of every channel still going; a channel stops once it has more than `CHAT_SEARCH_HITS` hits, since older
 * ones in it can't be among the newest overall. Filter the candidates with `chatSearchResults` before sending.
 */
export function chatSearchScan(state: Readonly<GameState>, body: Readonly<PlayerState>, filter: Readonly<ChatSearchFilter>): ChatSearchScan {
  const matcher: Matcher = { needle: searchFold(plainText(filter.query)), author: filter.author };
  // Only an empty query (allowed with an author) matches every message; one of only markers matches none, as without.
  const empty = matcher.needle === "" && (filter.query !== "" || filter.author === undefined);
  const sources = empty ? [] : chatSearchSources(state, body);
  const held = state.chat.slice();
  return (function* () {
    const hits: ChatMessage[] = [];
    const found = new Map<ChannelId, number>();
    const cursor = new Map<ChannelId, number>(sources.map((s) => [s.channel, 0]));
    const scan = (source: ChatSearchSource, page: number, messages: readonly ChatMessage[]) => {
      for (const m of messages) {
        if (m.channel !== source.channel || chatPageOf(m.seq) !== page || !isHit(body, source.bounds, m, matcher)) continue;
        hits.push(m);
        found.set(source.channel, (found.get(source.channel) ?? 0) + 1);
      }
    };
    const going = (s: ChatSearchSource) => (cursor.get(s.channel) ?? 0) < s.pages.length && (found.get(s.channel) ?? 0) <= CHAT_SEARCH_HITS;
    for (;;) {
      const wanted: { source: ChatSearchSource; page: number; key: string }[] = [];
      for (const s of sources) {
        // Held pages are scanned at once; the first stored page waits for this round's read.
        while (going(s) && !s.pages[cursor.get(s.channel)!]!.stored) {
          scan(s, s.pages[cursor.get(s.channel)!]!.page, held);
          cursor.set(s.channel, cursor.get(s.channel)! + 1);
        }
        if (going(s)) {
          const { page } = s.pages[cursor.get(s.channel)!]!;
          wanted.push({ source: s, page, key: chatPageKey(s.channel, page) });
        }
      }
      if (wanted.length === 0) return hits;
      const got = yield wanted.map((w) => w.key);
      for (const w of wanted) {
        scan(w.source, w.page, got.get(w.key) ?? []);
        cursor.set(w.source.channel, cursor.get(w.source.channel)! + 1);
      }
    }
  })();
}

/** A search's answer: the newest hits, newest first, as a view carries chat (no `id`), and whether there were more. */
export interface ChatSearchResults {
  hits: ChatLine[];
  more: boolean;
}

/**
 * The answer for the seat now playing `playerId`, from a scan's candidates: each checked again against `state` as it
 * is now (`readableFrom` and its start, `heardBy`), since a Transfer, a channel deleted or a hack ended may have come
 * during the reads. Sorted by `id`, the game-wide order, newest first; `id` is then dropped, like `chatPageView`.
 */
export function chatSearchResults(state: Readonly<GameState>, playerId: PlayerId, candidates: readonly ChatMessage[]): ChatSearchResults {
  const you = findPlayer(state, playerId);
  if (!you) return { hits: [], more: false };
  const readable = readableFrom(state, you);
  const unique = new Map<number, ChatMessage>();
  for (const m of candidates) {
    if (inReadableBounds(readable.get(m.channel), m.seq) && heardBy(you, m)) unique.set(m.id, m);
  }
  const sorted = [...unique.values()].sort((a, b) => b.id - a.id);
  const hits = sorted.slice(0, CHAT_SEARCH_HITS).map((m) => {
    const { id: _id, ...line } = messageView(m, state.chatMarks);
    return line;
  });
  return { hits, more: sorted.length > CHAT_SEARCH_HITS };
}

/** A whole search at once, reading stored pages with `read`: for tests and a replay's saved chat (#606). */
export function searchChatNow(state: Readonly<GameState>, playerId: PlayerId, filter: Readonly<ChatSearchFilter>, read: (key: string) => readonly ChatMessage[] | undefined): ChatSearchResults {
  const body = findPlayer(state, playerId);
  if (!body) return { hits: [], more: false };
  const scan = chatSearchScan(state, body, filter);
  let step = scan.next();
  while (!step.done) step = scan.next(new Map(step.value.map((key) => [key, read(key)])));
  return chatSearchResults(state, playerId, step.value);
}

