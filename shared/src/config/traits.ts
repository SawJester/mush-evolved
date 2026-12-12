import type { GameConfig } from "../types.ts";

/** Each character's own traits and modifiers. Part of `DEFAULT_CONFIG` (config.ts). */
export const TRAITS_CONFIG = {
  antisocial: { moraleLoss: 1 },
  germaphobe: { moraleLoss: 1 },
  // Owner, 2026-11-24: Terrence's wheelchair passive matches eMush (-2 MP per AP-to-MP conversion; free move out of a
  // room with an active, non-comatose roommate who has stood there for at least 30s).
  wheelchair: { conversionMpPenalty: 2, helpDelayMs: 30_000 },
  characterModifiers: { ian: ["pacifist"], chun: ["immunity", "mankind_only_hope"], terrence: ["wheelchair"], chao: ["hyperactive"], raluca: ["antisocial"], finola: ["germaphobe"], eleesha: ["chronic_vertigo"], derek: ["first_time"] },
  alternateCharacters: { derek: { replaces: "chao", chance: 0.5 }, andie: { replaces: "finola", chance: 0.5 } },
  mankindOnlyHope: { moraleLossCut: 1 },
} satisfies Partial<GameConfig>;
