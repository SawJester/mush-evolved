import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { overheadStatuses, STATUS_IDS, STATUS_PUBLIC, statusIdsFor } from "../src/statuses.ts";
import { MODIFIERS } from "../src/modifiers.ts";
import { contaminate } from "../src/infection.ts";
import { joinShip, selectMush } from "../src/preselection.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, player, mustApply, nextCycle, offered, option, noCharacterModifiers, testConfig } from "./support.ts";

const seats = makeSeats(4);
// No character traits by default: seat p1 is Chun, whose public Immunity would show in every view.
const config = noCharacterModifiers(
  testConfig({
    consume: { dirtyChance: 0 },
    maxAp: 99,
    startAp: 50,
    // These tests run many days; with the daily loss the crew would reach 0 morale and die Hopeless.
    moralePerDay: 0,
  }),
);

/** p0 is Mush, the rest human. All in one room. */
function ship(): GameState {
  const s = createGame(seats, config, 3);
  s.ship.oxygen = 99; // these tests run many cycles; keep the crew breathing
  s.players.forEach((p, i) => {
    p.role = i === 0 ? "mush" : "human";
    p.satietyZeroSince = i === 0 ? null : 1;
  });
  return s;
}
function give(s: GameState, id: PlayerId, type: string): string {
  const itemId = `t${s.items.length}`;
  s.items.push({ id: itemId, type, at: { kind: "player", id } });
  return itemId;
}
const eat = (s: GameState, id: PlayerId, type: string) => mustApply(s, id, { type: "consume", item: give(s, id, type) });

describe("configured diseases", () => {
  it("are registered as private statuses without explicit status entries", () => {
    for (const disease of DEFAULT_CONFIG.diseases.allDiseases) {
      expect(statusIdsFor(DEFAULT_CONFIG.diseases.allDiseases)).toContain(disease);
      expect(STATUS_IDS).not.toContain(disease);
      expect(STATUS_PUBLIC[disease]).toBeUndefined();

      const s = ship();
      s.players[1]!.statuses.push(disease);
      expect(viewFor(s, "p1").statuses).toContain(disease);
      expect(viewFor(s, "p0").players.find((p) => p.id === "p1")!.statuses).not.toContain(disease);
    }
  });
});

describe("dirty", () => {
  it("is applied by extracting a spore, and visible to others in the room", () => {
    let s = ship();
    expect(viewFor(s, "p1").players.find((p) => p.id === "p0")!.statuses).toEqual([]);
    s = mustApply(s, "p0", { type: "extract_spore" });
    expect(viewFor(s, "p0").statuses).toContain("dirty");
    expect(viewFor(s, "p1").players.find((p) => p.id === "p0")!.statuses).toEqual(["dirty"]);
  });

  it("is not shown for people in other rooms", () => {
    let s = ship();
    s = mustApply(s, "p0", { type: "extract_spore" });
    player(s, "p0").room = "CORRIDOR_A";
    expect(viewFor(s, "p1").players.find((p) => p.id === "p0")!.statuses).toEqual([]);
  });
});

describe("satiety", () => {
  it("starts at 0 for humans, rises when eating, and falls 1 per cycle, never below 0", () => {
    let s = ship();
    expect(player(s, "p1").satiety).toBe(0);
    s = eat(s, "p1", "cooked_ration");
    expect(player(s, "p1").satiety).toBe(4);
    s = nextCycle(s);
    expect(player(s, "p1").satiety).toBe(3);
    for (let i = 0; i < 5; i++) s = nextCycle(s);
    expect(player(s, "p1").satiety).toBe(0);
  });

  it("makes coffee give 1 satiety", () => {
    expect(player(eat(ship(), "p1", "coffee"), "p1").satiety).toBe(1);
  });

  it("can drop faster through the satietyPerCycle modifier", () => {
    MODIFIERS["test_fast_metabolism"] = { satietyPerCycle: (n) => n + 1 };
    try {
      let s = eat(ship(), "p1", "cooked_ration");
      player(s, "p1").modifiers.push("test_fast_metabolism");
      s = nextCycle(s);
      expect(player(s, "p1").satiety).toBe(2);
    } finally {
      delete MODIFIERS["test_fast_metabolism"];
    }
  });

  it("lets Mush eat for no food effects, never get hungry, and fill up", () => {
    let s = eat(ship(), "p0", "coffee");
    expect([player(s, "p0").satiety, player(s, "p0").satietyZeroSince]).toEqual([1, null]);
    expect(player(s, "p0").hp).toBe(config.startHp);
    s = nextCycle(s);
    // The empty stomach is counted for the satiety card, as a human's is.
    expect([player(s, "p0").satiety, player(s, "p0").satietyZeroSince]).toEqual([0, s.cycle]);
    for (let i = 0; i < 30; i++) s = nextCycle(s);
    expect(viewFor(s, "p0").statuses).toEqual([]);
    expect(player(s, "p0").hp).toBe(config.startHp);
  });

  it("gives a Mush full belly after enough food, blocking eating", () => {
    let s = eat(ship(), "p0", "cooked_ration");
    expect(viewFor(s, "p0").statuses).toContain("full_belly");
    const id = give(s, "p0", "coffee");
    expect(applyAction(s, "p0", { type: "consume", item: id }).ok).toBe(false);
    expect(option(s, "p0", { type: "consume", item: id })?.lacks).toEqual(["fullBelly"]);
  });
});

