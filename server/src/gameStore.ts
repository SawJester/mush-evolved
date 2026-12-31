// Finished games in D1 (#155). The schema is server/migrations/0004_games.sql; the routes are `GET /api/games` (auth.ts)
// and `GET /api/games/<id>` (one game, replayRoutes.ts).
//
// A room writes its game once it has ended (GameRoom's `recordFinished`). The write isn't atomic with the room's own
// storage, so it is idempotent (INSERT OR IGNORE on the primary keys) and the room retries it until it succeeds.
// `finishedEntry` builds the rows, and only from an ended game, so a running game can't be listed by construction.
// The public list leaves out single-player games and never sends an account ID.

import {
  type CharacterId,
  type Ending,
  type FinishedCrewMember,
  type FinishedGame,
  type FinishedGameStats,
  type GameState,
  LOBBY_LANGUAGES,
  type LobbyLanguage,
  MAX_GAMES_CURSOR_LENGTH,
  MAX_GAMES_PAGE,
  moderateName,
  type PlayerId,
  type PostGameSubmission,
  type SeatName,
  type SeatStart,
  type Role,
  SINGLE_PLAYER_HUMAN,
  type StoredStats,
} from "@mush2/shared";
import type { SqlDatabase, SqlStatement, SqlValue } from "./accountStore.ts";
import { endShipStatement } from "./shipStore.ts";

/** One post-game upvote as written (`game_upvotes`, #634). Public routes only send counts, never who upvoted whom. */
export interface FinishedUpvote {
  fromSeat: PlayerId;
  toSeat: PlayerId;
}

/** A seat as it is written: its account, never a name (#968). The name is the account's current one, read with the game (`crews`). */
export interface FinishedPlayerRow extends Omit<FinishedCrewMember, "name" | "deleted" | "upvotes"> {
  accountId: string | null;
  /** The seat's whole stats map (#568), or null for a staff-retired ship. */
  stats: StoredStats | null;
}

/** A finished multiplayer game as staff disqualify it (#663). */
export interface DisqualifiableGame {
  endedAt: number;
  /** Staff retired the ship (#353). */
  retired: boolean;
  players: { seat: PlayerId; accountId: string; character: CharacterId }[];
}

/** One finished game, as it is written. */
export interface FinishedRecord extends Omit<FinishedGame, "crew" | "disqualified"> {
  setupId: string | null;
  rulesVersion: string;
  crew: FinishedPlayerRow[];
  /** Post-game upvotes already submitted when the game is listed (#634). Always empty in single player. */
  upvotes: FinishedUpvote[];
  /** The ship's whole stats map (#568), or null for a staff-retired ship. */
  shipStats: StoredStats | null;
}

/** What the room knows beside the game itself. */
export interface FinishedContext {
  roomId: string;
  language: LobbyLanguage | null;
  singlePlayer: boolean;
  startedAt: number;
  endedAt: number;
  rulesVersion: string;
  /** Per seat, from when the Mush were chosen; a seat missing here (the game ended before they were) was human. */
  starts: Record<PlayerId, SeatStart>;
  /** Seat -> the account that took it. */
  accounts: Record<PlayerId, string>;
  /** Post-game submissions already made when the game is listed (#634); ignored in single player. */
  postGame?: ReadonlyMap<PlayerId, PostGameSubmission>;
}

/** Whether a game has what its `games` row needs: it ended, with an ending (and a winner unless retired by staff, #353). */
export function hasFinishedRow(game: Readonly<GameState>): game is Readonly<GameState> & { ending: Ending } {
  return game.phase === "ended" && !!game.ending && (game.ending === "retired" || !!game.winner);
}

/**
 * The rows for a finished game, or null when there is nothing to write: the game hasn't ended (so it can't be
 * listed, `hasFinishedRow`), or it is single player and its player had no account (nobody could ever see it, #332).
 */
