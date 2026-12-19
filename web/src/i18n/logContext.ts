// Which crew member's gender a log line agrees with (#505), passed to i18next as
// `context` so `logEvent.<key>_female` / `_male` are tried before the plain key.
// The plain key holds gender-free wording, so a missing variant never misgenders.

import { SOMEONE, characterGender } from "@mush2/shared";

/**
 * Log keys whose wording agrees with the target ("poignardé") rather than the actor.
 * A line that would agree with both is rewritten to avoid agreement, so it isn't here.
 */
export const TARGET_AGREEMENT_KEYS: ReadonlySet<string> = new Set<string>([
  "BLASTER_SHOOTER_PLUS_2_DAMAGE_TARGET_30_TORN_TONGUE_TARGET_30_BURST_NOSE_TARGET_30_OPEN_AIR_BRAIN_TARGET_30_HEAD_TRAUMA",
  "KNIFE_INSTAGIB_BLED",
  "NATAMY_RIFLE_HEADSHOT_2",
  "NATAMY_RIFLE_TARGET_MINUS_1AP",
  "NATAMY_RIFLE_BREAK_WEAPON",
  "LIZARO_JUNGLE_HEADSHOT_2",
  "LIZARO_JUNGLE_TARGET_MINUS_1AP",
  "LIZARO_JUNGLE_BREAK_WEAPON",
  "OLD_FAITHFUL_TARGET_MINUS_1AP",
  "OLD_FAITHFUL_BREAK_WEAPON",
  "ROCKET_LAUNCHER_CRITICAL_3_RANDOM_WOUNDS_2_ITEMS",
  "thrownIn",
]);

/**
 * Log keys whose wording agrees with the pair `name` and `target` together (French "ils"/"elles").
 * Only an all-female pair gets a context (`_female`); any other pair takes the plain key.
 */
export const PAIR_AGREEMENT_KEYS: ReadonlySet<string> = new Set<string>(["dttDone"]);

/**
 * The i18next context for a log line: the actor's (`name`) gender, the target's for a key in
 * TARGET_AGREEMENT_KEYS, or "female" for a key in PAIR_AGREEMENT_KEYS when both are women.
 * Undefined (the plain, neutral key) for a neutral character, a masked actor ("someone" must not
 * give away a gender), or a line with no such person.
 */
export function logGenderContext(key: string, params: Readonly<Record<string, unknown>>): "male" | "female" | undefined {
  if (PAIR_AGREEMENT_KEYS.has(key)) {
    const pair = [params.name, params.target];
    return pair.every((who) => typeof who === "string" && who !== SOMEONE && characterGender(who) === "female") ? "female" : undefined;
  }
  return genderContext(params[TARGET_AGREEMENT_KEYS.has(key) ? "target" : "name"]);
}

/**
 * The i18next context for wording that agrees with one character (a cause of death, #416): their gender, or
 * undefined (the plain, gender-free key) for a neutral character, a masked "someone", or no character at all.
 */
export function genderContext(who: unknown): "male" | "female" | undefined {
  if (typeof who !== "string" || who === SOMEONE) return undefined;
  const gender = characterGender(who);
  return gender === "neutral" ? undefined : gender;
}
