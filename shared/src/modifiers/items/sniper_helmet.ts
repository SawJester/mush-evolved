import type { Modifier } from "../../modifiers.ts";
import { aimFactor } from "./aim.ts";

// Item "sniper_helmet" (owner, 2026-12-05): carried and working, each one multiplies shot accuracy by `config.sniperHelmet`
// (x1.1 turret and patrol ship shots, x1.33 non-melee weapon attacks). Every helmet carried applies again
// (`ItemType.modifier.stacks`), and it stacks with the NCC lens.
export const sniper_helmet_item: Modifier = {
  actionSucessRate: (chance, ctx) => chance * aimFactor(ctx.state.config.sniperHelmet, ctx),
};
