import { describe, expect, it } from "vitest";
import { CHARACTERS, sameFamily } from "../src/characters.ts";
import { killPlayer } from "../src/death.ts";
import { MODIFIERS, contaminationCapacity } from "../src/modifiers.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { alone, bondBoth, clone, costOf, makeSeats, mustApply, nextDay, offered, option, pairUp, player, testConfig } from "./support.ts";

const seats = makeSeats(4);
// MP starts empty, so a move converts AP; no pregnancy rolls during DTT tests.
const config = testConfig({ startMp: 0, share: { pregnancy: { chance: 0 } } });

/** p0 is human, p1 is human, p2 is Mush, p3 is human; everyone in one room. */
function ship(): GameState {
  const s = createGame(seats, config, 3);
  s.players.forEach((p, i) => {
    p.role = i === 2 ? "mush" : "human";
    p.alpha = i === 2;
  });
  return s;
}

const dtt = (target: PlayerId): Action => ({ type: "dtt", target });
const stt = (target: PlayerId): Action => ({ type: "stt", target });
const flirt = (target: PlayerId): Action => ({ type: "flirt", target });

describe("bonding", () => {
  it("costs 1 AP, is one-way, and is offered only for living people in your room", () => {
    const s0 = ship();
    s0.players[3]!.room = "SICK_BAY";
    expect(offered(s0, "p0")).toContainEqual({ type: "bond", target: "p1" });
    expect(offered(s0, "p0")).not.toContainEqual({ type: "bond", target: "p3" });
    expect(offered(s0, "p0")).not.toContainEqual({ type: "bond", target: "p0" });
    const s = mustApply(s0, "p0", { type: "bond", target: "p1" });
    expect(player(s, "p0").ap).toBe(config.startAp - 1);
    expect(player(s, "p1").ap).toBe(config.startAp);
    expect(viewFor(s, "p0").bonds).toEqual({ to: ["p1"], from: [] });
    expect(viewFor(s, "p1").bonds).toEqual({ to: [], from: ["p0"] });
    expect(offered(s, "p0")).not.toContainEqual({ type: "bond", target: "p1" });
  });

  it("is the same for Mush and can't happen without the AP", () => {
    expect(bondBoth(ship(), "p0", "p2").bonds["p2"]).toEqual(["p0"]);
    const s = ship();
    player(s, "p0").ap = 0;
    expect(applyAction(s, "p0", { type: "bond", target: "p1" }).ok).toBe(false);
  });

  it("logs privately to both: a confirmation to the actor, a line to the target (owner, 2026-12-16)", () => {
    const s = mustApply(ship(), "p0", { type: "bond", target: "p1" });
    expect(viewFor(s, "p0").log.at(-1)).toEqual(expect.objectContaining({ key: "bonded", params: { name: "chun" } }));
    expect(viewFor(s, "p1").log.at(-1)).toEqual(expect.objectContaining({ key: "bondedWithYou", params: { name: "chao" } }));
  });

  it("is invisible to anyone else", () => {
    const s = bondBoth(ship(), "p0", "p1");
    for (const other of ["p2", "p3"]) {
      const v = viewFor(s, other);
      expect(v.bonds).toEqual({ to: [], from: [] });
      expect(v.log.map((e) => e.key)).not.toContain("bonded");
      expect(v.log.map((e) => e.key)).not.toContain("bondedWithYou");
    }
  });
});

