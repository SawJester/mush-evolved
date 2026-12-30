import { getServerByName, routePartykitRequest } from "partyserver";
import { LOBBY_LANGUAGES } from "@mush2/shared";
import { accountStoreFor } from "./accountStore.ts";
import { handleAdmin } from "./adminRoutes.ts";
import { handleAuth } from "./auth.ts";
import type { ResolveReportInput } from "./GameRoom.ts";
import { gameStoreFor } from "./gameStore.ts";
import { withoutClientId } from "./connectionId.ts";
import { crossOriginUpgrade } from "./origin.ts";
import { notificationStoreFor } from "./notificationStore.ts";
import { reportStoreFor } from "./reportStore.ts";
import type { LiveRoomDeps } from "./sanctionEnforcement.ts";
import { sanctionStoreFor } from "./sanctionStore.ts";
import { withSecurityHeaders } from "./securityHeaders.ts";
import { setupStoreFor } from "./setupStore.ts";
import { shipStoreFor } from "./shipStore.ts";
import { staffStoreFor } from "./staffStore.ts";
import { sweepRunning, sweepShips } from "./shipSweep.ts";

export { GameRoom } from "./GameRoom.ts";
export { Matchmaker } from "./Matchmaker.ts";

// /auth/* and /api/* are sign-in, accounts, setups, finished games and their replays (auth.ts, setupRoutes.ts,
// gameRoutes.ts, replayRoutes.ts). /admin/* is operator tools, only where `ADMIN_TOKEN` is set (adminRoutes.ts). /parties/game-room/:id and /parties/matchmaker/:id go to the Durable Objects.
/** The running rooms a sanction acts on (sanctionEnforcement.ts), for the staff sanction routes (#660). */
function liveRoomDepsFor(env: Env): LiveRoomDeps {
  const room = (roomId: string) => getServerByName(env.GameRoom, roomId);
  return {
    currentShip: (accountId) => accountStoreFor(env).currentShip(accountId),
    kick: async (roomId, accountId) => (await room(roomId)).kick(accountId),
    renameSeat: async (roomId, accountId, name) => (await room(roomId)).renameSeat(accountId, name),
    checkStanding: async (roomId, accountId) => (await room(roomId)).checkStanding(accountId),
    dropVote: async (accountId) => {
      await Promise.all(LOBBY_LANGUAGES.map(async (lang) => (await getServerByName(env.Matchmaker, lang)).dropVote(accountId)));
    },
  };
}

async function route(request: Request, env: Env): Promise<Response> {
  if (crossOriginUpgrade(request)) return new Response("Forbidden", { status: 403 });
  const store = accountStoreFor(env);
  // A session that ends leaves its newest ship, even one it died on and still watches.
  const revokeSeats = async (accountId: string, sessionKey: string) => {
    const [newest] = await store.ships(accountId);
    if (newest) await (await getServerByName(env.GameRoom, newest.roomId)).revokeSession(sessionKey);
  };
  const recheckLobbies = async () => {
    await Promise.all(LOBBY_LANGUAGES.map(async (lang) => (await getServerByName(env.Matchmaker, lang)).recheckOpen()));
  };
  const admin = await handleAdmin(request, env, () => ({
    ships: shipStoreFor(env),
    openRooms: async () =>
      (await Promise.all(LOBBY_LANGUAGES.map(async (lang) => (await getServerByName(env.Matchmaker, lang)).openRoomId()))).filter(
        (id): id is string => id !== null,
      ),
    retire: async (roomId) => (await getServerByName(env.GameRoom, roomId)).retire(),
    recheckLobbies,
    staff: { accounts: store, staff: staffStoreFor(env), now: Date.now() },
    sanctions: sanctionStoreFor(env),
  }));
  if (admin) return admin;
  const boardingRooms = async () =>
    new Set(
      (await Promise.all(LOBBY_LANGUAGES.map(async (lang) => (await getServerByName(env.Matchmaker, lang)).boardingRoomId()))).filter(
        (id): id is string => id !== null,
      ),
    );
  const resolveInRoom = async (roomId: string, reporterAccountId: string, input: ResolveReportInput) =>
    (await getServerByName(env.GameRoom, roomId)).resolveReport(reporterAccountId, input);
  const auth = await handleAuth(request, env, {
    store,
    setups: setupStoreFor(env),
    games: gameStoreFor(env),
    replays: env.REPLAYS,
    staff: staffStoreFor(env),
    ships: shipStoreFor(env),
    boardingRooms,
    spectatorDay: async (roomId) => (await getServerByName(env.GameRoom, roomId)).spectatorDay(),
    retireShip: async (roomId, unreadable) => (await getServerByName(env.GameRoom, roomId)).staffRetire(unreadable),
    recheckLobbies,
    reports: reportStoreFor(env),
    notifications: notificationStoreFor(env),
    sanctions: sanctionStoreFor(env),
    liveRooms: liveRoomDepsFor(env),
    resolveInRoom,
    now: Date.now(),
    revokeSeats,
  });
  if (auth) return auth;
  return (await routePartykitRequest(request, env, { onBeforeConnect: withoutClientId })) ?? new Response("Not found", { status: 404 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Every Worker response gets the security headers (#81); static files get theirs from web/public/_headers.
    return withSecurityHeaders(await route(request, env));
  },

  // The daily cron (triggers.crons in wrangler.jsonc): expired sessions and sign-ups are deleted, and open
  // account_ships rows whose ship doesn't have the account aboard are closed, and the rows of ships that aren't
  // running are removed (#431).
  async scheduled(_controller, env): Promise<void> {
    const store = accountStoreFor(env);
    const now = Date.now();
    await store.deleteExpired(now);
    await sweepShips(store, async (roomId) => (await getServerByName(env.GameRoom, roomId)).seatAccounts(), now);
    await sweepRunning(shipStoreFor(env), async (roomId) => (await getServerByName(env.GameRoom, roomId)).running());
  },
} satisfies ExportedHandler<Env>;
