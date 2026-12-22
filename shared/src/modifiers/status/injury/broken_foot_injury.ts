import { legInjury } from "./legInjury.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

// Broken Foot (owner, 2026-11-22): every room-to-room move costs 1 MP more, -1 max health. Mashed Foot is its upgrade
// (INJURY_UPGRADES, diseases.ts). The MP cost skips a wheelchair user (legInjury.ts).
export const broken_foot_injury = legInjury(STATUS_NUMBERS.broken_foot_injury);
