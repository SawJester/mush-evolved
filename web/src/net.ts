import PartySocket from "partysocket";
import type { LobbyLanguage } from "@mush2/shared";
import { watchBuild } from "./buildCheck.ts";

// host:port of the server: the page's own origin unless overridden. Production
// builds are served by the same Worker as the server (static assets), and in dev
// Vite proxies /parties to wrangler (vite.config.ts).
export const PARTY_HOST: string = import.meta.env.VITE_PARTY_HOST ?? location.host;

export function matchmakerSocket(language: LobbyLanguage): PartySocket {
  return watchBuild(new PartySocket({ host: PARTY_HOST, party: "matchmaker", room: language }));
}

/**
 * The seat's game socket. Nothing is queued while it isn't open (#608): a send goes out now or `send` returns false,
 * rather than landing minutes later on reconnect. Liveness and reconnects are `GameTransport`'s (gameTransport.ts).
 */
export function gameSocket(roomId: string, token: string): PartySocket {
  return watchBuild(new PartySocket({ host: PARTY_HOST, party: "game-room", room: roomId, query: { token }, maxEnqueuedMessages: 0 }));
}

/** A spectator's socket (#846, server/src/spectatorFeed.ts): no seat, read-only, the ship eight cycles late. */
export function spectatorSocket(roomId: string): PartySocket {
  return watchBuild(new PartySocket({ host: PARTY_HOST, party: "game-room", room: roomId, query: { spectate: "1" }, maxEnqueuedMessages: 0 }));
}

/** Seat stored per tab so a refresh rejoins the same game. */
export interface SeatTicket {
  roomId: string;
  token: string;
}

const TICKET_KEY = "mush2.seat";

export function loadTicket(): SeatTicket | null {
  const raw = sessionStorage.getItem(TICKET_KEY);
  return raw ? (JSON.parse(raw) as SeatTicket) : null;
}

export function saveTicket(ticket: SeatTicket | null): void {
  if (ticket) sessionStorage.setItem(TICKET_KEY, JSON.stringify(ticket));
  else sessionStorage.removeItem(TICKET_KEY);
}
