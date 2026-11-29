import { describe, expect, it } from "vitest";
import { canAnnounce, MEGAPHONE_ITEM, postAnnouncement, seeAnnouncement } from "../src/announcement.ts";
import { MAX_CHAT_LENGTH } from "../src/chat.ts";
import { addDisease } from "../src/diseases.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor, type ActionResult } from "../src/rules.ts";
import { refreshTitles } from "../src/titles.ts";
import type { GameState } from "../src/types.ts";
import { clone, makeSeats, must, player, testConfig } from "./support.ts";

const COM_CENTER = "COMMAND_CENTER:COM_CENTER";

/** Four players in the laboratory; p0 is Comms Officer, p3 is Mush. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig({ startInventory: [ITRACKIE_ITEM] }), 11);
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.role = "human";
    delete p.announcementSeen;
  }
  player(s, "p3").role = "mush";
  for (const id of Object.keys(s.titles) as (keyof typeof s.titles)[]) s.titles[id] = null;
  s.titles.comms_officer = "p0";
  return s;
}

const error = (r: ActionResult): string => {
  if (r.ok) throw new Error("expected a failure");
  return r.error;
};

const giveMegaphone = (s: GameState, id: string) => s.items.push({ id: `mega-${id}`, type: MEGAPHONE_ITEM, at: { kind: "player", id } });

describe("general announcements (#393)", () => {
  it("the title holder posts one from any room for 0 AP, into global chat", () => {
    const s = ship();
    const ap = player(s, "p0").ap;
    const next = must(postAnnouncement(s, "p0", "  All hands to the **bridge**  "));
    expect(next.announcement).toEqual({ id: 1, text: "All hands to the **bridge**", by: "p0", character: player(s, "p0").character, cycle: s.cycle });
    expect(player(next, "p0").ap).toBe(ap);
    const entry = next.chat.at(-1)!;
    expect(entry).toMatchObject({ channel: "global", from: "p0", text: "All hands to the **bridge**", announcement: 1 });
    // Ordinary chat never carries the marker.
    expect(next.chat.filter((m) => m.announcement !== undefined)).toHaveLength(1);
  });

  it("only title access or a carried Megaphone grants it; a Mush may post", () => {
    const s = ship();
    expect(s.players.map((p) => canAnnounce(s, p))).toEqual([true, false, false, false]);
    expect(error(postAnnouncement(s, "p1", "hi"))).toBe("cant_announce");
    expect(viewFor(s, "p1").canAnnounce).toBe(false);
    expect(viewFor(s, "p0").canAnnounce).toBe(true);

    // A hack of a working Com center in your room.
    const hacked = clone(s);
    player(hacked, "p1").room = "COMMAND_CENTER";
    player(hacked, "p1").hackedEquipment = [COM_CENTER];
    expect(canAnnounce(hacked, player(hacked, "p1"))).toBe(true);
    must(postAnnouncement(hacked, "p1", "hacked"));

    // The freeHacking cheat.
    const cheat = clone(s);
    player(cheat, "p2").cheats.push("freeHacking");
    expect(must(postAnnouncement(cheat, "p2", "cheat")).announcement?.by).toBe("p2");

    // A Megaphone in the inventory, Mush included: posted under the author's own name, and not used up.
    const mega = clone(s);
    giveMegaphone(mega, "p3");
    const posted = must(postAnnouncement(mega, "p3", "trust me"));
    expect(posted.announcement).toMatchObject({ by: "p3" });
    expect(posted.items.some((i) => i.type === MEGAPHONE_ITEM && i.at.kind === "player" && i.at.id === "p3")).toBe(true);
    must(postAnnouncement(posted, "p3", "again"));

    // On the floor it grants nothing: dropping or losing it removes access.
    const dropped = clone(mega);
    dropped.items.find((i) => i.id === "mega-p3")!.at = { kind: "room", id: "LABORATORY" };
    expect(canAnnounce(dropped, player(dropped, "p3"))).toBe(false);
    expect(error(postAnnouncement(dropped, "p3", "x"))).toBe("cant_announce");
  });

  it("needs a working iTrackie in the inventory, title or Megaphone", () => {
    const s = ship();
    giveMegaphone(s, "p1");
    const without = clone(s);
    without.items = without.items.filter((i) => i.type !== ITRACKIE_ITEM);
    for (const id of ["p0", "p1"]) {
      expect(canAnnounce(without, player(without, id))).toBe(false);
      expect(error(postAnnouncement(without, id, "hello"))).toBe("cant_announce");
    }
    const broken = clone(s);
    for (const i of broken.items) if (i.type === ITRACKIE_ITEM) i.broken = true;
    expect(canAnnounce(broken, player(broken, "p0"))).toBe(false);
    expect(canAnnounce(s, player(s, "p0"))).toBe(true);
    expect(canAnnounce(s, player(s, "p1"))).toBe(true);
  });

  it("the Megaphone is implemented now", () => {
    expect(ITEM_TYPES[MEGAPHONE_ITEM]?.notImplemented).toBeUndefined();
  });

  it("a mute player can't post, title or Megaphone", () => {
    const s = ship();
    giveMegaphone(s, "p1");
    for (const id of ["p0", "p1"]) addDisease(s, player(s, id), "torn_tongue_injury");
    for (const id of ["p0", "p1"]) {
      expect(canAnnounce(s, player(s, id))).toBe(false);
      expect(error(postAnnouncement(s, id, "hello"))).toBe("cant_speak");
    }
  });

  it("the dead and the comatose can't post", () => {
    const s = ship();
    player(s, "p0").alive = false;
    expect(error(postAnnouncement(s, "p0", "hi"))).toBe("cant_announce");
    const coma = ship();
    player(coma, "p0").comaUntil = coma.cycle + 2;
    expect(error(postAnnouncement(coma, "p0", "hi"))).toBe("cant_announce");
  });

  it("text follows chat's limits; illegal attempts leave the state unchanged", () => {
    const s = ship();
    const before = clone(s);
    expect(error(postAnnouncement(s, "p0", "   "))).toBe("empty_message");
    expect(error(postAnnouncement(s, "p0", "x".repeat(MAX_CHAT_LENGTH + 1)))).toBe("message_too_long");
    expect(error(postAnnouncement(s, "p1", "nope"))).toBe("cant_announce");
    expect(error(seeAnnouncement(s, "p1", 1))).toBe("nothing_to_acknowledge");
    expect(s).toEqual(before);
  });

  it("a new one replaces the last, and it survives a title change and its author's death", () => {
    const s = ship();
    giveMegaphone(s, "p2");
    const first = must(postAnnouncement(s, "p0", "first"));
    const second = must(postAnnouncement(first, "p2", "second"));
    expect(second.announcement).toMatchObject({ id: 2, text: "second", by: "p2" });
    expect(second.chat.filter((m) => m.announcement !== undefined).map((m) => m.announcement)).toEqual([1, 2]);

    const third = must(postAnnouncement(second, "p0", "third"));
    player(third, "p0").alive = false;
    refreshTitles(third);
    expect(third.titles.comms_officer).not.toBe("p0");
    expect(third.announcement).toMatchObject({ id: 3, by: "p0", character: player(third, "p0").character });
    expect(viewFor(third, "p1").announcement?.text).toBe("third");
  });

  it("the pop-up shows once per announcement to everyone but the author, the dead and those without an iTrackie included", () => {
    const s = ship();
    player(s, "p2").alive = false;
    s.items = s.items.filter((i) => !(i.at.kind === "player" && i.at.id === "p1"));
    const next = must(postAnnouncement(s, "p0", "hello crew"));
    expect(viewFor(next, "p0").you.announcementSeen).toBe(1);
    for (const id of ["p1", "p2", "p3"]) {
      const view = viewFor(next, id);
      expect(view.announcement?.id).toBe(1);
      expect(view.you.announcementSeen).toBeUndefined();
    }
    const seen = must(seeAnnouncement(next, "p1", 1));
    expect(viewFor(seen, "p1").you.announcementSeen).toBe(1);
    expect(error(seeAnnouncement(seen, "p1", 1))).toBe("nothing_to_acknowledge");
    // An old id can't be marked.
    const replaced = must(postAnnouncement(seen, "p0", "update"));
    expect(error(seeAnnouncement(replaced, "p3", 1))).toBe("nothing_to_acknowledge");
    must(seeAnnouncement(replaced, "p3", 2));
  });

  it("a deaf player still gets its chat entry", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), "damaged_ears_injury");
    const next = must(postAnnouncement(s, "p0", "listen up"));
    expect(viewFor(next, "p1").readChannels).toContain("global");
    expect(next.players[1]!.unheard).toBeUndefined();
    expect(viewFor(next, "p1").chat.some((m) => m.announcement === 1)).toBe(true);
  });

  it("the view carries only the announcement's fields, and each seat only its own seen mark", () => {
    const s = must(seeAnnouncement(must(postAnnouncement(ship(), "p0", "secret-free")), "p1", 1));
    const view = viewFor(s, "p2");
    expect(Object.keys(view.announcement!).sort()).toEqual(["by", "character", "cycle", "id", "text"]);
    expect(JSON.stringify(view.players)).not.toContain("announcementSeen");
    expect(view.you.announcementSeen).toBeUndefined();
  });

  it("goes through the protocol and replays", () => {
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: "hi" }))).toEqual({ type: "announce", text: "hi" });
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: 5 }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "seeAnnouncement", id: 2 }))).toEqual({ type: "seeAnnouncement", id: 2 });
    expect(parseGameMessage(JSON.stringify({ type: "seeAnnouncement", id: -1 }))).toBeNull();
    const s = ship();
    const posted = must(applyInput(s, { type: "announce", by: "p0", text: "replayed" }));
    expect(posted.announcement?.text).toBe("replayed");
    expect(must(applyInput(posted, { type: "seeAnnouncement", by: "p1", id: 1 })).players[1]!.announcementSeen).toBe(1);
  });
});
