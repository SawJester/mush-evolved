// A skill's effect lines as the skill picker lists them (#679 follow-up): the `skills.effects.<id>` string with its
// `{{placeholders}}` filled from the rules (`skillTextValues`), then the NERON project line, pluralised, when the skill
// speeds up any project. The wiki builds the same lines from the same data (wiki/src/game.ts).

import { DEFAULT_CONFIG, projectCountFor, skillTextValues } from "@mush2/shared";
import type { TFunction } from "i18next";
import { dynamicKey } from "./dynamicKey.ts";

export function skillEffectLines(t: TFunction, skill: string): string[] {
  const text = String(t(dynamicKey(`skills.effects.${skill}`), { ...skillTextValues(skill, DEFAULT_CONFIG), defaultValue: "" }));
  const lines = text.split("\n").filter(Boolean);
  const projects = projectCountFor(skill);
  if (projects > 0) lines.push(String(t(($) => $.skills.projectBonus, { count: projects })));
  return lines;
}