describe("flirting", () => {
  it("is free, pinned at 0 AP", () => {
    expect(config.flirt.cost.ap).toBe(0);
    expect(config.bond.cost.ap).toBe(1);
  });

  it("is hidden until the two are bonded both ways, then offered and costs nothing", () => {
    expect(offered(ship(), "p0")).not.toContainEqual(flirt("p1"));
    const one = mustApply(ship(), "p0", { type: "bond", target: "p1" });
    expect(offered(one, "p0")).not.toContainEqual(flirt("p1"));
    expect(option(one, "p0", flirt("p1"))).toBeUndefined();
    expect(applyAction(one, "p0", flirt("p1")).ok).toBe(false);
    const s = bondBoth(ship(), "p0", "p1");
    expect(offered(s, "p0")).toContainEqual(flirt("p1"));
    expect(offered(s, "p0")).not.toContainEqual(flirt("p2"));
    const after = mustApply(s, "p0", flirt("p1"));
    expect(player(after, "p0").ap).toBe(player(s, "p0").ap - config.flirt.cost.ap);
  });

  it("goes one way, once per pair, and is then hidden", () => {
    const s = mustApply(bondBoth(ship(), "p0", "p1"), "p0", flirt("p1"));
    expect(s.flirts).toEqual({ p0: ["p1"] });
    expect(offered(s, "p0")).not.toContainEqual(flirt("p1"));
    expect(applyAction(s, "p0", flirt("p1")).ok).toBe(false);
    expect(offered(s, "p1")).toContainEqual(flirt("p0"));
  });

  it("is hidden for an Antisocial actor, even with bonds both ways", () => {
    const s = ship();
    s.bonds = { p0: ["p1"], p1: ["p0"] };
    player(s, "p0").modifiers.push("antisocial");
    expect(option(s, "p0", flirt("p1"))).toBeUndefined();
    expect(applyAction(s, "p0", flirt("p1")).ok).toBe(false);
  });

  it("is hidden between relatives, both ways, even with bonds both ways (owner, 2026-12-24)", () => {
    const s = ship();
    player(s, "p0").character = "paola";
    player(s, "p1").character = "gioele";
    const bonded = bondBoth(s, "p0", "p1");
    for (const [a, b] of [["p0", "p1"], ["p1", "p0"]] as const) {
      expect(option(bonded, a, flirt(b))).toBeUndefined();
      expect(applyAction(bonded, a, flirt(b)).ok).toBe(false);
    }
    // Each can still flirt with anyone else.
    expect(offered(bondBoth(bonded, "p0", "p3"), "p0")).toContainEqual(flirt("p3"));
    expect(offered(bondBoth(bonded, "p1", "p3"), "p1")).toContainEqual(flirt("p3"));
  });

  it("counts Paola and Gioele as the only relatives", () => {
    const ids = CHARACTERS.map((c) => c.id);
    const pairs = ids.flatMap((a, i) => ids.slice(i + 1).filter((b) => sameFamily(a, b)).map((b) => [a, b]));
    expect(pairs).toEqual([["gioele", "paola"]]);
  });

  it("logs privately to both, and to no one else", () => {
    const s = mustApply(bondBoth(ship(), "p0", "p1"), "p0", flirt("p1"));
    expect(viewFor(s, "p0").log.at(-1)).toEqual(expect.objectContaining({ key: "flirted", params: { name: "chun" } }));
    expect(viewFor(s, "p1").log.at(-1)).toEqual(expect.objectContaining({ key: "flirtedWithYou", params: { name: "chao" } }));
    for (const other of ["p2", "p3"]) expect(JSON.stringify(viewFor(s, other))).not.toMatch(/flirt/i);
    // No one else learns of it from their actions either: their options toward the pair don't change.
    expect(viewFor(s, "p2").actions).toEqual(viewFor(bondBoth(ship(), "p0", "p1"), "p2").actions);
  });

  it("is cleared when either partner dies", () => {
    const s = pairUp(pairUp(ship(), "p0", "p1"), "p0", "p3");
    killPlayer(s, player(s, "p1"), "assassinated");
    expect(s.flirts).toEqual({ p0: ["p3"], p3: ["p0"] });
    expect(s.bonds).toEqual({ p0: ["p3"], p3: ["p0"] });
  });
});

