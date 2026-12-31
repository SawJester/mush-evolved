// The code of conduct's numbered rules (#290), which sanctions cite and report reasons refer to. The list is made from
// the rule headings of docs/plans/code-of-conduct.md and its translations: `npm run conduct-rules`.
//
// Once the code of conduct is published, a number is never reused: old sanctions cite it.

import type { LobbyLanguage } from "./lobby.ts";
import catalog from "./locales/conductRules.json";

export type ConductRule = keyof typeof catalog;

/** Every rule number, in the text's order. */
export const CONDUCT_RULES = Object.keys(catalog) as ConductRule[];

export function isConductRule(value: unknown): value is ConductRule {
  return typeof value === "string" && Object.hasOwn(catalog, value);
}

/** "1.1. No hate speech"; a code that isn't in the list (a newer or retired one) shows as stored. */
export function conductRuleName(language: LobbyLanguage, code: string): string {
  return isConductRule(code) ? `${code}. ${catalog[code][language]}` : code;
}