describe("food poisoning", () => {
  it("stops a human eating food but not taking drugs", () => {
    const s = ship();
    player(s, "p1").modifiers.push("food_poisoning_disease");
    const food = give(s, "p1", "coffee");
    expect(applyAction(s, "p1", { type: "consume", item: food }).ok).toBe(false);
    expect(applyAction(s, "p1", { type: "consume", item: give(s, "p1", "drug_0") }).ok).toBe(true);
  });
});

describe("full belly", () => {
  it("starts at 3 satiety, blocks eating, and is private", () => {
    let s = eat(ship(), "p1", "cooked_ration");
    expect(viewFor(s, "p1").statuses).toContain("full_belly");
    const id = give(s, "p1", "coffee");
    expect(applyAction(s, "p1", { type: "consume", item: id }).ok).toBe(false);
    expect(offered(s, "p1")).not.toContainEqual({ type: "consume", item: id });
    expect(option(s, "p1", { type: "consume", item: id })?.lacks).toEqual(["fullBelly"]);
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")!.statuses).toEqual([]);
    s = nextCycle(s); // 3 satiety: still full
    expect(viewFor(s, "p1").statuses).toContain("full_belly");
    s = nextCycle(s); // 2: eating allowed again
    expect(viewFor(s, "p1").statuses).not.toContain("full_belly");
    expect(option(s, "p1", { type: "consume", item: id })?.lacks).toEqual([]);
    expect(applyAction(s, "p1", { type: "consume", item: id }).ok).toBe(true);
  });

  it("is never floated over the head", () => {
    expect(overheadStatuses(["full_belly", "dirty"])).toEqual(["dirty"]);
  });
});

describe("hungry", () => {
  it("starts exactly 24 cycles after satiety reaches 0, is private, and costs 1 HP per cycle", () => {
    let s = ship(); // 0 satiety since cycle 1
    for (let i = 0; i < 22; i++) s = nextCycle(s); // cycle 23
    expect(viewFor(s, "p1").statuses).not.toContain("hungry");
    s = nextCycle(s); // cycle 24
    expect(viewFor(s, "p1").statuses).not.toContain("hungry");
    s = nextCycle(s); // cycle 25
    expect(viewFor(s, "p1").statuses).toContain("hungry");
    expect(player(s, "p1").hp).toBe(config.startHp - config.hunger.hpPerCycle);
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")!.statuses).toEqual([]);
    s = nextCycle(s);
    expect(player(s, "p1").hp).toBe(config.startHp - 2 * config.hunger.hpPerCycle);
  });

  it("is cured by any consumable, and the count restarts when satiety returns to 0", () => {
    let s = ship();
    for (let i = 0; i < 24; i++) s = nextCycle(s); // cycle 25: hungry
    s = eat(s, "p1", "coffee"); // satiety 1
    expect(viewFor(s, "p1").statuses).not.toContain("hungry");
    s = nextCycle(s); // back to 0 on cycle 26
    expect(player(s, "p1").satietyZeroSince).toBe(26);
    expect(viewFor(s, "p1").statuses).not.toContain("hungry");
    player(s, "p1").hp -= 1; // leave room so the daily heal doesn't hide a hunger loss
    const hp = player(s, "p1").hp;
    for (let i = 0; i < 23; i++) s = nextCycle(s);
    expect(player(s, "p1").hp).toBe(hp + 2 * s.config.dailyHeal); // two day changes, no hunger loss
    s = nextCycle(s); // cycle 50 = 26 + 24
    expect(viewFor(s, "p1").statuses).toContain("hungry");
  });

  it("kills at 0 HP", () => {
    let s = ship();
    player(s, "p1").hp = 1;
    for (let i = 0; i < 28; i++) s = nextCycle(s);
    expect(player(s, "p1").hp).toBe(0);
    expect(player(s, "p1").alive).toBe(false);
  });
});