export function finishedEntry(game: Readonly<GameState>, ctx: FinishedContext): FinishedRecord | null {
  if (!hasFinishedRow(game)) return null;
  if (ctx.singlePlayer && ctx.accounts[SINGLE_PLAYER_HUMAN] === undefined) return null;
  // Each body plays one seat (its `mind`); the seat started in the body whose id is the seat's.
  // Retired ships (#353) have no post-game commentary or upvotes.
  const retired = game.ending === "retired";
  const postGame = ctx.singlePlayer || retired ? undefined : ctx.postGame;
  const crew = game.players.map((body): FinishedPlayerRow => {
    const seat = body.mind;
    const start = ctx.starts[seat] ?? { role: "human", character: game.players.find((b) => b.id === seat)?.character ?? body.character };
    return {
      seat,
      accountId: ctx.accounts[seat] ?? null,
      isBot: body.isBot,
      startCharacter: start.character,
      endCharacter: body.character,
      startRole: start.role,
      endRole: body.role,
      alive: body.alive,
      commentary: postGame?.get(seat)?.commentary ?? null,
      // Stats belong to the mind, so they follow the seat through a Transfer (#568).
      stats: retired ? null : statMap(body.stats),
      // Glory belongs to the mind too, and is settled by the time the game ends.
      glory: retired ? null : body.glory.score,
    };
  });
  const upvotes: FinishedUpvote[] = [];
  if (postGame) {
    for (const [fromSeat, sub] of postGame) {
      for (const toSeat of sub.upvotes) {
        if (toSeat !== fromSeat) upvotes.push({ fromSeat, toSeat });
      }
    }
  }
  return {
    id: ctx.roomId,
    language: ctx.language,
    singlePlayer: ctx.singlePlayer,
    startedAt: ctx.startedAt,
    endedAt: ctx.endedAt,
    cycles: game.cycle,
    cyclesPerDay: game.config.cyclesPerDay,
    winner: game.winner,
    ending: game.ending,
    setupId: game.config.setupId ?? null,
    rulesVersion: ctx.rulesVersion,
    crew,
    upvotes,
    shipStats: retired ? null : statMap(game.shipStats),
  };
}

/** A sparse stat map as stored: its finite numbers only. */
function statMap(stats: Readonly<Partial<Record<string, number>>>): StoredStats {
  const out: StoredStats = {};
  for (const [id, n] of Object.entries(stats)) if (typeof n === "number" && Number.isFinite(n)) out[id] = n;
  return out;
}

/** A stored stat map read back tolerantly: null when not recorded (or unreadable), dropping anything not a number. */
function parseStats(raw: string | null): StoredStats | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  return statMap(parsed as Record<string, number>);
}

/** A place in the list: the last game of a page, as `<endedAt>:<roomId>`. */
export interface GamesCursor {
  endedAt: number;
  roomId: string;
}

export function encodeCursor(cursor: GamesCursor): string {
  return `${cursor.endedAt}:${cursor.roomId}`;
}

/** The cursor, or null if it isn't one. */
export function decodeCursor(raw: string): GamesCursor | null {
  if (raw.length > MAX_GAMES_CURSOR_LENGTH) return null;
  const match = /^(\d{1,15}):([A-Za-z0-9-]{1,64})$/.exec(raw);
  return match ? { endedAt: Number(match[1]), roomId: match[2]! } : null;
}

interface GameRow {
  id: string;
  language: string | null;
  singlePlayer: number;
  startedAt: number;
  endedAt: number;
  cycles: number;
  cyclesPerDay: number | null;
  winner: string;
  ending: string;
  disqualified: number;
}

/**
 * Whether the whole game is disqualified now (#663). `seat IS NULL` is what keeps a disqualified player private: a
 * per-player row must never show on a public route.
 */
const GAME_DISQUALIFIED = "EXISTS (SELECT 1 FROM disqualifications d WHERE d.room_id = games.room_id AND d.seat IS NULL AND d.reversed_at IS NULL)";

/** The `games` columns a `GameRow` reads. */
const GAME_COLUMNS = `room_id AS id, language, single_player AS singlePlayer, started_at AS startedAt, ended_at AS endedAt, cycles,
  cycles_per_day AS cyclesPerDay, winner, ending, ${GAME_DISQUALIFIED} AS disqualified`;

