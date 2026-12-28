// What a player can do now: the legal actions, and the ones shown disabled with what they lack. Pure, like rules.ts,
// which re-exports the public names; never import rules.ts here (it would make an import cycle).

import { ACTIONS, type ActionDef } from "./actions.ts";
import { ARACK_AROUND, AT_CAPACITY, BROKEN, CEASEFIRE, COOLDOWN, CREW_LOCK, DIRTY, EXPLORED, ICARUS_LOST, IN_PRESELECTION, NO_DEBRIS, NO_SPACE, NO_SPACESUIT, PASIPHAE_INTACT, REACTOR_BROKEN, RING_TAPPED, SPORES_FULL, TRAVEL_UNDERWAY, TRAVELING } from "./actions/action.ts";
import { ANTISOCIAL } from "./actions/bond.ts";
import { NOT_ALONE, NOT_BONDED, SHARED_TODAY } from "./actions/share.ts";
import { GERMAPHOBE } from "./actions/caress.ts";
import { DRUG_TAKEN, FULL_BELLY } from "./actions/consume.ts";
import { NOT_IN_NEXUS } from "./actions/start_project_session.ts";
import { IMMUNE } from "./actions/remove_spore.ts";
import { FEW_FRAGMENTS } from "./actions/compute_eden.ts";
import { LIST_PRINTED, MUSH_NOT_SELECTED } from "./actions/print_list.ts";
import { LISTENED_TODAY, NOT_YOUR_SONG } from "./actions/listen_jukebox.ts";
import { NO_OUTPUT_TUBE } from "./actions/tube_transfer.ts";
import { CAMERA_BROKEN, NO_OTHER_CAMERA } from "./actions/watch.ts";
import { withItemsFrozen } from "./modifiers.ts";
import { isComatose } from "./statuses.ts";
import { isCurseId, withoutCurses } from "./curses.ts";
import { emptyResources } from "./resources.ts";
import { findPlayer } from "./helpers.ts";
import { CHRONIC_VERTIGO, commandId, interfaceId, PATROL_SHIPS } from "./patrol.ts";
import type {
  Action,
  GameState,
  ActionOption,
  PlayerId,
  PlayerState,
} from "./types.ts";

/** Alive, not done for the cycle, and the game is running. */
export function canAct(state: Readonly<GameState>, p: Readonly<PlayerState>): boolean {
  return p.alive && !p.ready && state.phase === "playing";
}

export function legalActions(state: GameState, playerId: PlayerId): Action[] {
  const p = findPlayer(state, playerId);
  if (!p || !canAct(state, p)) return [];
  const defs: ActionDef<Action>[] = isComatose(p) ? [ACTIONS.ready] : (Object.values(ACTIONS) as ActionDef<Action>[]);
  return withItemsFrozen(() => defs.flatMap((def) => def.candidates(state, p).filter((a) => def.check(state, p, a) === null)));
}

const UNAFFORDABLE_REASONS = new Set<string>([
  "cant_afford",
  NO_SPACE,
  COOLDOWN,
  AT_CAPACITY,
  SPORES_FULL,
  RING_TAPPED,
  DIRTY,
  NO_DEBRIS,
  PASIPHAE_INTACT,
  REACTOR_BROKEN,
  ARACK_AROUND,
  // Owner, 2026-11-22: Take off, the Icarus launch and Land on planet show disabled for a grounded player (patrol.ts, `groundedBy`).
  CHRONIC_VERTIGO,
  TRAVEL_UNDERWAY,
  CEASEFIRE,
]);

/** Board the Icarus and Take off show disabled on a fully explored planet or a lost Icarus (owner, 2026-11-19), not hidden. */
const ICARUS_ACTIONS = new Set<Action["type"]>(["board_icarus", "icarus_takeoff"]);

