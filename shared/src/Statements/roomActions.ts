import type { GameState, PlayerState } from "../types.ts";
import { compareRooms, roomsDiffer } from "./mushRooms.ts";
import { Statement, type StatementLine } from "./statement.ts";

/** "More Mush actions occurred in A than in B": this whole game, the actions `MUSH_ACTIONS` lists. */
export class RoomActionsStatement extends Statement {
  override readonly id = "room_actions";

  override available(state: Readonly<GameState>): boolean {
    return roomsDiffer(state, state.mushRooms.actions);
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    return { key: "statementRoomActions", params: compareRooms(state, state.mushRooms.actions!, truthful) };
  }
}
