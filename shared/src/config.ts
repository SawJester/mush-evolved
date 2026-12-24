import { CHEAT_ROOM, cheatRoomEquipment } from "./cheatRoom.ts";
import { CORE_CONFIG } from "./config/core.ts";
import { TRAITS_CONFIG } from "./config/traits.ts";
import { ACTIONS_CONFIG } from "./config/actions.ts";
import { MUSH_CONFIG } from "./config/mush.ts";
import { SKILLS_CONFIG } from "./config/skills.ts";
import { CREATURES_CONFIG } from "./config/creatures.ts";
import { COMBAT_CONFIG } from "./config/combat.ts";
import { SPACE_CONFIG } from "./config/space.ts";
import { PROJECTS_CONFIG } from "./config/projects.ts";
import { INCIDENTS_CONFIG } from "./config/incidents.ts";
import { ITEMS_CONFIG } from "./config/items.ts";
import { BOTANY_CONFIG } from "./config/botany.ts";
import { EXPEDITION_CONFIG } from "./config/expedition.ts";
import { SHIP_SETUP_CONFIG } from "./config/shipSetup.ts";
import { DISEASES_CONFIG } from "./config/diseases.ts";
import { GLORY_CONFIG } from "./config/glory.ts";
import { deepFreeze } from "./helpers.ts";
import type { ConfigOverrides, GameConfig, GameState, PreselectionRules, PublicConfig } from "./types.ts";

export { SHIP_ROOMS } from "./config/shipSetup.ts";

/**
 * The standard game's numbers, put together from the files in `config/`, one per game area. Each top-level key lives
 * in exactly one of them (config.test.ts checks), and the `GameConfig` annotation catches a key that is in none.
 */
export const DEFAULT_CONFIG: GameConfig = deepFreeze({
  ...CORE_CONFIG,
  ...TRAITS_CONFIG,
  ...ACTIONS_CONFIG,
  ...MUSH_CONFIG,
  ...SKILLS_CONFIG,
  ...CREATURES_CONFIG,
  ...COMBAT_CONFIG,
  ...SPACE_CONFIG,
  ...PROJECTS_CONFIG,
  ...INCIDENTS_CONFIG,
  ...ITEMS_CONFIG,
  ...BOTANY_CONFIG,
  ...EXPEDITION_CONFIG,
  ...SHIP_SETUP_CONFIG,
  ...DISEASES_CONFIG,
  ...GLORY_CONFIG,
});

/** A multiplayer ship's pre-selection (docs/rules/rules-design.md, "Joining and Mush selection", decided 2026-10-13). */
export const PRESELECTION: PreselectionRules = {
  // Owner, 2026-10-25 (#228): 16 seats, the standard setup's; the 4-seat cap is lifted.
  seats: 16,
  // Owner, 2026-10-24 (#202): the calendar day 3's last cycle, so a ship launched late in a GMT day gets less time.
  endsOn: { day: 3, cycle: DEFAULT_CONFIG.cyclesPerDay },
  // Owner, 2026-12-13 (#714): players inactive a full cycle are kicked from day 3, cycle 2 until the deadline.
  inactiveKickFrom: { day: 3, cycle: 2 },
  mushCount: "auto",
  twoMushAbove: 8,
  minPlayers: 3,
};

/**
 * A game's config: `DEFAULT_CONFIG` with its overrides on top (types/config.ts). The keys are copied one by one, so
 * unknown keys in a stored object are ignored, never spread. Runs on every load, so live games pick up balance changes.
 * Deep-frozen like `DEFAULT_CONFIG`: clones share `state.config`, so nothing may write to it.
 */
export function resolveConfig(o: ConfigOverrides = {}): GameConfig {
  const p = o.preselection;
  return deepFreeze({
    ...DEFAULT_CONFIG,
    ...(o.mushCount !== undefined && { mushCount: o.mushCount }),
    ...(o.manualCycles !== undefined && { manualCycles: o.manualCycles }),
    ...(o.instantExpeditions !== undefined && { instantExpeditions: o.instantExpeditions }),
    ...(o.cycleHours !== undefined && { cycleHours: o.cycleHours, cyclesPerDay: 24 / o.cycleHours }),
    ...(o.sharedSpots !== undefined && { sharedSpots: o.sharedSpots }),
    ...(o.setupId !== undefined && { setupId: o.setupId }),
    // The cheat room has no doors, so no route reaches it (#170).
    ...(o.cheatRoom && { cheatRoom: true, rooms: { ...DEFAULT_CONFIG.rooms, [CHEAT_ROOM]: [] }, equipment: { ...DEFAULT_CONFIG.equipment, [CHEAT_ROOM]: cheatRoomEquipment() } }),
    ...(p && { preselection: { seats: p.seats, endsOn: { day: p.endsOn.day, cycle: p.endsOn.cycle }, inactiveKickFrom: { day: p.inactiveKickFrom.day, cycle: p.inactiveKickFrom.cycle }, mushCount: p.mushCount ?? "auto", twoMushAbove: p.twoMushAbove, minPlayers: p.minPlayers } }),
  });
}

/** Base config numbers exposed on every view (`PlayerView.config`). */
export function publicConfigView(state: Readonly<GameState>): PublicConfig {
  return {
    heavyMpPenalty: state.config.heavy.mpPenalty,
    actionQueueCap: state.config.action.queueCap,
    sharedSpots: state.config.sharedSpots,
    setupId: state.config.setupId,
    returnToSolAp: state.config.pilgred.returnCost.ap,
    edenAp: state.config.pilgred.edenCost.ap,
    turnAp: state.config.navigation.turn.cost.ap,
    travelAp: state.config.navigation.travel.cost.ap,
    leaveOrbitAp: state.config.navigation.leaveOrbit.cost.ap,
    xylophAp: state.config.comms.xyloph.cost.ap,
    merchantDealAp: state.config.merchants.deal.cost.ap,
    missionApGranted: state.config.commanderMission.apGranted,
    researchSpoilChance: state.config.research.spoilChance,
    researchAssayMarks: [...state.config.research.assayMarks],
    researchAp: state.config.research.cost.ap,
    projectAp: state.config.project.cost.ap,
    pilgredAp: state.config.pilgred.cost.ap,
    hullRepairAp: state.config.hullRepair.cost.ap,
    turretAp: state.config.turrets.cost.ap,
    takeoffAp: state.config.patrol.takeoff.cost.ap,
    landAp: state.config.patrol.land.cost.ap,
    apPerCycle: state.config.apPerCycle,
    patrolShotAp: state.config.patrol.shot.cost.ap,
    showerAp: state.config.shower.cost.ap,
    lieDownAp: state.config.lieDown.cost.ap,
    waterAp: state.config.botany.water.cost.ap,
    sowAp: state.config.botany.sow.cost.ap,
    cookAp: state.config.cook.cost.ap,
    scanAp: state.config.astro.scan.cost.ap,
    astrophysicistScanDiscount: state.config.astrophysicist.scanApDiscount,
    analyzeAp: state.config.astro.analyze.cost.ap,
    orbitAnalyzeAp: state.config.astro.analyze.orbitCost.ap,
    contactSolAp: state.config.comms.sol.cost.ap,
    rebelAp: state.config.comms.rebel.cost.ap,
    neronAp: state.config.comms.neron.cost.ap,
    gardenRoom: state.config.botany.gardenRoom,
    cyclesPerDay: state.config.cyclesPerDay,
    seats: state.config.preselection?.seats ?? state.players.length,
    planSlotsPerPlan: state.config.plans.slotsPerPlan,
    planExpiryDays: state.config.plans.expiryDays,
  };
}
