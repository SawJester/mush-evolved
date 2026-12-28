import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { createChannel, inviteToChannel, roomChannel, sendChat, toggleCheckbox } from "../src/chat.ts";
import { damage, hasMushDied, heal, killPlayer } from "../src/death.ts";
import { hopelessAtCycleEnd, hopelessCycle } from "../src/morale.ts";
import { burnOxygen } from "../src/ship.ts";
import { endGame, retireGame } from "../src/victory.ts";
import { CORPSE_ITEM, ITRACKIE_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { itemsIn } from "../src/items.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { ANNOUNCEMENTS_CHANNEL, CHAT_CHANNELS, GRAVEYARD_CHANNEL, MUSH_CHANNEL, type Action, type GameState, type PlayerId } from "../src/types.ts";
import { makeSeats, player, must, nextCycle, offered, testConfig, withoutDrugs } from "./support.ts";

const seats = makeSeats(4);
// Punches always land and NERON stays neutral, so the deaths and announcements here don't hang on a lucky seed.
const config = testConfig({ startInventory: [ITRACKIE_ITEM], manualCycles: true, punch: { successChance: 1 }, bios: { crazyChance: 0 } });
const punch = (target: PlayerId): Action => ({ type: "punch", target });

/** p0 (Mush) and p1 (human) share the sick bay; p2 and p3 (humans) are in the refectory. Everyone has an iTrackie. */
function ship(): GameState {
  const s = withoutDrugs(createGame(seats, config, 3));
  s.players.forEach((p, i) => {
    p.role = i === 0 ? "mush" : "human";
    p.room = i < 2 ? "SICK_BAY" : "REFECTORY";
  });
  return s;
}
function give(s: GameState, id: PlayerId, type: string): void {
  s.items.push({ id: `item-${s.nextItemId++}`, type, at: { kind: "player", id } });
}
/** p0 punches p1 down from 1 HP. */
function punchToDeath(s: GameState): GameState {
  player(s, "p1").hp = 1;
  return must(applyAction(s, "p0", punch("p1")));
}

describe("death", () => {
  it("0 HP kills at once and leaves a heavy corpse in the room", () => {
    const s = punchToDeath(ship());
    const dead = player(s, "p1");
    expect(dead.alive).toBe(false);
    expect(dead.hp).toBe(0);
    const corpses = itemsIn(s, { kind: "room", id: "SICK_BAY" }).filter((i) => i.type === CORPSE_ITEM);
    expect(corpses).toEqual([expect.objectContaining({ of: "p1" })]);
    expect(ITEM_TYPES[CORPSE_ITEM]?.heavy).toBe(true);
  });

  it("drops everything they carried into the room, the iTrackie included", () => {
    const s = ship();
    give(s, "p1", "wrench");
    give(s, "p1", "soap");
    const after = punchToDeath(s);
    expect(itemsIn(after, { kind: "player", id: "p1" })).toEqual([]);
    const floor = itemsIn(after, { kind: "room", id: "SICK_BAY" }).map((i) => i.type);
    expect(floor.sort()).toEqual([CORPSE_ITEM, ITRACKIE_ITEM, "soap", "wrench"].sort());
    expect(after.items.filter((i) => i.type === ITRACKIE_ITEM)).toHaveLength(4);
  });

  it("announces the death and role crew-wide, and logs it in the room without the role", () => {
    const s = punchToDeath(ship());
    const announcement = s.chat.filter((m) => m.channel === "announcements" && m.system);
    expect(announcement.map((m) => m.system)).toEqual([{ key: "diedHuman", params: { name: "chun", cause: "assassinated" } }]);
    const line = s.log.find((e) => e.key === "died")!;
    expect(line).toMatchObject({ room: "SICK_BAY", visibleTo: "all" });
    expect(line.params).toEqual({ name: "chun", cause: "assassinated" }); // no role, and no killer
    // Someone across the ship reads the announcement but not the room's log.
    expect(viewFor(s, "p2").chat.some((m) => m.system?.key === "diedHuman")).toBe(true);
    expect(viewFor(s, "p2").log.some((e) => e.key === "died")).toBe(false);
  });

  it("names a dead Mush as Mush, and logs the room line even with nobody there", () => {
    const s = ship();
    player(s, "p0").room = "BEDROOM_A";
    killPlayer(s, player(s, "p0"), "injury");
    expect(s.chat.find((m) => m.system?.key === "diedMush")?.system?.params).toEqual({ name: "chao", cause: "injury" });
    expect(s.log.find((e) => e.key === "died")).toMatchObject({ room: "BEDROOM_A", visibleTo: "all" });
    // Anyone who walks in later sees it in the room's history.
    player(s, "p2").room = "BEDROOM_A";
    expect(viewFor(s, "p2").log.some((e) => e.key === "died")).toBe(true);
  });

  it("voids bonds in both directions and contamination", () => {
    const s = ship();
    s.bonds = { p1: ["p2"], p2: ["p1", "p3"] };
    s.contamination = { p1: 2, p2: 1 };
    const after = punchToDeath(s);
    expect(after.bonds).toEqual({ p2: ["p3"] });
    expect(after.contamination).toEqual({ p2: 1 });
  });

  it("leaves every private channel with a message; a channel left empty is deleted", () => {
    let s = ship();
    s = must(createChannel(s, "p1", "Shared"));
    s = must(inviteToChannel(s, "p1", "pc-1", "p2"));
    s = must(createChannel(s, "p1", "Alone"));
    s = punchToDeath(s);
    expect(s.channels.map((c) => [c.id, c.members])).toEqual([["pc-1", ["p2"]]]);
    expect(s.chat.filter((m) => m.channel === "pc-1").map((m) => m.system).at(-1)).toEqual({ key: "leftThisWorld", params: { name: "chun" } });
    expect(s.chat.some((m) => m.channel === "pc-2")).toBe(false);
  });

  it("is permanent: the dead can't act, heal, or take more damage", () => {
    const s = punchToDeath(ship());
    expect(offered(s, "p1")).toEqual([]);
    expect(applyAction(s, "p1", { type: "ready" }).ok).toBe(false);
    expect(offered(s, "p0").some((a) => a.type === "punch")).toBe(false);
    const before = JSON.stringify(s);
    damage(s, player(s, "p1"), 5, "injury");
    killPlayer(s, player(s, "p1"), "injury");
    expect(JSON.stringify(s)).toBe(before);
  });

  it("dead bots don't hold up the cycle", () => {
    let s = ship();
    for (const p of s.players) p.isBot = p.id !== "p0";
    for (const id of ["p2", "p3"]) s = must(applyAction(s, id, { type: "ready" }));
    const cycle = s.cycle;
    s = punchToDeath(s); // bot p1 never readied; human p0 still has to
    expect(s.cycle).toBe(cycle);
    s = must(applyAction(s, "p0", { type: "ready" }));
    expect(s.cycle).toBe(cycle + 1);
  });

  it("the infiniteHp cheat keeps a player alive", () => {
    const s = ship();
    player(s, "p1").cheats = ["infiniteHp"];
    damage(s, player(s, "p1"), 1000, "injury");
    expect(player(s, "p1")).toMatchObject({ alive: true, hp: config.maxHp });
  });

  it("a corpse can be picked up and takes one slot", () => {
    const s = punchToDeath(ship());
    const corpse = s.items.find((i) => i.type === CORPSE_ITEM)!;
    expect(offered(s, "p0")).toContainEqual({ type: "take", item: corpse.id });
    const after = must(applyAction(s, "p0", { type: "take", item: corpse.id }));
    expect(itemsIn(after, { kind: "player", id: "p0" }).map((i) => i.type).sort()).toEqual([CORPSE_ITEM, ITRACKIE_ITEM].sort());
  });
});

describe("the dead player's view (#45)", () => {
  it("reads global chat, Announcements and the feature threads without an iTrackie, and posts only in the graveyard", () => {
    let s = must(sendChat(ship(), "p1", "global", "- [ ] last words"));
    s = punchToDeath(s);
    const v = viewFor(s, "p1");
    expect(v.inventory).toEqual([]);
    expect(v.readChannels).toEqual([roomChannel(v.you.room), ...CHAT_CHANNELS, ANNOUNCEMENTS_CHANNEL, GRAVEYARD_CHANNEL]);
    expect(v.chatChannels).toEqual([GRAVEYARD_CHANNEL]);
    expect(v.chat.some((m) => m.system?.key === "diedHuman")).toBe(true);
    for (const channel of [...CHAT_CHANNELS, ANNOUNCEMENTS_CHANNEL]) expect(sendChat(s, "p1", channel, "boo").ok).toBe(false);
    const mine = s.chat.find((m) => m.from === "p1")!;
    expect(toggleCheckbox(s, "p1", mine.channel, mine.seq, 0).ok).toBe(false);
  });

  it("the graveyard is for the dead alone: they talk in it, the living neither read nor post", () => {
    const s = ship();
    killPlayer(s, player(s, "p1"), "injury");
    killPlayer(s, player(s, "p3"), "injury");
    const posted = must(sendChat(s, "p1", GRAVEYARD_CHANNEL, "anyone there?"));
    expect(viewFor(posted, "p3").chat.map((m) => m.text)).toContain("anyone there?");
    expect(sendChat(posted, "p3", GRAVEYARD_CHANNEL, "yes").ok).toBe(true);
    for (const living of ["p0", "p2"]) {
      const v = viewFor(posted, living);
      expect(v.readChannels).not.toContain(GRAVEYARD_CHANNEL);
      expect(v.chatChannels).not.toContain(GRAVEYARD_CHANNEL);
      expect(v.chat.some((m) => m.channel === GRAVEYARD_CHANNEL)).toBe(false);
      expect(sendChat(posted, living, GRAVEYARD_CHANNEL, "boo").ok).toBe(false);
    }
  });

  it("a dead Mush also reads the Mush channel, read-only; a dead human never does", () => {
    const s = ship();
    killPlayer(s, player(s, "p0"), "injury");
    killPlayer(s, player(s, "p2"), "injury");
    expect(viewFor(s, "p0").readChannels).toContain(MUSH_CHANNEL);
    expect(sendChat(s, "p0", MUSH_CHANNEL, "boo").ok).toBe(false);
    expect(viewFor(s, "p2").readChannels).not.toContain(MUSH_CHANNEL);
  });

  it("sees nothing that depends on a room", () => {
    const s = ship();
    s.contamination = { p1: 2 };
    s.items.push({ id: "floor", type: "wrench", at: { kind: "room", id: "SICK_BAY" } });
    killPlayer(s, player(s, "p0"), "injury"); // dies in the sick bay, beside p1
    const v = viewFor(s, "p0");
    expect(v.roomItems).toEqual([]);
    expect(v.roomEquipment).toEqual([]);
    expect(v.unidentified).toEqual([]);
    // Dead players keep their death room's log and own private lines up to death (#605), but nothing from other rooms or live room contents.
    expect(v.log.every((e) => e.visibleTo !== "all" || e.room === undefined || e.room === v.you.room)).toBe(true);
    for (const o of v.players) {
      expect(o.room).toBeUndefined();
      expect(o.statuses).toEqual([]);
      expect(o.skills).toEqual([]);
      expect(o.contamination).toBeUndefined();
    }
    // Without ACTOPI too: no head counts per room.
    s.bios.actopi = false;
    expect(viewFor(s, "p0").unidentified).toEqual([]);
  });

  it("learns nothing new: no one else's role or contamination", () => {
    const s = ship();
    s.contamination = { p2: 1 };
    const json = JSON.stringify(viewFor(punchToDeath(s), "p1"));
    expect(json.match(/"role"/g)).toHaveLength(1); // their own
    expect(json).not.toContain('"contamination"');
  });

  it("the living don't see a dead player's room, even with ACTOPI on or off", () => {
    const s = punchToDeath(ship());
    expect(viewFor(s, "p2").players.find((o) => o.id === "p1")).toMatchObject({ alive: false, statuses: [], skills: [] });
    expect(viewFor(s, "p2").players.find((o) => o.id === "p1")?.room).toBeUndefined();
    expect(viewFor(s, "p0").players.find((o) => o.id === "p1")?.room).toBeUndefined();
    s.bios.actopi = false;
    expect(viewFor(s, "p2").unidentified).toEqual(["SICK_BAY"]); // p0 only
  });

  it("humanTankFull is false until a Mush dies on the ship", () => {
    const s = ship();
    expect(hasMushDied(s)).toBe(false);
    expect(viewFor(s, "p1").humanTankFull).toBe(false);
    expect(viewFor(s, "p0").humanTankFull).toBe(false);

    // Killing a human keeps it false
    killPlayer(s, player(s, "p1"), "injury");
    expect(hasMushDied(s)).toBe(false);
    expect(viewFor(s, "p0").humanTankFull).toBe(false);
    expect(viewFor(s, "p2").humanTankFull).toBe(false);

    // Killing the Mush turns it true for everyone
    killPlayer(s, player(s, "p0"), "injury");
    expect(hasMushDied(s)).toBe(true);
    expect(viewFor(s, "p2").humanTankFull).toBe(true);
    expect(viewFor(s, "p3").humanTankFull).toBe(true);
  });
});

describe("Mush victory", () => {
  it("ends the game for the Mush when the last living human dies", () => {
    const s = ship();
    for (const id of ["p2", "p3"]) killPlayer(s, player(s, id), "injury");
    expect([s.phase, s.winner]).toEqual(["playing", null]);
    const after = punchToDeath(s);
    expect([after.phase, after.winner]).toEqual(["ended", "mush"]);
    expect(viewFor(after, "p2").winner).toBe("mush");
  });

  it("does not end while a human lives, and a dead Mush doesn't count as a human", () => {
    const s = ship();
    killPlayer(s, player(s, "p0"), "injury");
    expect(s.phase).toBe("playing");
  });
});

// Cause of death (owner, 2026-11-11, #177): both death messages give it, never the killer.
describe("cause of death", () => {
  /** The cause on the room line and on NERON's announcement for `who`. */
  const causes = (s: GameState, who: string) => [
    s.log.find((e) => e.key === "died" && e.params?.name === who)?.params?.cause,
    s.chat.find((m) => m.system?.key.startsWith("died") && m.system.params?.name === who)?.system?.params?.cause,
  ];

  it("a punch is assassinated, and neither message names the killer", () => {
    const s = punchToDeath(ship());
    expect(causes(s, "chun")).toEqual(["assassinated", "assassinated"]);
    const params = [s.log.find((e) => e.key === "died")!.params, s.chat.find((m) => m.system?.key === "diedHuman")!.system!.params];
    for (const p of params) expect(Object.keys(p!).sort()).toEqual(["cause", "name"]);
    expect(JSON.stringify(params)).not.toMatch(/p0|chao/);
  });

  it("a Mush's fatal shower is a plain injury, so the room line keeps the role hidden", () => {
    const s = ship();
    s.bios.death_announcements = false;
    player(s, "p0").room = "BEDROOM_A";
    player(s, "p0").statuses.push("dirty");
    player(s, "p0").hp = 1;
    player(s, "p1").room = "BEDROOM_A";
    const after = must(applyAction(s, "p0", { type: "shower", equipment: "BEDROOM_A:SHOWER" }));
    expect(player(after, "p0").alive).toBe(false);
    expect(causes(after, "chao")).toEqual(["injury", undefined]);
    const seen = viewFor(after, "p1");
    expect(seen.log.find((e) => e.key === "died")?.params).toEqual({ name: "chao", cause: "injury" });
    expect(seen.chat.some((m) => m.system?.key === "diedMush")).toBe(false);
  });

  it("hunger is starvation", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.satiety = 0;
    p1.satietyZeroSince = s.cycle - config.hunger.hungryAfterCycles;
    p1.hp = config.hunger.hpPerCycle;
    s = nextCycle(s);
    expect(player(s, "p1").alive).toBe(false);
    expect(causes(s, "chun")).toEqual(["starvation", "starvation"]);
  });

  it("running out of oxygen is asphyxia", () => {
    const s = ship();
    s.ship.oxygen = 0;
    burnOxygen(s);
    const dead = s.players.find((p) => !p.alive)!;
    expect(causes(s, dead.character)).toEqual(["asphyxia", "asphyxia"]);
  });

  it("is stored on the player at the first death only; the living have none (#416)", () => {
    const s = punchToDeath(ship());
    expect(player(s, "p1").deathCause).toBe("assassinated");
    killPlayer(s, player(s, "p1"), "burnt");
    expect(player(s, "p1").deathCause).toBe("assassinated");
    for (const id of ["p0", "p2", "p3"] as const) expect("deathCause" in player(s, id)).toBe(false);
  });

  it("is in no view while the game runs, not even the dead player's own, and every cause is in crew once ended (#416)", () => {
    const s = punchToDeath(ship());
    s.bios.death_announcements = false; // nothing in the log or chat names the cause for the others to see
    killPlayer(s, player(s, "p2"), "daedalus_destroyed");
    for (const viewer of s.players) {
      const v = viewFor(s, viewer.id);
      expect(v.crew).toBeNull();
      expect("deathCause" in v.you).toBe(false);
      expect(JSON.stringify(v.players)).not.toContain("deathCause");
    }
    endGame(s, "mush", "humans_dead");
    for (const viewer of s.players) {
      const v = viewFor(s, viewer.id);
      expect("deathCause" in v.you).toBe(false);
      expect(v.crew!.map((c) => c.deathCause)).toEqual([undefined, "assassinated", "daedalus_destroyed", undefined]);
    }
  });

  it("is not revealed when staff retire the ship (#416)", () => {
    const s = punchToDeath(ship());
    const retired = must(retireGame(s));
    expect(viewFor(retired, "p0").crew).toBeNull();
  });

  it("dying Hopeless is depression", () => {
    const s = ship();
    player(s, "p2").morale = 0;
    hopelessCycle(s, hopelessAtCycleEnd(s));
    expect(causes(s, player(s, "p2").character)).toEqual(["depression", "depression"]);
  });
});

