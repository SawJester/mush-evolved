// Fills a dev ship for `npm run perf`: accounts for every free seat, joined and posting over plain WebSockets as
// players do, so nothing here needs a server route of its own. The developer cheats (dev and test servers only) cover
// what players could not do in seconds: planets, and moving about for the room log.
//
// All text is plain numbered filler.

import type { ChannelId, GameClientMessage, GameServerMessage, MatchmakerClientMessage, MatchmakerServerMessage, PlayerView } from "@mush2/shared";
import { runName } from "../play/devSignIn.ts";

/** How much there is of everything. A chat page is 50 messages, so every main channel has at least one full page. */
const VOLUME = { global: 150, threads: 12, perThread: 8, privateChannels: 3, perPrivate: 60, logRounds: 3, planets: 4 };
/** The Spanish ship, off the one the owner plays on in dev. */
const LANGUAGE = "es";
/** Where the measured player stands: the lab, where the research shows. */
export const START_ROOM = "LABORATORY";
const REPLY_TIMEOUT_MS = 20_000;
/** The dev server's chat limit is per 10 seconds; a refused message waits this long before going again. */
const SLOW_DOWN_WAIT_MS = 1000;

export interface Player {
  cookie: string;
  roomId: string;
  token: string;
  seat: Seat;
}

/** The account's session cookie, from the dev sign-in. */
async function signIn(server: string, name: string): Promise<string> {
  const response = await fetch(new URL(`/auth/dev?name=${encodeURIComponent(name)}`, server), { redirect: "manual" });
  const cookie = response.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => c.includes("session"));
  if (!cookie) throw new Error(`dev sign-in failed (${response.status}): it needs \`npm run dev\` on localhost`);
  return cookie;
}

function open(server: string, path: string, cookie: string): WebSocket {
  // Node's WebSocket takes headers, which the browser's (and so the type) does not.
  const init = { headers: { Cookie: cookie } } as unknown as string[];
  return new WebSocket(new URL(path, server.replace(/^http/, "ws")), init);
}

/** The first message `pick` returns something for. Rejects if the socket closes or nothing comes. */
function next<M, T>(socket: WebSocket, what: string, pick: (msg: M) => T | undefined): Promise<T> {
  if (socket.readyState >= WebSocket.CLOSING) return Promise.reject(new Error(`${what}: the socket is already closed`));
  return new Promise((done, failed) => {
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      settle();
    };
    const onMessage = (e: MessageEvent) => {
      try {
        const found = pick(JSON.parse(String(e.data)) as M);
        if (found !== undefined) finish(() => done(found));
      } catch (error) {
        finish(() => failed(error));
      }
    };
    const onClose = (e: CloseEvent) => finish(() => failed(new Error(`${what}: the server closed the socket (${e.code} ${e.reason})`)));
    const timer = setTimeout(() => finish(() => failed(new Error(`${what}: no answer in ${REPLY_TIMEOUT_MS / 1000}s`))), REPLY_TIMEOUT_MS);
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);
  });
}

/** One player's game socket. */
class Seat {
  private nextId = 1;
  private socket: WebSocket;
  /** The view on connecting; later diffs are not applied. */
  readonly view: PlayerView;

  private constructor(socket: WebSocket, view: PlayerView) {
    this.socket = socket;
    this.view = view;
  }

  static async connect(server: string, roomId: string, token: string, cookie: string): Promise<Seat> {
    const socket = open(server, `/parties/game-room/${roomId}?token=${encodeURIComponent(token)}`, cookie);
    const view = await next(socket, "game", (m: GameServerMessage) => (m.type === "view" ? m.view : undefined));
    return new Seat(socket, view);
  }

