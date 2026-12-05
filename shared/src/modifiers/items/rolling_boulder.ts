import { dayOf } from "../../helpers.ts";
import type { Modifier } from "../../modifiers.ts";

// Item "rolling_boulder" (owner, 2026-12-05): carried and working, each one adds `config.rollingBoulder.extraMpPerConversion`
// (1) MP to every AP-to-MP conversion on an even cycle of the day (C2, C4, C6, C8). Stacks (`ItemType.modifier.stacks`),
// and with the scooter and Sprinter. Still capped at max MP.
export const rolling_boulder_item: Modifier = {
  movement: (rules, _player, state) =>
    dayOf(state).cycleOfDay % 2 === 0 ? { ...rules, mpPerConversion: rules.mpPerConversion + state.config.rollingBoulder.extraMpPerConversion } : rules,
};
