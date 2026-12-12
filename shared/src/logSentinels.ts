// Log keys and params the client resolves, with no imports, so the client's i18n can use them without loading log.ts
// and the rules behind it. log.ts re-exports them.

/** The notice a defaced room shows for the rest of the cycle (Defacer, `deface`). */
export const DELOGGED_KEY = "delogged";

/** The sentinel a ninja's name becomes in a log line's character params; the client shows it as "Someone". */
export const SOMEONE = "someone";
