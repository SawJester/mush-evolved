// The replay routes (#337), routed by auth.ts after its rate limits. They read the copy in R2 (#336, replayStore.ts),
// never the room, so showing a replay never wakes it.
//
//   GET /api/games/<id>              FinishedGame: the game's summary (#368), from D1 only
//   GET /api/games/<id>/stats        FinishedGameStats: the ship's and each seat's stats (#568), from D1 only
//   GET /api/games/<id>/end          FinishedGameEnd: what the ended post-game page shows (#792), from the replay's
//                                    last frame plus D1's commentary and upvotes
//   GET /api/games/<id>/replay       ReplayIndex: the game's index
//   GET /api/games/<id>/replay/chat  ChatMessage[]: every moderated message of the game (#606), as gzipped JSON
//   GET /api/games/<id>/replay/<n>   ChunkEntry[]: chunk n, as gzipped JSON
//
// A replay is served only when both are true (server-side, on every request):
// - the game is in the list of finished games (D1, gameStore.ts). A room writes its entry only once the game has ended
//   (`finishedEntry`), so a running game is never served: it answers 404 like a game that doesn't exist.
// - its copy is confirmed: the index is in R2. The copy writes the index only after every chunk's put resolved, so
//   the index is the confirmation; the room's `replayReady` is set from the same moment, and reading it would wake the
//   room. A listed game without its index answers 409 `not_ready`, and no chunk of it is served, even one already
//   written.
//
// The summary and the stats have the same privacy as the replay (`openGame`), but need only the first condition.
//
// Multiplayer replays are public. A single-player one is only for the account that played it (#332); anyone else gets
// the same 404 as a game that doesn't exist, so it doesn't reveal that the game exists. `mayView` is where a share
// link would be accepted later.
//
// A chunk never changes once its copy is confirmed (keys depend only on the game), so a public chunk is cached as
// immutable. A single-player answer is never stored (`no-store`), so another account on the same browser can't read it
// from the cache.

import {
  type ChatMessage,
  type ChunkEntry,
  crewRevealView,
  type FinishedGame,
  type FinishedGameEnd,
  type FinishedGameStats,
  type FinishedPostGame,
  finalTrackersView,
  humansLeftView,
  type PlayerId,
  readFrame,
  rebelStatuses,
  rebuildHistory,
  type ReplayIndex,
  replayKeys,
  seatNamesOf,
  stateOfFull,
  withCrewNames,
} from "@mush2/shared";
import type { GameStore } from "./gameStore.ts";
import { json, type JsonResponse } from "./http.ts";
import { logWarn, snapshotFailure } from "./log.ts";

/** What the routes read from an R2 object (R2ObjectBody's parts). */
export interface ReplayObject {
  body: ReadableStream;
  json<T>(): Promise<T>;
}

/** The part of R2 the routes read. */
export interface ReplayReader {
  get(key: string): Promise<ReplayObject | null>;
}

export interface ReplayRouteDeps {
  games: GameStore;
  replays: ReplayReader;
  /** The signed-in account, if any; read only for a single-player or staff-retired game. */
  account: () => Promise<string | null>;
  /** Whether the signed-in account may view staff-retired games (#353: moderators and admins). */
  mayViewRetired?: () => Promise<boolean>;
}

/** A room ID as rooms are named (a UUID), checked before it reaches D1 or an R2 key. */
const ROOM_ID = /^[A-Za-z0-9-]{1,64}$/;
/** A chunk number in the URL. */
const CHUNK_NUMBER = /^\d{1,6}$/;

/** A public chunk never changes. */
const IMMUTABLE = "public, max-age=31536000, immutable";
/** A public index (and stats): it doesn't change either, but a shorter life leaves room for retention (#132) to remove a copy. */
const INDEX_CACHE = "public, max-age=3600";
/** A public summary (and end): asked for again each time, as players rename (#968) and staff disqualify games (#663). */
const SUMMARY_CACHE = "public, no-cache";

type NotFound = JsonResponse<{ error: "not_found" }, 404>;
type NotReady = JsonResponse<{ error: "not_ready" }, 409>;
type Unreadable = JsonResponse<{ error: "end_unreadable" }, 409>;

const notFound = (): NotFound => json({ error: "not_found" as const }, 404);
const notReady = (): NotReady => json({ error: "not_ready" as const }, 409);
const unreadable = (): Unreadable => json({ error: "end_unreadable" as const }, 409);

/** Who may see a listed game's replay. Share links (a token in the request) would be accepted here. */
async function mayView(access: { singlePlayer: boolean; retired: boolean; accounts: string[] }, deps: ReplayRouteDeps): Promise<boolean> {
  if (access.retired) return Boolean(deps.mayViewRetired && (await deps.mayViewRetired()));
  if (!access.singlePlayer) return true;
  const account = await deps.account();
  return account !== null && access.accounts.includes(account);
}

