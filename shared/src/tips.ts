// Tips for new players (#351): short, dismissable advice the client shows from the player's own view. Pure, and computed
// on the client like `legalIn`, so a tip can only use what the player already has. A tip names an action here only when
// it is in `view.actions`; for other rooms it names places from the fixed ship map (situation.ts), never live state
// there. Tips only state implemented rules. Their triggers are their own, not the bots' (server/src/bots/goals).

import { PATROL_INTERFACE } from "./patrol.ts";
import type { RebelBaseId } from "./rebelBases.ts";
import { isActiveSignal } from "./signals.ts";
import { nearest, roomsWith, doorCount } from "./situation.ts";
import { CHARACTER_SKILLS, SKILL_SLOTS, hasSkill } from "./skills.ts";
import type { PlayerView, RoomId } from "./types.ts";

export const TIP_IDS = [
  "doublePress",
  "neronProjects",
  "rebelSignal",
  "solLink",
  "hunters",
  "hurt",
  "eat",
  "boardIcarus",
  "spacesuit",
  "dirty",
  "rest",
  "noMp",
  "fuelTravel",
  "fuelLeaveOrbit",
  "welcome",
] as const;
/**
 * Tips the client raises from how the player is using it rather than from the view, so `tipsFor` never returns them:
 * `doublePress` (web/src/pressMode.ts) when a new player's presses keep arming buttons without firing them.
 */
export const CLIENT_TIPS: ReadonlySet<TipId> = new Set<TipId>(["doublePress"]);
export type TipId = (typeof TIP_IDS)[number];

/** A tip that applies now, with what its text needs. `room` and `doors` name the nearest place to go (0 doors: here). */
export interface Tip {
  id: TipId;
  room?: RoomId;
  doors?: number;
  /** welcome: whether End cycle is offered (single player), else the text points at the countdown. */
  endCycle?: boolean;
  /** hunters: whether this player has Pilot or can still pick it, so patrol ships are an option too. */
  pilot?: boolean;
  /** hunters (when `pilot` is true): nearest bay with a patrol ship, and doors to cross (0: here). */
  patrolRoom?: RoomId;
  patrolDoors?: number;
  /** rebelSignal: the base to decode first. */
  rebel?: RebelTip;
}

export interface RebelTip {
  base: RebelBaseId;
  /** How much of its signal is decoded (percent). */
  progress: number;
  cyclesLeft: number;
  /** Whether the link with Sol, which decoding needs, is up. */
  linked: boolean;
}

interface TipDef {
  id: TipId;
  /** Higher shows first when several apply. */
  priority: number;
  /**
   * Shown until dismissed once, rather than coming back each time its situation does: for tips whose situation never
   * ends (welcome).
   */
  once?: true;
  /** `terminal`: the type of the terminal whose window the player has open, if any. */
  applies(view: PlayerView, terminal?: string): Omit<Tip, "id"> | null;
}

/** HP at or under which the hurt tip shows: half of the starting 14, the same line bots ask for healing at. */
export const TIP_HURT_HP = 7;
/** AP at or under which the rest tip shows. */
export const TIP_REST_AP = 1;
/** Cycles at 0 satiety after which the eat tip shows, ahead of Hungry, which costs HP. */
export const TIP_EAT_AFTER_CYCLES = 16;
/** Projects on offer from which the projects tip shows: a full batch, `project.offerCount` in the config (a test keeps them equal). */
export const TIP_PROJECTS_OFFERED = 3;

/** The nearest of `rooms` with its distance, or just {} when none can be reached (the text then names no room). */
function place(view: PlayerView, rooms: readonly RoomId[]): Omit<Tip, "id"> {
  const room = nearest(view, rooms)[0];
  return room === undefined ? {} : { room, doors: doorCount(view, room)! };
}

/** Whether this player has the Pilot skill or can still pick it. */
function canBePilot(view: PlayerView): boolean {
  return (
    hasSkill(view.you, "pilot") ||
    (view.you.skills.length < SKILL_SLOTS && (CHARACTER_SKILLS[view.you.character].includes("pilot") || view.you.cheats.includes("anySkill")))
  );
}

/** In a room with a fuel tank, awake, while the ship isn't already travelling. */
function byFuelTank(view: PlayerView): boolean {
  if (view.statuses.includes("comatose") || view.navigation.traveling || view.launched !== null) return false;
  return view.roomEquipment.some((e) => e.type === "FUEL_TANK");
}

/** The rebel base to decode first: of those transmitting, the one lost soonest. None without Comms Officer access. */
function urgentRebel(view: PlayerView): RebelTip | null {
  const signals = view.comms.terminal?.signals ?? [];
  const transmitting = signals.filter((s) => s.kind === "rebel" && isActiveSignal(s));
  const [first] = transmitting.sort((a, b) => a.endsAt - b.endsAt);
  if (!first?.rebel) return null;
  const { base, progress } = first.rebel;
  const cyclesLeft = Math.max(0, first.endsAt - view.cycle);
  return { base, progress, cyclesLeft, linked: view.comms.linked };
}

