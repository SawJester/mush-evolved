// Sign-in, sessions and display names over HTTP (#283, #284). The Worker sends
// /auth/* and /api/* here (index.ts); everything else goes on to the rooms.
//
//   GET  /auth/<provider>/start[?link=1]  to the provider's consent page; `link` adds it to the signed-in account
//   GET  /auth/<provider>/callback        back from the provider; redirects to `/` or `/?auth=<AuthOutcome>`
//   POST /auth/logout                      ends this device's session
//   GET  /api/me                           MeResponse
//   POST /api/signup  { name }             confirms the name of a first sign-in: creates the account
//   POST /api/rename  { name }             at most once a day
//   POST /api/me/double-mush-odds { on }   the account's private double Mush odds setting (#688)
//   GET  /auth/dev?name=<name>             dev sign-in for tooling (#287): `npm run dev` on localhost only
//   GET  /api/setups, /api/setups/<id>     and POST /api/setups: posted setups (#233), in setupRoutes.ts
//   GET  /api/staff, /api/staff/audit, /api/staff/ships, POST /api/staff/grant, /api/staff/revoke   staff roles, audit log & running ships (#352, #77, #433), in staffRoutes.ts
//   GET  /api/games?before=&limit=         finished multiplayer games (#155), in gameRoutes.ts
//   GET  /api/games/<id>                   one finished game's summary (#368), in replayRoutes.ts
//   GET  /api/games/<id>/stats             one finished game's ship and seat stats (#568), in replayRoutes.ts
//   GET  /api/games/<id>/end               what one finished game's ended post-game page shows (#792), in replayRoutes.ts
//   GET  /api/games/<id>/replay[/<n>]      a finished game's replay index and chunks (#337), in replayRoutes.ts
//   GET  /api/watch                        running multiplayer ships to watch (#846), in watchRoutes.ts
//   GET  /api/profiles/<publicId>[/games]  a player's public profile and its finished games (#806), in profileRoutes.ts
//   GET  /api/notifications, POST /api/notifications/read, /api/notifications/test   site notifications (#22), in notificationRoutes.ts
//   POST /api/staff/players/<id>/check-discord   whether a Discord user ID is the account's (#970), in staffSanctionRoutes.ts
//   GET  /api/staff/players, /api/staff/players/<id>, POST /api/staff/sanctions, /api/staff/sanctions/<id>/revoke,
//        /api/staff/sanctions/<id>/retry-room   staff player search, dossier and sanction commands (#660), in staffSanctionRoutes.ts
//   GET  /api/staff/games/<id>/disqualifications, POST /api/staff/disqualifications, /api/staff/disqualifications/<id>/reverse
//        disqualified games and players (#663), in staffDisqualificationRoutes.ts
//   GET  /api/staff/appeals, POST /api/staff/appeals/<id>/resolve   the staff appeals queue (#662), in staffAppealRoutes.ts
//   GET  /api/staff/reports, /api/staff/reports/group, POST /api/staff/reports/close   the staff reports queue (#961), in staffReportRoutes.ts
//   GET  /api/sanctions/mine, POST /api/sanctions/<id>/acknowledge, /api/sanctions/<id>/appeal   the player's own sanctions (#659), in sanctionRoutes.ts
//   GET  /api/openapi.json, /api/docs      the OpenAPI document and its docs page (#324), where cheats are on
//
// A site-banned account (#659) is refused (403 `site_banned`) on every staff route and every mutating /api route but
// its notices and sanctions (`siteBanGuarded`, sanctionRoutes.ts); it can still sign in, log out and read.
//
// Session, OAuth-state and sign-up cookies each hold a random ID (only the
// session and sign-up IDs' hashes are stored). They are HttpOnly and
// SameSite=Lax, so another site can't POST with them; on a deployment they are
// Secure with the `__Host-` prefix. Never log a cookie or the OAuth `code`.

