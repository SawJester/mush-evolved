// The rebel base ids, with no imports, so the client's art table can use them without loading comms.ts and the rules
// behind it. comms.ts re-exports them.

/**
 * The rebel bases, in the order they call (owner, 2026-10-21: the original's `rebel_center.json` order). Centauri
 * adds strength to expedition fights (expeditions.ts); Wolf gives the crew glory (#544) and nothing else.
 */
export const REBEL_BASES = ["WOLF", "SIRIUS", "CENTAURI", "KALADAAN", "LUYTEN_CETI", "CYGNI"] as const;
export type RebelBaseId = (typeof REBEL_BASES)[number];