  /** Sends a message and waits for the server to apply it; a rate-limited one is sent again. */
  async send(msg: GameClientMessage): Promise<void> {
    for (let attempt = 0; attempt < 30; attempt++) {
      const reqId = `perf-${this.nextId++}`;
      const answer = next(this.socket, msg.type, (m: GameServerMessage) => (m.type === "ack" && m.id === reqId ? { error: m.error } : undefined));
      this.socket.send(JSON.stringify({ ...msg, reqId }));
      const { error } = await answer;
      if (!error) return;
      if (error !== "slow_down") throw new Error(`the server refused ${JSON.stringify(msg)}: ${error}`);
      await new Promise((done) => setTimeout(done, SLOW_DOWN_WAIT_MS));
    }
    throw new Error(`still rate-limited: ${JSON.stringify(msg)}`);
  }

  close(): void {
    this.socket.close();
  }
}

/** Boards one new account onto the open ship, or returns null if that ship has closed since `ship` was boarded. */
async function board(server: string, ship: string | null, n: number): Promise<Player | null> {
  const cookie = await signIn(server, runName(`Perf ${n}`));
  const socket = open(server, `/parties/matchmaker/${LANGUAGE}`, cookie);
  try {
    const queued = await next(socket, "lobby", (m: MatchmakerServerMessage) => (m.type === "queued" ? m : undefined));
    if (ship !== null && queued.openSetupId === null) return null;
    const matched = next(socket, "boarding", (m: MatchmakerServerMessage) => {
      if (m.type === "error") throw new Error(`boarding refused: ${m.message}`);
      return m.type === "matched" ? m : undefined;
    });
    socket.send(JSON.stringify({ type: "queue", name: `Perf ${n}`, character: "random" } satisfies MatchmakerClientMessage));
    const { roomId, token } = await matched;
    if (ship !== null && roomId !== ship) throw new Error("another ship opened while this one was filling: is someone else joining the Spanish dev ship?");
    return { cookie, roomId, token, seat: await Seat.connect(server, roomId, token, cookie) };
  } finally {
    socket.close();
  }
}

/** Posts `count` messages in `channel`, dealt out among `players`, each posting its own in turn. */
function posts(players: readonly Player[], channel: ChannelId, count: number): { by: Player; msg: GameClientMessage }[] {
  return Array.from({ length: count }, (_, i) => ({
    by: players[i % players.length]!,
    // Mixed lengths and some Markdown, as real chat has.
    msg: { type: "chat", channel, text: `Message ${i + 1}${i % 3 ? "" : ` with **bold** text and a longer line of filler, ${"so that it wraps onto more lines ".repeat(3)}`}` },
  }));
}

async function sendAll(jobs: readonly { by: Player; msg: GameClientMessage }[]): Promise<void> {
  await Promise.all([...new Set(jobs.map((job) => job.by))].map(async (player) => {
    for (const { by, msg } of jobs) if (by === player) await player.seat.send(msg);
  }));
}

/** Repairs every door of the player's room: some random doors start broken on each ship, and each try can fail. */
async function repairDoors(server: string, player: Player): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const now = await Seat.connect(server, player.roomId, player.token, player.cookie);
    now.close();
    const broken = now.view.doors.find((d) => d.broken);
    if (!broken) return;
    await player.seat.send({ type: "action", action: { type: "repair", door: broken.id } });
  }
  throw new Error(`a door of ${START_ROOM} is still broken after 60 repairs`);
}

/** Boards every free seat on the open Spanish ship until it closes. */
async function boardShip(server: string): Promise<Player[]> {
  const players: Player[] = [];
  try {
    // One at a time: a ship boards one joiner at a time anyway.
    for (;;) {
      const player = await board(server, players[0]?.roomId ?? null, players.length + 1);
      if (!player) break;
      players.push(player);
    }
    return players;
  } catch (e) {
    for (const p of players) p.seat.close();
    throw e;
  }
}

/**
 * Fills a fresh Spanish ship (if the open one already had players aboard, it fills the rest to close it and boards a
 * new one), then seeds its chat, threads, channels, room log and planets. Returns the player to measure, whose socket
 * is closed so the page can take the seat, and `close` for the others, who stay connected meanwhile.
 */