import {
  checkDisplayName,
  hasPermission,
  parsePostSetup,
  isAuthProvider,
  type AuthOutcome,
  type AuthProvider,
  type DoubleMushOddsResponse,
  type MeResponse,
  type RenameResponse,
  type SignupResponse,
} from "@mush2/shared";
import { type Context, Hono } from "hono";
import { type AccountStore, nameKey, RENAME_INTERVAL_MS, sha256Hex } from "./accountStore.ts";
import { type DoubleMushOddsRequest, type NameRequest, parseDoubleMushOddsRequest, parseNameRequest } from "./apiSchemas.ts";
import { json, type JsonResponse, jsonBody } from "./http.ts";
import { authorizeUrl, fetchProfile, oauthCredentials, randomToken, usesPkce } from "./oauth.ts";
import { DOCUMENT_PATH, docsPageRoute, docsWrongMethodRoute, documentRoute } from "./openapi.ts";
import { listGames } from "./gameRoutes.ts";
import type { GameStore } from "./gameStore.ts";
import { allowAuthRequest } from "./rateLimit.ts";
import { gameEndRoute, gameStatsRoute, gameSummaryRoute, replayChatRoute, replayChunkRoute, replayIndexRoute, type ReplayReader, type ReplayRouteDeps } from "./replayRoutes.ts";
import { profileGamesRoute, profileRoute, type ProfileRouteDeps } from "./profileRoutes.ts";
import type { SetupStore } from "./setupStore.ts";
import type { ShipStore } from "./shipStore.ts";
import type { RoomRetireOutcome } from "./staff.ts";
import type { StaffStore } from "./staffStore.ts";
import {
  type StaffRetiredShipsRouteDeps,
  type StaffRetireRouteDeps,
  type StaffRouteDeps,
  type StaffShipsRouteDeps,
  staffAuditRoute,
  staffGrantRoute,
  staffListRoute,
  staffRetiredShipsRoute,
  staffRetireShipRoute,
  staffRevokeRoute,
  staffShipsRoute,
} from "./staffRoutes.ts";
import {
  parseMarkNotificationsRead,
  parseStaffDisqualify,
  parseStaffGrant,
  parseStaffCheckDiscord,
  parseStaffIssueSanction,
  parseStaffRetireShip,
  parseStaffRevoke,
  parseStaffRevokeSanction,
  parseStaffReverseDisqualification,
  parseStaffResolveAppeal,
  parseStaffCloseReports,
  parseAppealSanction,
  parseSubmitReport,
} from "./apiSchemas.ts";
import { listNotificationsRoute, markNotificationsReadRoute, type NotificationRouteDeps, testNotificationRoute } from "./notificationRoutes.ts";
import type { NotificationStore } from "./notificationStore.ts";
import type { ResolveReportInput, ResolveReportResult } from "./GameRoom.ts";
import { MAX_REPORT_BODY, type ReportRouteDeps, reportSeatsRoute, submitReportRoute } from "./reportRoutes.ts";
import type { ReportStore } from "./reportStore.ts";
import { listSetups, lookupSetup, MAX_SETUP_BODY, postSetup, type SetupRouteDeps } from "./setupRoutes.ts";
import { acknowledgeWarningRoute, appealSanctionRoute, mySanctionsRoute, SITE_BANNED, type SanctionRouteDeps, siteBanGuarded } from "./sanctionRoutes.ts";
import type { LiveRoomDeps } from "./sanctionEnforcement.ts";
import type { SanctionStore } from "./sanctionStore.ts";
import { type StaffAppealRouteDeps, staffAppealsRoute, staffResolveAppealRoute } from "./staffAppealRoutes.ts";
import {
  type StaffDisqualificationRouteDeps,
  staffDisqualifyRoute,
  staffGameRoute,
  staffReverseDisqualificationRoute,
} from "./staffDisqualificationRoutes.ts";
import { staffCloseReportsRoute, staffReportGroupRoute, type StaffReportRouteDeps, staffReportsRoute } from "./staffReportRoutes.ts";
import {
  type StaffSanctionRouteDeps,
  staffCheckDiscordRoute,
  staffIssueSanctionRoute,
  staffPlayerRoute,
  staffPlayerSearchRoute,
  staffRetryRoomRoute,
  staffRevokeSanctionRoute,
} from "./staffSanctionRoutes.ts";
import { failure, logWarn } from "./log.ts";
import { watchableShipsRoute } from "./watchRoutes.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Sessions last 30 days, renewed while in use. */
export const SESSION_MS = 30 * DAY_MS;
/** A session is extended only when less than this remains, so a request doesn't always mean a write. */
export const RENEW_BELOW_MS = 15 * DAY_MS;
/** Time to finish signing in at the provider. */
const OAUTH_STATE_MS = 10 * 60 * 1000;
/** Time to confirm a name after a first sign-in. */
export const SIGNUP_MS = 60 * 60 * 1000;
/** Largest JSON body accepted by /api/*. */
const MAX_BODY = 1024;
/** Largest JSON body accepted by /api/staff/* (carries a staff reason, up to 2 KB like /admin/staff/*). */
const MAX_STAFF_BODY = 2048;
/** Largest JSON body accepted by /api/staff/sanctions/* (a player-facing reason and a staff note, up to 1000 characters
 * each, and up to 500 report ids), the appeal routes and closing reports. */
const MAX_SANCTION_BODY = 16_384;

export interface AuthDeps {
  store: AccountStore;
  /** Posted setups (#233), served under /api/setups. */
  setups: SetupStore;
  /** Finished games (#155), served under /api/games. */
  games: GameStore;
  /** The replays' R2 bucket (#336), read under /api/games/<id>/replay (#337). */
  replays: ReplayReader;
  /** Staff grants and their audit log (#352), under /api/staff. */
  staff: StaffStore;
  /** Running ships (#431, #433), read under /api/staff/ships. */
  ships: ShipStore;
  /** Room IDs currently boarding in any lobby's pre-selection phase (#433). */
  boardingRooms?: () => Promise<ReadonlySet<string>>;
  /** The delayed day of a ship to watch (#846, `GameRoom.spectatorDay`); null when nobody can watch it. */
  spectatorDay?: (roomId: string) => Promise<number | null>;
  /** Force-ends a running multiplayer ship (#353, `GameRoom.staffRetire`). */
  retireShip?: (roomId: string, unreadable: boolean) => Promise<RoomRetireOutcome>;
  /** Lets each lobby forget a retired open ship at once (#353). */
  recheckLobbies?: () => Promise<void>;
  /** Player & message reports (#74), under /api/reports. */
  reports: ReportStore;
  /** Site notifications (#22), under /api/notifications and counted in /api/me. */
  notifications: NotificationStore;
  /** Sanctions (#658, #659): the account's standing, its own record, and the site-ban guard. */
  sanctions: SanctionStore;
  /** The running rooms a sanction acts on (#659, #660): kick, rename, standing checks. Tests replace it. */
  liveRooms?: LiveRoomDeps;
  /** Resolves a report against a live GameRoom Durable Object (#74). */
  resolveInRoom: (roomId: string, reporterAccountId: string, input: ResolveReportInput) => Promise<ResolveReportResult>;
  now: number;
  /** For the provider requests; tests replace it. */
  fetcher?: typeof fetch;
  /** Revokes the seat tokens handed to a session (its hash) when it ends (#285): logout, or another account signing in on the device. The account stays aboard. */
  revokeSeats?: (accountId: string, sessionKey: string) => Promise<void>;
}

/** What the OAuth-state cookie holds between start and callback. */
interface OAuthState {
  provider: AuthProvider;
  state: string;
  verifier: string | null;
  /** The account to add the identity to, or null to sign in. */
  link: string | null;
}

// ---- Cookies

type CookieKind = "session" | "oauth" | "signup";

/**
 * `__Host-mush2_session` on a deployment. Locally (DEV_SERVER) there's no HTTPS,
 * and cookies ignore ports while each worktree has its own local D1, so the name
 * carries the port instead: the page's, since Vite's proxy keeps the Host header
 * (`mush2_session_5173` in the main checkout).
 */
function cookieName(kind: CookieKind, env: Env, url: URL): string {
  return env.DEV_SERVER === "true" ? `mush2_${kind}_${url.port || "80"}` : `__Host-mush2_${kind}`;
}

function setCookie(kind: CookieKind, value: string, maxAgeMs: number, env: Env, url: URL): string {
  const secure = env.DEV_SERVER === "true" ? "" : "; Secure";
  // i18n-ignore: a Set-Cookie header, not text
  return `${cookieName(kind, env, url)}=${value}; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}; HttpOnly; SameSite=Lax${secure}`;
}

