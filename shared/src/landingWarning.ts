// The landing warning (#832): a pilot about to spend the AP they need to land is asked to confirm first. For the client
// only: the server accepts the action either way, and bots never see it. Every number comes from the player's own view;
// nothing here prices an action.

import { ACTIONS } from "./actions.ts";
import type { Action, ActionOption, PlayerView } from "./types.ts";

/** What the dialog says: the AP the action would leave, what landing costs, and about how many cycles until it is affordable. */
export interface LandingWarning {
  left: number;
  landing: number;
  cycles: number;
}

/** These end the flight (a ship on a planet docks itself; an ejected player never lands), so they never warn. */
const ENDS_FLIGHT: ReadonlySet<Action["type"]> = new Set<Action["type"]>(["land", "land_on_planet", "eject"]);

const isTimed = (action: Action): boolean => ACTIONS[action.type].timed;

/** What the player has left to pay with, as the actions ahead are counted. */
interface Purse {
  ap: number;
  points: PlayerView["you"]["resources"];
}

/** The offer `action` was made from: every field equal, except text the player fills in (offered empty). */
function offerOf(options: readonly ActionOption[], action: Action): ActionOption | undefined {
  const sent = action as Record<string, unknown>;
  return options.find((o) => Object.entries(o.action).every(([key, value]) => value === "" || JSON.stringify(sent[key]) === JSON.stringify(value)));
}

/** The AP `option` would take from `purse`: none while a skill point still pays for it. */
function apPrice(purse: Readonly<Purse>, { cost, apWithoutPoint }: ActionOption): number {
  if (!cost.paidBy) return cost.ap;
  return purse.points[cost.paidBy] > 0 ? 0 : (apWithoutPoint ?? cost.ap);
}

/**
 * Whether doing `action` would leave a pilot with less AP than landing costs them: in flight, any action that costs AP;
 * aboard the Daedalus, only a patrol ship's or the Pasiphae's takeoff. Null for no warning. What is under way and queued
 * is paid first, and so is `sent`: actions sent that the view doesn't show yet. An action ahead that can't be paid is
 * dropped by the server, so it takes nothing. Counts the action under way as unpaid (`config.action.resolveAt` "end").
 */
export function landingWarning(view: Pick<PlayerView, "actions" | "you" | "config">, action: Action, sent: readonly Action[] = []): LandingWarning | null {
  if (ENDS_FLIGHT.has(action.type)) return null;
  const option = offerOf(view.actions, action);
  if (!option) return null;
  const landing = action.type === "takeoff" ? option.landAp : view.actions.find((o) => o.action.type === "land")?.cost.ap;
  if (landing === undefined) return null;

  const { you } = view;
  const purse: Purse = { ap: you.ap, points: { ...you.resources } };
  // Untimed actions (a shot) happen at once, ahead of the queue.
  const ahead = [...sent.filter((a) => !isTimed(a)), ...(you.current ? [you.current.action] : []), ...you.queue, ...sent.filter(isTimed)];
  let landed = false;
  for (const earlier of ahead) {
    if (landed && isTimed(earlier)) continue; // paid once back aboard
    const offer = offerOf(view.actions, earlier);
    if (!offer) continue; // no longer possible: it will be dropped
    const price = apPrice(purse, offer);
    if (price > purse.ap) continue;
    if (ENDS_FLIGHT.has(earlier.type)) {
      // A timed action waits until the flight is over; an untimed one is paid first, and could cost the landing its AP.
      if (isTimed(action)) return null;
      landed = true;
      continue;
    }
    purse.ap -= price;
    const { paidBy } = offer.cost;
    if (paidBy && purse.points[paidBy] > 0) purse.points[paidBy] -= 1;
  }

  const price = apPrice(purse, option);
  if (price <= 0) return null;
  const left = Math.max(0, purse.ap - price);
  if (left >= landing) return null;
  return { left, landing, cycles: Math.ceil((landing - left) / view.config.apPerCycle) };
}
