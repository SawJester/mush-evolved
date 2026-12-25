import { describe, expect, it } from "vitest";
import { hostileCycle, hostileKinds, spawnHostile, VERMIN, type HostileState } from "../src/hostiles.ts";
import { isBlocked } from "../src/actions/guard.ts";
import { CORPSE_ITEM } from "../src/itemIds.ts";
import { spawnInRoom } from "../src/items.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameConfig, GameState } from "../src/types.ts";
import type { DeepPartial } from "./support.ts";
import { clone, makeSeats, mustApply, offered, player, testConfig } from "./support.ts";
import { installCameraIn } from "./cameras.ts";

const base = testConfig();
const ROOM = Object.keys(base.rooms).find((r) => base.rooms[r]!.length >= 2)!;
const [NEXT_DOOR, OTHER_DOOR] = base.rooms[ROOM]!;
const ELSEWHERE = Object.keys(base.rooms).find((r) => r !== ROOM && !base.rooms[ROOM]!.includes(r))!;
const stats = base.hostiles.kinds[VERMIN]!;
const v = stats.vermin!;

type Overrides = DeepPartial<GameConfig>;
const verminCfg = (o: DeepPartial<NonNullable<typeof stats.vermin>>): Overrides => ({ hostiles: { kinds: { [VERMIN]: { vermin: o } } } });
const sureBite = (o: DeepPartial<NonNullable<typeof stats.vermin>["bite"]> = {}) => verminCfg({ bite: { successChance: 1, rabiesChance: 0, sporeChance: 0, ...o } });

/** p0 and p1 in ROOM with a vermin, or `alone` puts them ELSEWHERE; p2 ELSEWHERE. */
function ship(overrides: Overrides = {}, alone = false): { s: GameState; id: string } {
  const s = createGame(makeSeats(3), testConfig(overrides), 7);
  for (const p of s.players) p.room = ELSEWHERE;
  if (!alone) player(s, "p0").room = player(s, "p1").room = ROOM;
  const id = spawnHostile(s, VERMIN, ROOM).id;
  return { s, id };
}

const vermin = (s: GameState, id: string): HostileState => s.hostiles.find((h) => h.id === id)!;
const turn = (s: GameState, id: string) => hostileKinds()[VERMIN]!.turn(s, id);
const logKeys = (s: GameState) => s.log.map((e) => e.key);