describe("DTT and STT", () => {
  it("STT shows disabled without a bond both ways; DTT is hidden without a flirt both ways (owner, 2026-12-16)", () => {
    const one = alone(mustApply(ship(), "p0", { type: "bond", target: "p1" }), "p0", "p1");
    expect(option(one, "p1", stt("p0"))?.lacks).toEqual(["notBonded"]);
    expect(option(alone(ship(), "p0", "p2"), "p0", stt("p2"))?.lacks).toEqual(["notBonded"]);
    expect(applyAction(one, "p1", stt("p0")).ok).toBe(false);
    const bonded = alone(bondBoth(ship(), "p0", "p1"), "p0", "p1");
    expect(offered(bonded, "p0")).toContainEqual(stt("p1"));
    expect(option(bonded, "p0", dtt("p1"))).toBeUndefined();
    expect(applyAction(bonded, "p0", dtt("p1")).ok).toBe(false);
    const halfFlirted = mustApply(bonded, "p0", flirt("p1"));
    expect(applyAction(halfFlirted, "p0", dtt("p1")).ok).toBe(false);
    const s = alone(pairUp(ship(), "p0", "p1"), "p0", "p1");
    expect(offered(s, "p0")).toContainEqual(dtt("p1"));
    expect(offered(s, "p0")).toContainEqual(stt("p1"));
    const apart = clone(s);
    apart.players[1]!.room = "SICK_BAY";
    expect(applyAction(apart, "p0", dtt("p1")).ok).toBe(false);
    const broke = clone(s);
    player(broke, "p0").ap = 0;
    expect(applyAction(broke, "p0", stt("p1")).ok).toBe(false);
  });

  it("need the two of them alone in the room, shown disabled otherwise (owner, 2026-12-16)", () => {
    const crowded = pairUp(ship(), "p0", "p1");
    for (const action of [stt("p1"), dtt("p1")]) {
      expect(option(crowded, "p0", action)?.lacks).toEqual(["notAlone"]);
      expect(applyAction(crowded, "p0", action).ok).toBe(false);
    }
    // Every other living player counts, asleep or inactive too; the dead don't.
    const one = alone(clone(crowded), "p0", "p1");
    player(one, "p3").room = player(one, "p0").room;
    player(one, "p3").statuses.push("lying_down");
    expect(option(one, "p0", stt("p1"))?.lacks).toEqual(["notAlone"]);
    killPlayer(one, player(one, "p3"), "assassinated");
    expect(offered(one, "p0")).toContainEqual(stt("p1"));
    expect(offered(one, "p0")).toContainEqual(dtt("p1"));
  });

  it("cost only the one who starts it, and give both 2 morale (capped)", () => {
    let s = alone(pairUp(ship(), "p0", "p1"), "p0", "p1");
    player(s, "p1").morale = config.maxMorale - 1;
    const ap = [player(s, "p0").ap, player(s, "p1").ap];
    const morale = player(s, "p0").morale;
    s = mustApply(s, "p0", stt("p1"));
    expect(player(s, "p0").ap).toBe(ap[0]! - 1);
    expect(player(s, "p1").ap).toBe(ap[1]);
    expect(player(s, "p0").morale).toBe(morale + 2);
    expect(player(s, "p1").morale).toBe(config.maxMorale);
  });

  it("log privately to the two of them only", () => {
    const s = mustApply(alone(bondBoth(ship(), "p0", "p1"), "p0", "p1"), "p0", stt("p1"));
    expect(viewFor(s, "p0").log.at(-1)).toEqual(expect.objectContaining({ key: "shareDid", params: { name: "chun" } }));
    expect(viewFor(s, "p1").log.at(-1)).toEqual(expect.objectContaining({ key: "shareDidToYou", params: { name: "chao" } }));
    expect(viewFor(s, "p3").log.map((e) => e.key)).not.toContain("shareDid");
  });

  it("log DTT as one line naming both, to the two of them only (#506)", () => {
    const s = mustApply(alone(pairUp(ship(), "p0", "p1"), "p0", "p1"), "p0", dtt("p1"));
    for (const who of ["p0", "p1"])
      expect(viewFor(s, who).log).toContainEqual(expect.objectContaining({ key: "dttDone", params: { name: "chao", target: "chun" } }));
    expect(viewFor(s, "p3").log.map((e) => e.key)).not.toContain("dttDone");
  });

  it("allow one per day for the pair: not twice, not both, and either partner is blocked, shown disabled", () => {
    let s = alone(pairUp(ship(), "p0", "p1"), "p0", "p1");
    s = mustApply(s, "p0", stt("p1"));
    for (const [who, other] of [["p0", "p1"], ["p1", "p0"]] as const) {
      expect(applyAction(s, who, stt(other)).ok).toBe(false);
      expect(applyAction(s, who, dtt(other)).ok).toBe(false);
      expect(option(s, who, stt(other))?.lacks).toEqual(["sharedToday"]);
      expect(option(s, who, dtt(other))?.lacks).toEqual(["sharedToday"]);
    }
    expect(offered(s, "p1").some((a) => a.type === "dtt" || a.type === "stt")).toBe(false);
    // Blocked with anyone else for the day too.
    player(s, "p3").room = player(s, "p0").room;
    s = alone(pairUp(s, "p0", "p3"), "p0", "p3");
    expect(applyAction(s, "p3", dtt("p0")).ok).toBe(false);
    expect(option(s, "p3", dtt("p0"))?.lacks).toEqual(["sharedToday"]);
  });

  it("are available again when the next day begins", () => {
    let s = alone(pairUp(ship(), "p0", "p1"), "p0", "p1");
    s = mustApply(s, "p0", dtt("p1"));
    expect(applyAction(s, "p0", dtt("p1")).ok).toBe(false);
    s = nextDay(s);
    expect(viewFor(s, "p0").day).toBe(2);
    expect(applyAction(s, "p0", dtt("p1")).ok).toBe(true);
  });
});