const isUnaffordableReason = (action: Action, refused: string | null): refused is string =>
  refused !== null &&
  (UNAFFORDABLE_REASONS.has(refused) ||
    ((action.type === "hack" || action.type === "take_oxygen") && refused === IN_PRESELECTION) ||
    (action.type === "bond" && refused === ANTISOCIAL) ||
    (action.type === "stt" && refused === NOT_BONDED) ||
    ((action.type === "stt" || action.type === "dtt") && (refused === SHARED_TODAY || refused === NOT_ALONE)) ||
    (action.type === "listen_jukebox" && (refused === NOT_YOUR_SONG || refused === LISTENED_TODAY)) ||
    (action.type === "caress" && refused === GERMAPHOBE) ||
    (action.type === "consume" && (refused === FULL_BELLY || refused === DRUG_TAKEN)) ||
    (action.type === "remove_spore" && refused === IMMUNE) ||
    (action.type === "compute_eden" && refused === FEW_FRAGMENTS) ||
    (ICARUS_ACTIONS.has(action.type) && (refused === EXPLORED || refused === ICARUS_LOST)) ||
    // Take off shows disabled under the crew lock, the patrol one while the ship travels, the Icarus one without a spacesuit (owner, 2026-12-05).
    ((action.type === "takeoff" || action.type === "icarus_takeoff") && refused === CREW_LOCK) ||
    (action.type === "takeoff" && refused === TRAVELING) ||
    (action.type === "icarus_takeoff" && refused === NO_SPACESUIT) ||
    // A broken iTrackie you could hack (owner, 2026-12-27).
    (action.type === "radio_piracy_item" && refused === BROKEN) ||
    (action.type === "print_list" && (refused === MUSH_NOT_SELECTED || refused === LIST_PRINTED || refused === BROKEN)) ||
    (action.type === "summon" && refused === "not_in_plan_room") ||
    // Start session shows disabled at an auxiliary terminal (owner, 2026-12-26).
    (action.type === "start_project_session" && refused === NOT_IN_NEXUS) ||
    (action.type === "tube_transfer" && refused === NO_OUTPUT_TUBE) ||
    // Watch shows disabled with a broken camera here or none elsewhere; its picker lists the other broken ones (#713).
    (action.type === "watch" && (refused === BROKEN || refused === CAMERA_BROKEN || refused === NO_OTHER_CAMERA)));

/** The player as they know themselves: without their curses, which only their odds would otherwise show. */
const unaware = (p: PlayerState): PlayerState => (p.modifiers.some(isCurseId) ? { ...p, modifiers: withoutCurses(p.modifiers) } : p);

/** What landing the ship `takeoff` names would cost this player once out in it, alone: nobody in the bay affects the price. */
function landApAfter(state: GameState, p: PlayerState, takeoff: Extract<Action, { type: "takeoff" }>): number {
  const ship = PATROL_SHIPS.find((s) => interfaceId(s) === takeoff.equipment)!; // offered, so it exists
  const pilot = { ...p, room: ship.id };
  const flying = { ...state, players: state.players.map((o) => (o.id === p.id ? pilot : o)) };
  return ACTIONS.land.cost(flying, pilot, { type: "land", equipment: commandId(ship) }).ap;
}

function actionOption(state: GameState, p: PlayerState, def: ActionDef<Action>, a: Action, lacks: ActionOption["lacks"]): ActionOption {
  const cost = def.cost(state, p, a);
  return {
    action: a,
    cost,
    ...(cost.paidBy && { apWithoutPoint: def.cost(state, { ...p, resources: emptyResources() }, a).ap }),
    ...(a.type === "takeoff" && { landAp: landApAfter(state, p, a) }),
    chance: def.chance(state, p, a),
    // Shown as if uncursed: the odds would give your own curse away (curses.ts).
    dirt: def.dirtChanceMods(state, unaware(p), a),
    injury: def.injuryChanceMods(state, unaware(p), a),
    tags: [...def.tagsFor(state, a)],
    lacks,
  };
}

