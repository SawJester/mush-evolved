import { describe, expect, it } from "vitest";
import { postAnnouncement } from "../src/announcement.ts";
import { isNeronMessage, neronAnnounce, sendChat } from "../src/chat.ts";
import { addDisease } from "../src/diseases.ts";
import { killPlayer } from "../src/death.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { DEFAULT_CONFIG } from "../src/index.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { ANNOUNCEMENTS_CHANNEL, type GameState } from "../src/types.ts";
import { makeSeats, must, nextCycle, nextDay, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

const config = noCharacterModifiers(testConfig({ startInventory: [ITRACKIE_ITEM] }));

function ship(): GameState {
  return withoutDrugs(createGame(makeSeats(4), config, 1));
}

const dropITrackie = (s: GameState, id: string) => {
  s.items = s.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === id));
};

const announced = (s: GameState, id: string) => viewFor(s, id).chat.filter((m) => m.channel === ANNOUNCEMENTS_CHANNEL).map((m) => m.system?.key ?? m.text);

describe("the Announcements channel (#581)", () => {
  it("holds every NERON line and general announcement; global keeps none of them", () => {
    // A full-rules ship (hunters, incidents, fires, deaths) over several days.
    let s = createGame(makeSeats(8), DEFAULT_CONFIG, 3);
    s = must(postAnnouncement(s, s.titles.comms_officer!, "Report to the bridge", "itrackie"));
    for (let cycle = 0; cycle < 32 && s.phase === "playing"; cycle++) s = nextCycle(s);
    const neron = s.chat.filter((m) => m.system && isNeronMessage(m.system.key));
    expect(neron.length).toBeGreaterThan(1);
    expect(neron.every((m) => m.channel === ANNOUNCEMENTS_CHANNEL)).toBe(true);
    expect(s.chat.filter((m) => m.announcement !== undefined).map((m) => m.channel)).toEqual([ANNOUNCEMENTS_CHANNEL]);
    expect(s.chat.some((m) => m.channel === "global" && (m.announcement !== undefined || (m.system && isNeronMessage(m.system.key))))).toBe(false);
  });

  it("is read like global chat: with an iTrackie or dead, not without one or while comatose", () => {
    const s = ship();
    player(s, "p2").role = "human";
    neronAnnounce(s, "shieldBreach");
    dropITrackie(s, "p1");
    killPlayer(s, player(s, "p2"), "injury");
    player(s, "p3").comaUntil = s.cycle + 2;
    expect(viewFor(s, "p0").readChannels).toContain(ANNOUNCEMENTS_CHANNEL);
    expect(announced(s, "p0")).toContain("shieldBreach");
    expect(viewFor(s, "p1").readChannels).not.toContain(ANNOUNCEMENTS_CHANNEL);
    expect(announced(s, "p1")).toEqual([]);
    expect(viewFor(s, "p2").readChannels).toContain(ANNOUNCEMENTS_CHANNEL);
    expect(announced(s, "p2")).toContain("diedHuman");
    expect(viewFor(s, "p3").readChannels).not.toContain(ANNOUNCEMENTS_CHANNEL);
  });

  it("a comatose player permanently misses what is posted during the coma", () => {
    const s = ship();
    player(s, "p1").comaUntil = s.cycle + 1;
    neronAnnounce(s, "shieldBreach");
    const woke = nextDay(s);
    expect(announced(woke, "p1")).not.toContain("shieldBreach");
    expect(announced(woke, "p0")).toContain("shieldBreach");
  });

  it("reaches deaf players: announcements are read, not heard", () => {
    let s = ship();
    addDisease(s, player(s, "p1"), "destroyed_ears_injury");
    neronAnnounce(s, "plantDiseased");
    s = must(postAnnouncement(s, s.titles.comms_officer!, "All hands", "itrackie"));
    const deaf = s.titles.comms_officer === "p1" ? "p2" : "p1";
    if (deaf === "p2") addDisease(s, player(s, "p2"), "destroyed_ears_injury");
    s = must(postAnnouncement(s, s.titles.comms_officer!, "Again", "itrackie"));
    expect(announced(s, deaf)).toEqual(expect.arrayContaining(["plantDiseased", "Again"]));
  });

  it("refuses chat from anyone, the living, the dead and the Comms Officer alike", () => {
    const s = ship();
    killPlayer(s, player(s, "p2"), "injury");
    for (const id of ["p0", "p1", "p2", s.titles.comms_officer!]) {
      expect(viewFor(s, id).chatChannels).not.toContain(ANNOUNCEMENTS_CHANNEL);
      expect(sendChat(s, id, ANNOUNCEMENTS_CHANNEL, "hello")).toEqual({ ok: false, error: "cant_post" });
    }
  });
});
