import { describe, expect, it } from "vitest";
import { pushChat } from "../src/chat.ts";
import { logPrivate } from "../src/log.ts";
import { swapMinds } from "../src/mind.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { canWatch, watchTargets } from "../src/spectator.ts";
import { spectatorReader, spectatorSearchResults, spectatorViewFor } from "../src/spectatorView.ts";
import { GRAVEYARD_CHANNEL, MUSH_CHANNEL } from "../src/types/chat.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

/** p0 and p1 Mush, p2 and p3 human; p0 dead. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig(), 5);
  for (const p of s.players) p.role = p.id === "p0" || p.id === "p1" ? "mush" : "human";
  player(s, "p0").alive = false;
  return s;
}

describe("who may watch whom (#514)", () => {
  it("lets a dead Mush watch a living Mush teammate, and nobody else", () => {
    const s = ship();
    expect(canWatch(s, "p0", "p1")).toBe(true);
    expect(watchTargets(s, "p0")).toEqual(["p1"]);
    expect(canWatch(s, "p0", "p2")).toBe(false); // human
    expect(canWatch(s, "p0", "p0")).toBe(false); // self
    expect(canWatch(s, "p1", "p0")).toBe(false); // the living don't watch
    expect(watchTargets(s, "p1")).toEqual([]);
  });

  it("stops when the teammate dies, is cured, or the game ends", () => {
    const dead = ship();
    player(dead, "p1").alive = false;
    expect(canWatch(dead, "p0", "p1")).toBe(false);
    expect(spectatorViewFor(dead, "p1", "p0", "teammate")).toBeNull();
    const cured = ship();
    player(cured, "p1").role = "human";
    expect(canWatch(cured, "p0", "p1")).toBe(false);
    const ended = ship();
    ended.phase = "ended";
    expect(canWatch(ended, "p0", "p1")).toBe(false);
  });

  it("refuses a dead human, and lists a human converted after the viewer died", () => {
    const s = ship();
    player(s, "p3").alive = false;
    expect(watchTargets(s, "p3")).toEqual([]);
    player(s, "p2").role = "mush";
    expect(watchTargets(s, "p0")).toEqual(["p1", "p2"]);
  });

  it("follows the mind: after a Transfer the new body is watchable and the old one isn't", () => {
    const s = ship();
    // p1's mind (Mush) moves into p2's body; p2's mind (human) into p1's.
    swapMinds(s, player(s, "p1"), player(s, "p2"));
    expect(watchTargets(s, "p0")).toEqual(["p2"]);
    expect(spectatorViewFor(s, "p1", "p0", "teammate")).toBeNull();
    expect(spectatorViewFor(s, "p2", "p0", "teammate")?.you.id).toBe("p2");
  });

  it("puts the targets on the dead Mush's own view, and on no one else's", () => {
    const s = ship();
    expect(viewFor(s, "p0").watchable).toEqual(["p1"]);
    expect(viewFor(s, "p1").watchable).toBeUndefined();
    expect(viewFor(s, "p2").watchable).toBeUndefined();
    player(s, "p1").alive = false;
    expect(viewFor(s, "p0").watchable).toBeUndefined();
  });
});

describe("the spectator view (#514)", () => {
  it("is the teammate's own view, private lines included, with nothing to act on", () => {
    const s = ship();
    logPrivate(s, "p1", "test_private");
    const own = viewFor(s, "p1");
    const v = spectatorViewFor(s, "p1", "p0", "teammate")!;
    expect(v.you.id).toBe("p1");
    expect(v.log.some((l) => l.key === "test_private")).toBe(true);
    expect(v.inventory).toEqual(own.inventory);
    expect(v.you.glory).toEqual(own.you.glory);
    expect(v.logSeen).toBe(own.logSeen);
    expect(own.actions.length).toBeGreaterThan(0);
    expect(v.actions).toEqual([]);
    expect(v.radioHack).toBeUndefined();
    expect([v.canSharePlanets, v.canSharePlants, v.canSharePilgred, v.canShareProjects, v.canShareTrades]).toEqual([false, false, false, false, false]);
    expect(v.announceFrom).toEqual({ itrackie: false, megaphone: false });
    expect(v.spectating).toEqual({ level: "teammate", viewer: "p0", targets: ["p1"] });
    expect(v.watchable).toBeUndefined();
  });

  it("drops the teammate's pop-ups and keeps the watcher's announcement state", () => {
    const s = ship();
    Object.assign(player(s, "p1"), { convertedNotice: true, bodyTakenBy: "chun", announcementSeen: 3 });
    player(s, "p0").announcementSeen = 1;
    const v = spectatorViewFor(s, "p1", "p0", "teammate")!;
    expect(v.you.convertedNotice).toBeUndefined();
    expect(v.you.bodyTakenBy).toBeUndefined();
    expect(v.you.announcementSeen).toBe(1);
  });

  it("posts only in the watcher's graveyard, which it reads beside the teammate's channels", () => {
    const s = ship();
    pushChat(s, GRAVEYARD_CHANNEL, { from: "p0", isBot: false, text: "from the grave" });
    pushChat(s, MUSH_CHANNEL, { from: "p1", isBot: false, text: "mush plans" });
    const v = spectatorViewFor(s, "p1", "p0", "teammate")!;
    expect(v.chatChannels).toEqual([GRAVEYARD_CHANNEL]);
    expect(v.readChannels).toEqual(expect.arrayContaining([GRAVEYARD_CHANNEL, MUSH_CHANNEL, ...viewFor(s, "p1").readChannels]));
    expect(v.chat.map((m) => m.text)).toEqual(expect.arrayContaining(["from the grave", "mush plans"]));
    expect(v.chatCounts[GRAVEYARD_CHANNEL]).toBe(1);
    // Each channel once.
    expect(new Set(v.readChannels).size).toBe(v.readChannels.length);
  });

  it("reads chat pages of the graveyard as the watcher and everything else as the teammate", () => {
    const s = ship();
    expect(spectatorReader(s, "p0", "p1", GRAVEYARD_CHANNEL)).toBe("p0");
    expect(spectatorReader(s, "p0", "p1", MUSH_CHANNEL)).toBe("p1");
    expect(spectatorReader(s, "p0", "p1", "global")).toBe("p1");
  });

  it("merges the watcher's graveyard hits with the teammate's, newest first", () => {
    const s = ship();
    pushChat(s, GRAVEYARD_CHANNEL, { from: "p0", isBot: false, text: "spore one" });
    pushChat(s, MUSH_CHANNEL, { from: "p1", isBot: false, text: "spore two" });
    const [grave, mush] = s.chat.filter((m) => m.text.startsWith("spore"));
    // The teammate's candidates never bring in the graveyard, and the watcher's never the Mush channel here.
    const r = spectatorSearchResults(s, "p0", "p1", [grave!, mush!], [grave!, mush!]);
    expect(r.hits.map((h) => h.text)).toEqual(["spore two", "spore one"]);
    expect(r.more).toBe(false);
  });
});