/**
 * Whether this request may see the listed game, and if so whether it is public (cacheable), or 404. Every route here
 * starts with it, so the summary and the replay always agree on who sees a game.
 */
async function openGame(roomId: string, deps: ReplayRouteDeps): Promise<{ isPublic: boolean } | NotFound> {
  if (!ROOM_ID.test(roomId)) return notFound();
  const access = await deps.games.replayAccess(roomId);
  if (!access || !(await mayView(access, deps))) return notFound();
  return { isPublic: !access.singlePlayer && !access.retired };
}

/** The game's confirmed index and whether its replay is public (cacheable), or the refusal. */
async function openReplay(roomId: string, deps: ReplayRouteDeps): Promise<{ index: ReplayIndex; isPublic: boolean } | NotFound | NotReady> {
  const opened = await openGame(roomId, deps);
  if (opened instanceof Response) return opened;
  const object = await deps.replays.get(replayKeys.index(roomId));
  if (!object) return notReady();
  const index = await object.json<ReplayIndex>();
  // The index carries `v` for the viewer to check; only a mismatched roomId (put there by hand) is refused here.
  if (index.roomId !== roomId) return notReady();
  return { index, isPublic: opened.isPublic };
}

/**
 * `GET /api/games/<id>`: the game's entry, the same object `/api/games` lists (#368). It reads only D1, so it answers
 * whether or not the replay's copy is confirmed, and for a replay too old to read.
 */
export async function gameSummaryRoute(roomId: string, deps: ReplayRouteDeps): Promise<JsonResponse<FinishedGame> | NotFound> {
  const opened = await openGame(roomId, deps);
  if (opened instanceof Response) return opened;
  const game = await deps.games.finished(roomId);
  // Listed a moment ago; only a row removed in between (by hand, or by retention later) gets here.
  if (!game) return notFound();
  const response = json<FinishedGame>(game);
  if (opened.isPublic) response.headers.set("Cache-Control", SUMMARY_CACHE);
  return response;
}

/**
 * `GET /api/games/<id>/stats` (#568): the ship's and each seat's stats, kept apart from the summary so the list and
 * the replay page never carry them. Stats never change once a game ends, so a public answer is cached like the index.
 */
export async function gameStatsRoute(roomId: string, deps: ReplayRouteDeps): Promise<JsonResponse<FinishedGameStats> | NotFound> {
  const opened = await openGame(roomId, deps);
  if (opened instanceof Response) return opened;
  const stats = await deps.games.finishedStats(roomId);
  if (!stats) return notFound();
  const response = json<FinishedGameStats>(stats);
  if (opened.isPublic) response.headers.set("Cache-Control", INDEX_CACHE);
  return response;
}

/**
 * `GET /api/games/<id>/end` (#792): what the ended post-game page shows every player, for the finished game's page.
 * Read from the replay's last frame, the game's ended state (D1 keeps only the summary and the stats), so it needs a
 * confirmed copy like the replay (409 `not_ready` until then). Only the end screen's own fields leave: the crew reveal
 * (`crewRevealView`), the ship's stats, the final trackers and the rebel bases, every one of which the ended page shows
 * every seat. D1's commentary and upvotes are merged in, as they may change after the copy, and the accounts' current
 * names, which the replay doesn't hold (#968). A frame this build can't
 * read (an older shape), a staff-retired ship (no crew reveal) or a last frame that hasn't ended answers 409
 * `end_unreadable`, and the page falls back to the game's summary. Not cached, as names change.
 */