describe("private HP change logs", () => {
  it("logs non-zero HP loss privately to the victim only, and skips zero-loss calls", () => {
    const s = ship();
    const p1 = player(s, "p1");
    p1.hp = 10;
    const before = s.log.length;
    damage(s, p1, 0, "injury");
    damage(s, p1, 3, "injury");
    expect(p1.hp).toBe(7);
    expect(s.log.slice(before)).toMatchObject([
      { key: "loseHp", params: { amount: 3 }, visibleTo: ["p1"], kind: "private" },
    ]);
    // Hidden info: roommate p0 and distant p2 must not see p1's private loseHp line.
    expect(viewFor(s, "p1").log.some((e) => e.key === "loseHp")).toBe(true);
    expect(viewFor(s, "p0").log.some((e) => e.key === "loseHp")).toBe(false);
    expect(viewFor(s, "p2").log.some((e) => e.key === "loseHp")).toBe(false);
  });

  it("logs fatal HP loss privately before death", () => {
    const s = ship();
    const p1 = player(s, "p1");
    p1.hp = 2;
    const before = s.log.length;
    damage(s, p1, 5, "injury");
    expect(p1.alive).toBe(false);
    expect(s.log.slice(before, before + 2).map((e) => [e.key, e.params])).toEqual([
      ["loseHp", { amount: 2 }],
      ["died", { name: "chun", cause: "injury" }],
    ]);
    expect(s.log[before]).toMatchObject({ visibleTo: ["p1"], kind: "private" });
    expect(viewFor(s, "p0").log.some((e) => e.key === "loseHp")).toBe(false);
  });

  it("logs non-zero HP gain privately to the recipient only, capped to actual HP gained, and skips zero-gain calls", () => {
    const s = ship();
    const p1 = player(s, "p1");
    p1.hp = p1.maxHp - 2;
    const before = s.log.length;
    heal(s, p1, 0);
    heal(s, p1, -3);
    heal(s, p1, 5); // caps at maxHp, so actual gain is 2
    heal(s, p1, 3); // already at maxHp, so 0 gained
    expect(p1.hp).toBe(p1.maxHp);
    expect(s.log.slice(before)).toMatchObject([
      { key: "gainHp", params: { amount: 2 }, visibleTo: ["p1"], kind: "private" },
    ]);
    expect(viewFor(s, "p1").log.some((e) => e.key === "gainHp")).toBe(true);
    expect(viewFor(s, "p0").log.some((e) => e.key === "gainHp")).toBe(false);
    expect(viewFor(s, "p2").log.some((e) => e.key === "gainHp")).toBe(false);
  });

  it("pins default death morale losses (1 normal, 2 for Chun)", () => {
    expect([DEFAULT_CONFIG.death.moraleLoss, DEFAULT_CONFIG.death.chunMoraleLoss]).toEqual([1, 2]);
  });

  it("costs every living player morale when a human or Mush dies, and more when Chun dies", () => {
    // Non-Chun human dies (p2): every living player (human and Mush) loses death.moraleLoss with a private loseMorale line.
    const sHuman = ship();
    const beforeHuman = Object.fromEntries(sHuman.players.map((p) => [p.id, p.morale]));
    killPlayer(sHuman, player(sHuman, "p2"), "injury");
    for (const id of ["p0", "p1", "p3"]) {
      expect(player(sHuman, id).morale).toBe(beforeHuman[id]! - sHuman.config.death.moraleLoss);
      expect(viewFor(sHuman, id).log).toContainEqual(expect.objectContaining({ key: "loseMorale", params: { amount: sHuman.config.death.moraleLoss } }));
    }

    // Non-Chun Mush dies (p0): same morale loss for every living player.
    const sMush = ship();
    const beforeMush = Object.fromEntries(sMush.players.map((p) => [p.id, p.morale]));
    killPlayer(sMush, player(sMush, "p0"), "assassinated");
    for (const id of ["p1", "p2", "p3"]) {
      expect(player(sMush, id).morale).toBe(beforeMush[id]! - sMush.config.death.moraleLoss);
      expect(viewFor(sMush, id).log).toContainEqual(expect.objectContaining({ key: "loseMorale", params: { amount: sMush.config.death.moraleLoss } }));
    }

    // Chun dies (p1, human): every living player loses death.chunMoraleLoss.
    const sChun = ship();
    const beforeChun = Object.fromEntries(sChun.players.map((p) => [p.id, p.morale]));
    killPlayer(sChun, player(sChun, "p1"), "assassinated");
    for (const id of ["p0", "p2", "p3"]) {
      expect(player(sChun, id).morale).toBe(beforeChun[id]! - sChun.config.death.chunMoraleLoss);
      expect(viewFor(sChun, id).log).toContainEqual(expect.objectContaining({ key: "loseMorale", params: { amount: sChun.config.death.chunMoraleLoss } }));
    }

    // Chun dies as Mush too: still death.chunMoraleLoss.
    const sChunMush = ship();
    player(sChunMush, "p1").role = "mush";
    const beforeChunMush = Object.fromEntries(sChunMush.players.map((p) => [p.id, p.morale]));
    killPlayer(sChunMush, player(sChunMush, "p1"), "injury");
    for (const id of ["p0", "p2", "p3"]) {
      expect(player(sChunMush, id).morale).toBe(beforeChunMush[id]! - sChunMush.config.death.chunMoraleLoss);
    }

    // Private log isolation: p0's loseMorale entry is not visible to p2.
    const p0Lose = sChun.log.find((e) => e.key === "loseMorale" && Array.isArray(e.visibleTo) && e.visibleTo.includes("p0"))!;
    expect(p0Lose.visibleTo).toEqual(["p0"]);
  });

  it("skips death morale loss when traded or when the ship is destroyed, and stacks with pregnancy", () => {
    const sTraded = ship();
    const beforeTraded = player(sTraded, "p0").morale;
    killPlayer(sTraded, player(sTraded, "p1"), "traded");
    expect(player(sTraded, "p0").morale).toBe(beforeTraded);
    // A trade gets its own NERON line with the role (owner, 2026-12-01), even with announcements off (#464), but no room line.
    expect(sTraded.chat.filter((m) => m.system).map((m) => m.system)).toEqual([{ key: "tradedHuman", params: { name: "chun" } }]);
    expect(sTraded.log.some((e) => e.key === "died")).toBe(false);
    player(sTraded, "p2").role = "mush";
    killPlayer(sTraded, player(sTraded, "p2"), "traded");
    expect(sTraded.chat.some((m) => m.system?.key === "tradedMush")).toBe(true);
    const sOff = ship();
    sOff.bios.death_announcements = false;
    killPlayer(sOff, player(sOff, "p1"), "traded");
    expect(sOff.chat.some((m) => m.system?.key === "tradedHuman")).toBe(true);

    const sDestroyed = ship();
    const beforeDestroyed = player(sDestroyed, "p0").morale;
    killPlayer(sDestroyed, player(sDestroyed, "p1"), "daedalus_destroyed");
    expect(player(sDestroyed, "p0").morale).toBe(beforeDestroyed);

    // Pregnant Chun dying stacks chunMoraleLoss + pregnancy.deathMoraleLoss.
    const sPreg = ship();
    player(sPreg, "p1").statuses.push("pregnant");
    const beforePreg = player(sPreg, "p0").morale;
    killPlayer(sPreg, player(sPreg, "p1"), "assassinated");
    expect(player(sPreg, "p0").morale).toBe(beforePreg - sPreg.config.death.chunMoraleLoss - sPreg.config.share.pregnancy.deathMoraleLoss);
  });
});
