import type { Modifier } from "../../modifiers.ts";

// Derek's First Time trait (owner, 2026-12-04): the first STT or DTT he takes part in, started by him or by his
// partner, restores all his missing morale (share.ts), and the trait is then removed. It belongs to the body like
// every trait, and works for a Mush Derek too. Shown as the public `first_time` trait status until used (statuses.ts).
// No hooks: share.ts checks for it by id.
export const first_time: Modifier = {};
