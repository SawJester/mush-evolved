// Fixed-window, per-connection message limiter. In-memory only, which is fine:
// a Durable Object instance owns all of its connections.

export class RateLimiter {
  private windows = new Map<string, { start: number; count: number }>();

  constructor(
    private maxPerWindow: number,
    private windowMs: number,
  ) {}

  /** `scale` multiplies the limit, for a dev server that wants more headroom. */
  allow(key: string, now = Date.now(), scale = 1): boolean {
    const w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }
    w.count += 1;
    return w.count <= this.maxPerWindow * scale;
  }

  forget(key: string): void {
    this.windows.delete(key);
  }

  /** Drops windows that have ended, so keys that outlive their sockets (an account, an address) don't pile up. */
  prune(now = Date.now()): void {
    for (const [key, w] of this.windows) if (now - w.start >= this.windowMs) this.windows.delete(key);
  }
}

/** Open sockets one client address may hold in each matchmaker and each game room (#626). */
export const MAX_SOCKETS_PER_IP = 8;

/**
 * True if a socket from `ip` would go over the per-address cap: `others` are the room's open sockets besides the new
 * one, `ipOf` reads the address each connected with. `scale` multiplies the cap, as for the message limits.
 */
export function overSocketCap<C>(others: Iterable<C>, ipOf: (c: C) => string | undefined, ip: string, scale = 1): boolean {
  let count = 0;
  for (const c of others) if (ipOf(c) === ip) count++;
  return count >= MAX_SOCKETS_PER_IP * scale;
}

// ---- Sign-in and account routes (#305)
//
// /auth/* and /api/* run in the stateless Worker, where an in-memory RateLimiter would count per isolate and
// barely limit anything. Cloudflare's rate-limiting binding (`ratelimits` in wrangler.jsonc) counts per location
// instead. Its period can only be 10 or 60 seconds, so there is no per-day cap on new accounts; the per-minute
// sign-up limit is all it can give.

/** What a rate-limiting binding exposes. */
export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The bindings are optional so a missing one (tests, an old config) limits nothing rather than breaking sign-in. */
export interface RateLimitEnv {
  AUTH_LIMIT?: RateLimitBinding;
  SIGNUP_LIMIT?: RateLimitBinding;
  SETUP_POST_LIMIT?: RateLimitBinding;
  SOLO_LAUNCH_LIMIT?: RateLimitBinding;
  DEV_SERVER?: string;
  ALLOW_CHEATS?: string;
}

/** Like DEV_RATE_SCALE for the DOs: a dev or test server spreads requests over this many keys, so its limits are this many times larger (shared by everyone on that server, which is fine for tooling). */
export const AUTH_DEV_SCALE = 10;
let devTurn = 0;

/** `key`, spread over AUTH_DEV_SCALE keys on a dev or test server. */
function spreadKey(env: RateLimitEnv, key: string): string {
  return env.DEV_SERVER === "true" || env.ALLOW_CHEATS === "true" ? `${key}#${devTurn++ % AUTH_DEV_SCALE}` : key;
}

/** The client's address as Cloudflare saw it; one shared bucket for a request without one (local dev). */
export const clientKey = (request: Request): string => request.headers.get("CF-Connecting-IP") ?? "unknown";

/**
 * True if the request may go on. A signed-in request (`accountId`) is counted per account, so players sharing an
 * address (a mobile carrier, a school) don't use up each other's limit; any other is counted per address. `signup`
 * also counts it against the (tighter) new-account limit, always per address, since a sign-up has no account yet.
 * `setupPost` counts a signed-in request against the setup-post limit, per account (#233); a signed-out post is
 * refused by its route anyway.
 * A failing binding lets the request through: a Cloudflare hiccup must not lock everyone out of signing in.
 */
export async function allowAuthRequest(
  env: RateLimitEnv,
  request: Request,
  { accountId, signup, setupPost = false }: { accountId: string | null; signup: boolean; setupPost?: boolean },
): Promise<boolean> {
  const spread = (key: string) => spreadKey(env, key);
  const ip = `ip:${clientKey(request)}`;
  try {
    if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: spread(accountId ? `account:${accountId}` : ip) })).success) return false;
    if (signup && env.SIGNUP_LIMIT && !(await env.SIGNUP_LIMIT.limit({ key: spread(ip) })).success) return false;
    if (setupPost && accountId && env.SETUP_POST_LIMIT && !(await env.SETUP_POST_LIMIT.limit({ key: spread(`account:${accountId}`) })).success) {
      return false;
    }
  } catch {
    return true;
  }
  return true;
}

// ---- Single-player launches (#625)
//
// Each launch creates a Durable Object, so launches are counted per client, not per socket: the matchmaker is one
// Durable Object per lobby language, and its in-memory count would reset with each reconnect and not see the other
// languages. The binding counts across all of them.

/**
 * True if a single-player launch may go on: per account when signed in, otherwise per client address (`clientKey`).
 * A failing or missing binding lets it through, as for sign-in.
 */
export async function allowSoloLaunch(env: RateLimitEnv, { accountId, ip }: { accountId: string | null; ip: string }): Promise<boolean> {
  if (!env.SOLO_LAUNCH_LIMIT) return true;
  try {
    return (await env.SOLO_LAUNCH_LIMIT.limit({ key: spreadKey(env, accountId ? `account:${accountId}` : `ip:${ip}`) })).success;
  } catch {
    return true;
  }
}
