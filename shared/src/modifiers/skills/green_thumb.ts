import type { Modifier } from "../../modifiers.ts";

// Skill "green_thumb" (the original's Main Verte). Reworked 2026-12-15 (owner): it no longer gives hydropots when picked
// (the ship starts with 2 more instead). Its effects live where they apply: the graft head start
// (`config.greenThumb.graftHeadStart`, #438) in actions/graft.ts; oxygen outside the garden and the sick-plant recovery
// roll (`config.greenThumb.recoverChance`) in botany.ts.
export const green_thumb: Modifier = {};