describe("contamination", () => {
  for (const type of ["dtt", "stt"] as const) {
    it(`rises by 1 for the human when ${type.toUpperCase()} includes exactly one Mush, whoever starts it (owner, 2026-12-16 for STT)`, () => {
      let s = alone(pairUp(ship(), "p0", "p2"), "p0", "p2");
      player(s, "p2").spores = 2;
      s = mustApply(s, "p2", { type, target: "p0" });
      expect(s.contamination).toEqual({ p0: 1 });
      expect(player(s, "p2").spores).toBe(1);
      s = mustApply(nextDay(s), "p0", { type, target: "p2" });
      expect(s.contamination).toEqual({ p0: 2 });
      expect(player(s, "p2").spores).toBe(0);
    });

    it(`still happens but contaminates nobody when the Mush has no spore (${type.toUpperCase()}; owner, 2026-12-24)`, () => {
      const s0 = alone(pairUp(ship(), "p0", "p2"), "p0", "p2");
      player(s0, "p2").spores = 0;
      const s = mustApply(s0, "p0", { type, target: "p2" });
      expect(s.contamination).toEqual({});
      expect(player(s, "p2").spores).toBe(0);
      expect(s.sharedOnDay).toMatchObject({ p0: 1, p2: 1 });
    });

    it(`keeps the spore when the human is immune or resists (${type.toUpperCase()}; owner, 2026-12-24)`, () => {
      const immune = alone(pairUp(ship(), "p0", "p2"), "p0", "p2");
      player(immune, "p2").spores = 1;
      const hygienist = structuredClone(immune);
      player(immune, "p0").modifiers.push("immunity");
      player(hygienist, "p0").skills.push("strong_skin");
      hygienist.config = { ...hygienist.config, strongSkin: { ...hygienist.config.strongSkin, resistOdds: 1 } };
      for (const s0 of [immune, hygienist]) {
        const s = mustApply(s0, "p2", { type, target: "p0" });
        expect(s.contamination).toEqual({});
        expect(player(s, "p2").spores).toBe(1);
      }
    });
  }

  // p1 is Chun, with the Immunity trait.
  describe("carried by someone with the Immunity trait (owner, 2026-12-28)", () => {
    const together = (partner: PlayerId, spores: number): GameState => {
      const s = alone(pairUp(ship(), "p1", partner), "p1", partner);
      s.contamination.p1 = spores;
      return s;
    };

    for (const type of ["dtt", "stt"] as const) {
      it(`passes one spore to the human partner by ${type.toUpperCase()}, whoever starts it`, () => {
        let s = mustApply(together("p0", 5), "p1", { type, target: "p0" });
        expect(s.contamination).toEqual({ p0: 1, p1: 4 });
        s = mustApply(nextDay(s), "p0", { type, target: "p1" });
        expect(s.contamination).toEqual({ p0: 2, p1: 3 });
      });

      it(`never receives one by ${type.toUpperCase()}, from a Mush or a contaminated human`, () => {
        const withMush = together("p2", 1);
        player(withMush, "p2").spores = 1;
        const afterMush = mustApply(withMush, "p2", { type, target: "p1" });
        expect(afterMush.contamination).toEqual({ p1: 1 });
        expect(player(afterMush, "p2").spores).toBe(1);

        const withHuman = together("p0", 0);
        withHuman.contamination = { p0: 2 };
        expect(mustApply(withHuman, "p0", { type, target: "p1" }).contamination).toEqual({ p0: 2 });
      });
    }

    it("is kept when the partner is immune for now or resists", () => {
      const immune = together("p0", 2);
      player(immune, "p0").statusCycles.immune = 2;
      const hygienist = together("p0", 2);
      player(hygienist, "p0").skills.push("strong_skin");
      hygienist.config = { ...hygienist.config, strongSkin: { ...hygienist.config.strongSkin, resistOdds: 1 } };
      for (const s of [immune, hygienist]) expect(mustApply(s, "p1", stt("p0")).contamination).toEqual({ p1: 2 });
    });

    it("can convert the partner, and the last one leaves the carrier clean", () => {
      const s = together("p0", 1);
      s.contamination.p0 = config.infection.capacity - 1;
      const after = mustApply(s, "p1", stt("p0"));
      expect(player(after, "p0").role).toBe("mush");
      expect(after.contamination).toEqual({});
    });
  });

  it("converts the human at the capacity", () => {
    let s = alone(pairUp(ship(), "p0", "p2"), "p0", "p2");
    player(s, "p2").spores = config.infection.capacity;
    for (let i = 0; i < config.infection.capacity; i++) s = mustApply(i === 0 ? s : nextDay(s), "p0", dtt("p2"));
    expect(player(s, "p0").role).toBe("mush");
    expect(viewFor(s, "p0").log.at(-1)).toMatchObject({ key: "converted" });
    expect(s.contamination).toEqual({});
  });

  it("uses the capacity after modifiers", () => {
    MODIFIERS["test_resistant"] = { contaminationCapacity: (c) => c + 2 };
    try {
      const s = ship();
      player(s, "p0").modifiers.push("test_resistant");
      expect(contaminationCapacity(s, player(s, "p0"))).toBe(config.infection.capacity + 2);
      expect(contaminationCapacity(s, player(s, "p1"))).toBe(config.infection.capacity);
    } finally {
      delete MODIFIERS["test_resistant"];
    }
  });

  it("doesn't change for human-human or Mush-Mush, by STT or DTT", () => {
    const s0 = ship();
    player(s0, "p3").role = "mush";
    let s = mustApply(alone(pairUp(s0, "p1", "p0"), "p1", "p0"), "p1", dtt("p0"));
    s = mustApply(alone(pairUp(s, "p2", "p3"), "p2", "p3"), "p2", stt("p3"));
    s = nextDay(s);
    s = mustApply(alone(s, "p0", "p1"), "p0", stt("p1"));
    s = mustApply(alone(s, "p3", "p2"), "p3", dtt("p2"));
    expect(s.contamination).toEqual({});
  });

  it("is in no human's view, and Mush see it only as the human's level", () => {
    const s0 = alone(pairUp(ship(), "p0", "p2"), "p0", "p2");
    player(s0, "p2").spores = 1;
    const s = mustApply(s0, "p2", dtt("p0"));
    expect(s.contamination).toEqual({ p0: 1 });
    for (const id of ["p0", "p1", "p3"]) expect(JSON.stringify(viewFor(s, id))).not.toMatch(/contamin/i);
    expect(viewFor(s, "p2").players.find((p) => p.id === "p0")!.contamination).toBe(1);
  });
});

describe("protocol", () => {
  it("parses bond, dtt, and stt and rejects a missing target", () => {
    for (const type of ["bond", "flirt", "dtt", "stt"]) {
      expect(parseGameMessage(JSON.stringify({ type: "action", action: { type, target: "p1" } }))).toEqual({
        type: "action",
        action: { type, target: "p1" },
      });
      expect(parseGameMessage(JSON.stringify({ type: "action", action: { type } }))).toBeNull();
    }
  });
});

describe("action costs in the view", () => {
  it("carries each offered action's cost", () => {
    const s = ship();
    expect(costOf(s, "p0", { type: "bond" })).toEqual({ ap: config.bond.cost.ap, mp: 0 });
    expect(costOf(s, "p0", { type: "move" })).toEqual({ ap: 1, mp: -2 }); // 0 MP: 1 AP converts to 3 MP, then 1 is spent
  });
});