const clearCookie = (kind: CookieKind, env: Env, url: URL) => setCookie(kind, "", 0, env, url);

function readCookie(request: Request, kind: CookieKind, env: Env, url: URL): string | null {
  const name = cookieName(kind, env, url);
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || null;
  }
  return null;
}

function encodeState(state: OAuthState): string {
  return btoa(JSON.stringify(state)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeState(value: string | null): OAuthState | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(atob(value.replace(/-/g, "+").replace(/_/g, "/"))) as Partial<OAuthState>;
    if (typeof parsed.provider !== "string" || !isAuthProvider(parsed.provider) || typeof parsed.state !== "string") return null;
    return {
      provider: parsed.provider,
      state: parsed.state,
      verifier: typeof parsed.verifier === "string" ? parsed.verifier : null,
      link: typeof parsed.link === "string" ? parsed.link : null,
    };
  } catch {
    return null;
  }
}

// ---- Responses

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

/**
 * Over the limit (#305). A page navigation (OAuth start, dev sign-in) goes back to the sign-in screen with a
 * message, since a bare 429 would show the browser's own error page; the JSON routes answer 429.
 */
function rateLimited(path: string): Response {
  if (path.startsWith("/auth/")) return redirect(outcome("rate_limited"));
  const response = json({ ok: false, error: "rate_limited", reason: "rate_limited" }, 429);
  response.headers.set("Retry-After", "60");
  return response;
}

const outcome = (result: AuthOutcome) => `/?auth=${result}`;

// ---- Sessions

/** The request's session cookie, unchecked (the Matchmaker reads it from its socket's upgrade request, #285). */
export function sessionCookie(request: Request, env: Env): string | null {
  return readCookie(request, "session", env, new URL(request.url));
}

export interface CurrentSession {
  accountId: string;
  sessionId: string;
  /** Set when the session was just renewed: the cookie with its new lifetime. */
  renewedCookie: string | null;
}

/** The request's session, if valid; renews it when less than RENEW_BELOW_MS remains. */
export async function currentSession(request: Request, env: Env, store: AccountStore, now: number): Promise<CurrentSession | null> {
  const url = new URL(request.url);
  const sessionId = readCookie(request, "session", env, url);
  if (!sessionId) return null;
  const session = await store.getSession(sessionId, now);
  if (!session) return null;
  let renewedCookie: string | null = null;
  if (session.expiresAt - now < RENEW_BELOW_MS && (await store.renewSession(sessionId, now, now + SESSION_MS))) {
    renewedCookie = setCookie("session", sessionId, SESSION_MS, env, url);
  }
  return { accountId: session.accountId, sessionId, renewedCookie };
}

/**
 * The signed-in account, for the rate limit's key (#305): one D1 read, and only when there is a session cookie. Unlike
 * `currentSession` it never renews. A failed read counts the request by address instead.
 */
