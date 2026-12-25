// The public list of ships to watch (#846), routed by auth.ts after its rate limits.
//
//   GET /api/watch   WatchableShipsResponse: running multiplayer ships old enough to watch, newest first
//
// Anyone may read it, signed in or not; whether they may watch is the room's to say (`GameRoom.spectate`). It holds each
// ship's room, language and day, and the day is the delayed one (`GameRoom.spectatorDay`): nothing here is newer than
// what a spectator of that ship sees, and no player is named.

import type { WatchableShip, WatchableShipsResponse } from "@mush2/shared";
import { json, type JsonResponse } from "./http.ts";
import { failure, logWarn } from "./log.ts";
import type { ShipStore } from "./shipStore.ts";

export interface WatchRouteDeps {
  ships: ShipStore;
  /** `GameRoom.spectatorDay`: null for a ship nobody can watch now. */
  spectatorDay: (roomId: string) => Promise<number | null>;
}

export async function watchableShipsRoute(deps: WatchRouteDeps): Promise<JsonResponse<WatchableShipsResponse>> {
  const listed = await Promise.all(
    (await deps.ships.listPublic()).map(async ({ id, language }): Promise<WatchableShip | null> => {
      try {
        const day = await deps.spectatorDay(id);
        return day === null ? null : { id, language, day };
      } catch (e) {
        // One room that can't answer doesn't take the list down.
        logWarn("spectator_day_failed", { roomId: id, ...failure(e) });
        return null;
      }
    }),
  );
  return json({ ships: listed.filter((s) => s !== null) }, 200);
}