export async function fillGame(server: string, say: (line: string) => void): Promise<{ player: Player; close: () => void }> {
  let players = await boardShip(server);
  // If someone was already aboard before our first player joined, we wouldn't control their seat (so they wouldn't
  // stand in START_ROOM). Finishing that ship closed it, so board a fresh one.
  if (players[0] && players[0].seat.view.players.length > 0) {
    for (const p of players) p.seat.close();
    say(`retired a partly full ship (${players.length} free seat${players.length === 1 ? "" : "s"}); boarding a fresh one`);
    players = await boardShip(server);
  }
  const close = () => {
    for (const p of players) p.seat.close();
  };
  try {
    const me = players[0];
    const crew = players.slice(1);
    if (!me || me.seat.view.players.length > 0 || crew.length < 2) {
      throw new Error("could not board a fresh Spanish dev ship: is someone else joining it?");
    }
    say(`boarded ${players.length} players`);

    await Promise.all(players.map(async ({ seat }) => {
      for (const cheat of ["infiniteMp", "infiniteAp", "infiniteHp", "infiniteMorale", "invincible", "instantActions"] as const) await seat.send({ type: "cheat", cheat, on: true });
      await seat.send({ type: "kube", op: "teleport", arg: START_ROOM });
    }));
    // The same role every run: a Mush also has the Mush channel.
    await me.seat.send({ type: "roleCheat", role: "human" });

    await repairDoors(server, crew[0]!);

    // The ship's planets are public once orbited. Each warp makes one; this player stays in the cheat room.
    const pilot = crew.at(-1)!;
    await pilot.seat.send({ type: "cheatRoom" });
    for (let i = 0; i < VOLUME.planets; i++) await pilot.seat.send({ type: "kube", op: "warpToPlanet", arg: "FOREST" });

    const others = crew.map((p) => p.seat.view.you.id);
    for (let i = 0; i < VOLUME.privateChannels; i++) await me.seat.send({ type: "createChannel", name: `Channel ${i + 1}`, members: others });
    for (let i = 0; i < VOLUME.threads; i++) await crew[i % crew.length]!.seat.send({ type: "createThread", name: `Thread ${i + 1}`, text: "First message" });
    const seeded = await Seat.connect(server, me.roomId, me.token, me.cookie);
    const { threads, privateChannels } = seeded.view;
    seeded.close();

    await sendAll([
      ...posts(players, "global", VOLUME.global),
      ...privateChannels.flatMap((c) => posts(players.filter((p) => c.members.includes(p.seat.view.you.id)), c.id, VOLUME.perPrivate)),
      ...threads.flatMap((t) => posts(players, t.id, VOLUME.perThread)),
    ]);

    // The room log: the crew leaves and comes back, which everyone in the room sees.
    const beside = me.seat.view.rooms[START_ROOM]![0]!;
    const walkers = crew.slice(0, -1);
    await sendAll(walkers.flatMap((by) =>
      Array.from({ length: VOLUME.logRounds }, () => [beside, START_ROOM]).flat().map((to) => ({ by, msg: { type: "action", action: { type: "move", to } } satisfies GameClientMessage })),
    ));

    me.seat.close();
    return { player: me, close };
  } catch (e) {
    close();
    throw e;
  }
}

/** What the seat sees, to check and print that the game is really full. */
export async function volumeOf(server: string, player: Player): Promise<{ crew: number; chat: number; threads: number; channels: number; log: number; planets: number; room: string }> {
  const seat = await Seat.connect(server, player.roomId, player.token, player.cookie);
  seat.close();
  const v = seat.view;
  return {
    crew: v.players.length + 1,
    chat: Object.values(v.chatCounts).reduce((sum: number, n) => sum + (n ?? 0), 0),
    threads: v.threads.length,
    channels: v.privateChannels.length,
    log: v.log.length,
    planets: v.sharedPlanets.length,
    room: v.you.room,
  };
}
