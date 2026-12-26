// Running ships in D1 (#431, #433, docs/ops/observability.md). The schema is server/migrations/0005_ships.sql.
// Read by the operator's `npm run ships` (tools/src/ops/ships.ts) and the staff running-ships route (`GET /api/staff/ships`).
//
// A room writes its row at launch (GameRoom's `recordShip`) and deletes it when its game ends, in the same batch as the
// `games` row (`GameStore.recordFinished`). Neither write is atomic with the room's own storage: the launch write is
// idempotent and retried from the alarm, and the daily sweep (shipSweep.ts) removes rows whose room isn't running.

import type { GameState, LobbyLanguage, StaffRunningShipPlayer } from "@mush2/shared";
import type { SqlDatabase, SqlStatement } from "./accountStore.ts";

/** One running ship, as it is written. No player information. */
export interface ShipRow {
  roomId: string;
  language: LobbyLanguage | null;
  singlePlayer: boolean;
  seats: number;
  launchedAt: number;
}

/** One running multiplayer ship with its signed-in players aboard (#433). Never holds roles or game state. */
export interface RunningMultiplayerShip {
  roomId: string;
  language: LobbyLanguage | null;
  seats: number;
  launchedAt: number;
  players: StaffRunningShipPlayer[];
}

/** The row for a ship: its pre-selection seat count, or the crew it launched with (single player, tests). */
export function shipRow(game: Readonly<GameState>, ctx: Omit<ShipRow, "seats">): ShipRow {
  return { ...ctx, seats: game.config.preselection?.seats ?? game.players.length };
}

/** Deletes a ship's row; `GameStore.recordFinished` puts it in the batch with the finished game. */
export function endShipStatement(db: SqlDatabase, roomId: string): SqlStatement {
  return db.prepare("DELETE FROM ships WHERE room_id = ?").bind(roomId);
}

/** The most ships the public list asks: each is a call to its room, and a Worker request may make only so many. */
const MAX_LISTED = 100;

export class ShipStore {
  constructor(private db: SqlDatabase) {}

  /** Writes a running ship. Writing it again changes nothing. */
  async launched(row: ShipRow): Promise<void> {
    await this.db
      .prepare("INSERT OR IGNORE INTO ships (room_id, language, single_player, seats, launched_at) VALUES (?, ?, ?, ?, ?)")
      .bind(row.roomId, row.language, row.singlePlayer ? 1 : 0, row.seats, row.launchedAt)
      .run();
  }

  /** Removes a ship's row: its game ended without a `games` row (single player without an account), or the sweep. */
  async ended(roomId: string): Promise<void> {
    await endShipStatement(this.db, roomId).run();
  }

  /** Every running ship's room, for the sweep. */
  async roomIds(): Promise<string[]> {
    const { results } = await this.db.prepare("SELECT room_id AS roomId FROM ships").all<{ roomId: string }>();
    return results.map((r) => r.roomId);
  }

  /**
   * Running multiplayer ships, newest first, for the public list (#846). Its own query, apart from the staff's
   * `listMultiplayer`: only the room and the language, never an account, the seats or when it launched.
   */
  async listPublic(): Promise<{ id: string; language: LobbyLanguage | null }[]> {
    const { results } = await this.db
      .prepare("SELECT room_id AS id, language FROM ships WHERE single_player = 0 ORDER BY launched_at DESC, room_id DESC LIMIT ?")
      .bind(MAX_LISTED)
      .all<{ id: string; language: LobbyLanguage | null }>();
    return results;
  }

  /**
   * Running multiplayer ships, newest first, with the signed-in players currently aboard each (#433).
   * Single-player ships are excluded; no roles, character state, chat or logs exist in these tables.
   */
  async listMultiplayer(language?: LobbyLanguage): Promise<RunningMultiplayerShip[]> {
    const langClause = language === undefined ? "" : " AND s.language = ?";
    const binds = language === undefined ? [] : [language];
    const { results: ships } = await this.db
      .prepare(
        `SELECT s.room_id AS roomId, s.language AS language, s.seats AS seats, s.launched_at AS launchedAt
         FROM ships s
         WHERE s.single_player = 0${langClause}
         ORDER BY s.launched_at DESC, s.room_id DESC`,
      )
      .bind(...binds)
      .all<Omit<RunningMultiplayerShip, "players">>();
    if (ships.length === 0) return [];
    const { results: aboard } = await this.db
      .prepare(
        `SELECT a.room_id AS roomId, a.account_id AS accountId, acc.display_name AS displayName
         FROM account_ships a
         JOIN accounts acc ON acc.id = a.account_id
         JOIN ships s ON s.room_id = a.room_id
         WHERE a.ended_at IS NULL AND s.single_player = 0${langClause}
         ORDER BY acc.name_key ASC, a.account_id ASC`,
      )
      .bind(...binds)
      .all<{ roomId: string; accountId: string; displayName: string }>();
    const playersByRoom = new Map<string, StaffRunningShipPlayer[]>();
    for (const row of aboard) {
      const list = playersByRoom.get(row.roomId);
      const player = { accountId: row.accountId, displayName: row.displayName };
      if (list) list.push(player);
      else playersByRoom.set(row.roomId, [player]);
    }
    return ships.map((s) => ({ ...s, players: playersByRoom.get(s.roomId) ?? [] }));
  }
}

/** The store over the Worker's D1 binding. */
export function shipStoreFor(env: { DB: D1Database }): ShipStore {
  return new ShipStore(env.DB);
}
