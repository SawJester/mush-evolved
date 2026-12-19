// Fairy Rings (Mush skill Mycelium Spirit, `mycellium_spirit`; owner, 2026-11-25).
// A Mush with the skill grows one ring per mind in their current room (`grow_fairy_ring`, 0 AP and 2 spores). Each ring
// raises the faction's daily spore cap by 1 (`sporesPerDay`; owner, 2026-12-19). Once a day, one Mush may
// draw a spore from it (`tap_fairy_ring`): no dirt, counted in that daily cap, and no Myco-alarm. Rings
// are invisible to humans; a living Mush sees only whether their own room has one (`PlayerView.roomFairyRing`). A ring
// never vanishes: its creator's death, cure, Epigenetics or Transfer all leave it (owner, 2026-12-19).

import type { FairyRing, GameState, RoomId } from "./types.ts";

/** The Fairy Ring in `room`, if any (one per room at most). */
export function fairyRingIn(state: Readonly<GameState>, room: RoomId): Readonly<FairyRing> | undefined {
  return state.fairyRings.find((ring) => ring.room === room);
}