interface PlayerRow {
  roomId: string;
  seat: string;
  /** The account's current name; null for a seat with no account, or one that no longer exists. */
  name: string | null;
  isBot: number;
  startCharacter: string;
  endCharacter: string;
  startRole: string;
  endRole: string;
  alive: number;
  commentary: string | null;
  glory: number | null;
}

interface UpvoteCountRow {
  roomId: string;
  seat: string;
  count: number;
}

/** Whose account played a seat. A person's seat without an account row is one whose account was deleted (#968). */
function seatName(row: PlayerRow): SeatName {
  if (row.isBot === 1) return { name: null };
  if (row.name === null) return { name: null, deleted: true };
  return { name: moderateName(row.name) };
}

/** A game row and its crew as the API sends them. */
function finishedGame(g: GameRow, crew: FinishedCrewMember[]): FinishedGame {
  return {
    id: g.id,
    language: (LOBBY_LANGUAGES as readonly string[]).includes(g.language ?? "") ? (g.language as LobbyLanguage) : null,
    singlePlayer: g.singlePlayer === 1,
    startedAt: g.startedAt,
    endedAt: g.endedAt,
    cycles: g.cycles,
    cyclesPerDay: g.cyclesPerDay ?? null,
    winner: g.winner === "mush" || g.winner === "humans" ? g.winner : null,
    ending: g.ending as Ending,
    crew,
    disqualified: g.disqualified === 1,
  };
}

/** "p12" sorts after "p2". */
const seatNumber = (seat: string) => Number(seat.slice(1));

export class GameStore {
  constructor(private db: SqlDatabase) {}

