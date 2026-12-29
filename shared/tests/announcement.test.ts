import { describe, expect, it } from "vitest";
import { announceFrom, canAnnounceFrom, MEGAPHONE_ITEM, postAnnouncement, seeAnnouncement } from "../src/announcement.ts";
import { MAX_CHAT_LENGTH } from "../src/chat.ts";
import { addDisease } from "../src/diseases.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor, type ActionResult } from "../src/rules.ts";
import { refreshTitles } from "../src/titles.ts";
import type { GameState } from "../src/types.ts";
import { iTrackieOf, clone, makeSeats, must, player, testConfig } from "./support.ts";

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

describe("general announcements (#393, #581)", () => {
  it("the title holder posts one from any room for 0 AP, into the announcements channel", () => {
    const s = ship();
    const ap = player(s, "p0").ap;
    const next = must(postAnnouncement(s, "p0", "  All hands to the **bridge**  ", "itrackie"));
    expect(next.announcement).toEqual({ id: 1, text: "All hands to the **bridge**", by: "p0", character: player(s, "p0").character, cycle: s.cycle });
    expect(player(next, "p0").ap).toBe(ap);
    const entry = next.chat.at(-1)!;
    expect(entry).toMatchObject({ channel: "announcements", from: "p0", text: "All hands to the **bridge**", announcement: 1 });
    // Ordinary chat never carries the marker.
    expect(next.chat.filter((m) => m.announcement !== undefined)).toHaveLength(1);
  });

  it("splits access by source: Comms Officer on iTrackie, Megaphone on Megaphone, both when carrying both", () => {
    const s = ship();
    expect(s.players.map((p) => announceFrom(s, p))).toEqual([
      { itrackie: true, megaphone: false },
      { itrackie: false, megaphone: false },
      { itrackie: false, megaphone: false },
      { itrackie: false, megaphone: false },
    ]);
    expect(error(postAnnouncement(s, "p0", "hi", "megaphone"))).toBe("cant_announce");
    expect(error(postAnnouncement(s, "p1", "hi", "itrackie"))).toBe("cant_announce");
    expect(error(postAnnouncement(s, "p1", "hi", "megaphone"))).toBe("cant_announce");
    expect(viewFor(s, "p1").announceFrom).toEqual({ itrackie: false, megaphone: false });
    expect(viewFor(s, "p0").announceFrom).toEqual({ itrackie: true, megaphone: false });

    // A Comms Officer carrying a Megaphone gets both sources and both post the same way.
    const both = clone(s);
    giveMegaphone(both, "p0");
    expect(viewFor(both, "p0").announceFrom).toEqual({ itrackie: true, megaphone: true });
    const viaTrackie = must(postAnnouncement(both, "p0", "from trackie", "itrackie"));
    expect(viaTrackie.announcement).toMatchObject({ id: 1, text: "from trackie", by: "p0" });
    const viaMega = must(postAnnouncement(viaTrackie, "p0", "from mega", "megaphone"));
    expect(viaMega.announcement).toMatchObject({ id: 2, text: "from mega", by: "p0" });

    // A hack of a working Com center in your room grants iTrackie access.
    const hacked = clone(s);
    player(hacked, "p1").room = "COMMAND_CENTER";
    player(hacked, "p1").hackedEquipment = [COM_CENTER];
    expect(announceFrom(hacked, player(hacked, "p1"))).toEqual({ itrackie: true, megaphone: false });
    must(postAnnouncement(hacked, "p1", "hacked", "itrackie"));

    // The freeHacking cheat grants iTrackie access.
    const cheat = clone(s);
    player(cheat, "p2").cheats.push("freeHacking");
    expect(must(postAnnouncement(cheat, "p2", "cheat", "itrackie")).announcement?.by).toBe("p2");

    // A Megaphone in the inventory, Mush included: posted under the author's own name, not used up, only via megaphone.
    const mega = clone(s);
    giveMegaphone(mega, "p3");
    expect(announceFrom(mega, player(mega, "p3"))).toEqual({ itrackie: false, megaphone: true });
    expect(error(postAnnouncement(mega, "p3", "nope", "itrackie"))).toBe("cant_announce");
    const posted = must(postAnnouncement(mega, "p3", "trust me", "megaphone"));
    expect(posted.announcement).toMatchObject({ by: "p3" });
    expect(posted.items.some((i) => i.type === MEGAPHONE_ITEM && i.at.kind === "player" && i.at.id === "p3")).toBe(true);
    must(postAnnouncement(posted, "p3", "again", "megaphone"));

    // On the floor it grants nothing: dropping or losing it removes access.
    const dropped = clone(mega);
    dropped.items.find((i) => i.id === "mega-p3")!.at = { kind: "room", id: "LABORATORY" };
    expect(canAnnounceFrom(dropped, player(dropped, "p3"), "megaphone")).toBe(false);
    expect(error(postAnnouncement(dropped, "p3", "x", "megaphone"))).toBe("cant_announce");
  });

  it("iTrackie source needs a working iTrackie; Megaphone works without an iTrackie (Mush included)", () => {
    const s = ship();
    giveMegaphone(s, "p1");
    giveMegaphone(s, "p3");
    const without = clone(s);
    without.items = without.items.filter((i) => i.type !== ITRACKIE_ITEM);
    // Comms Officer without an iTrackie cannot announce from iTrackie.
    expect(announceFrom(without, player(without, "p0"))).toEqual({ itrackie: false, megaphone: false });
    expect(error(postAnnouncement(without, "p0", "hello", "itrackie"))).toBe("cant_announce");
    // Their own on the floor of their room works (owner, 2026-12-28).
    const floor = clone(s);
    iTrackieOf(floor, "p0")!.at = { kind: "room", id: player(floor, "p0").room };
    must(postAnnouncement(floor, "p0", "hello", "itrackie"));
    // Nor from someone else's (owner, 2026-12-27, #916).
    const stolen = clone(s);
    for (const i of stolen.items) if (i.type === ITRACKIE_ITEM) i.at = { kind: "player", id: i.owner === "p2" ? "p0" : "p2" };
    expect(announceFrom(stolen, player(stolen, "p0")).itrackie).toBe(false);
    // Megaphone carriers (human and Mush) still announce without an iTrackie.
    for (const id of ["p1", "p3"]) {
      expect(announceFrom(without, player(without, id))).toEqual({ itrackie: false, megaphone: true });
      expect(must(postAnnouncement(without, id, "loud and clear", "megaphone")).announcement?.by).toBe(id);
    }
    // Broken iTrackie blocks iTrackie source, not Megaphone.
    const broken = clone(s);
    for (const i of broken.items) if (i.type === ITRACKIE_ITEM) i.broken = true;
    expect(announceFrom(broken, player(broken, "p0"))).toEqual({ itrackie: false, megaphone: false });
    expect(announceFrom(broken, player(broken, "p1"))).toEqual({ itrackie: false, megaphone: true });
    must(postAnnouncement(broken, "p1", "still works", "megaphone"));
  });

  it("the Megaphone is implemented now", () => {
    expect(ITEM_TYPES[MEGAPHONE_ITEM]?.notImplemented).toBeUndefined();
  });

  it("a mute player can't post from either source", () => {
    const s = ship();
    giveMegaphone(s, "p1");
    for (const id of ["p0", "p1"]) addDisease(s, player(s, id), "torn_tongue_injury");
    expect(announceFrom(s, player(s, "p0"))).toEqual({ itrackie: false, megaphone: false });
    expect(announceFrom(s, player(s, "p1"))).toEqual({ itrackie: false, megaphone: false });
    expect(error(postAnnouncement(s, "p0", "hello", "itrackie"))).toBe("cant_speak");
    expect(error(postAnnouncement(s, "p1", "hello", "megaphone"))).toBe("cant_speak");
  });

  it("the dead and the comatose can't post", () => {
    const s = ship();
    giveMegaphone(s, "p0");
    player(s, "p0").alive = false;
    expect(error(postAnnouncement(s, "p0", "hi", "itrackie"))).toBe("cant_announce");
    expect(error(postAnnouncement(s, "p0", "hi", "megaphone"))).toBe("cant_announce");
    const coma = ship();
    giveMegaphone(coma, "p0");
    player(coma, "p0").statusCycles.coma = 2;
    expect(error(postAnnouncement(coma, "p0", "hi", "itrackie"))).toBe("cant_announce");
    expect(error(postAnnouncement(coma, "p0", "hi", "megaphone"))).toBe("cant_announce");
  });

  it("text follows chat's limits; illegal attempts leave the state unchanged", () => {
    const s = ship();
    const before = clone(s);
    expect(error(postAnnouncement(s, "p0", "   ", "itrackie"))).toBe("empty_message");
    expect(error(postAnnouncement(s, "p0", "x".repeat(MAX_CHAT_LENGTH + 1), "itrackie"))).toBe("message_too_long");
    expect(error(postAnnouncement(s, "p1", "nope", "itrackie"))).toBe("cant_announce");
    expect(error(seeAnnouncement(s, "p1", 1))).toBe("nothing_to_acknowledge");
    expect(s).toEqual(before);
  });

  it("a new one replaces the last, and it survives a title change and its author's death", () => {
    const s = ship();
    giveMegaphone(s, "p2");
    const first = must(postAnnouncement(s, "p0", "first", "itrackie"));
    const second = must(postAnnouncement(first, "p2", "second", "megaphone"));
    expect(second.announcement).toMatchObject({ id: 2, text: "second", by: "p2" });
    expect(second.chat.filter((m) => m.announcement !== undefined).map((m) => m.announcement)).toEqual([1, 2]);

    const third = must(postAnnouncement(second, "p0", "third", "itrackie"));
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
    const next = must(postAnnouncement(s, "p0", "hello crew", "itrackie"));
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
    const replaced = must(postAnnouncement(seen, "p0", "update", "itrackie"));
    expect(error(seeAnnouncement(replaced, "p3", 1))).toBe("nothing_to_acknowledge");
    must(seeAnnouncement(replaced, "p3", 2));
  });

  it("a deaf player still gets its chat entry", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), "damaged_ears_injury");
    const next = must(postAnnouncement(s, "p0", "listen up", "itrackie"));
    expect(viewFor(next, "p1").readChannels).toContain("announcements");
    expect(next.players[1]!.unheard).toBeUndefined();
    expect(viewFor(next, "p1").chat.some((m) => m.announcement === 1)).toBe(true);
  });

  it("the view carries only the announcement's fields, and each seat only its own seen mark", () => {
    const s = must(seeAnnouncement(must(postAnnouncement(ship(), "p0", "secret-free", "itrackie")), "p1", 1));
    const view = viewFor(s, "p2");
    expect(Object.keys(view.announcement!).sort()).toEqual(["by", "character", "cycle", "id", "text"]);
    expect(JSON.stringify(view.players)).not.toContain("announcementSeen");
    expect(view.you.announcementSeen).toBeUndefined();
  });

  it("goes through the protocol and replays", () => {
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: "hi", source: "itrackie" }))).toEqual({ type: "announce", text: "hi", source: "itrackie" });
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: "hi", source: "megaphone" }))).toEqual({ type: "announce", text: "hi", source: "megaphone" });
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: "hi" }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: "hi", source: "other" }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "announce", text: 5, source: "itrackie" }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "seeAnnouncement", id: 2 }))).toEqual({ type: "seeAnnouncement", id: 2 });
    expect(parseGameMessage(JSON.stringify({ type: "seeAnnouncement", id: -1 }))).toBeNull();
    const s = ship();
    const posted = must(applyInput(s, { type: "announce", by: "p0", text: "replayed", source: "itrackie" }));
    expect(posted.announcement?.text).toBe("replayed");
    expect(must(applyInput(posted, { type: "seeAnnouncement", by: "p1", id: 1 })).players[1]!.announcementSeen).toBe(1);
  });
});