async function sessionAccount(request: Request, env: Env, deps: AuthDeps): Promise<string | null> {
  const sessionId = sessionCookie(request, env);
  if (!sessionId) return null;
  try {
    return (await deps.store.getSession(sessionId, deps.now))?.accountId ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether the account is site-banned now (#659). A failed read lets the request through (logged), as `sessionAccount`
 * does: the route then reads D1 itself, and every staff route checks its own permissions.
 */
async function siteBanned(accountId: string, deps: AuthDeps): Promise<boolean> {
  try {
    return (await deps.sanctions.accountStanding(accountId, deps.now)).siteBan !== null;
  } catch (e) {
    logWarn("site_ban_check_failed", failure(e));
    return false;
  }
}

/** Deletes a session after revoking its seat tokens. A failed revoke doesn't keep anyone signed in. */
async function endSession(sessionId: string, deps: AuthDeps): Promise<void> {
  const session = await deps.store.getSession(sessionId, deps.now);
  if (session && deps.revokeSeats) {
    try {
      await deps.revokeSeats(session.accountId, await sha256Hex(sessionId));
    } catch (e) {
      logWarn("seat_revoke_failed", failure(e));
    }
  }
  await deps.store.deleteSession(sessionId);
}

/**
 * A new session for the account, replacing the request's own if it had one. Returns the cookies to set. Signing in as
 * someone else ends the old session with its seats; signing in again as the same account keeps this device's games.
 */
async function signIn(request: Request, env: Env, deps: AuthDeps, accountId: string): Promise<string[]> {
  const url = new URL(request.url);
  const old = readCookie(request, "session", env, url);
  if (old) {
    const session = await deps.store.getSession(old, deps.now);
    if (session?.accountId === accountId) await deps.store.deleteSession(old);
    else await endSession(old, deps);
  }
  const sessionId = await deps.store.createSession(accountId, deps.now + SESSION_MS);
  return [setCookie("session", sessionId, SESSION_MS, env, url)];
}

/** Ends this device's pending sign-up, if any (row and cookie). Returns the cookie to set. */
async function endSignup(request: Request, env: Env, deps: AuthDeps): Promise<string> {
  const url = new URL(request.url);
  const signupId = readCookie(request, "signup", env, url);
  if (signupId) await deps.store.deleteSignup(signupId);
  return clearCookie("signup", env, url);
}

/** Ends this device's session, if any (row and cookie), revoking its seats. Returns the cookie to set. */
async function signOut(request: Request, env: Env, deps: AuthDeps): Promise<string> {
  const url = new URL(request.url);
  const sessionId = readCookie(request, "session", env, url);
  if (sessionId) await endSession(sessionId, deps);
  return clearCookie("session", env, url);
}

// ---- Routes

/** What every route reads: `c.env` in the app below. */
interface ApiBindings {
  env: Env;
  deps: AuthDeps;
}

// A plain Response on purpose: no client calls a wrong method, so the typed client needn't list these.
const methodNotAllowed = (): Response => json({ error: "method_not_allowed" }, 405);

/** The setup routes' view of a request (setupRoutes.ts). */
const setupDeps = (request: Request, { env, deps }: ApiBindings): SetupRouteDeps => ({
  setups: deps.setups,
  now: deps.now,
  rulesVersion: env.RULES_VERSION ?? "dev",
  session: () => currentSession(request, env, deps.store, deps.now),
});

/** The replay routes' view of a request (replayRoutes.ts). */
const replayDeps = (request: Request, { env, deps }: ApiBindings): ReplayRouteDeps => ({
  games: deps.games,
  replays: deps.replays,
  account: () => sessionAccount(request, env, deps),
  mayViewRetired: async () => {
    const accountId = await sessionAccount(request, env, deps);
    if (!accountId || !deps.staff) return false;
    return hasPermission(await deps.staff.roles(accountId), "view_ships");
  },
});

/** What the public profile routes read (profileRoutes.ts): never the session. */
const profileDeps = ({ deps }: ApiBindings): ProfileRouteDeps => ({ accounts: deps.store, games: deps.games });

/** The staff routes' view of a request (staffRoutes.ts). */
const staffDeps = (request: Request, { env, deps }: ApiBindings): StaffRouteDeps => ({
  accounts: deps.store,
  staff: deps.staff,
  now: deps.now,
  session: () => currentSession(request, env, deps.store, deps.now),
});

/** The deployment's name (wrangler.jsonc `DEPLOYMENT`); `dev` where it isn't set (tests, an old `.dev.vars`). */
const deploymentOf = (env: Env): string => env.DEPLOYMENT ?? "dev";

/** The staff running-ships route's view of a request (staffRoutes.ts, #433). */
const staffShipsDeps = (request: Request, bindings: ApiBindings): StaffShipsRouteDeps => ({
  ...staffDeps(request, bindings),
  ships: bindings.deps.ships,
  boardingRooms: bindings.deps.boardingRooms ?? (async () => new Set<string>()),
  deployment: deploymentOf(bindings.env),
});

/** The staff retired-ships route's view of a request (staffRoutes.ts, #353). */
const staffRetiredShipsDeps = (request: Request, bindings: ApiBindings): StaffRetiredShipsRouteDeps => ({
  ...staffDeps(request, bindings),
  games: bindings.deps.games,
});

/** The staff retire-ship route's view of a request (staffRoutes.ts, #353). */
const staffRetireDeps = (request: Request, bindings: ApiBindings): StaffRetireRouteDeps => ({
  ...staffDeps(request, bindings),
  retireShip: bindings.deps.retireShip ?? (async () => "not_found"),
  recheckLobbies: bindings.deps.recheckLobbies ?? (async () => {}),
  sanctions: bindings.deps.sanctions,
  deployment: deploymentOf(bindings.env),
});

/** The report routes' view of a request (reportRoutes.ts). */
const reportDeps = (request: Request, { env, deps }: ApiBindings): ReportRouteDeps => ({
  reports: deps.reports,
  games: deps.games,
  now: deps.now,
  session: () => currentSession(request, env, deps.store, deps.now),
  resolveInRoom: deps.resolveInRoom,
});

/** The notification routes' view of a request (notificationRoutes.ts). */
const notificationDeps = (request: Request, { env, deps }: ApiBindings): NotificationRouteDeps => ({
  notifications: deps.notifications,
  now: deps.now,
  session: () => currentSession(request, env, deps.store, deps.now),
  cheats: env.ALLOW_CHEATS === "true",
});

/** The player's own sanction routes' view of a request (sanctionRoutes.ts). */
const sanctionDeps = (request: Request, { env, deps }: ApiBindings): SanctionRouteDeps => ({
  sanctions: deps.sanctions,
  now: deps.now,
  session: () => currentSession(request, env, deps.store, deps.now),
});

/** Without `liveRooms` (some tests), every room counts as unreachable, so the answer says `roomActionFailed`. */
const NO_LIVE_ROOMS: LiveRoomDeps = {
  currentShip: async () => null,
  kick: async () => "unavailable",
  renameSeat: async () => "unavailable",
  checkStanding: async () => "unavailable",
  dropVote: async () => {
    throw new Error("no live rooms");
  },
};

/** The staff player pages' view of a request (staffSanctionRoutes.ts, #660). */
const staffSanctionDeps = (request: Request, bindings: ApiBindings): StaffSanctionRouteDeps => ({
  ...staffDeps(request, bindings),
  sanctions: bindings.deps.sanctions,
  reports: bindings.deps.reports,
  live: bindings.deps.liveRooms ?? NO_LIVE_ROOMS,
});

/** The disqualification routes' view of a request (staffDisqualificationRoutes.ts, #663). */
const staffDisqualificationDeps = (request: Request, bindings: ApiBindings): StaffDisqualificationRouteDeps => ({
  ...staffDeps(request, bindings),
  games: bindings.deps.games,
  sanctions: bindings.deps.sanctions,
});

/** The staff appeals queue's view of a request (staffAppealRoutes.ts, #662). */
const staffAppealDeps = (request: Request, bindings: ApiBindings): StaffAppealRouteDeps => ({
  ...staffDeps(request, bindings),
  sanctions: bindings.deps.sanctions,
});

/** The staff reports queue's view of a request (staffReportRoutes.ts, #961). */
const staffReportDeps = (request: Request, bindings: ApiBindings): StaffReportRouteDeps => ({
  ...staffDeps(request, bindings),
  reports: bindings.deps.reports,
});

/** OAuth routes are browser redirects only, so a wrong method is 405 and an unknown provider 404. */
const oauthRoute =
  (handler: typeof start) =>
  (c: Context<{ Bindings: ApiBindings }>): Promise<Response> | Response => {
    const provider = c.req.param("provider") ?? "";
    if (!isAuthProvider(provider)) return json({ error: "not_found" }, 404);
    if (c.req.method !== "GET") return methodNotAllowed();
    return handler(c.req.raw, c.env.env, c.env.deps, provider);
  };

/**
 * The /auth and /api routes (#324). Keep the routes in one chain (`.get(...).post(...)`): the typed client in `web`
 * reads the routes from this value's type (`ApiType`, apiTypes.ts), and a route added in a separate statement is
 * missing from it. A route's responses reach the client through its handler's return type (`json`'s JsonResponse) and
 * its body through `jsonBody`. Each path ends with `.all(path, methodNotAllowed)`, since Hono answers a known path
 * with the wrong method 404. Every route but the docs' own is in the OpenAPI document (openapi.ts; a test checks).
 */
export const api = new Hono<{ Bindings: ApiBindings }>()
  // Counted before the route runs (#305). Not limited: logout, which must always work, and the OAuth callback, which
  // only follows a limited start (a forged one fails on the state cookie before any D1 or provider request).
  .use(async (c, next) => {
    const path = c.req.path;
    if (path === "/auth/logout" || /^\/auth\/[a-z]+\/callback$/.test(path)) return next();
    const { env, deps } = c.env;
    const accountId = await sessionAccount(c.req.raw, env, deps);
    const setupPost = path === "/api/setups" && c.req.method === "POST";
    if (!(await allowAuthRequest(env, c.req.raw, { accountId, signup: path === "/api/signup", setupPost }))) return rateLimited(path);
    // The site-ban guard (#659), after the rate limit: default deny on staff and mutating routes (sanctionRoutes.ts).
    if (accountId && siteBanGuarded(c.req.method, path) && (await siteBanned(accountId, deps))) return json(SITE_BANNED, 403);
    return next();
  })
  .all("/auth/:provider{[a-z]+}/start", oauthRoute(start))
  .all("/auth/:provider{[a-z]+}/callback", oauthRoute(callback))
  .get("/auth/dev", (c) => devSignIn(c.req.raw, c.env.env, c.env.deps))
  .all("/auth/dev", methodNotAllowed)
  .post("/auth/logout", (c) => logout(c.req.raw, c.env.env, c.env.deps))
  .all("/auth/logout", methodNotAllowed)
  .get("/api/me", (c) => me(c.req.raw, c.env.env, c.env.deps))
  .all("/api/me", methodNotAllowed)
  .post("/api/signup", jsonBody(MAX_BODY, parseNameRequest), (c) => signup(c.req.raw, c.env.env, c.env.deps, c.req.valid("json").body))
  .all("/api/signup", methodNotAllowed)
  .post("/api/rename", jsonBody(MAX_BODY, parseNameRequest), (c) => rename(c.req.raw, c.env.env, c.env.deps, c.req.valid("json").body))
  .all("/api/rename", methodNotAllowed)
  .post("/api/me/double-mush-odds", jsonBody(MAX_BODY, parseDoubleMushOddsRequest), (c) =>
    setDoubleMushOdds(c.req.raw, c.env.env, c.env.deps, c.req.valid("json").body),
  )
  .all("/api/me/double-mush-odds", methodNotAllowed)
  .get("/api/staff", (c) => staffListRoute(staffDeps(c.req.raw, c.env)))
  .all("/api/staff", methodNotAllowed)
  .get("/api/staff/audit", (c) =>
    staffAuditRoute(
      {
        before: c.req.query("before"),
        limit: c.req.query("limit"),
        actor: c.req.query("actor"),
        target: c.req.query("target"),
        room: c.req.query("room"),
        action: c.req.query("action"),
        includeListed: c.req.query("includeListed"),
      },
      staffDeps(c.req.raw, c.env),
    ),
  )
  .all("/api/staff/audit", methodNotAllowed)
  .get("/api/staff/ships", (c) => staffShipsRoute(c.req.query("language"), staffShipsDeps(c.req.raw, c.env)))
  .all("/api/staff/ships", methodNotAllowed)
  .get("/api/staff/ships/retired", (c) =>
    staffRetiredShipsRoute({ before: c.req.query("before"), limit: c.req.query("limit") }, staffRetiredShipsDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/ships/retired", methodNotAllowed)
  .post("/api/staff/ships/retire", jsonBody(MAX_STAFF_BODY, parseStaffRetireShip), (c) =>
    staffRetireShipRoute(c.req.valid("json").body, staffRetireDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/ships/retire", methodNotAllowed)
  .post("/api/staff/grant", jsonBody(MAX_STAFF_BODY, parseStaffGrant), (c) => staffGrantRoute(c.req.valid("json").body, staffDeps(c.req.raw, c.env)))
  .all("/api/staff/grant", methodNotAllowed)
  .post("/api/staff/revoke", jsonBody(MAX_STAFF_BODY, parseStaffRevoke), (c) => staffRevokeRoute(c.req.valid("json").body, staffDeps(c.req.raw, c.env)))
  .all("/api/staff/revoke", methodNotAllowed)
  .get("/api/staff/players", (c) => staffPlayerSearchRoute(c.req.query("q"), staffSanctionDeps(c.req.raw, c.env)))
  .all("/api/staff/players", methodNotAllowed)
  .get("/api/staff/players/:id", (c) => staffPlayerRoute(c.req.param("id"), staffSanctionDeps(c.req.raw, c.env)))
  .all("/api/staff/players/:id", methodNotAllowed)
  .post("/api/staff/players/:id/check-discord", jsonBody(MAX_SANCTION_BODY, parseStaffCheckDiscord), (c) =>
    staffCheckDiscordRoute(c.req.param("id"), c.req.valid("json").body, staffSanctionDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/players/:id/check-discord", methodNotAllowed)
  .post("/api/staff/sanctions", jsonBody(MAX_SANCTION_BODY, parseStaffIssueSanction), (c) =>
    staffIssueSanctionRoute(c.req.valid("json").body, staffSanctionDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/sanctions", methodNotAllowed)
  .post("/api/staff/sanctions/:id/revoke", jsonBody(MAX_SANCTION_BODY, parseStaffRevokeSanction), (c) =>
    staffRevokeSanctionRoute(c.req.param("id"), c.req.valid("json").body, staffSanctionDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/sanctions/:id/revoke", methodNotAllowed)
  .post("/api/staff/sanctions/:id/retry-room", (c) => staffRetryRoomRoute(c.req.param("id"), staffSanctionDeps(c.req.raw, c.env)))
  .all("/api/staff/sanctions/:id/retry-room", methodNotAllowed)
  .get("/api/staff/games/:id/disqualifications", (c) => staffGameRoute(c.req.param("id"), staffDisqualificationDeps(c.req.raw, c.env)))
  .all("/api/staff/games/:id/disqualifications", methodNotAllowed)
  .post("/api/staff/disqualifications", jsonBody(MAX_SANCTION_BODY, parseStaffDisqualify), (c) =>
    staffDisqualifyRoute(c.req.valid("json").body, staffDisqualificationDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/disqualifications", methodNotAllowed)
  .post("/api/staff/disqualifications/:id/reverse", jsonBody(MAX_SANCTION_BODY, parseStaffReverseDisqualification), (c) =>
    staffReverseDisqualificationRoute(c.req.param("id"), c.req.valid("json").body, staffDisqualificationDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/disqualifications/:id/reverse", methodNotAllowed)
  .get("/api/staff/appeals", (c) =>
    staffAppealsRoute({ show: c.req.query("show"), cursor: c.req.query("cursor") }, staffAppealDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/appeals", methodNotAllowed)
  .post("/api/staff/appeals/:id/resolve", jsonBody(MAX_SANCTION_BODY, parseStaffResolveAppeal), (c) =>
    staffResolveAppealRoute(c.req.param("id"), c.req.valid("json").body, staffAppealDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/appeals/:id/resolve", methodNotAllowed)
  .get("/api/staff/reports", (c) =>
    staffReportsRoute({ show: c.req.query("show"), sort: c.req.query("sort"), cursor: c.req.query("cursor") }, staffReportDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/reports", methodNotAllowed)
  .get("/api/staff/reports/group", (c) =>
    staffReportGroupRoute({ room: c.req.query("room"), account: c.req.query("account"), show: c.req.query("show") }, staffReportDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/reports/group", methodNotAllowed)
  .post("/api/staff/reports/close", jsonBody(MAX_SANCTION_BODY, parseStaffCloseReports), (c) =>
    staffCloseReportsRoute(c.req.valid("json").body, staffReportDeps(c.req.raw, c.env)),
  )
  .all("/api/staff/reports/close", methodNotAllowed)
  .get("/api/setups", (c) => listSetups(setupDeps(c.req.raw, c.env)))
  .post("/api/setups", jsonBody(MAX_SETUP_BODY, parsePostSetup), (c) => postSetup(c.req.valid("json").body, setupDeps(c.req.raw, c.env)))
  .all("/api/setups", methodNotAllowed)
  // The raw segment, not c.req.param("id"): lookupSetup decodes it itself and refuses an encoded "/".
  .get("/api/setups/:id", (c) => lookupSetup(new URL(c.req.url).pathname.slice("/api/setups/".length), setupDeps(c.req.raw, c.env)))
  .all("/api/setups/:id", methodNotAllowed)
  .get("/api/games", (c) => listGames({ before: c.req.query("before"), limit: c.req.query("limit") }, c.env.deps.games))
  .all("/api/games", methodNotAllowed)
  .get("/api/games/:id", (c) => gameSummaryRoute(c.req.param("id"), replayDeps(c.req.raw, c.env)))
  .all("/api/games/:id", methodNotAllowed)
  .get("/api/games/:id/stats", (c) => gameStatsRoute(c.req.param("id"), replayDeps(c.req.raw, c.env)))
  .all("/api/games/:id/stats", methodNotAllowed)
  .get("/api/games/:id/end", (c) => gameEndRoute(c.req.param("id"), replayDeps(c.req.raw, c.env)))
  .all("/api/games/:id/end", methodNotAllowed)
  .get("/api/games/:id/replay", (c) => replayIndexRoute(c.req.param("id"), replayDeps(c.req.raw, c.env)))
  .all("/api/games/:id/replay", methodNotAllowed)
  .get("/api/games/:id/replay/chat", (c) =>
    replayChatRoute(c.req.param("id"), c.req.header("Accept-Encoding") ?? null, replayDeps(c.req.raw, c.env)),
  )
  .all("/api/games/:id/replay/chat", methodNotAllowed)
  .get("/api/games/:id/replay/:n", (c) =>
    replayChunkRoute(c.req.param("id"), c.req.param("n"), c.req.header("Accept-Encoding") ?? null, replayDeps(c.req.raw, c.env)),
  )
  .all("/api/games/:id/replay/:n", methodNotAllowed)
  .get("/api/watch", ({ env: { deps } }) => watchableShipsRoute({ ships: deps.ships, spectatorDay: deps.spectatorDay ?? (async () => null) }))
  .all("/api/watch", methodNotAllowed)
  .get("/api/profiles/:publicId", (c) => profileRoute(c.req.param("publicId"), profileDeps(c.env)))
  .all("/api/profiles/:publicId", methodNotAllowed)
  .get("/api/profiles/:publicId/games", (c) =>
    profileGamesRoute(c.req.param("publicId"), { before: c.req.query("before"), limit: c.req.query("limit") }, profileDeps(c.env)),
  )
  .all("/api/profiles/:publicId/games", methodNotAllowed)
  .post("/api/reports", jsonBody(MAX_REPORT_BODY, parseSubmitReport), (c) => submitReportRoute(c.req.valid("json").body, reportDeps(c.req.raw, c.env)))
  .all("/api/reports", methodNotAllowed)
  .get("/api/reports/seats", (c) => reportSeatsRoute(c.req.query("rooms"), reportDeps(c.req.raw, c.env)))
  .all("/api/reports/seats", methodNotAllowed)
  .get("/api/notifications", (c) => listNotificationsRoute(notificationDeps(c.req.raw, c.env)))
  .all("/api/notifications", methodNotAllowed)
  .post("/api/notifications/read", jsonBody(MAX_BODY, parseMarkNotificationsRead), (c) =>
    markNotificationsReadRoute(c.req.valid("json").body, notificationDeps(c.req.raw, c.env)),
  )
  .all("/api/notifications/read", methodNotAllowed)
  .get("/api/sanctions/mine", (c) => mySanctionsRoute(sanctionDeps(c.req.raw, c.env)))
  .all("/api/sanctions/mine", methodNotAllowed)
  .post("/api/sanctions/:id/acknowledge", (c) => acknowledgeWarningRoute(c.req.param("id"), sanctionDeps(c.req.raw, c.env)))
  .all("/api/sanctions/:id/acknowledge", methodNotAllowed)
  .post("/api/sanctions/:id/appeal", jsonBody(MAX_SANCTION_BODY, parseAppealSanction), (c) =>
    appealSanctionRoute(c.req.param("id"), c.req.valid("json").body, sanctionDeps(c.req.raw, c.env)),
  )
  .all("/api/sanctions/:id/appeal", methodNotAllowed)
  // Cheats only: 404 like an unknown path elsewhere, whatever the method.
  .post("/api/notifications/test", (c) => testNotificationRoute(notificationDeps(c.req.raw, c.env)))
  .all("/api/notifications/test", (c) => (c.env.env.ALLOW_CHEATS === "true" ? methodNotAllowed() : json({ error: "not_found" }, 404)))
  // The OpenAPI document and its docs page (openapi.ts): where cheats are on, else 404 like any unknown path, whatever the method.
  .get(DOCUMENT_PATH, (c) => documentRoute(c.env.env, { name: MAX_BODY, staff: MAX_STAFF_BODY, sanction: MAX_SANCTION_BODY, setup: MAX_SETUP_BODY, report: MAX_REPORT_BODY }))
  .all(DOCUMENT_PATH, (c) => docsWrongMethodRoute(c.env.env))
  .get("/api/docs", (c) => docsPageRoute(c.env.env, c))
  .all("/api/docs", (c) => docsWrongMethodRoute(c.env.env))
  .notFound(() => json({ error: "not_found" }, 404));

/** Handles /auth/* and /api/*; null for any other path. */
export async function handleAuth(request: Request, env: Env, deps: AuthDeps): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/auth/") && !path.startsWith("/api/")) return null;
  return api.fetch(request, { env, deps });
}

async function start(request: Request, env: Env, deps: AuthDeps, provider: AuthProvider): Promise<Response> {
  const url = new URL(request.url);
  const credentials = oauthCredentials(provider, env);
  if (!credentials) return json({ error: "not_configured" }, 503);
  const cookies: string[] = [];
  let link: string | null = null;
  if (url.searchParams.get("link") === "1") {
    const session = await currentSession(request, env, deps.store, deps.now);
    if (!session) return redirect(outcome("failed"));
    link = session.accountId;
    if (session.renewedCookie) cookies.push(session.renewedCookie);
  }
  const state: OAuthState = { provider, state: randomToken(), verifier: usesPkce(provider) ? randomToken() : null, link };
  const location = await authorizeUrl(provider, credentials, callbackUrl(url, provider), state.state, state.verifier);
  cookies.push(setCookie("oauth", encodeState(state), OAUTH_STATE_MS, env, url));
  return redirect(location, cookies);
}

const callbackUrl = (url: URL, provider: AuthProvider) => `${url.origin}/auth/${provider}/callback`;

async function callback(request: Request, env: Env, deps: AuthDeps, provider: AuthProvider): Promise<Response> {
  const url = new URL(request.url);
  // The state cookie is single-use: cleared whatever happens.
  const cookies = [clearCookie("oauth", env, url)];
  const fail = (result: AuthOutcome) => redirect(outcome(result), cookies);

  const saved = decodeState(readCookie(request, "oauth", env, url));
  if (url.searchParams.get("error")) return fail("denied");
  const code = url.searchParams.get("code");
  // A callback this browser didn't start (a forged or replayed link) is refused here.
  if (!saved || saved.provider !== provider || !code || url.searchParams.get("state") !== saved.state) return fail("failed");
  const credentials = oauthCredentials(provider, env);
  if (!credentials) return fail("failed");

  let profile: Awaited<ReturnType<typeof fetchProfile>>;
  try {
    profile = await fetchProfile(provider, credentials, callbackUrl(url, provider), code, saved.verifier, deps.fetcher);
  } catch {
    return fail("failed");
  }
  const existing = await deps.store.findAccountByIdentity(provider, profile.providerUserId);

  if (saved.link) {
    // Linking: still signed in to the account that asked. Accounts are never merged.
    const session = await currentSession(request, env, deps.store, deps.now);
    if (!session || session.accountId !== saved.link) return fail("failed");
    if (session.renewedCookie) cookies.push(session.renewedCookie);
    if (existing) return fail(existing.id === saved.link ? "linked" : "identity_taken");
    const added = await deps.store.addIdentity(saved.link, provider, profile.providerUserId, deps.now);
    return fail(added === "ok" ? "linked" : added);
  }

  // Signing in, as opposed to linking, replaces whoever this device was signed in or signing up as.
  cookies.push(await endSignup(request, env, deps));
  if (existing) {
    cookies.push(...(await signIn(request, env, deps, existing.id)));
    return redirect("/", cookies);
  }

  // A first sign-in: the account waits for a confirmed name (/api/signup). The
  // device is signed out first, so a sign-up never sits beside a session (and
  // can't make a second account for whoever was signed in).
  cookies.push(await signOut(request, env, deps));
  const checked = profile.name === null ? null : checkDisplayName(profile.name);
  const suggestedName = checked?.ok ? checked.name : null;
  const signupId = await deps.store.createSignup(
    { provider, providerUserId: profile.providerUserId, suggestedName },
    deps.now + SIGNUP_MS,
  );
  cookies.push(setCookie("signup", signupId, SIGNUP_MS, env, url));
  return redirect(outcome("signup"), cookies);
}

/** Dev sign-in's provider. Its identities are only ever reached through `devSignIn`, and it reaches no other provider's. */
export const DEV_PROVIDER = "dev";

/**
 * Dev sign-in (#287): signs this browser in to the test account named `?name=`, creating it the first time, so
 * tooling (screenshots, a11y, the play skill) can join multiplayer without Google or Discord. Only on a local dev
 * server: `DEV_SERVER`, which no deployment sets (not ALLOW_CHEATS, which the test deployment has), and a localhost
 * host as a second guard. It only signs in to accounts made here (provider `dev`, keyed by the name); a name held by
 * a real account is refused. A GET, so a tool can just open the page; it redirects to `/`.
 */
async function devSignIn(request: Request, env: Env, deps: AuthDeps): Promise<Response> {
  const url = new URL(request.url);
  if (env.DEV_SERVER !== "true" || (url.hostname !== "localhost" && url.hostname !== "127.0.0.1")) return json({ error: "not_found" }, 404);
  const checked = checkDisplayName(url.searchParams.get("name") ?? "");
  if (!checked.ok) return json({ error: checked.reason }, 400);
  const key = nameKey(checked.name);
  let account = await deps.store.findAccountByIdentity(DEV_PROVIDER, key);
  if (!account) {
    const created = await deps.store.createAccount(checked.name, DEV_PROVIDER, key, deps.now);
    if (!created.ok) return json({ error: created.reason }, 409);
    account = created.account;
  }
  return redirect("/", [await endSignup(request, env, deps), ...(await signIn(request, env, deps, account.id))]);
}

/** Ends this device's session, and a pending sign-up too: the next person on this browser must not finish it. */
async function logout(request: Request, env: Env, deps: AuthDeps): Promise<JsonResponse<{ ok: true }>> {
  // The device's seat tokens are revoked, but the account stays aboard: signing in again resumes the ship (#321).
  return json({ ok: true as const }, 200, [await signOut(request, env, deps), await endSignup(request, env, deps)]);
}

async function me(request: Request, env: Env, deps: AuthDeps): Promise<JsonResponse<MeResponse>> {
  const url = new URL(request.url);
  const session = await currentSession(request, env, deps.store, deps.now);
  const cookies = session?.renewedCookie ? [session.renewedCookie] : [];
  const account = session && (await deps.store.getAccount(session.accountId));
  const singlePlayer = env.ALLOW_CHEATS === "true";
  if (account) {
    const [identities, currentShip, staffRoles, unreadNotifications, standing, inactiveKick] = await Promise.all([
      deps.store.identities(account.id),
      deps.store.currentShip(account.id),
      deps.staff.roles(account.id),
      deps.notifications.unreadCount(account.id),
      deps.sanctions.accountStanding(account.id, deps.now),
      deps.notifications.newestUnread(account.id, "inactive_kick"),
    ]);
    const providers = identities.map((i) => i.provider).filter(isAuthProvider);
    const allowedAt = account.renamedAt === null ? null : account.renamedAt + RENAME_INTERVAL_MS;
    const body: MeResponse = {
      status: "signed_in",
      account: {
        id: account.id,
        publicId: account.publicId,
        displayName: account.displayName,
        providers,
        renameAllowedAt: allowedAt !== null && allowedAt > deps.now ? allowedAt : null,
        // The player's own information; the room ID stays server-side (#320).
        aboard: currentShip !== null,
        staffRoles,
        unreadNotifications,
        inactiveKick,
        standing,
        doubleMushOdds: account.doubleMushOdds,
      },
      singlePlayer,
    };
    return json(body, 200, cookies);
  }
  const signupId = readCookie(request, "signup", env, url);
  const pending = signupId && (await deps.store.getSignup(signupId, deps.now));
  if (pending) {
    // The suggestion may have been taken since the callback; then the field starts empty.
    const free = pending.suggestedName !== null && !(await deps.store.nameTaken(pending.suggestedName));
    const body: MeResponse = { status: "signup", suggestedName: free ? pending.suggestedName : null, singlePlayer };
    return json(body, 200, cookies);
  }
  const body: MeResponse = { status: "signed_out", singlePlayer };
  return json(body, 200, cookies);
}

/** `body` is null when it isn't `{ name }` JSON; that is answered as an empty name, after the sign-up check. */
async function signup(request: Request, env: Env, deps: AuthDeps, body: NameRequest | null): Promise<JsonResponse<SignupResponse, 200 | 400>> {
  const url = new URL(request.url);
  const reply = (body: SignupResponse, cookies: string[] = []) => json(body, body.ok ? 200 : 400, cookies);
  const signupId = readCookie(request, "signup", env, url);
  const pending = signupId && (await deps.store.getSignup(signupId, deps.now));
  if (!signupId || !pending) return reply({ ok: false, reason: "no_signup" });
  const checked = checkDisplayName(body?.name ?? "");
  if (!checked.ok) return reply({ ok: false, reason: checked.reason });

  const created = await deps.store.createAccount(checked.name, pending.provider, pending.providerUserId, deps.now);
  let accountId: string;
  if (created.ok) accountId = created.account.id;
  else if (created.reason === "name_taken") return reply({ ok: false, reason: "name_taken" });
  else {
    // The identity got an account meanwhile (a second tab finished first): sign in to it.
    const existing = await deps.store.findAccountByIdentity(pending.provider, pending.providerUserId);
    if (!existing) return reply({ ok: false, reason: "no_signup" });
    accountId = existing.id;
  }
  return reply({ ok: true }, [...(await signIn(request, env, deps, accountId)), await endSignup(request, env, deps)]);
}

async function rename(request: Request, env: Env, deps: AuthDeps, body: NameRequest | null): Promise<JsonResponse<RenameResponse, 200 | 400>> {
  const reply = (body: RenameResponse, cookies: string[] = []) => json(body, body.ok ? 200 : 400, cookies);
  const session = await currentSession(request, env, deps.store, deps.now);
  const account = session && (await deps.store.getAccount(session.accountId));
  if (!session || !account) return reply({ ok: false, reason: "signed_out" });
  const cookies = session.renewedCookie ? [session.renewedCookie] : [];
  const checked = checkDisplayName(body?.name ?? "");
  if (!checked.ok) return reply({ ok: false, reason: checked.reason }, cookies);
  // A change of case only is a rename; the same name isn't, and doesn't use up the day's rename.
  if (checked.name === account.displayName) return reply({ ok: false, reason: "name_unchanged" }, cookies);
  const result = await deps.store.rename(account.id, checked.name, deps.now);
  return reply(result === "ok" ? { ok: true } : { ok: false, reason: result }, cookies);
}

/**
 * Turns the account's double Mush odds on or off (#688). Only the session's own account: the route takes no account
 * from the request. Rate limited and site-ban guarded by the middleware, like rename.
 */
async function setDoubleMushOdds(
  request: Request,
  env: Env,
  deps: AuthDeps,
  body: DoubleMushOddsRequest | null,
): Promise<JsonResponse<DoubleMushOddsResponse, 200 | 400>> {
  const reply = (body: DoubleMushOddsResponse, cookies: string[] = []) => json(body, body.ok ? 200 : 400, cookies);
  const session = await currentSession(request, env, deps.store, deps.now);
  if (!session) return reply({ ok: false, reason: "signed_out" });
  const cookies = session.renewedCookie ? [session.renewedCookie] : [];
  if (!body) return reply({ ok: false, reason: "bad_request" }, cookies);
  // The account went while the session outlived it: answered as signed out.
  if (!(await deps.store.setDoubleMushOdds(session.accountId, body.on))) return reply({ ok: false, reason: "signed_out" }, cookies);
  return reply({ ok: true, on: body.on }, cookies);
}