  /**
   * Writes a finished game and its seats, and deletes its running-ships row (#431), in one batch. Writing the same
   * game again changes nothing.
   */
  async recordFinished(record: FinishedRecord): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          `INSERT OR IGNORE INTO games (room_id, language, single_player, started_at, ended_at, cycles, cycles_per_day, winner, ending, setup_id, rules_version, ship_stats)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          record.id,
          record.language,
          record.singlePlayer ? 1 : 0,
          record.startedAt,
          record.endedAt,
          record.cycles,
          record.cyclesPerDay,
          record.winner ?? "none",
          record.ending,
          record.setupId,
          record.rulesVersion,
          record.shipStats === null ? null : JSON.stringify(record.shipStats),
        ),
      // `name` held the name at the time; blank until the column is dropped (docs/ops/d1-runbook.md: expand, then contract).
      ...record.crew.map((p) =>
        this.db
          .prepare(
            `INSERT OR IGNORE INTO game_players (room_id, seat, account_id, name, is_bot, start_character, end_character, start_role, end_role, alive, commentary, stats, glory)
             VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            record.id,
            p.seat,
            p.accountId,
            p.isBot ? 1 : 0,
            p.startCharacter,
            p.endCharacter,
            p.startRole,
            p.endRole,
            p.alive ? 1 : 0,
            record.singlePlayer ? null : p.commentary,
            p.stats === null ? null : JSON.stringify(p.stats),
            p.glory,
          ),
      ),
      ...(record.singlePlayer
        ? []
        : record.upvotes.map((u) =>
            this.db
              .prepare("INSERT OR IGNORE INTO game_upvotes (room_id, from_seat, to_seat) VALUES (?, ?, ?)")
              .bind(record.id, u.fromSeat, u.toSeat),
          )),
      endShipStatement(this.db, record.id),
    ]);
  }

  /**
   * Writes one seat's post-game commentary and upvotes after the game is already listed (#634). Idempotent: a repeat
   * write changes nothing, and an empty submission writes nothing.
   */
  async recordPostGame(roomId: string, seat: PlayerId, submission: PostGameSubmission): Promise<void> {
    const statements: SqlStatement[] = [];
    if (submission.commentary !== null) {
      statements.push(
        this.db
          .prepare("UPDATE game_players SET commentary = ? WHERE room_id = ? AND seat = ? AND commentary IS NULL")
          .bind(submission.commentary, roomId, seat),
      );
    }
    for (const toSeat of submission.upvotes) {
      if (toSeat === seat) continue;
      statements.push(
        this.db
          .prepare("INSERT OR IGNORE INTO game_upvotes (room_id, from_seat, to_seat) VALUES (?, ?, ?)")
          .bind(roomId, seat, toSeat),
      );
    }
    if (statements.length === 0) return;
    await this.db.batch(statements);
  }

  /**
   * Finished multiplayer games, newest first: up to `limit` of them, after `before` if given. `next` is the cursor
   * for the page after, or null when there are no more. Excludes staff-retired ships (#353). With `accountId`, only the
   * games that account played in (#806).
   */
  async listFinished(options: { before?: GamesCursor; limit?: number; accountId?: string } = {}): Promise<{ games: FinishedGame[]; next: GamesCursor | null }> {
    return this.listMultiplayerByRetired(false, options);
  }

  /**
   * Staff-retired multiplayer ships (#353), newest first, for moderators to view their replays.
   */
  async listRetired(options: { before?: GamesCursor; limit?: number } = {}): Promise<{ games: FinishedGame[]; next: GamesCursor | null }> {
    return this.listMultiplayerByRetired(true, options);
  }

  private async listMultiplayerByRetired(
    retired: boolean,
    options: { before?: GamesCursor; limit?: number; accountId?: string } = {},
  ): Promise<{ games: FinishedGame[]; next: GamesCursor | null }> {
    const limit = Math.max(1, Math.min(MAX_GAMES_PAGE, Math.floor(options.limit ?? MAX_GAMES_PAGE)));
    const { before, accountId } = options;
    const retiredClause = retired ? "ending = 'retired'" : "ending != 'retired'";
    const where = [retiredClause];
    const values: SqlValue[] = [];
    if (accountId === undefined) where.push("single_player = 0");
    else {
      // The unary + keeps SQLite off `games_public`, which would read every newer game to find this account's few: it
      // goes from `game_players_account` to each game by its primary key instead.
      where.push("+single_player = 0", "room_id IN (SELECT room_id FROM game_players WHERE account_id = ?)");
      values.push(accountId);
    }
    if (before) {
      where.push("(ended_at < ? OR (ended_at = ? AND room_id < ?))");
      values.push(before.endedAt, before.endedAt, before.roomId);
    }
    // One more than a page, to know whether there is a next one.
    const { results } = await this.db
      .prepare(`SELECT ${GAME_COLUMNS} FROM games WHERE ${where.join(" AND ")} ORDER BY ended_at DESC, room_id DESC LIMIT ?`)
      .bind(...values, limit + 1)
      .all<GameRow>();
    const page = results.slice(0, limit);
    const crews = await this.crews(page.map((g) => g.id));
    const last = page.at(-1);
    return {
      games: page.map((g) => finishedGame(g, crews.get(g.id) ?? [])),
      next: results.length > limit && last ? { endedAt: last.endedAt, roomId: last.id } : null,
    };
  }

  /**
   * One finished game's entry, single player or not (`GET /api/games/<id>`, #368), or null when it isn't listed. The
   * route decides who may see it (`replayAccess`); this only reads it.
   */
  async finished(roomId: string): Promise<FinishedGame | null> {
    const game = await this.db
      .prepare(`SELECT ${GAME_COLUMNS} FROM games WHERE room_id = ?`)
      .bind(roomId)
      .first<GameRow>();
    if (!game) return null;
    const crews = await this.crews([roomId]);
    return finishedGame(game, crews.get(roomId) ?? []);
  }

  /**
   * One finished game's stats (`GET /api/games/<id>/stats`, #568), or null when it isn't listed. Seats and maps are
   * null where nothing was recorded (retired, or recorded before stats were kept). The route decides who may see it.
   */
  async finishedStats(roomId: string): Promise<FinishedGameStats | null> {
    const game = await this.db
      .prepare("SELECT ship_stats AS shipStats FROM games WHERE room_id = ?")
      .bind(roomId)
      .first<{ shipStats: string | null }>();
    if (!game) return null;
    const { results } = await this.db
      .prepare("SELECT seat, stats FROM game_players WHERE room_id = ?")
      .bind(roomId)
      .all<{ seat: string; stats: string | null }>();
    results.sort((a, b) => seatNumber(a.seat) - seatNumber(b.seat));
    const crew: Record<PlayerId, StoredStats | null> = {};
    for (const row of results) crew[row.seat] = parseStats(row.stats);
    return { shipStats: parseStats(game.shipStats), crew };
  }

  /**
   * Who may see a finished game's replay (#337, #353): whether it is single player, whether staff retired it, and the
   * accounts that played it. Null when the game isn't listed, which is every game that hasn't ended (`finishedEntry`).
   * Only the route reads the accounts; it never sends them.
   */
  async replayAccess(roomId: string): Promise<{ singlePlayer: boolean; retired: boolean; accounts: string[] } | null> {
    const game = await this.db
      .prepare("SELECT single_player AS singlePlayer, ending FROM games WHERE room_id = ?")
      .bind(roomId)
      .first<{ singlePlayer: number; ending: string }>();
    if (!game) return null;
    const retired = game.ending === "retired";
    if (game.singlePlayer !== 1) return { singlePlayer: false, retired, accounts: [] };
    const { results } = await this.db
      .prepare("SELECT account_id AS accountId FROM game_players WHERE room_id = ? AND account_id IS NOT NULL")
      .bind(roomId)
      .all<{ accountId: string }>();
    return { singlePlayer: true, retired, accounts: results.map((r) => r.accountId) };
  }

  /**
   * For each requested finished multiplayer room that `accountId` participated in, returns that account's seat ID
   * (#74, `GET /api/reports/seats`). Never returns other players' account IDs.
   */
  async seatsForAccount(accountId: string, roomIds: readonly string[]): Promise<Record<string, PlayerId>> {
    const out: Record<string, PlayerId> = {};
    if (roomIds.length === 0) return out;
    const placeholders = roomIds.map(() => "?").join(", ");
    const { results } = await this.db
      .prepare(
        `SELECT gp.room_id AS roomId, gp.seat
         FROM game_players gp
         JOIN games g ON g.room_id = gp.room_id
         WHERE g.single_player = 0 AND gp.account_id = ? AND gp.room_id IN (${placeholders})`,
      )
      .bind(accountId, ...roomIds)
      .all<{ roomId: string; seat: string }>();
    for (const row of results) out[row.roomId] = row.seat;
    return out;
  }

  /**
   * Cheap D1 check whether a room is known (running in `ships` or finished in `games`) before waking its Durable Object
   * on `POST /api/reports` (#74). Returns null for unknown room IDs.
   */
  async reportRoomStatus(roomId: string): Promise<{ singlePlayer: boolean } | null> {
    const row = await this.db
      .prepare(
        `SELECT single_player AS singlePlayer FROM ships WHERE room_id = ?
         UNION ALL
         SELECT single_player AS singlePlayer FROM games WHERE room_id = ?
         LIMIT 1`,
      )
      .bind(roomId, roomId)
      .first<{ singlePlayer: number }>();
    return row ? { singlePlayer: row.singlePlayer === 1 } : null;
  }

  /**
   * Server-only lookup of a finished game's seats and account IDs for resolving reports (#74) without waking the room
   * (and after the room's storage is reclaimed). Never sent to a client.
   */
  async reportLookup(
    roomId: string,
  ): Promise<{ singlePlayer: boolean; cycles: number; players: { seat: PlayerId; accountId: string | null; isBot: boolean }[] } | null> {
    const game = await this.db
      .prepare("SELECT single_player AS singlePlayer, cycles FROM games WHERE room_id = ?")
      .bind(roomId)
      .first<{ singlePlayer: number; cycles: number }>();
    if (!game) return null;
    const { results } = await this.db
      .prepare("SELECT seat, account_id AS accountId, is_bot AS isBot FROM game_players WHERE room_id = ?")
      .bind(roomId)
      .all<{ seat: string; accountId: string | null; isBot: number }>();
    return {
      singlePlayer: game.singlePlayer === 1,
      cycles: game.cycles,
      players: results.map((r) => ({ seat: r.seat, accountId: r.accountId, isBot: r.isBot === 1 })),
    };
  }

  /**
   * A finished multiplayer game as the disqualification routes need it (#663): the players that still have an account,
   * in seat order. Null for any other game. Staff only: it holds account IDs.
   */
  async staffGame(roomId: string): Promise<DisqualifiableGame | null> {
    const game = await this.db
      .prepare("SELECT ended_at AS endedAt, ending FROM games WHERE room_id = ? AND single_player = 0")
      .bind(roomId)
      .first<{ endedAt: number; ending: string }>();
    if (!game) return null;
    const { results } = await this.db
      .prepare("SELECT seat, account_id AS accountId, end_character AS character FROM game_players WHERE room_id = ? AND account_id IS NOT NULL AND is_bot = 0")
      .bind(roomId)
      .all<{ seat: string; accountId: string; character: CharacterId }>();
    results.sort((a, b) => seatNumber(a.seat) - seatNumber(b.seat));
    return { endedAt: game.endedAt, retired: game.ending === "retired", players: results };
  }

  /**
   * Called by `SanctionStore` whenever a disqualification in the game is applied or reversed (#663). Does nothing yet:
   * the glory rankings (#552) and the stats pages (#568) recompute here once they exist, leaving out every active
   * disqualification (the whole game, or single seats).
   */
  async recomputeRankings(_roomId: string): Promise<void> {}

  /** The seats of these games, in seat order, with their accounts' current names, without account IDs or who upvoted whom. */
  private async crews(roomIds: string[]): Promise<Map<string, FinishedCrewMember[]>> {
    const crews = new Map<string, FinishedCrewMember[]>();
    if (roomIds.length === 0) return crews;
    const placeholders = roomIds.map(() => "?").join(", ");
    const [{ results }, { results: upvoteRows }] = await Promise.all([
      this.db
        .prepare(
          `SELECT room_id AS roomId, seat, accounts.display_name AS name, is_bot AS isBot, start_character AS startCharacter, end_character AS endCharacter,
             start_role AS startRole, end_role AS endRole, alive, commentary, glory
           FROM game_players LEFT JOIN accounts ON accounts.id = game_players.account_id WHERE room_id IN (${placeholders})`,
        )
        .bind(...roomIds)
        .all<PlayerRow>(),
      this.db
        .prepare(
          `SELECT room_id AS roomId, to_seat AS seat, COUNT(*) AS count
           FROM game_upvotes WHERE room_id IN (${placeholders})
           GROUP BY room_id, to_seat`,
        )
        .bind(...roomIds)
        .all<UpvoteCountRow>(),
    ]);
    const upvoteCounts = new Map<string, number>();
    for (const row of upvoteRows) upvoteCounts.set(`${row.roomId}:${row.seat}`, Number(row.count));
    results.sort((a, b) => seatNumber(a.seat) - seatNumber(b.seat));
    for (const row of results) {
      const crew = crews.get(row.roomId) ?? [];
      crew.push({
        seat: row.seat,
        ...seatName(row),
        isBot: row.isBot === 1,
        startCharacter: row.startCharacter as CharacterId,
        endCharacter: row.endCharacter as CharacterId,
        startRole: row.startRole as Role,
        endRole: row.endRole as Role,
        alive: row.alive === 1,
        commentary: row.commentary ?? null,
        upvotes: upvoteCounts.get(`${row.roomId}:${row.seat}`) ?? 0,
        glory: row.glory ?? null,
      });
      crews.set(row.roomId, crew);
    }
    return crews;
  }
}

/** The store over the Worker's D1 binding. */
export function gameStoreFor(env: { DB: D1Database }): GameStore {
  return new GameStore(env.DB);
}
