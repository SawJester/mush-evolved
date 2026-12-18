import { Action } from "./action.ts";
import { logPublic } from "../log.ts";
import type { GameState, PlayerState } from "../types.ts";

export type EndCeasefireActionData = { type: "end_ceasefire" };

/**
 * Ends the Ceasefire this body started (owner, 2026-12-17): free and instant, from any room, while it is still active.
 * Ownership is the body's `ceasefireRoom` (like `ceasefireUsed`, it stays with the body on Transfer), so nobody can
 * end another Diplomat's Ceasefire. Public line in the ceasefire's room.
 */
export class EndCeasefireAction extends Action<EndCeasefireActionData> {
  override instant = true;

  constructor() {
    super("end_ceasefire");
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): EndCeasefireActionData[] {
    return activeRoom(state, player) === null ? [] : [{ type: "end_ceasefire" }];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    return activeRoom(state, player) === null ? "no_ceasefire" : null;
  }

  override apply(state: GameState, player: PlayerState): void {
    const room = player.ceasefireRoom!; // checked, so it is set and active
    delete state.ceasefires[room];
    delete player.ceasefireRoom;
    logPublic(state, room, "ceasefireEnded", { name: player.character });
  }
}

function activeRoom(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
  const room = player.ceasefireRoom;
  return room !== undefined && (state.ceasefires[room] ?? 0) > 0 ? room : null;
}