function unaffordableOption(state: GameState, p: PlayerState, def: ActionDef<Action>, a: Action, refused: string): ActionOption {
  const option = actionOption(state, p, def, a, []);
  const { cost } = option;
  option.lacks = [
    ...(refused === IN_PRESELECTION ? (["preselection"] as const) : []),
    ...(refused === NO_DEBRIS ? (["debris"] as const) : []),
    ...(refused === PASIPHAE_INTACT ? (["pasiphae"] as const) : []),
    ...(refused === REACTOR_BROKEN ? (["reactor"] as const) : []),
    ...(refused === ARACK_AROUND ? (["arack"] as const) : []),
    ...(refused === EXPLORED ? (["explored"] as const) : []),
    ...(refused === ICARUS_LOST ? (["icarusLost"] as const) : []),
    ...(refused === CHRONIC_VERTIGO ? (["vertigo"] as const) : []),
    ...(refused === CREW_LOCK ? (["crewLock"] as const) : []),
    ...(refused === TRAVELING ? (["traveling"] as const) : []),
    ...(refused === NO_SPACESUIT ? (["spacesuit"] as const) : []),
    ...(refused === MUSH_NOT_SELECTED ? (["mushNotSelected"] as const) : []),
    ...(refused === LIST_PRINTED ? (["listPrinted"] as const) : []),
    ...(refused === BROKEN ? (["broken"] as const) : []),
    ...(refused === ANTISOCIAL ? (["antisocial"] as const) : []),
    ...(refused === NOT_BONDED ? (["notBonded"] as const) : []),
    ...(refused === SHARED_TODAY ? (["sharedToday"] as const) : []),
    ...(refused === NOT_ALONE ? (["notAlone"] as const) : []),
    ...(refused === GERMAPHOBE ? (["germaphobe"] as const) : []),
    ...(refused === FULL_BELLY ? (["fullBelly"] as const) : []),
    ...(refused === DRUG_TAKEN ? (["drugTaken"] as const) : []),
    ...(refused === IMMUNE ? (["immune"] as const) : []),
    ...(refused === NOT_YOUR_SONG ? (["notYourSong"] as const) : []),
    ...(refused === LISTENED_TODAY ? (["listenedToday"] as const) : []),
    ...(refused === FEW_FRAGMENTS ? (["fragments"] as const) : []),
    ...(refused === TRAVEL_UNDERWAY ? (["travelUnderway"] as const) : []),
    ...(refused === "not_in_plan_room" ? (["notInPlanRoom"] as const) : []),
    ...(refused === NOT_IN_NEXUS ? (["notInNexus"] as const) : []),
    ...(refused === DIRTY ? (["clean"] as const) : []),
    ...(refused === NO_SPACE ? (["space"] as const) : []),
    ...(refused === COOLDOWN ? (["cooldown"] as const) : []),
    ...(refused === AT_CAPACITY ? (["capacity"] as const) : []),
    ...(refused === SPORES_FULL ? (["sporesFull"] as const) : []),
    ...(refused === RING_TAPPED ? (["ringTapped"] as const) : []),
    ...(refused === NO_OUTPUT_TUBE ? (["noOutputTube"] as const) : []),
    ...(refused === CEASEFIRE ? (["ceasefire"] as const) : []),
    ...(refused === CAMERA_BROKEN ? (["cameraBroken"] as const) : []),
    ...(refused === NO_OTHER_CAMERA ? (["noOtherCamera"] as const) : []),
    ...(p.ap < cost.ap ? (["ap"] as const) : []),
    ...(p.mp < cost.mp ? (["mp"] as const) : []),
  ];
  if (refused === COOLDOWN) option.cooldown = def.cooldownLeft(state, p, a);
  return option;
}

/**
 * Actions that fail only on cost (`cant_afford`), on room in the inventory (`NO_SPACE`), on a cooldown (`COOLDOWN`), on a shared limit (`AT_CAPACITY`), on being dirty (`DIRTY`) or, for Collect scrap, on no debris (`NO_DEBRIS`) or the Pasiphae still existing (`PASIPHAE_INTACT`), or for Travel and turns on a broken reactor (`REACTOR_BROKEN`), or for Travel and Leave orbit on an Arack around (`ARACK_AROUND`), or for Print THE List before selection, after the print or on a broken tabulator, with the cost and what falls
 * short. For showing them disabled.
 * Moves are left out: an unaffordable move has no cost to report, and doors aren't action buttons.
 */
export function unaffordableActions(state: GameState, playerId: PlayerId): ActionOption[] {
  const p = findPlayer(state, playerId);
  if (!p || !canAct(state, p) || isComatose(p)) return [];
  return Object.values(ACTIONS).flatMap((def: ActionDef<Action>) =>
    def.candidates(state, p).flatMap((a): ActionOption[] => {
      if (a.type === "move") return [];
      const refused = def.check(state, p, a);
      return isUnaffordableReason(a, refused) ? [unaffordableOption(state, p, def, a, refused)] : [];
    }),
  );
}

/** Both legal and unaffordable action options in a single pass over `ACTIONS`, keeping legal options before unaffordable ones. */
export function viewActionOptions(state: GameState, p: PlayerState): ActionOption[] {
  if (!canAct(state, p)) return [];
  const legal: ActionOption[] = [];
  const unaffordable: ActionOption[] = [];
  const defs: ActionDef<Action>[] = isComatose(p) ? [ACTIONS.ready] : (Object.values(ACTIONS) as ActionDef<Action>[]);
  for (const def of defs) {
    for (const a of def.candidates(state, p)) {
      const refused = def.check(state, p, a);
      if (refused === null) {
        legal.push(actionOption(state, p, def, a, []));
      } else if (a.type !== "move" && isUnaffordableReason(a, refused)) {
        unaffordable.push(unaffordableOption(state, p, def, a, refused));
      }
    }
  }
  return [...legal, ...unaffordable];
}