describe("vermin", () => {
  it("pins the owner's numbers", () => {
    expect([stats.hp, stats.startAp, stats.startMp, stats.maxAp, stats.maxMp, stats.apPerCycle, stats.mpPerCycle]).toEqual([5, 5, 4, 8, 8, 1, 1]);
    expect([stats.move.cost.ap, stats.move.cost.mp, stats.guards]).toEqual([0, 1, true]);
    expect([v.bite.cost.ap, v.bite.successChance, v.bite.damage, v.bite.rabiesChance, v.bite.sporeChance, v.bite.sporeCooldownCycles]).toEqual([1, 0.6, 2, 0.03, 0.1, 2]);
    expect([v.eat.cost.ap, v.eat.gain.ap, v.eat.gain.mp, v.eat.fullCycles]).toEqual([0, 2, 2, 4]);
    expect([v.mate.cost.ap, v.birth.cost.ap, v.birth.litterWeights]).toEqual([1, 2, [60, 30, 10]]);
  });

  it("guards its room against players", () => {
    const { s } = ship();
    expect(isBlocked(s, player(s, "p0"))).toBe(true);
  });

  it("takes one action a turn: bites a player here before anything else", () => {
    const { s, id } = ship(sureBite());
    spawnInRoom(s, ROOM, "cooked_ration", 1);
    const hp = [player(s, "p0").hp, player(s, "p1").hp];
    turn(s, id);
    const lost = hp[0]! - player(s, "p0").hp + (hp[1]! - player(s, "p1").hp);
    expect(lost).toBe(v.bite.damage);
    expect(logKeys(s).filter((k) => k === "hostileBit")).toHaveLength(1);
    expect(vermin(s, id).ap).toBe(stats.startAp + stats.apPerCycle - v.bite.cost.ap);
    expect(s.items.some((i) => i.type === "cooked_ration" && i.at.kind === "room" && i.at.id === ROOM)).toBe(true);
  });

  it("misses with a public line and no damage", () => {
    const { s, id } = ship(sureBite({ successChance: 0 }));
    const hp = player(s, "p0").hp + player(s, "p1").hp;
    turn(s, id);
    expect(player(s, "p0").hp + player(s, "p1").hp).toBe(hp);
    expect(logKeys(s)).toContain("hostileBiteMissed");
  });

  it("can give Space Rabies with a bite", () => {
    const { s, id } = ship(sureBite({ rabiesChance: 1 }));
    turn(s, id);
    expect(s.players.some((p) => p.modifiers.includes("space_rabies_disease"))).toBe(true);
  });

  it("a Mush vermin does no damage to a Mush, with the plain line", () => {
    const { s, id } = ship(sureBite());
    player(s, "p1").room = ELSEWHERE;
    player(s, "p0").role = "mush";
    vermin(s, id).mush = true;
    const hp = player(s, "p0").hp;
    turn(s, id);
    expect(player(s, "p0").hp).toBe(hp);
    expect(logKeys(s)).toContain("hostileBit");
    expect(logKeys(s)).not.toContain("hostileBiteArmor");
  });

  it("a Mush vermin's bite gives a human a spore at most once every 2 cycles", () => {
    const { s, id } = ship(sureBite({ sporeChance: 1 }));
    player(s, "p1").room = ELSEWHERE;
    player(s, "p0").role = "human";
    player(s, "p0").hp = 99;
    vermin(s, id).mush = true;
    turn(s, id);
    expect(s.contamination["p0"]).toBe(1);
    s.cycle += 1;
    turn(s, id);
    expect(s.contamination["p0"]).toBe(1);
    s.cycle += 1;
    turn(s, id);
    expect(s.contamination["p0"]).toBe(2);
  });

  it("a plain vermin never gives a spore", () => {
    const { s, id } = ship(sureBite({ sporeChance: 1 }));
    turn(s, id);
    expect(s.contamination["p0"] ?? 0).toBe(0);
    expect(s.contamination["p1"] ?? 0).toBe(0);
  });

  it("eats food here when nobody is around: the item is gone, +2 AP and MP capped, Full for `fullCycles` cycles", () => {
    const { s, id } = ship({}, true);
    spawnInRoom(s, ROOM, "cooked_ration", 1);
    const ration = s.items.find((i) => i.type === "cooked_ration")!;
    const self = vermin(s, id);
    self.ap = 2;
    self.mp = self.maxMp;
    turn(s, id);
    expect(s.items.some((i) => i.id === ration.id)).toBe(false);
    expect([self.ap, self.mp, self.full]).toEqual([2 + stats.apPerCycle + v.eat.gain.ap, self.maxMp, v.eat.fullCycles]);
    expect(logKeys(s)).toContain("hostileAte");
    // Full through the next `fullCycles - 1` cycle changes, hungry at the one after.
    for (let i = 1; i < v.eat.fullCycles; i++) {
      turn(s, id);
      expect(self.full).toBe(v.eat.fullCycles - i);
    }
    turn(s, id);
    expect(self.full).toBeUndefined();
  });

  it("eats a corpse, removing the body", () => {
    const { s, id } = ship({}, true);
    spawnInRoom(s, ROOM, CORPSE_ITEM, 1, { of: "p2" });
    turn(s, id);
    expect(s.items.some((i) => i.type === CORPSE_ITEM)).toBe(false);
    expect(vermin(s, id).full).toBe(v.eat.fullCycles);
  });

  it("hungry, moves towards an adjacent room with food, for 1 MP", () => {
    const { s, id } = ship({}, true);
    spawnInRoom(s, OTHER_DOOR ?? NEXT_DOOR!, "cooked_ration", 1);
    const mp = vermin(s, id).mp;
    turn(s, id);
    expect(vermin(s, id).room).toBe(OTHER_DOOR ?? NEXT_DOOR);
    expect(vermin(s, id).mp).toBe(mp + stats.mpPerCycle - stats.move.cost.mp);
  });

  it("full, moves towards an adjacent room with another vermin", () => {
    const { s, id } = ship({}, true);
    spawnHostile(s, VERMIN, NEXT_DOOR!);
    vermin(s, id).full = 2;
    turn(s, id);
    expect(vermin(s, id).room).toBe(NEXT_DOOR);
  });

  it("full, mates with any vermin here: it is pregnant and no longer Full, the partner unchanged", () => {
    const { s, id } = ship({}, true);
    const partner = spawnHostile(s, VERMIN, ROOM);
    vermin(s, id).full = 3;
    turn(s, id);
    expect(vermin(s, id).pregnant).toBe(true);
    expect(vermin(s, id).full).toBeUndefined();
    expect(partner.pregnant).toBeUndefined();
    expect(vermin(s, id).ap).toBe(stats.startAp + stats.apPerCycle - v.mate.cost.ap);
    expect(logKeys(s)).toContain("hostileMated");
  });

  it("full vermin act before non-full ones, whatever their spawn order", () => {
    const { s, id } = ship({}, true);
    spawnInRoom(s, ROOM, "cooked_ration", 1);
    const late = spawnHostile(s, VERMIN, ROOM);
    late.full = 2;
    hostileCycle(s);
    const keys = logKeys(s);
    expect(keys.indexOf("hostileMated")).toBeGreaterThanOrEqual(0);
    expect(keys.indexOf("hostileMated")).toBeLessThan(keys.indexOf("hostileAte"));
    expect(vermin(s, id).full).toBe(v.eat.fullCycles);
  });

  it("pregnant and alone, gives birth to babies with 0 AP and MP; a Mush mother's are Mush on their spore cooldown", () => {
    const { s, id } = ship(verminCfg({ birth: { litterWeights: [0, 0, 1] } }), true);
    const mother = vermin(s, id);
    mother.pregnant = true;
    mother.mush = true;
    turn(s, id);
    const babies = s.hostiles.filter((h) => h.id !== id);
    expect(babies).toHaveLength(3);
    for (const b of babies) expect([b.kind, b.room, b.hp, b.ap, b.mp, b.mush, b.sporedOn]).toEqual([VERMIN, ROOM, stats.hp, 0, 0, true, s.cycle]);
    expect(mother.pregnant).toBeUndefined();
    expect(mother.ap).toBe(stats.startAp + stats.apPerCycle - v.birth.cost.ap);
    expect(logKeys(s)).toContain("hostileGaveBirth");
  });

  it("pregnant with players here, moves away to a room without players", () => {
    const { s, id } = ship(sureBite());
    if (OTHER_DOOR) player(s, "p2").room = NEXT_DOOR!;
    vermin(s, id).pregnant = true;
    turn(s, id);
    expect(vermin(s, id).room).not.toBe(ROOM);
    if (OTHER_DOOR) expect(vermin(s, id).room).not.toBe(NEXT_DOOR);
  });

  it("pregnant with players here and no MP, bites", () => {
    const { s, id } = ship(sureBite());
    vermin(s, id).pregnant = true;
    vermin(s, id).mp = -stats.mpPerCycle;
    turn(s, id);
    expect(logKeys(s)).toContain("hostileBit");
  });

  it("bites back at a melee attacker", () => {
    const { s, id } = ship({ ...sureBite(), punch: { successChance: 1, crit: { chance: 0 }, nose: { chance: 0 }, effect: { damage: [1, 1] } } });
    const next = mustApply(s, "p0", { type: "punch", target: id });
    expect(next.log.map((e) => e.key)).toContain("hostileBit");
  });

  it("a Mush spikes a vermin to make it Mush, seen only by Mush", () => {
    const { s, id } = ship();
    const mush = player(s, "p0");
    mush.role = "mush";
    mush.spores = 1;
    expect(offered(s, "p0")).toContainEqual({ type: "spike", target: id });
    expect(offered(s, "p1")).not.toContainEqual({ type: "spike", target: id });
    const next = mustApply(s, "p0", { type: "spike", target: id });
    expect(vermin(next, id).mush).toBe(true);
    expect(player(next, "p0").spores).toBe(0);
    expect(viewFor(next, "p0").hostiles.find((h) => h.id === id)?.mush).toBe(true);
    expect(viewFor(next, "p1").hostiles.find((h) => h.id === id)).not.toHaveProperty("mush");
    // A Mush vermin can't be spiked again.
    player(next, "p0").spores = 1;
    expect(offered(next, "p0")).not.toContainEqual({ type: "spike", target: id });
  });

  it("never says which vermin was spiked, even when a camera shows the spike to the room (#708)", () => {
    const { s, id } = ship();
    spawnHostile(s, VERMIN, ROOM);
    installCameraIn(s, ROOM);
    const mush = player(s, "p0");
    mush.role = "mush";
    mush.spores = 1;
    const next = mustApply(s, "p0", { type: "spike", target: id });
    const line = viewFor(next, "p1").log.find((e) => e.key === "spikedVermin");
    expect(line).toBeDefined();
    expect(line!.params).not.toHaveProperty("hostileId");
  });

  it("never shows Full or Pregnant to anyone", () => {
    const { s, id } = ship();
    Object.assign(vermin(s, id), { full: 2, pregnant: true, sporedOn: 1 });
    player(s, "p0").role = "mush";
    for (const p of ["p0", "p1"]) {
      const shown = JSON.stringify(viewFor(s, p).hostiles);
      expect(shown).not.toMatch(/full|pregnant|sporedOn/);
    }
  });

  it("keeps its statuses through a save and load", () => {
    const { s, id } = ship();
    Object.assign(vermin(s, id), { mush: true, full: 2, pregnant: true, sporedOn: 3 });
    const loaded = normalizeGame(clone(s), {});
    expect(vermin(loaded, id)).toMatchObject({ mush: true, full: 2, pregnant: true, sporedOn: 3 });
  });
});

