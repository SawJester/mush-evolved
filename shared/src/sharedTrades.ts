// ---- Shared merchant trades -------------------------------------------------------
// Sharing a merchant's deals in the Comms feature, after the NERON project share (sharedProjects.ts): at the Com
// center, a living player with Comms Officer access and an iTrackie posts the deals of a merchant they have contacted,
// in one press. Nothing is editable, there is no note, and nothing is pinned: it is a chat message carrying the
// merchant's name and its deals (`ChatMessage.trade`), as they stand when shared. Like chat, this is not an Action.

import { chatChannels, pushChat } from "./chat.ts";
import { comTerminalsHere } from "./comms.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { isActiveMerchant } from "./merchants.ts";
import { findSignal, type Signal, signalName } from "./signals.ts";
import { hasTitleAccess } from "./titles.ts";
import type { DeepReadonly, GameState, PlayerId, PlayerState, SharedTrade } from "./types.ts";

/**
 * Whether this player may share merchants' deals at all now: alive at a Com center with Comms Officer access (who
 * alone sees the deals) and with what opens the Comms feature (an iTrackie, or the rebel base's brain probes).
 */
export const canShareTrades = (state: Readonly<GameState>, player: Readonly<PlayerState>): boolean =>
  player.alive &&
  comTerminalsHere(state, player).length > 0 &&
  hasTitleAccess(state, player, "comms_officer") &&
  chatChannels(state, player).includes("comms");

/** Whether this signal's deals can be shared: a merchant still in orbit that has been contacted, so its deals are on the screen. */
export const isShareableTrade = (signal: Readonly<Signal> | undefined): signal is Signal =>
  !!signal && isActiveMerchant(signal) && !!signal.merchant && signal.feed.length > 0;

/** A deep copy of a shared trade (for the card a share posts, and for views). */
export function copySharedTrade(trade: DeepReadonly<SharedTrade>): SharedTrade {
  return {
    name: { key: trade.name.key, ...(trade.name.params && { params: { ...trade.name.params } }) },
    deals: trade.deals.map((deal) => ({
      give: deal.give.map((a) => ({ ...a })),
      receive: deal.receive.map((a) => ({ ...a })),
      ...(deal.skill && { skill: deal.skill }),
    })),
  };
}

/** The card a share of `signal` posts: its name and every deal, as they stand. */
export const tradeShare = (signal: Readonly<Signal>): SharedTrade => copySharedTrade({ name: signalName(signal), deals: signal.merchant!.deals });

/** Posts merchant `signalId`'s deals to the Comms feature as a message with the deal cards. Free. */
export function shareTrade(state: GameState, playerId: PlayerId, signalId: string): ActionResult {
  const p = findPlayer(state, playerId);
  const signal = findSignal(state, signalId);
  if (!p || !canShareTrades(state, p) || !isShareableTrade(signal)) return fail("trade_share_forbidden");
  const next = cloneState(state);
  pushChat(next, "comms", { from: null, isBot: false, text: "", system: { key: "tradeShared", params: { name: p.character } }, trade: tradeShare(signal) });
  return { ok: true, state: next };
}