const TIPS: readonly TipDef[] = [
  {
    id: "neronProjects",
    priority: 100,
    // While NERON's core's window is open. Not when the last, short batch is on offer: the text gives the full batch's numbers.
    applies: (view, terminal) => (terminal === "NERON_CORE" && Object.keys(view.relay.projects).length >= TIP_PROJECTS_OFFERED ? {} : null),
  },
  {
    id: "rebelSignal",
    // Over solLink: a rebel base's signal is lost for good when its time runs out, and the text covers the link too.
    priority: 110,
    applies(view, terminal) {
      if (terminal !== "COM_CENTER") return null;
      const rebel = urgentRebel(view);
      return rebel && { rebel };
    },
  },
  {
    id: "solLink",
    priority: 100,
    // While the Com center's window is open. The text names only what needs the link: merchants and minigames don't.
    applies: (view, terminal) => (terminal === "COM_CENTER" && !view.comms.linked ? {} : null),
  },
  {
    id: "hunters",
    priority: 90,
    applies(view) {
      if (view.hunters.count <= 0) return null;
      const pilot = canBePilot(view);
      const turret = place(view, roomsWith(view, ["TURRET_COMMAND"]));
      if (!pilot) return { ...turret, pilot: false };
      const bay = place(view, roomsWith(view, [PATROL_INTERFACE]));
      return {
        ...turret,
        pilot: true,
        ...(bay.room === undefined ? {} : { patrolRoom: bay.room, patrolDoors: bay.doors }),
      };
    },
  },
  {
    id: "hurt",
    priority: 80,
    applies: (view) => (view.you.hp <= TIP_HURT_HP ? place(view, ["SICK_BAY"]) : null),
  },
  {
    id: "eat",
    priority: 70,
    applies(view) {
      if (view.statuses.includes("full_belly") || view.you.role !== "human") return null;
      const since = view.you.satietyZeroSince;
      const hungry = view.statuses.includes("hungry") || (view.you.satiety === 0 && since !== null && view.cycle - since >= TIP_EAT_AFTER_CYCLES);
      return hungry ? place(view, roomsWith(view, ["KITCHEN", "COFFEE_DISPENSER"])) : null;
    },
  },
  {
    id: "boardIcarus",
    priority: 65,
    // Only when Board the Icarus is currently offered: in the bay, orbiting an unexplored planet, not yet aboard.
    applies: (view) => (view.actions.some((o) => o.action.type === "board_icarus" && o.lacks.length === 0) ? {} : null),
  },
  {
    id: "spacesuit",
    priority: 65,
    // In the Icarus Bay while orbiting an unexplored planet without a working spacesuit: `board_icarus` is absent only
    // because the planet has no Oxygen sector (`boardRefusal` checks explored/lost/travel before `no_spacesuit`).
    applies(view) {
      if (view.you.ready || view.you.boardedIcarus || view.statuses.includes("comatose") || view.launched !== null) return null;
      if (!view.navigation.orbiting || view.navigation.traveling) return null;
      if (!view.roomEquipment.some((e) => e.type === "ICARUS_COMMAND" && !e.out)) return null;
      if (view.actions.some((o) => o.action.type === "board_icarus")) return null;
      if (view.players.filter((p) => p.boarded).length >= view.icarusSeats) return null;
      if (view.inventory.some((i) => i.type === "space_suit" && !i.broken)) return null;
      return {};
    },
  },
  {
    id: "dirty",
    priority: 60,
    // Only once dirt actually stands in the way: an action here is refused for it.
    applies: (view) => (view.statuses.includes("dirty") && view.actions.some((o) => o.lacks.includes("clean")) ? place(view, roomsWith(view, ["SHOWER"])) : null),
  },
  {
    id: "rest",
    priority: 50,
    applies(view) {
      if (view.you.ap > TIP_REST_AP || view.you.lyingIn !== undefined || view.you.ap >= view.maxAp) return null;
      const beds = roomsWith(view, ["BED"]);
      return beds.length > 0 ? place(view, beds) : null;
    },
  },
  {
    id: "noMp",
    priority: 40,
    applies: (view) => (view.you.mp < view.movement.mpPerMove ? {} : null),
  },
  {
    id: "fuelTravel",
    priority: 20,
    // By a fuel tank in deep space: travel burns all the loaded fuel, so load exactly the planet's distance.
    applies: (view) => (byFuelTank(view) && !view.navigation.orbiting ? {} : null),
  },
  {
    id: "fuelLeaveOrbit",
    priority: 20,
    // By a fuel tank in orbit: leaving orbit burns 1 fuel (`navigation.leaveOrbit.fuel`), whatever is loaded.
    applies: (view) => (byFuelTank(view) && view.navigation.orbiting ? {} : null),
  },
  {
    id: "welcome",
    priority: 10,
    once: true,
    applies: (view) => ({ endCycle: view.actions.some((o) => o.action.type === "ready") }),
  },
];

/** Tips shown until dismissed once (`TipDef.once`); the others come back when their situation does. */
export const ONCE_TIPS: ReadonlySet<TipId> = new Set(TIPS.filter((t) => t.once).map((t) => t.id));

/**
 * Every tip that applies to this view, highest priority first. None for the dead or once the game is over. `terminal`
 * is the type of the terminal whose window the player has open, if any.
 */
export function tipsFor(view: PlayerView, terminal?: string): Tip[] {
  if (!view.you.alive || view.phase !== "playing") return [];
  return [...TIPS]
    .sort((a, b) => b.priority - a.priority)
    .flatMap((def) => {
      const found = def.applies(view, terminal);
      return found ? [{ id: def.id, ...found }] : [];
    });
}