export async function gameEndRoute(roomId: string, deps: ReplayRouteDeps): Promise<JsonResponse<FinishedGameEnd> | NotFound | NotReady | Unreadable> {
  const opened = await openReplay(roomId, deps);
  if (opened instanceof Response) return opened;
  const game = await deps.games.finished(roomId);
  if (!game) return notFound();
  const last = opened.index.chunks.length - 1;
  if (last < 0) return unreadable();
  const object = await deps.replays.get(replayKeys.chunk(roomId, last));
  if (!object) return notFound();
  let end: Omit<FinishedGameEnd, "postGame" | "singlePlayer">;
  let bodies: { id: PlayerId; mind: PlayerId }[];
  try {
    const entries = (await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).json()) as ChunkEntry[];
    const frame = rebuildHistory(entries.map((e) => e.history)).at(-1);
    if (!frame) return unreadable();
    const state = stateOfFull(readFrame(frame));
    const crew = crewRevealView(state);
    const finalTrackers = finalTrackersView(state);
    if (state.phase !== "ended" || state.ending === null || state.ending === "retired" || state.winner === null || !crew || !finalTrackers) return unreadable();
    end = {
      winner: state.winner,
      ending: state.ending,
      cycle: state.cycle,
      cyclesPerDay: state.config.cyclesPerDay,
      crew: withCrewNames(crew, state.players, seatNamesOf(game.crew)),
      shipStats: structuredClone(state.shipStats),
      finalTrackers,
      rebels: rebelStatuses(state),
      humansLeft: humansLeftView(state),
    };
    // As the live post-game entries (`postGameViewFor`): people only, keyed by body, never a bot or an unclaimed body.
    bodies = state.players.filter((p) => !p.isBot && !p.unclaimed).map((p) => ({ id: p.id, mind: p.mind }));
  } catch (e) {
    logWarn("game_end_unreadable", { roomId, ...snapshotFailure(e) });
    return unreadable();
  }
  const response = json<FinishedGameEnd>({ ...end, postGame: game.singlePlayer ? null : postGameOf(game, bodies), singlePlayer: game.singlePlayer });
  if (opened.isPublic) response.headers.set("Cache-Control", SUMMARY_CACHE);
  return response;
}

/** Each body's commentary and upvotes, from its seat's (its mind's) row in the game's D1 entry. */
function postGameOf(game: FinishedGame, bodies: { id: PlayerId; mind: PlayerId }[]): Record<PlayerId, FinishedPostGame> {
  const bySeat = new Map(game.crew.map((m) => [m.seat, m]));
  return Object.fromEntries(
    bodies.flatMap(({ id, mind }) => {
      const row = bySeat.get(mind);
      return row ? [[id, { commentary: row.commentary, upvotes: row.upvotes }]] : [];
    }),
  );
}

/** `GET /api/games/<id>/replay`. */
export async function replayIndexRoute(roomId: string, deps: ReplayRouteDeps): Promise<JsonResponse<ReplayIndex> | NotFound | NotReady> {
  const opened = await openReplay(roomId, deps);
  if (opened instanceof Response) return opened;
  const response = json(opened.index);
  if (opened.isPublic) response.headers.set("Cache-Control", INDEX_CACHE);
  return response;
}

/** Serves a gzipped JSON object from R2 as-is when the client accepts gzip, or decompressed otherwise. */
function gzippedJson<T>(object: ReplayObject, acceptEncoding: string | null, isPublic: boolean): JsonResponse<T> {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": isPublic ? IMMUTABLE : "no-store",
    Vary: "Accept-Encoding",
  });
  const gzip = /\bgzip\b/.test(acceptEncoding ?? "");
  if (gzip) headers.set("Content-Encoding", "gzip");
  const body = gzip ? object.body : object.body.pipeThrough(new DecompressionStream("gzip"));
  // `encodeBody` is the Workers runtime's (ResponseInit); elsewhere it is ignored. The cast only adds the body type.
  return new Response(body, { headers, encodeBody: gzip ? "manual" : "automatic" } as ResponseInit) as JsonResponse<T>;
}

/**
 * `GET /api/games/<id>/replay/chat` (#606). Every moderated chat message of the finished game, stored gzipped.
 * Refused for a running game (404) or an unconfirmed copy (409); older games without `chat.json.gz` answer 404.
 */
export async function replayChatRoute(
  roomId: string,
  acceptEncoding: string | null,
  deps: ReplayRouteDeps,
): Promise<JsonResponse<ChatMessage[]> | NotFound | NotReady> {
  const opened = await openReplay(roomId, deps);
  if (opened instanceof Response) return opened;
  const object = await deps.replays.get(replayKeys.chat(roomId));
  if (!object) return notFound();
  return gzippedJson<ChatMessage[]>(object, acceptEncoding, opened.isPublic);
}

/**
 * `GET /api/games/<id>/replay/<n>`. The chunk is stored gzipped and goes out as it is (`Content-Encoding: gzip`, the
 * runtime told not to compress it again); a client that doesn't accept gzip gets it unzipped.
 */
export async function replayChunkRoute(
  roomId: string,
  n: string,
  acceptEncoding: string | null,
  deps: ReplayRouteDeps,
): Promise<JsonResponse<ChunkEntry[]> | NotFound | NotReady> {
  const opened = await openReplay(roomId, deps);
  if (opened instanceof Response) return opened;
  if (!CHUNK_NUMBER.test(n) || Number(n) >= opened.index.chunks.length) return notFound();
  const object = await deps.replays.get(replayKeys.chunk(roomId, Number(n)));
  // Listed in a confirmed index but gone: removed by hand (or by retention, later).
  if (!object) return notFound();
  return gzippedJson<ChunkEntry[]>(object, acceptEncoding, opened.isPublic);
}