describe("status hidden information", () => {
  it("other players' views carry no satiety and no private status", () => {
    let s = eat(ship(), "p1", "cooked_ration");
    const v = viewFor(s, "p2");
    expect(JSON.stringify(v.players)).not.toMatch(/full_belly|satiety/);
    expect(v.statuses).toEqual([]);
  });
});

describe("pacifist", () => {
  it("is a permanent public status for whoever holds the modifier, kept on conversion", () => {
    const s = ship();
    s.players[1]!.modifiers.push("pacifist");
    expect(viewFor(s, "p1").statuses).toContain("pacifist");
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")!.statuses).toEqual(["pacifist"]);
    expect(viewFor(s, "p2").statuses).not.toContain("pacifist");
    s.players[1]!.role = "mush";
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")!.statuses).toEqual(["pacifist"]);
  });
});

describe("immunity trait", () => {
  it("is a permanent public status kept off the over-head badges, and infection never touches the holder", () => {
    const s = ship();
    s.players[1]!.modifiers.push("immunity");
    expect(viewFor(s, "p1").statuses).toEqual(expect.arrayContaining(["immunity"]));
    expect(viewFor(s, "p1").statuses).not.toContain("immune");
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")!.statuses).toEqual(["immunity"]);
    expect(overheadStatuses(["dirty", "immunity", "pacifist"])).toEqual(["dirty"]);
    contaminate(s, s.players[1]!, 10);
    expect(s.players[1]!.role).toBe("human");
    expect(s.contamination["p1"] ?? 0).toBe(0);
  });

  it("is given to Chun at the start", () => {
    expect(DEFAULT_CONFIG.characterModifiers["chun"]).toEqual(["immunity", "mankind_only_hope"]);
  });

  it("prevents Chun from being randomly selected as Alpha Mush in preselection and createGame", () => {
    const chunSeats = makeSeats(4); // p0=jin_su, p1=chun, p2=frieda, p3=kuan_ti
    for (let seed = 1; seed <= 20; seed++) {
      const direct = createGame(chunSeats, testConfig({ mushCount: 2 }), seed);
      expect(player(direct, "p1").role).toBe("human");
      expect(direct.players.filter((p) => p.role === "mush")).toHaveLength(2);

      let pre = createGame([], testConfig({ preselection: { ...PRESELECTION, seats: 4, mushCount: 2, minPlayers: 2 } }), seed);
      for (const seat of chunSeats) pre = joinShip(pre, seat).state!;
      expect(pre.preselection).toBe(false);
      expect(player(pre, "p1").role).toBe("human");
      expect(pre.players.filter((p) => p.role === "mush")).toHaveLength(2);
    }
  });

  it("picks fewer Mush rather than falling back to Chun, unless forcedRoles forces Mush", () => {
    const twoSeats = makeSeats(2); // p0=jin_su, p1=chun
    const fewPre = createGame([], testConfig({ preselection: { ...PRESELECTION, seats: 4, mushCount: 2, minPlayers: 2 } }), 1);
    let s = joinShip(fewPre, twoSeats[0]!).state!;
    s = joinShip(s, twoSeats[1]!).state!;
    selectMush(s);
    expect(player(s, "p1").role).toBe("human");
    expect(s.players.filter((p) => p.role === "mush")).toHaveLength(1);

    const fewDirect = createGame(makeSeats(2), testConfig({ mushCount: 1 }), 1);
    expect(player(fewDirect, "p1").role).toBe("human");
    expect(player(fewDirect, "p0").role).toBe("mush");

    const forced = createGame(twoSeats, testConfig({ mushCount: 1 }), 1, { p1: "mush" });
    expect(player(forced, "p1").role).toBe("mush");
    expect(player(forced, "p1").alpha).toBe(true);
  });
});