describe("vermin in a fire (owner, 2026-12-09)", () => {
  const moved = (s: GameState, id: string) => vermin(s, id).room;

  it("moves out before biting, to a room not on fire when there is one", () => {
    const { s, id } = ship(sureBite());
    s.fires = [ROOM, NEXT_DOOR];
    const hp = [player(s, "p0").hp, player(s, "p1").hp];
    turn(s, id);
    expect(moved(s, id)).not.toBe(ROOM);
    expect(s.fires).not.toContain(moved(s, id));
    expect([player(s, "p0").hp, player(s, "p1").hp]).toEqual(hp);
  });

  it("moves into fire when every exit burns", () => {
    const { s, id } = ship(sureBite());
    s.fires = [ROOM, ...s.config.rooms[ROOM]!];
    turn(s, id);
    expect(s.config.rooms[ROOM]).toContain(moved(s, id));
  });

  it("pregnant and alone, it moves out instead of giving birth", () => {
    const { s, id } = ship({}, true);
    vermin(s, id).pregnant = true;
    vermin(s, id).ap = 8;
    s.fires = [ROOM];
    turn(s, id);
    expect(moved(s, id)).not.toBe(ROOM);
    expect(s.hostiles).toHaveLength(1);
  });

  it("unable to move (held by a guardian, having spawned here), it acts as usual: it bites", () => {
    const { s, id } = ship(sureBite());
    player(s, "p1").statuses.push("guardian");
    s.fires = [ROOM];
    turn(s, id);
    expect(moved(s, id)).toBe(ROOM);
    expect(logKeys(s)).toContain("hostileBit");
  });
});

