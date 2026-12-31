// Shared wording for sanctions (#661), on the player's and the staff's pages: the cited rule's name, a sanction's status
// and a date in the reader's language.

import { BAN_KINDS, conductRuleName, type PlayerSanction, WARNING_KINDS } from "@mush2/shared";
import type { TFunction } from "i18next";
import { DEFAULT_LOCALE, matchLocale } from "../i18n/locale.ts";

/** The cited code-of-conduct rule's number and name in the UI language; an unknown code shows as stored. */
export function ruleName(language: string | undefined, code: string): string {
  return conductRuleName(matchLocale(language) ?? DEFAULT_LOCALE, code);
}

/** A date and time (Unix ms) in the UI language. */
export function formatTime(language: string | undefined, ms: number): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

/** Whether the sanction is lifted, in force, ended or acknowledged, as a sentence; null for a kind that has no status. */
export function sanctionStatus(t: TFunction, language: string | undefined, s: PlayerSanction): string | null {
  const time = (ms: number) => formatTime(language, ms);
  const { revokedAt, expiresAt, acknowledgedAt } = s;
  if (revokedAt !== null) return t(($) => $.sanctions.status.revoked, { time: time(revokedAt) });
  if (WARNING_KINDS.includes(s.kind)) {
    if (acknowledgedAt === null) return t(($) => $.sanctions.status.unacknowledged);
    return t(($) => $.sanctions.status.acknowledged, { time: time(acknowledgedAt) });
  }
  if (!BAN_KINDS.includes(s.kind)) return null;
  if (expiresAt === null) return t(($) => $.sanctions.status.permanent);
  if (expiresAt > Date.now()) return t(($) => $.sanctions.status.active, { time: time(expiresAt) });
  return t(($) => $.sanctions.status.ended, { time: time(expiresAt) });
}
