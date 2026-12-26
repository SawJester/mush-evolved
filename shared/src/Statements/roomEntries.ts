import type { GameState, PlayerState } from "../types.ts";
import { compareRooms, roomsDiffer } from "./mushRooms.ts";
import { Statement, type StatementLine } from "./statement.ts";

/** "Mush have entered A more than B": this whole game, through a door, thrown out and wheeled in included. */
export class RoomEntriesStatement extends Statement {
  override readonly id = "room_entries";

  override available(state: Readonly<GameState>): boolean {
    return roomsDiffer(state, state.mushRooms.entries);
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    return { key: "statementRoomEntries", params: compareRooms(state, state.mushRooms.entries!, truthful) };
  }
}
