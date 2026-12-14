import { describe, expect, it } from "vitest";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { arriveMerchant } from "../src/merchants.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { applyAction, createGame, viewFor, type ActionResult } from "../src/rules.ts";
import { findSignal, type Signal } from "../src/signals.ts";
import { shareTrade } from "../src/sharedTrades.ts";
import type { GameState } from "../src/types.ts";
import { giveITrackies, makeSeats, must, player, testConfig } from "./support.ts";

const TERMINAL = "COMMAND_CENTER:COM_CENTER";

const error = (r: ActionResult): string => {
  if (r.ok) throw new Error("expected a failure");
  return r.error;
};

/** Four players on the bridge; p0 is the Comms Officer. Merchants arrive only when a test calls `arriveMerchant`. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig({ bios: { crazyChance: 0 }, merchants: { arrivalChance: 0 } }), 7);
  for (const p of s.players) p.room = "COMMAND_CENTER";
  s.titles.comms_officer = "p0";
  return giveITrackies(s);
}

/** A transport with two known deals. */
function hailing(s: GameState): Signal {
  const m = arriveMerchant(s, "transport");
  m.merchant!.deals = [
    { give: [{ kind: "fuel", count: 1 }], receive: [{ kind: "item", item: "oxy_capsule", count: 2 }] },
    { give: [{ kind: "crew", count: 2 }], receive: [{ kind: "pilgred", count: 1 }], skill: "diplomat" },
  ];
  return m;
}

/** A ship whose merchant p0 has contacted. */
function contacted(): { s: GameState; id: string } {
  const s = ship();
  const id = hailing(s).id;
  return { s: must(applyAction(s, "p0", { type: "contact_signal", equipment: TERMINAL, signal: id })), id };
}

const shared = (s: GameState) => s.chat.filter((m) => m.channel === "comms" && m.trade);

describe("sharing merchant trades", () => {
  it("posts the merchant's name and every deal to Comms chat, naming the sharer", () => {
    const { s, id } = contacted();
    const next = must(shareTrade(s, "p0", id));
    const [message] = shared(next);
    expect(message!.from).toBeNull();
    expect(message!.system).toEqual({ key: "tradeShared", params: { name: player(next, "p0").character } });
    expect(message!.trade).toEqual({
      name: { key: "signals.names.merchant.transport" },
      deals: findSignal(s, id)!.merchant!.deals,
    });
    // A copy: changing the signal later leaves the message as shared.
    expect(message!.trade!.deals).not.toBe(findSignal(next, id)!.merchant!.deals);
    expect(shared(s)).toEqual([]);
  });

  it("reaches Comms feature readers who can't see the signals, and is free", () => {
    const { s, id } = contacted();
    expect(viewFor(s, "p1").comms.terminal?.signals).toBeUndefined();
    const next = must(shareTrade(s, "p0", id));
    expect(player(next, "p0").ap).toBe(player(s, "p0").ap);
    expect(viewFor(next, "p1").chat.some((m) => m.trade)).toBe(true);
  });

  it("is offered only to the officer at the Com center with an iTrackie", () => {
    const { s, id } = contacted();
    expect(viewFor(s, "p0").canShareTrades).toBe(true);
    expect(viewFor(s, "p1").canShareTrades).toBe(false);
    expect(error(shareTrade(s, "p1", id))).toBe("trade_share_forbidden");

    const away = structuredClone(s);
    player(away, "p0").room = "FRONT_CORRIDOR";
    expect(viewFor(away, "p0").canShareTrades).toBe(false);
    expect(error(shareTrade(away, "p0", id))).toBe("trade_share_forbidden");

    const bare = structuredClone(s);
    bare.items = bare.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p0"));
    expect(viewFor(bare, "p0").canShareTrades).toBe(false);
    expect(error(shareTrade(bare, "p0", id))).toBe("trade_share_forbidden");

    const dead = structuredClone(s);
    player(dead, "p0").alive = false;
    expect(error(shareTrade(dead, "p0", id))).toBe("trade_share_forbidden");
  });

  it("needs a merchant in orbit that was contacted", () => {
    const s = ship();
    const id = hailing(s).id;
    expect(error(shareTrade(s, "p0", id))).toBe("trade_share_forbidden");
    expect(error(shareTrade(s, "p0", "signal-99"))).toBe("trade_share_forbidden");
    const refused = must(applyAction(contacted().s, "p0", { type: "refuse_signal", equipment: TERMINAL, signal: id }));
    expect(error(shareTrade(refused, "p0", id))).toBe("trade_share_forbidden");
  });

  it("replays from a shareTrade input and parses from the wire", () => {
    const { s, id } = contacted();
    const replayed = must(applyInput(s, { type: "shareTrade", by: "p0", signal: id }));
    expect(shared(replayed).length).toBe(1);
    expect(parseGameMessage(JSON.stringify({ type: "shareTrade", signal: id, deals: [] }))).toEqual({ type: "shareTrade", signal: id });
    expect(parseGameMessage(JSON.stringify({ type: "shareTrade", signal: 3 }))).toBeNull();
  });
});
