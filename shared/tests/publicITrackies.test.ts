import { describe, expect, it } from "vitest";
import { createChannel } from "../src/chat.ts";
import { killPlayer } from "../src/death.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { carriesITrackie } from "../src/items.ts";
import { upgrade } from "../src/normalizeState.ts";
import { PATROL_SHIPS } from "../src/patrol.ts";
import { renameItem } from "../src/rename.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, player, testConfig } from "./support.ts";

// The iTrackie is a public item named after its owner (owner, 2026-12-27, #916).
const config = testConfig({ startInventory: [ITRACKIE_ITEM], startItems: [{ type: "wrench", room: "LABORATORY" }] });

/** p0 and p1 in the lab, each carrying their own iTrackie. */
function lab(): GameState {
  const s = createGame(makeSeats(3), config, 7);
  for (const p of s.players) p.room = "LABORATORY";
  return s;
}

const wrench = (s: GameState) => s.items.find((i) => i.type === "wrench")!.id;
const iTrackieOf = (s: GameState, id: string) => s.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === id)!;
const dropped = () => {
  const s = lab();
  return { s: mustApply(s, "p0", { type: "drop", item: iTrackieOf(s, "p0").id }), id: iTrackieOf(s, "p0").id };
};

describe("the iTrackie is a public item named after its owner", () => {
  it("is created belonging to the player who carries it", () => {
    const s = lab();
    for (const p of s.players) expect(iTrackieOf(s, p.id).at).toEqual({ kind: "player", id: p.id });
  });

  it("dropped, is seen, examined and taken by anyone in the room, named after its owner; still unseen in an inventory", () => {
    const { s, id } = dropped();
    const character = player(s, "p0").character;
    for (const actopi of [true, false]) {
      s.bios.actopi = actopi;
      expect(viewFor(s, "p1").roomItems.find((i) => i.id === id)).toMatchObject({ owner: "p0", ownerCharacter: character });
    }
    const examined = mustApply(s, "p1", { type: "examine", target: { kind: "item", id } });
    expect(examined.log.at(-1)).toMatchObject({ key: "examineItem", params: { item: ITRACKIE_ITEM, owner: character } });
    const taken = mustApply(s, "p1", { type: "take", item: id });
    expect(viewFor(taken, "p1").inventory.map((i) => i.ownerCharacter)).toContain(character);
    expect(JSON.stringify(viewFor(taken, "p2"))).not.toContain(`"${id}"`);
    player(s, "p2").room = "REFECTORY";
    expect(JSON.stringify(viewFor(s, "p2"))).not.toContain(`"${id}"`);
  });

  it("taking and dropping it are public, with lines naming its owner", () => {
    const { s, id } = dropped();
    const back = mustApply(s, "p1", { type: "take", item: id });
    const owner = player(s, "p0").character;
    const lines = back.log.filter((e) => e.key === "dropped" || e.key === "pickedUp");
    expect(lines.map((e) => [e.key, e.visibleTo, e.params])).toEqual([
      ["dropped", "all", { name: owner, item: ITRACKIE_ITEM, owner }],
      ["pickedUp", "all", { name: player(s, "p1").character, item: ITRACKIE_ITEM, owner }],
    ]);
    expect(viewFor(back, "p2").log.filter((e) => e.key === "dropped" || e.key === "pickedUp")).toHaveLength(2);
  });

  it("can't be hidden or renamed", () => {
    const s = lab();
    expect(offered(s, "p0").some((a) => a.type === "hide" && a.item === iTrackieOf(s, "p0").id)).toBe(false);
    const { s: down, id } = dropped();
    expect(offered(down, "p0").some((a) => a.type === "hide" && a.item === id)).toBe(false);
    expect(renameItem(s, "p0", iTrackieOf(s, "p0").id, "Mine")).toMatchObject({ ok: false, error: "cant_rename" });
  });

  it("someone else's gives its carrier nothing: no channels, no tracking (owner, 2026-12-27)", () => {
    let { s, id } = dropped();
    const opened = createChannel(s, "p1", "", ["p0"]);
    if (!opened.ok) throw new Error(opened.error);
    s = opened.state;
    const secret = s.channels.at(-1)!.id;
    s.items = s.items.filter((i) => i !== iTrackieOf(s, "p2"));
    expect(viewFor(s, "p2").readChannels).not.toContain("global");
    const taken = mustApply(s, "p2", { type: "take", item: id });
    expect(viewFor(taken, "p2").chatChannels).toEqual(viewFor(s, "p2").chatChannels);
    expect(viewFor(taken, "p2").readChannels).toEqual(viewFor(s, "p2").readChannels);
    expect(viewFor(taken, "p2").readChannels).not.toContain(secret);
    expect(carriesITrackie(taken, player(taken, "p2"))).toBe(false);
    expect(viewFor(taken, "p2").players).toEqual(viewFor(s, "p2").players);
    expect(viewFor(taken, "p0").chatChannels).not.toContain("global");
  });

  it("carried, drops where its carrier dies, whosever it is; lying elsewhere, stays there", () => {
    const { s, id } = dropped();
    const taken = mustApply(s, "p1", { type: "take", item: id });
    const own = iTrackieOf(taken, "p1").id;
    player(taken, "p1").room = "REFECTORY";
    killPlayer(taken, player(taken, "p1"), "injury");
    for (const i of [id, own]) expect(taken.items.find((x) => x.id === i)!.at).toEqual({ kind: "room", id: "REFECTORY" });
    killPlayer(s, player(s, "p0"), "injury");
    expect(s.items.find((i) => i.id === id)!.at).toEqual({ kind: "room", id: "LABORATORY" });
  });
});

describe("upgradeTo131", () => {
  it("turns `privateTo` into `owner`, and a hack on a player into one on their iTrackie", () => {
    const raw = {
      game: {
        items: [
          { id: "a", type: ITRACKIE_ITEM, at: { kind: "room", id: "LABORATORY" }, privateTo: "p1" },
          { id: "b", type: ITRACKIE_ITEM, at: { kind: "player", id: "p2" } },
          { id: "c", type: "wrench", at: { kind: "player", id: "p2" } },
        ],
        players: [
          { id: "p0", radioHack: { target: "p1", chatSeq: { global: 3 } } },
          { id: "p1", radioHack: { target: "p9", chatSeq: {} } },
          { id: "p2" },
        ],
      },
      overrides: {},
    };
    upgrade(raw as never, 130);
    expect(raw.game.items.map((i) => [i.id, (i as { owner?: string }).owner, "privateTo" in i])).toEqual([
      ["a", "p1", false],
      ["b", "p2", false],
      ["c", undefined, false],
    ]);
    expect(raw.game.players).toEqual([{ id: "p0", radioHack: { item: "a", chatSeq: { global: 3 } } }, { id: "p1" }, { id: "p2" }]);
  });
});

describe("nothing can be dropped or hidden in a patrol ship (owner, 2026-11-25)", () => {
  it("refuses drop and hide while flying", () => {
    const start = lab();
    const s = mustApply(start, "p0", { type: "take", item: wrench(start) });
    player(s, "p0").room = PATROL_SHIPS[0]!.id;
    for (const type of ["drop", "hide"] as const) {
      expect(offered(s, "p0").some((a) => a.type === type)).toBe(false);
      expect(applyAction(s, "p0", { type, item: wrench(s) }).ok).toBe(false);
    }
  });
});
