// Shared wording for the player's sanctions (#661): the cited rule's name and a date in the player's language.

import { isConductRule } from "@mush2/shared";
import type { TFunction } from "i18next";

/** The cited code-of-conduct rule's name; a code this client doesn't know (a newer or retired one) shows as stored. */
export function ruleName(t: TFunction, code: string): string {
  return isConductRule(code) ? t(($) => $.sanctions.rules[code]) : code;
}

/** A date and time (Unix ms) in the UI language. */
export function formatTime(language: string | undefined, ms: number): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(ms);
}
