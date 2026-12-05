import type { Modifier } from "../../modifiers.ts";
import { aimFactor } from "./aim.ts";

// Item "ncc_lens" (owner, 2026-11-24): carried, it multiplies shot accuracy by `config.nccLens` (x1.1 turret and patrol
// ship shots, x1.33 non-melee weapon attacks). Once however many are carried (`ItemType.modifier.stacks` false); stacks
// with the sniper helmet.
export const ncc_lens_item: Modifier = {
  actionSucessRate: (chance, ctx) => chance * aimFactor(ctx.state.config.nccLens, ctx),
};
