import { describe, expect, it } from "vitest";
import { CHARACTERS, characterGender } from "../src/characters.ts";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { baseLineup, drawLineup, pairOf, randomFreeCharacter, rollLineup } from "../src/lineup.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { joinShip } from "../src/preselection.ts";
import { startGame } from "../src/replay.ts";
import { streamFor } from "../src/rng.ts";
import { createGame } from "../src/rules.ts";
import { CHARACTER_SKILLS } from "../src/skills.ts";
import { singlePlayerGame } from "../src/singlePlayer.ts";
import type { GameConfig, GameState, Seat } from "../src/types.ts";
import { must } from "./support.ts";

const config: GameConfig = { ...DEFAULT_CONFIG, preselection: { ...PRESELECTION, seats: 4 } };
const seat = (i: number, character: Seat["character"]): Seat => ({ id: `p${i}`, name: `Player ${i}`, isBot: false, character });
const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);

describe("alternate characters (owner, 2026-12-03)", () => {
  it("are Derek for Chao and Andie for Finola, at 50% each", () => {
    expect(DEFAULT_CONFIG.alternateCharacters).toEqual({ derek: { replaces: "chao", chance: 0.5 }, andie: { replaces: "finola", chance: 0.5 } });
  });

  it("Andie is neutral, Derek male; both have their skills; Derek has First Time (2026-12-04), Andie no trait", () => {
    expect([characterGender("andie"), characterGender("derek")]).toEqual(["neutral", "male"]);
    expect(CHARACTER_SKILLS.derek).toEqual(["gunman", "wrestler", "fireman", "motivator", "strong_skin", "hauler"]);
    expect(CHARACTER_SKILLS.andie).toEqual(["pilot", "devoted", "skilful", "confident", "expert"]);
    expect([DEFAULT_CONFIG.characterModifiers.derek, DEFAULT_CONFIG.characterModifiers.andie]).toEqual([["first_time"], undefined]);
  });

  it("a new ship offers 16, one of each pair, every combination across seeds, each swap independently", () => {
    const seen = new Set<string>();
    let derek = 0;
    let andie = 0;
    for (const seed of SEEDS) {
      const { lineup } = createGame([], config, seed);
      expect(lineup).toHaveLength(16);
      expect(lineup.includes("chao")).toBe(!lineup.includes("derek"));
      expect(lineup.includes("finola")).toBe(!lineup.includes("andie"));
      if (lineup.includes("derek")) derek++;
      if (lineup.includes("andie")) andie++;
      seen.add(`${lineup.includes("derek")}-${lineup.includes("andie")}`);
    }
    expect(seen.size).toBe(4);
    // About half of 400 each.
    for (const n of [derek, andie]) expect(n).toBeGreaterThan(150), expect(n).toBeLessThan(250);
  });

  it("is seeded: the same seed gives the same lineup, which also replays from the setup", () => {
    const a = createGame([], config, 12);
    expect(createGame([], config, 12).lineup).toEqual(a.lineup);
    expect(startGame({ seats: [], config, seed: 12, rulesVersion: "test" }).lineup).toEqual(a.lineup);
  });

  it("keeps a pinned or seated character: its pair isn't rolled", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      expect(rollLineup(config, streamFor(seed, "lineup"), ["derek"])).toContain("derek");
      expect(rollLineup(config, streamFor(seed, "lineup"), ["chao"])).toContain("chao");
      expect(createGame([seat(0, "finola"), seat(1, "derek")], config, seed).lineup).toEqual(expect.arrayContaining(["finola", "derek"]));
    }
  });

  it("a ship launched with the lineup its lobby drew takes it as is: nobody's pick decides it", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const drawn = drawLineup(config, seed + 1000);
      expect(createGame([], config, seed, {}, 1, undefined, drawn).lineup).toEqual(drawn);
      expect(startGame({ seats: [], config, seed, rulesVersion: "test", lineup: drawn }).lineup).toEqual(drawn);
    }
  });

  it("refuses to seat both halves of a pair at once", () => {
    expect(() => createGame([seat(0, "chao"), seat(1, "derek")], config, 1)).toThrow();
  });

  it("with a chance of 0 or 1, never or always swaps", () => {
    const never = { ...config, alternateCharacters: { derek: { replaces: "chao", chance: 0 }, andie: { replaces: "finola", chance: 0 } } };
    const always = { ...config, alternateCharacters: { derek: { replaces: "chao", chance: 1 }, andie: { replaces: "finola", chance: 1 } } };
    for (const seed of SEEDS.slice(0, 20)) {
      expect(createGame([], never, seed).lineup).toEqual(baseLineup(config));
      expect(createGame([], always, seed).lineup).toEqual(expect.arrayContaining(["derek", "andie"]));
    }
  });

  it("joining a character the lineup doesn't offer is refused like a taken one, and leaves the state alone", () => {
    const seed = SEEDS.find((s) => createGame([], config, s).lineup.includes("derek"))!;
    const s = createGame([], config, seed);
    expect(joinShip(s, seat(0, "chao"))).toEqual({ ok: false, error: "character_taken" });
    const joined = must(joinShip(s, seat(0, "derek")));
    expect(joined.players.map((p) => p.character)).toEqual(["derek"]);
    expect(s.players).toEqual([]);
  });

  it("pairs each alternate with the one it replaces, both ways", () => {
    expect([pairOf(config, "derek"), pairOf(config, "chao"), pairOf(config, "andie"), pairOf(config, "finola"), pairOf(config, "ian")]).toEqual(["chao", "derek", "finola", "andie", undefined]);
    expect(baseLineup(config)).toEqual(CHARACTERS.map((c) => c.id).filter((id) => id !== "derek" && id !== "andie"));
  });

  it("a game stored before alternates offers the base crew", () => {
    const always = { ...DEFAULT_CONFIG, alternateCharacters: { derek: { replaces: "chao", chance: 1 } } };
    const { config: _config, ...raw } = JSON.parse(JSON.stringify(createGame([seat(0, "ian"), seat(1, "hua"), seat(2, "jinsu")], always, 3))) as GameState;
    expect(normalizeGame(raw, {}).lineup).toContain("derek");
    delete (raw as Partial<GameState>).lineup;
    expect(normalizeGame(raw, {}).lineup).toEqual(baseLineup(DEFAULT_CONFIG));
  });

  it("single player never seats both halves of a pair", () => {
    for (const seed of SEEDS.slice(0, 100)) {
      for (const human of ["chao", "derek", "finola", "andie", "ian"] as const) {
        const chars = singlePlayerGame("Me", human, seed, DEFAULT_CONFIG).seats.map((s) => s.character);
        expect(chars).toHaveLength(9);
        expect(chars.includes("chao") && chars.includes("derek")).toBe(false);
        expect(chars.includes("finola") && chars.includes("andie")).toBe(false);
      }
    }
  });
});

describe("randomFreeCharacter (#576)", () => {
  const free = ["chun", "jinsu", "kuan_ti"] as const;

  it("picks one of the free characters, the same one for the same seed", () => {
    for (let seed = 0; seed < 50; seed++) {
      const pick = randomFreeCharacter(free, seed);
      expect(free).toContain(pick);
      expect(randomFreeCharacter(free, seed)).toBe(pick);
    }
  });

  it("can pick any of them", () => {
    const picks = new Set(Array.from({ length: 200 }, (_, seed) => randomFreeCharacter(free, seed)));
    expect([...picks].sort()).toEqual([...free].sort());
  });

  it("is undefined when none is free", () => {
    expect(randomFreeCharacter([], 7)).toBeUndefined();
  });
});
