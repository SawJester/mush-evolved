import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { grantTimedBuff, overheadStatuses, showsStatusCountdown, STATUS_IDS, STATUS_PUBLIC, statusIdsFor, statusPolarity } from "../src/statuses.ts";
import { addDisease, calmDisorderFor } from "../src/diseases.ts";
import { MODIFIERS } from "../src/modifiers.ts";
import { DRUG_ITEMS } from "../src/itemIds.ts";
import { contaminate } from "../src/infection.ts";
import { joinShip, selectMush } from "../src/preselection.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, player, mustApply, nextCycle, offered, option, noCharacterModifiers, testConfig, noAlternates } from "./support.ts";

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

  it("is cured by any food, and the count restarts when satiety returns to 0", () => {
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

  it("is not cured or restarted by a drug, which gives no satiety", () => {
    let s = ship();
    for (let i = 0; i < 24; i++) s = nextCycle(s); // cycle 25: hungry
    s = eat(s, "p1", DRUG_ITEMS[0]);
    expect(player(s, "p1").satiety).toBe(0);
    expect(player(s, "p1").satietyZeroSince).toBe(1);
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
  it("is a permanent public status kept off the over-head badges, and its holder carries spores without limit but never converts (owner, 2026-12-28)", () => {
    const s = ship();
    s.players[1]!.modifiers.push("immunity");
    expect(viewFor(s, "p1").statuses).toEqual(expect.arrayContaining(["immunity"]));
    expect(viewFor(s, "p1").statuses).not.toContain("immune");
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")!.statuses).toEqual(["immunity"]);
    expect(overheadStatuses(["dirty", "immunity", "pacifist"])).toEqual(["dirty"]);
    contaminate(s, s.players[1]!, 10);
    expect(s.players[1]!.role).toBe("human");
    expect(s.contamination["p1"]).toBe(10);
    // The carrier isn't told; only a Mush in the room sees the level.
    const mush = s.players.find((p) => p.role === "mush")!;
    mush.room = s.players[1]!.room;
    expect(JSON.stringify(viewFor(s, "p1"))).not.toMatch(/contamin/i);
    expect(viewFor(s, mush.id).players.find((p) => p.id === "p1")!.contamination).toBe(10);
  });

  it("lets a temporary immunity still block spores", () => {
    const s = ship();
    s.players[1]!.modifiers.push("immunity");
    grantTimedBuff(s.players[1]!, "immune", 2);
    contaminate(s, s.players[1]!, 1);
    expect(s.contamination["p1"]).toBeUndefined();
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

      let pre = createGame([], noAlternates(testConfig({ preselection: { ...PRESELECTION, seats: 4, mushCount: 2, minPlayers: 2 } })), seed);
      for (const seat of chunSeats) pre = joinShip(pre, seat).state!;
      expect(pre.preselection).toBe(false);
      expect(player(pre, "p1").role).toBe("human");
      expect(pre.players.filter((p) => p.role === "mush")).toHaveLength(2);
    }
  });

  it("picks fewer Mush rather than falling back to Chun, unless forcedRoles forces Mush", () => {
    const twoSeats = makeSeats(2); // p0=jin_su, p1=chun
    const fewPre = createGame([], noAlternates(testConfig({ preselection: { ...PRESELECTION, seats: 4, mushCount: 2, minPlayers: 2 } })), 1);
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

describe("unified timed status countdowns and polarity (#732)", () => {
  it("classifies every status polarity as buff, debuff, or neutral", () => {
    for (const id of ["immune", "immunity", "treat_disease", "energize", "perception", "cold_blooded", "independent", "genius", "protected"]) {
      expect(statusPolarity(DEFAULT_CONFIG, id)).toBe("buff");
    }
    for (const id of ["dirty", "hungry", "outcast", "coma", "hopeless", "inactive", "super_inactive", "cold_disease", "stiff_neck_injury", "depression_disorder", "bad_luck_curse"]) {
      expect(statusPolarity(DEFAULT_CONFIG, id)).toBe("debuff");
    }
    for (const id of ["focused", "nimble", "ninja", "protecting", "guardian", "the_list", "pregnant", "unclaimed", "full_belly"]) {
      expect(statusPolarity(DEFAULT_CONFIG, id)).toBe("neutral");
    }
  });

  it("shows countdown badges only on fixed-duration timed buffs and injuries", () => {
    for (const id of ["immune", "treat_disease", "energize", "perception", "stiff_neck_injury", "stunned_injury"]) {
      expect(showsStatusCountdown(id)).toBe(true);
    }
    for (const id of ["coma", "cold_disease", "depression_disorder", "bad_luck_curse", "dirty", "broken_nose_injury"]) {
      expect(showsStatusCountdown(id)).toBe(false);
    }
  });

  it("never downgrades a longer active buff when a shorter one is applied", () => {
    const s = ship();
    const p = player(s, "p1");
    grantTimedBuff(p, "immune", 4);
    expect(p.statusCycles.immune).toBe(4);
    grantTimedBuff(p, "immune", 2);
    expect(p.statusCycles.immune).toBe(4);
    grantTimedBuff(p, "immune", 5);
    expect(p.statusCycles.immune).toBe(5);
  });

  it("projects fixed-duration countdowns and calmed booleans to own view without leaking rolled timers", () => {
    const s = ship();
    const p1 = player(s, "p1");
    grantTimedBuff(p1, "immune", 3);
    grantTimedBuff(p1, "treat_disease", 4);
    addDisease(s, p1, "stiff_neck_injury");
    addDisease(s, p1, "cold_disease");
    addDisease(s, p1, "depression_disorder");
    calmDisorderFor(s, p1, "depression_disorder", 5);
    p1.statusCycles.cold_disease = 9;
    p1.statusCycles.coma = 2;

    const own = viewFor(s, "p1");
    expect(own.statusCounts).toEqual({
      immune: { kind: "cycles", count: 3 },
      treat_disease: { kind: "cycles", count: 4 },
      stiff_neck_injury: { kind: "cycles", count: p1.statusCycles.stiff_neck_injury },
    });
    expect(own.statusCounts.cold_disease).toBeUndefined();
    expect(own.statusCounts.coma).toBeUndefined();
    expect(own.statusCounts.depression_disorder).toBeUndefined();
    expect(own.calmedStatuses).toEqual(["depression_disorder"]);
    expect(JSON.stringify(own)).not.toContain("statusCycles");
    expect(JSON.stringify(own)).not.toContain("calmedDisorders");

    const other = viewFor(s, "p2");
    expect(other.statusCounts).toEqual({});
    expect(other.calmedStatuses).toEqual([]);
  });

  it("keeps treat_disease active and visible for all 4 cycles and accelerates recovery on all 4 cycle changes", () => {
    let s = ship();
    const p1 = player(s, "p1");
    addDisease(s, p1, "cold_disease");
    p1.statusCycles.cold_disease = 12;
    grantTimedBuff(p1, "treat_disease", 4);

    for (let left = 4; left >= 1; left--) {
      const v = viewFor(s, "p1");
      expect(v.statuses).toContain("treat_disease");
      expect(v.statusCounts.treat_disease).toEqual({ kind: "cycles", count: left });
      s = nextCycle(s);
    }
    expect(viewFor(s, "p1").statuses).not.toContain("treat_disease");
    expect(viewFor(s, "p1").statusCounts.treat_disease).toBeUndefined();
    expect(player(s, "p1").statusCycles.cold_disease).toBe(4); // 12 - 4*2
    s = nextCycle(s);
    expect(player(s, "p1").statusCycles.cold_disease).toBe(3); // back to -1/cycle
  });
});
