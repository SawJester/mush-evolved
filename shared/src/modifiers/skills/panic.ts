import type { Modifier } from "../../modifiers.ts";
import { shipAlertTotal } from "../../reports.ts";
import type { GameState } from "../../types.ts";

// Skill "panic" (owner, 2026-12-08): at a cycle change's refill, `panic.bonusAp` AP and `panic.bonusMp` MP more while
// the ship-wide alert bar holds `panic.minAlerts` or more alerts (`shipAlertTotal`: hunters, hostiles, fires, broken
// equipment, broken doors, gravity and the Sol link), whatever the holder sees. Counted at the refill, before this
// cycle change's incidents and hunter waves. Kept on becoming Mush, like every skill.
const panicking = (state: Readonly<GameState>) => shipAlertTotal(state) >= state.config.panic.minAlerts;

export const panic: Modifier = {
  skillStats: { refillAp: "skill_panic_ap_gained", refillMp: "skill_panic_mp_gained" },
  apPerCycle: (gain, _player, state) => (panicking(state) ? gain + state.config.panic.bonusAp : gain),
  mpPerCycle: (gain, _player, state) => (panicking(state) ? gain + state.config.panic.bonusMp : gain),
};
