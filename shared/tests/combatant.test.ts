import { describe, expect, it } from "vitest";
import { applyOutcomeEffects } from "../src/actions/attack.ts";
import { asHostile, asPlayer } from "../src/combatant.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { giveHostileItem, PIRATE, spawnHostile } from "../src/hostiles.ts";
import { STUNNED } from "../src/modifiers/status/injury/stunned_injury.ts";
import { applyAction, createGame } from "../src/rules.ts";
import type { GameConfig, GameState } from "../src/types.ts";
import { makeSeats, must, player, testConfig } from "./support.ts";

const ROOM = "SICK_BAY";
const seats = makeSeats(3);
const base = testConfig();

function ship(config: GameConfig = base, seed = 7): GameState {
  const s = createGame(seats, { ...config, startItems: [] }, seed);
  for (const p of s.players) p.room = ROOM;
  s.items = [];
  return s;
}

describe("combatant unified combat paths (#712)", () => {
  it("an area weapon applies each victim's armor (player and hostile) and skips armor on a critical", () => {
    const grenadeCfg = (critical: boolean): GameConfig => testConfig({
      weapons: {
        types: {
          grenade: {
            ...DEFAULT_CONFIG.weapons.types.grenade!,
            accuracy: 1,
            damage: [5, 5],
            selfDamage: [0, 0],
            hitOutcomes: [{ weight: 1, critical, log: "GRENADE_SUCCESSFUL_THROW" }],
          },
        },
      },
    });

    const run = (critical: boolean) => {
      const s = ship(grenadeCfg(critical));
      s.items.push({ id: "g", type: "grenade", at: { kind: "player", id: "p0" } });
      s.items.push({ id: "pa1", type: "plastenite_armor", at: { kind: "player", id: "p1" } });
      const pirate = spawnHostile(s, PIRATE, ROOM);
      pirate.hp = 20;
      s.items = s.items.filter((i) => i.at.kind !== "hostile");
      const armor = { id: "pa2", type: "plastenite_armor", at: { kind: "room" as const, id: ROOM } };
      s.items.push(armor);
      giveHostileItem(s, pirate, armor);
      const r = must(applyAction(s, "p0", { type: "attack", weapon: "g" }));
      return {
        armoredPlayer: base.startHp - player(r, "p1").hp,
        unarmoredPlayer: base.startHp - player(r, "p2").hp,
        armoredHostile: 20 - r.hostiles.find((h) => h.id === pirate.id)!.hp,
      };
    };

    const absorb = base.plasteniteArmor.absorb;
    expect(run(false)).toEqual({ armoredPlayer: 5 - absorb, unarmoredPlayer: 5, armoredHostile: 5 - absorb });
    expect(run(true)).toEqual({ armoredPlayer: 5, unarmoredPlayer: 5, armoredHostile: 5 });
  });

  it("applies Stun and AP loss to a hostile target while skipping non-Stun injuries without consuming RNG", () => {
    const s = ship();
    const weapon = { id: "w", type: "stun_stick", charges: 2, at: { kind: "player" as const, id: "p0" } };
    s.items.push(weapon);
    const pirate = spawnHostile(s, PIRATE, ROOM);
    const startAp = pirate.ap;
    const rngBefore = s.rng;

    applyOutcomeEffects(
      s,
      weapon,
      true,
      { attacker: asPlayer(player(s, "p0")), target: asHostile(pirate), splash: [asHostile(pirate)] },
      {
        apLoss: { who: "target", amount: 2 },
        injuries: [
          { who: "target", injury: "random", chance: 0.5 },
          { who: "splash", injury: "haemorrhage_injury", chance: 0.5 },
        ],
      },
    );
    expect(pirate.ap).toBe(Math.max(0, startAp - 2));
    expect(pirate.stunned).toBeUndefined();
    expect(s.rng).toBe(rngBefore);

    applyOutcomeEffects(
      s,
      weapon,
      true,
      { attacker: asPlayer(player(s, "p0")), target: asHostile(pirate), splash: [] },
      { injuries: [{ who: "target", injury: STUNNED, chance: 1 }] },
    );
    expect(pirate.stunned).toBe(1);
  });
});
