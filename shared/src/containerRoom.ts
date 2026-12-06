// Where a container is: a room is itself; a player's inventory or a hostile's is wherever its holder stands. A leaf
// module (type imports only), so anything can use it without an import cycle.

import type { Container, GameState, RoomId } from "./types.ts";

/** The room `at` is in, or null when its holder is gone (a removed hostile; a player not found). */
export function containerRoom(state: Readonly<GameState>, at: Readonly<Container>): RoomId | null {
  switch (at.kind) {
    case "room":
      return at.id;
    case "player":
      return state.players.find((p) => p.id === at.id)?.room ?? null;
    case "hostile":
      return state.hostiles.find((h) => h.id === at.id)?.room ?? null;
    default:
      return at satisfies never;
  }
}
