// Which account held a seat when (#531). With leaving the ship (#529), one seat can be played by two accounts in a
// row: the one who left and the one who took the body over. The record keeps the first in `account:<seat>` and each
// takeover in `holder:<seq>`; `moderation.json` carries both as `SeatHolder`s, so a report about something said in a
// seat reaches the account that said it. Moderators only: none of this is ever in a view or a public route.

import type { PlayerId, RateLimitCount, SeatHolder } from "@mush2/shared";

/** A record position (`{ seq }`, the input's `input:<seq>`) or a server time (`{ at }`, as on blocked text). */
export type HolderMoment = { seq: number } | { at: number };

/**
 * The account that held `seat` at `moment`: the latest holder from at or before it, so a takeover's own input is the
 * new holder's. Null before the seat's first holder, or for a seat no account ever held.
 */
export function holderAt(holders: readonly SeatHolder[], seat: PlayerId, moment: HolderMoment): string | null {
  let best: SeatHolder | null = null;
  for (const h of holders) {
    if (h.seat !== seat) continue;
    if ("seq" in moment ? h.fromSeq > moment.seq : h.at > moment.at) continue;
    if (!best || h.fromSeq > best.fromSeq) best = h;
  }
  return best?.accountId ?? null;
}

/** Counts one rejected message against `seat` under the account holding it now. Mutates `counts`. */
export function countRateLimited(counts: RateLimitCount[], seat: PlayerId, accountId: string | null): void {
  const entry = counts.find((c) => c.seat === seat && c.accountId === accountId);
  if (entry) entry.count++;
  else counts.push({ seat, accountId, count: 1 });
}

/**
 * The stored counts, from either shape: a list (#531), or the older per-seat record, whose hits go to the seat's
 * account as stored (a seat could not change hands then).
 */
export function loadRateLimited(stored: RateLimitCount[] | Record<PlayerId, number> | undefined, accounts: Record<PlayerId, string>): RateLimitCount[] {
  if (!stored) return [];
  if (Array.isArray(stored)) return stored;
  return Object.entries(stored).map(([seat, count]) => ({ seat, accountId: accounts[seat] ?? null, count }));
}
