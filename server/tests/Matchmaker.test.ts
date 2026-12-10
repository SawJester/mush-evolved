import { type CharacterId, PRESELECTION, TOO_MANY_SOCKETS_CLOSE, type MatchmakerServerMessage, type Setup, type SetupKnobs, STANDARD_KNOBS, STANDARD_SETUP_ID } from "@mush2/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { SetupStore } from "../src/setupStore.ts";
import { issueTicket } from "../src/staffStore.ts";
import type { JoinResult, SeatAccount, ShipStatus } from "../src/GameRoom.ts";
import { FakeConnection, FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { migratedDatabase } from "./sqliteD1.ts";

/** Stand-in game rooms: each takes crew until full or closed, like GameRoom.join over the rules. */
interface FakeShip {
  /** `left`: the player left during pre-selection, so the body is unclaimed (#529). */
  crew: { name: string; character: string; accountId?: string; dead?: boolean; left?: boolean }[];
  closed: boolean;
  /** The game is over (or the ship retired): nobody is aboard any more. */
  ended?: boolean;
  /** Its snapshot can't be read by this build (#384): it is kept, and its crew stays aboard. */
  unavailable?: boolean;
  /** Resume tokens handed out, by session key. */
  resumed?: string[];
  /** The setup the launching join gave it. */
  setup?: Setup;
  /** The lineup the launching join gave it (lineup.ts). */
  lineup?: CharacterId[];
  /** It launched with the standard setup instead, as GameRoom does with one that doesn't validate. */
  fellBack?: boolean;
}
const ships = new Map<string, FakeShip>();
/** Single-player games launched, by room id. */
const solos = new Map<string, { name: string; character: string }>();
const CLOSES_AT = Date.now() + 3_600_000;
/** The fake ships' seat count. */
const SEATS = 4;
const NEXT_LINEUP = "nextLineup";

vi.mock("partyserver", () => ({
  Server: FakeServer,
  getServerByName: async (_ns: unknown, roomId: string) => ({
    join: async (name: string, character: string, setup: Setup, account?: SeatAccount, _language?: string, lineup?: CharacterId[]): Promise<JoinResult> => {
      const ship = ships.get(roomId) ?? { crew: [], closed: false, setup, fellBack: fallBack, lineup };
      ships.set(roomId, ship);
      const claimed = () => ship.crew.filter((c) => !c.left);
      if (ship.closed || claimed().length >= SEATS) return { ok: false, error: "ship_closed" };
      const body = ship.crew.find((c) => c.character === character);
      if (body && !body.left) return { ok: false, error: "character_taken" };
      if (body) Object.assign(body, { name, accountId: account?.accountId, left: false });
      else ship.crew.push({ name, character, accountId: account?.accountId });
      const full = claimed().length >= SEATS;
      return { ok: true, token: `${roomId}:${name}`, ...shipStatus(ship), closesAt: full ? null : CLOSES_AT };
    },
    status: async () => {
      const ship = ships.get(roomId)!;
      const status = shipStatus(ship);
      await statusDelay;
      return status;
    },
    resume: async (accountId: string, sessionKey: string) => {
      const ship = ships.get(roomId);
      if (ship?.unavailable) return { ok: false, unavailable: true };
      const seat = ship && !ship.ended && ship.crew.find((c) => c.accountId === accountId && !c.dead);
      if (!seat) return { ok: false };
      ship.resumed = [...(ship.resumed ?? []), sessionKey];
      return { ok: true, token: `${roomId}:resumed:${seat.name}` };
    },
    setupSinglePlayer: async (name: string, character: string): Promise<string> => {
      if (solos.has(roomId) || ships.has(roomId)) throw new Error("Game already set up");
      solos.set(roomId, { name, character });
      return `${roomId}:solo`;
    },
  }),
}));
const { Matchmaker } = await import("../src/Matchmaker.ts");

/** Set to make the next ship launched take the standard setup instead of the one it was given. */
let fallBack = false;
/** Awaited by every `status` call after it reads the ship, to hold refreshes in flight. */
let statusDelay: Promise<void> = Promise.resolve();

function shipStatus(ship: FakeShip): ShipStatus {
  const claimed = ship.crew.filter((c) => !c.left);
  const open = !ship.closed && !ship.ended && claimed.length < SEATS;
  const setupId = ship.fellBack ? STANDARD_SETUP_ID : (ship.setup?.id ?? STANDARD_SETUP_ID);
  const unclaimed = ship.crew.filter((c) => c.left).map((c) => c.character);
  return { aboard: claimed.length, seats: SEATS, taken: claimed.map((c) => c.character), unclaimed, lineup: ship.lineup ?? [], closesAt: open ? CLOSES_AT : null, setupId };
}

type Conn = FakeConnection<{ joined: boolean }>;

let storage: FakeStorage;
let store: AccountStore;
let env: { GameRoom: object; DB: unknown };
let mm: InstanceType<typeof Matchmaker>;
let n = 0;
const CHARS = ["chao", "chun", "eleesha", "finola", "frieda", "gioele", "hua", "ian", "janice", "jinsu"];

beforeEach(async () => {
  ships.clear();
  solos.clear();
  n = 0;
  fallBack = false;
  statusDelay = Promise.resolve();
  storage = new FakeStorage();
  const db = migratedDatabase();
  store = new AccountStore(db);
  env = { GameRoom: {}, DB: db };
  mm = new Matchmaker({ storage } as never, env as never);
  (mm as unknown as { name: string }).name = "en";
  await mm.onStart();
});

/** A signed-in player's session cookie, for an account named `name` (made the first time). */
async function signIn(name: string): Promise<{ accountId: string; cookie: string }> {
  const created = await store.createAccount(name, "dev", name.toLowerCase(), Date.now());
  const accountId = created.ok ? created.account.id : (await store.findAccountByIdentity("dev", name.toLowerCase()))!.id;
  const sessionId = await store.createSession(accountId, Date.now() + 3_600_000);
  return { accountId, cookie: `__Host-mush2_session=${sessionId}` };
}

/** Opens a socket, signed in to the account named `as` (default `P<n>`), or signed out with `as: null`. */
async function connectAs(as: string | null, room: InstanceType<typeof Matchmaker> = mm): Promise<Conn> {
  const conn: Conn = new FakeConnection(`c${n++}`);
  (room as unknown as FakeServer).connections.add(conn as never);
  // Each socket its own address, so the per-address cap (#626) doesn't count them together.
  const headers: Record<string, string> = { "CF-Connecting-IP": `ip-${conn.id}` };
  if (as !== null) headers.Cookie = (await signIn(as)).cookie;
  await room.onConnect(conn as never, { request: new Request("https://mush.test/parties/matchmaker/en", { headers }) } as never);
  return conn;
}

const connect = (): Promise<Conn> => connectAs(`P${n}`);
const queue = (c: Conn, name: string, character: string) => mm.onMessage(c as never, JSON.stringify({ type: "queue", name, character }));
const msgs = (c: Conn) => c.messages<MatchmakerServerMessage>();
/** The last message of this type the socket got. */
const last = <T extends MatchmakerServerMessage["type"]>(c: Conn, type: T) =>
  msgs(c).findLast((m) => m.type === type) as Extract<MatchmakerServerMessage, { type: T }> | undefined;
const matched = (c: Conn) => msgs(c).find((m) => m.type === "matched") as { roomId: string; token: string } | undefined;
/** Boards `count` players with distinct characters; returns their connections. */
async function board(count: number, from = 0): Promise<Conn[]> {
  const conns: Conn[] = [];
  for (let i = 0; i < count; i++) conns.push(await connectAs(`P${from + i}`));
  for (const [i, c] of conns.entries()) await queue(c, `P${from + i}`, CHARS[from + i]!);
  return conns;
}

describe("Matchmaker joining", () => {
  it("draws the next ship's lineup before anyone picks, shows it, launches the ship with it, then draws again (owner, 2026-12-03)", async () => {
    const a = await connect();
    const shown = last(a, "queued")!.lineup!;
    expect(shown).toHaveLength(16);
    expect(shown.includes("chao")).toBe(!shown.includes("derek"));
    expect(shown.includes("finola")).toBe(!shown.includes("andie"));
    expect(await storage.get(NEXT_LINEUP)).toEqual(shown);
    await queue(a, "Ann", "frieda");
    const ship = ships.get(matched(a)!.roomId)!;
    expect(ship.lineup).toEqual(shown);
    expect(last(a, "queued")!.lineup).toEqual(shown);
    // The next ship's is drawn anew; a later joiner boards the open ship without passing one.
    expect(await storage.get(NEXT_LINEUP)).toHaveLength(16);
  });

  it("keeps the drawn lineup across a restart", async () => {
    const before = await storage.get(NEXT_LINEUP);
    const again = new Matchmaker({ storage } as never, env as never);
    await again.onStart();
    expect(await storage.get(NEXT_LINEUP)).toEqual(before);
  });

  it("boards the first player at once, on a newly launched ship, with no bots", async () => {
    const [a] = await board(1);
    const m = matched(a!)!;
    expect(ships.get(m.roomId)!.crew).toEqual([{ name: "P0", character: "chao", accountId: expect.any(String) }]);
    expect(last(a!, "queued")).toEqual({ type: "queued", waiting: 1, seats: SEATS, taken: [expect.any(String)], unclaimed: [], lineup: expect.any(Array), openSetupId: STANDARD_SETUP_ID });
    expect(storage.alarm).toBe(CLOSES_AT);
  });

  it("puts later players on the same open ship and tells watchers how many are aboard", async () => {
    const watcher = await connect();
    const [a, b] = await board(2);
    expect(matched(b!)!.roomId).toBe(matched(a!)!.roomId);
    expect(last(watcher, "queued")).toEqual({ type: "queued", waiting: 2, seats: SEATS, taken: [expect.any(String), expect.any(String)], unclaimed: [], lineup: expect.any(Array), openSetupId: STANDARD_SETUP_ID });
  });

  it("shows a body left unclaimed once the ship says it changed, and boards a joiner picking it onto that body (#529)", async () => {
    const watcher = await connect();
    const [a] = await board(2);
    const roomId = matched(a!)!.roomId;
    ships.get(roomId)!.crew[0]!.left = true;
    // Another ship's change is no news.
    await mm.shipChanged("elsewhere");
    expect(last(watcher, "queued")).toMatchObject({ waiting: 2, unclaimed: [] });
    await mm.shipChanged(roomId);
    expect(last(watcher, "queued")).toMatchObject({ waiting: 1, taken: [CHARS[1]], unclaimed: [CHARS[0]] });
    const c = await connectAs("Taker");
    await queue(c, "Taker", CHARS[0]!);
    expect(matched(c)!.roomId).toBe(roomId);
    expect(ships.get(roomId)!.crew).toHaveLength(2);
    expect(last(watcher, "queued")).toMatchObject({ waiting: 2, taken: [CHARS[0], CHARS[1]], unclaimed: [] });
  });

  it("starts a new ship once the open one is full", async () => {
    const first = await board(SEATS);
    const roomId = matched(first[0]!)!.roomId;
    expect(first.every((c) => matched(c)?.roomId === roomId)).toBe(true);
    // No ship open: a new one launches with the standard seats.
    expect(msgs(first[0]!).at(-1)).toMatchObject({ waiting: 0, seats: PRESELECTION.seats });
    expect(storage.alarm).toBeNull();
    const [late] = await board(1, SEATS);
    expect(matched(late!)!.roomId).not.toBe(roomId);
  });

  it("refuses a character someone aboard has, and lets them pick again", async () => {
    await board(1);
    const b = await connect();
    await queue(b, "Bob", "chao");
    expect(msgs(b).at(-1)).toEqual({ type: "characterTaken" });
    expect(matched(b)).toBeUndefined();
    await queue(b, "Bob", "kuanti");
    expect(matched(b)).toBeDefined();
  });

  it("launches a new ship when the open one has closed (its deadline passed)", async () => {
    const [a] = await board(1);
    ships.get(matched(a!)!.roomId)!.closed = true;
    const [b] = await board(1, 1);
    expect(matched(b!)!.roomId).not.toBe(matched(a!)!.roomId);
  });

  it("forgets the open ship when its deadline alarm fires", async () => {
    const watcher = await connect();
    await board(1);
    vi.useFakeTimers({ now: CLOSES_AT });
    try {
      await mm.onAlarm();
    } finally {
      vi.useRealTimers();
    }
    expect(last(watcher, "queued")).toMatchObject({ waiting: 0, openSetupId: null });
    expect(await storage.get("open")).toBeUndefined();
  });

  it("remembers the open ship across a restart", async () => {
    const [a] = await board(1);
    mm = new Matchmaker({ storage } as never, env as never);
    (mm as unknown as { name: string }).name = "en";
    await mm.onStart();
    const [b] = await board(1, 1);
    expect(matched(b!)!.roomId).toBe(matched(a!)!.roomId);
  });

  it("asks a ship stored before `seats` existed for its seat count", async () => {
    await board(1);
    const { seats: _, ...old } = (await storage.get<{ seats: number }>("open"))!;
    await storage.put("open", old);
    mm = new Matchmaker({ storage } as never, env as never);
    (mm as unknown as { name: string }).name = "en";
    await mm.onStart();
    expect(await storage.get("open")).toMatchObject({ seats: SEATS });
    const watcher = await connect();
    await board(1, 1);
    expect(msgs(watcher).at(-1)).toMatchObject({ waiting: 2, seats: SEATS });
  });

  it("rejects malformed messages and ignores a second request on the same connection", async () => {
    const a = await connect();
    await mm.onMessage(a as never, "{}");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "malformed_message" });
    await queue(a, "Ann", "chao");
    await queue(a, "Ann", "kuanti");
    expect([...ships.values()].flatMap((s) => s.crew)).toHaveLength(1);
  });

  it("rejects an unknown character", async () => {
    const a = await connect();
    await queue(a, "Ann", "nobody");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "malformed_message" });
  });

  it("boards simultaneous joiners one at a time, onto one ship", async () => {
    const conns = [await connect(), await connect(), await connect()];
    await Promise.all(conns.map((c, i) => queue(c, `P${i}`, CHARS[i]!)));
    expect(new Set(conns.map((c) => matched(c)!.roomId)).size).toBe(1);
  });

  it("hands each player only their own token", async () => {
    const [a, b] = await board(2);
    expect(a!.sent.join()).not.toContain(matched(b!)!.token);
    expect(b!.sent.join()).not.toContain(matched(a!)!.token);
  });
});

describe("Matchmaker single player", () => {
  const solo = (c: Conn, name: string, character: string) => mm.onMessage(c as never, JSON.stringify({ type: "singlePlayer", name, character }));

  it("launches a new game per player, outside the queue, with any character", async () => {
    const [a, b] = [await connectAs(null), await connectAs(null)];
    await solo(a, "A", "chun");
    await solo(b, "B", "chun");
    const [ma, mb] = [matched(a)!, matched(b)!];
    expect(ma.roomId).not.toBe(mb.roomId);
    expect(ma.token).toBe(`${ma.roomId}:solo`);
    expect(solos.get(ma.roomId)).toEqual({ name: "A", character: "chun" });
    // The multiplayer queue is untouched: the next joiner launches a fresh ship.
    expect(ships.size).toBe(0);
    const [p] = await board(1);
    expect(matched(p!)!.roomId).not.toBe(ma.roomId);
  });

  it("launches once per connection", async () => {
    const c = await connectAs(null);
    await solo(c, "A", "ian");
    await solo(c, "A", "ian");
    expect(solos.size).toBe(1);
  });

  describe("launch limit (#625)", () => {
    /** A fake rate-limit binding allowing `max` calls per key; records the keys. */
    function binding(max: number) {
      const counts = new Map<string, number>();
      const keys: string[] = [];
      return {
        keys,
        limit: async ({ key }: { key: string }) => {
          keys.push(key);
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return { success: counts.get(key)! <= max };
        },
      };
    }
    /** A signed-out socket from `ip`. */
    async function fromIp(ip: string, as: string | null = null): Promise<Conn> {
      const conn: Conn = new FakeConnection(`c${n++}`);
      (mm as unknown as FakeServer).connections.add(conn as never);
      const headers: Record<string, string> = { "CF-Connecting-IP": ip };
      if (as !== null) headers.Cookie = (await signIn(as)).cookie;
      await mm.onConnect(conn as never, { request: new Request("https://mush.test/parties/matchmaker/en", { headers }) } as never);
      return conn;
    }
    const useLimit = (b: ReturnType<typeof binding>) => Object.assign(env, { SOLO_LAUNCH_LIMIT: b });

    it("counts per address across reconnects, and creates nothing once over", async () => {
      useLimit(binding(1));
      await solo(await fromIp("1.2.3.4"), "A", "ian");
      const again = await fromIp("1.2.3.4");
      await solo(again, "A", "ian");
      expect(solos.size).toBe(1);
      expect(last(again, "error")?.message).toBe("too_many_launches");
      // Freed to try again later on the same socket.
      expect(again.state?.joined).toBe(false);
      // Another address has its own count.
      await solo(await fromIp("5.6.7.8"), "B", "ian");
      expect(solos.size).toBe(2);
    });

    it("counts a signed-in player per account, not per address", async () => {
      const b = binding(1);
      useLimit(b);
      await solo(await fromIp("1.2.3.4", "Ann"), "Ann", "ian");
      await solo(await fromIp("1.2.3.4", "Bob"), "Bob", "ian");
      expect(solos.size).toBe(2);
      expect(b.keys.every((k) => k.startsWith("account:"))).toBe(true);
    });

    it("lets the launch through when the binding fails", async () => {
      useLimit({ keys: [], limit: async () => Promise.reject(new Error("down")) } as never);
      await solo(await fromIp("1.2.3.4"), "A", "ian");
      expect(solos.size).toBe(1);
    });
  });
});

describe("Matchmaker per-client limits (#626)", () => {
  async function fromIp(ip: string, as: string | null = null): Promise<Conn> {
    const conn: Conn = new FakeConnection(`c${n++}`);
    (mm as unknown as FakeServer).connections.add(conn as never);
    const headers: Record<string, string> = { "CF-Connecting-IP": ip };
    if (as !== null) headers.Cookie = (await signIn(as)).cookie;
    await mm.onConnect(conn as never, { request: new Request("https://mush.test/parties/matchmaker/en", { headers }) } as never);
    return conn;
  }
  const errors = (c: Conn) => msgs(c).filter((m) => m.type === "error").length;

  it("caps open sockets per address, freeing a place when one closes", async () => {
    const open = [];
    for (let i = 0; i < 8; i++) open.push(await fromIp("1.2.3.4"));
    expect(open.every((c) => c.closed === null)).toBe(true);
    expect((await fromIp("1.2.3.4")).closed?.code).toBe(TOO_MANY_SOCKETS_CLOSE);
    expect((await fromIp("5.6.7.8")).closed).toBeNull();
    open[0]!.close(1000, "bye");
    mm.onClose(open[0] as never);
    expect((await fromIp("1.2.3.4")).closed).toBeNull();
  });

  it("keeps a signed-out client's message count across a reconnect", async () => {
    const a = await fromIp("1.2.3.4");
    for (let i = 0; i < 5; i++) await mm.onMessage(a as never, "x");
    expect(errors(a)).toBe(5);
    a.close(1000, "bye");
    mm.onClose(a as never);
    const b = await fromIp("1.2.3.4");
    await mm.onMessage(b as never, "x");
    expect(errors(b)).toBe(0);
    // Another address has its own count.
    const c = await fromIp("5.6.7.8");
    await mm.onMessage(c as never, "x");
    expect(errors(c)).toBe(1);
  });

  it("counts a signed-in client per account, so players sharing an address don't share it", async () => {
    const ann = await fromIp("1.2.3.4", "Ann");
    for (let i = 0; i < 5; i++) await mm.onMessage(ann as never, "x");
    const bob = await fromIp("1.2.3.4", "Bob");
    await mm.onMessage(bob as never, "x");
    expect(errors(bob)).toBe(1);
  });
});

describe("Matchmaker join cooldown (#627)", () => {
  /** Ann, who left a ship in pre-selection `ago` ms ago (5 minutes of cooldown from then). */
  async function annLeft(ago: number): Promise<string> {
    const { accountId } = await signIn("Ann");
    const left = Date.now() - ago;
    await store.leaveShip(accountId, "old-room", left, left + 5 * 60_000);
    return accountId;
  }

  it("refuses boarding a multiplayer ship, saying how long is left, and frees the socket to try later", async () => {
    await annLeft(60_000);
    const a = await connectAs("Ann");
    await queue(a, "Ann", "chun");
    const error = last(a, "error")!;
    expect(error.message).toBe("join_cooldown");
    expect(error.waitMs).toBeGreaterThan(3 * 60_000);
    expect(error.waitMs).toBeLessThanOrEqual(4 * 60_000);
    expect(matched(a)).toBeUndefined();
    expect(ships.size).toBe(0);
    expect(a.state?.joined).toBe(false);
  });

  it("lets the account board once the cooldown is over", async () => {
    await annLeft(5 * 60_000 + 1);
    const a = await connectAs("Ann");
    await queue(a, "Ann", "chun");
    expect(matched(a)).toBeDefined();
  });

  it("doesn't block single player, voting, or another account", async () => {
    await annLeft(0);
    const a = await connectAs("Ann");
    await mm.onMessage(a as never, JSON.stringify({ type: "vote", setupId: STANDARD_SETUP_ID }));
    expect(last(a, "voteRefused")).toBeUndefined();
    await mm.onMessage(a as never, JSON.stringify({ type: "singlePlayer", name: "Ann", character: "ian" }));
    expect(solos.size).toBe(1);
    const [bob] = await board(1, 1);
    expect(matched(bob!)).toBeDefined();
  });

  it("doesn't block resuming the ship the account is aboard", async () => {
    const id = await annLeft(0);
    ships.set("current", { crew: [{ name: "Ann", character: "chun", accountId: id }], closed: true });
    await store.boardShip(id, "current", Date.now());
    const a = await connectAs("Ann");
    await mm.onMessage(a as never, JSON.stringify({ type: "resume" }));
    expect(matched(a)?.roomId).toBe("current");
  });
});

describe("Matchmaker sanctions (#659)", () => {
  const resume = (c: Conn) => mm.onMessage(c as never, JSON.stringify({ type: "resume" }));
  const vote = (c: Conn) => mm.onMessage(c as never, JSON.stringify({ type: "vote", setupId: STANDARD_SETUP_ID }));
  const sanctions = () => new SanctionStore(env.DB as SqlDatabase);

  /** Sanctions the account named `name` (made the first time); returns its id and the sanction's. */
  async function sanction(name: string, kind: "site_ban" | "game_ban" | "warning", durationMs: number | null = null): Promise<{ accountId: string; id: number }> {
    const { accountId } = await signIn(name);
    const mod = (await signIn("Mod")).accountId;
    const res = await sanctions().issueSanction(issueTicket(mod, "sanction", Date.now()), { accountId, kind, ruleCode: "people", ...(kind !== "warning" && { durationMs }) });
    if (!res.ok) throw new Error(res.reason);
    return { accountId, id: res.sanction.id };
  }

  /** Puts the account aboard a running ship, as if it had boarded before the sanction. */
  async function aboard(accountId: string, name: string): Promise<void> {
    ships.set("current", { crew: [{ name, character: "chun", accountId }], closed: true });
    await store.boardShip(accountId, "current", Date.now());
  }

  it("refuses a site-banned account boarding, resuming and voting, and frees the socket", async () => {
    const { accountId } = await sanction("Ann", "site_ban");
    await aboard(accountId, "Ann");
    const a = await connectAs("Ann");
    await queue(a, "Ann", "hua");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "site_banned" });
    expect(a.state?.joined).toBe(false);
    await resume(a);
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "site_banned" });
    await vote(a);
    expect(msgs(a).at(-1)).toEqual({ type: "voteRefused", reason: "site_banned" });
    expect(matched(a)).toBeUndefined();
    expect(ships.get("current")!.resumed).toBeUndefined();
    expect(ships.size).toBe(1);
  });

  it("refuses a game-banned account a new ship and voting, but lets it resume the ship it is aboard", async () => {
    const { accountId } = await sanction("Ann", "game_ban", 24 * 3_600_000);
    const a = await connectAs("Ann");
    await queue(a, "Ann", "hua");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "game_banned" });
    expect(ships.size).toBe(0);
    await vote(a);
    expect(msgs(a).at(-1)).toEqual({ type: "voteRefused", reason: "game_banned" });
    await aboard(accountId, "Ann");
    await resume(a);
    expect(matched(a)?.roomId).toBe("current");
    // A queue from a lobby that didn't know it was aboard resumes too.
    const b = await connectAs("Ann");
    await queue(b, "Ann", "hua");
    expect(matched(b)?.roomId).toBe("current");
  });

  it("doesn't refuse single player to a banned account", async () => {
    await sanction("Ann", "site_ban");
    await sanction("Bo", "game_ban");
    for (const name of ["Ann", "Bo"]) {
      const c = await connectAs(name);
      await mm.onMessage(c as never, JSON.stringify({ type: "singlePlayer", name, character: "ian" }));
      expect(matched(c)).toBeDefined();
    }
  });

  it("refuses boarding and resuming until a warning is acknowledged, but not voting", async () => {
    const { accountId, id } = await sanction("Ann", "warning");
    await aboard(accountId, "Ann");
    const a = await connectAs("Ann");
    await resume(a);
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "warning_unacknowledged" });
    await queue(a, "Ann", "hua");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "warning_unacknowledged" });
    await vote(a);
    expect(last(a, "voteRefused")).toBeUndefined();
    expect(await sanctions().acknowledgeWarning(accountId, id, Date.now())).toBe(true);
    await resume(a);
    expect(matched(a)?.roomId).toBe("current");
  });

  it("lets an account board again once its ban is revoked", async () => {
    const { id } = await sanction("Ann", "game_ban");
    const mod = (await signIn("Other")).accountId;
    expect(await sanctions().revokeSanction(issueTicket(mod, "sanction", Date.now()), id, null)).toBe("revoked");
    const a = await connectAs("Ann");
    await queue(a, "Ann", "hua");
    expect(matched(a)).toBeDefined();
  });
});

describe("Matchmaker accounts (#285)", () => {
  it("refuses multiplayer without an account, and takes the account's name over the one sent", async () => {
    const guest = await connectAs(null);
    await queue(guest, "Guest 1", "chao");
    expect(msgs(guest).at(-1)).toEqual({ type: "error", message: "sign_in_required" });
    expect(ships.size).toBe(0);

    const alice = await connectAs("Alice");
    await queue(alice, "Guest 1", "chao");
    const m = matched(alice)!;
    expect(ships.get(m.roomId)!.crew[0]).toMatchObject({ name: "Alice", accountId: expect.any(String) });
    expect(await store.currentShip(ships.get(m.roomId)!.crew[0]!.accountId!)).toBe(m.roomId);
  });

  it("refuses a session that ended after the socket opened", async () => {
    const conn: Conn = new FakeConnection("late");
    (mm as unknown as FakeServer).connections.add(conn as never);
    const { cookie } = await signIn("Alice");
    await mm.onConnect(conn as never, { request: new Request("https://mush.test/", { headers: { Cookie: cookie } }) } as never);
    await store.deleteSession(cookie.split("=")[1]!);
    await queue(conn, "x", "chao");
    expect(msgs(conn).at(-1)).toEqual({ type: "error", message: "sign_in_required" });
  });

  it("resumes the account's ship from another device instead of boarding a second one", async () => {
    const [first] = await board(1);
    const roomId = matched(first!)!.roomId;
    // Another device, and another language's matchmaker: D1 is shared.
    const fr = new Matchmaker({ storage: new FakeStorage() } as never, env as never);
    (fr as unknown as { name: string }).name = "fr";
    await fr.onStart();
    const phone = await connectAs("P0", fr);
    await fr.onMessage(phone as never, JSON.stringify({ type: "queue", name: "x", character: "kuanti" }));
    expect(matched(phone)).toEqual({ type: "matched", roomId, token: `${roomId}:resumed:P0` });
    expect(ships.get(roomId)!.crew).toHaveLength(1);
    expect(ships.size).toBe(1);
  });

  it("frees an account whose seat died or whose ship ended, so it boards a new ship", async () => {
    const [a, b] = await board(2);
    const roomId = matched(a!)!.roomId;
    ships.get(roomId)!.crew[0]!.dead = true;
    ships.get(roomId)!.closed = true;
    const again = await connectAs("P0");
    await queue(again, "x", "kuanti");
    expect(matched(again)!.roomId).not.toBe(roomId);

    ships.get(roomId)!.ended = true;
    const bAgain = await connectAs("P1");
    await queue(bAgain, "x", "hua");
    expect(matched(bAgain)!.roomId).not.toBe(roomId);
    expect(matched(b!)!.roomId).toBe(roomId);
  });

  it("closes its D1 row when the seat is refused, so the account isn't stuck", async () => {
    await board(1);
    const b = await connectAs("Bob");
    await queue(b, "x", "chao");
    expect(msgs(b).at(-1)).toEqual({ type: "characterTaken" });
    const bob = (await store.findAccountByIdentity("dev", "bob"))!;
    expect(await store.currentShip(bob.id)).toBeNull();
    // Never seated, so no history row either: logout revokes on the newest ship, which must be a real one.
    expect(await store.ships(bob.id)).toEqual([]);
    await queue(b, "x", "kuanti");
    expect(await store.currentShip(bob.id)).toBe(matched(b)!.roomId);
  });

  it("sends a join to the ship D1 says the account is aboard, wherever it was boarded", async () => {
    const a = await connectAs("Alice");
    const alice = (await store.findAccountByIdentity("dev", "alice"))!;
    // Boarded from another tab, on a ship this matchmaker never heard of.
    await store.boardShip(alice.id, "elsewhere", Date.now());
    ships.set("elsewhere", { crew: [{ name: "Alice", character: "chao", accountId: alice.id }], closed: false });
    await queue(a, "x", "hua");
    expect(matched(a)).toEqual({ type: "matched", roomId: "elsewhere", token: "elsewhere:resumed:Alice" });
  });

  it("answers join_failed and lets the socket retry when D1 throws", async () => {
    const a = await connectAs("Alice");
    vi.spyOn(AccountStore.prototype, "currentShip").mockRejectedValueOnce(new Error("D1 down"));
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    await queue(a, "x", "hua");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "join_failed" });
    await queue(a, "x", "hua");
    expect(matched(a)).toBeDefined();
  });

  it("refuses a join when another tab boards between the check and the D1 write", async () => {
    const a = await connectAs("Alice");
    const alice = (await store.findAccountByIdentity("dev", "alice"))!;
    await store.boardShip(alice.id, "elsewhere", Date.now());
    // The check ran before the other tab's row existed.
    vi.spyOn(AccountStore.prototype, "currentShip").mockResolvedValueOnce(null);
    await queue(a, "x", "hua");
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "already_aboard" });
    expect(ships.size).toBe(0);
    // The connection may try again.
    await queue(a, "x", "hua");
    expect(msgs(a).at(-1)).not.toEqual({ type: "error", message: "already_aboard" });
  });
});

describe("Matchmaker resume (#320)", () => {
  const resume = (c: Conn, room: InstanceType<typeof Matchmaker> = mm) => room.onMessage(c as never, JSON.stringify({ type: "resume" }));

  it("takes the account back to its ship, from any language's matchmaker, with no character", async () => {
    const [first] = await board(1);
    const roomId = matched(first!)!.roomId;
    const es = new Matchmaker({ storage: new FakeStorage() } as never, env as never);
    (es as unknown as { name: string }).name = "es";
    await es.onStart();
    const phone = await connectAs("P0", es);
    await resume(phone, es);
    expect(matched(phone)).toEqual({ type: "matched", roomId, token: `${roomId}:resumed:P0` });
    expect(ships.get(roomId)!.crew).toHaveLength(1);
  });

  it("answers not_aboard when the account has no ship, boarding nothing", async () => {
    const a = await connectAs("Alice");
    await resume(a);
    expect(msgs(a).at(-1)).toEqual({ type: "error", message: "not_aboard" });
    expect(ships.size).toBe(0);
    // The socket may join a ship afterwards.
    await queue(a, "x", "hua");
    expect(matched(a)).toBeDefined();
  });

  it("answers not_aboard and closes the row when the ship says the account isn't aboard", async () => {
    const [a] = await board(1);
    const roomId = matched(a!)!.roomId;
    ships.get(roomId)!.ended = true;
    const again = await connectAs("P0");
    await resume(again);
    expect(msgs(again).at(-1)).toEqual({ type: "error", message: "not_aboard" });
    const p0 = (await store.findAccountByIdentity("dev", "p0"))!;
    expect(await store.currentShip(p0.id)).toBeNull();
  });

  it("answers ship_unavailable and keeps the row, on resume and on queue, when the ship can't be read (#384)", async () => {
    const [a] = await board(1);
    const roomId = matched(a!)!.roomId;
    ships.get(roomId)!.unavailable = true;
    const p0 = (await store.findAccountByIdentity("dev", "p0"))!;
    const again = await connectAs("P0");
    await resume(again);
    expect(msgs(again).at(-1)).toEqual({ type: "error", message: "ship_unavailable" });
    const other = await connectAs("P0");
    await queue(other, "x", "hua");
    expect(msgs(other).at(-1)).toEqual({ type: "error", message: "ship_unavailable" });
    expect(await store.currentShip(p0.id)).toBe(roomId);
    expect(ships.size).toBe(1);
    // Once a build reads it again, the account resumes.
    ships.get(roomId)!.unavailable = false;
    await resume(again);
    expect(matched(again)).toEqual({ type: "matched", roomId, token: `${roomId}:resumed:P0` });
  });

  it("refuses a socket without an account", async () => {
    const guest = await connectAs(null);
    await resume(guest);
    expect(msgs(guest).at(-1)).toEqual({ type: "error", message: "sign_in_required" });
  });

  it("answers join_failed and lets the socket retry when D1 throws", async () => {
    await board(1);
    const again = await connectAs("P0");
    vi.spyOn(AccountStore.prototype, "currentShip").mockRejectedValueOnce(new Error("D1 down"));
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    await resume(again);
    expect(msgs(again).at(-1)).toEqual({ type: "error", message: "join_failed" });
    await resume(again);
    expect(matched(again)).toBeDefined();
  });
});

describe("Matchmaker vote round (#236)", () => {
  /** Posts a setup (or a new version of `previousId`) as the account "Owner". */
  async function post(knobs: Partial<SetupKnobs> = {}, previousId?: string): Promise<Setup> {
    const { accountId } = await signIn("Owner");
    const input = { text: { en: { name: "Fast", description: "" } }, knobs: { ...STANDARD_KNOBS, ...knobs }, ...(previousId && { previousId }) };
    const result = await new SetupStore(env.DB as SqlDatabase).post(accountId, input, "dev", Date.now());
    if (!result.ok) throw new Error(result.reason);
    return result.setup;
  }
  const vote = (c: Conn, setupId: string) => mm.onMessage(c as never, JSON.stringify({ type: "vote", setupId }));
  const roomOf = (c: Conn) => ships.get(matched(c)!.roomId)!;
  async function at<T>(now: number, run: () => Promise<T>): Promise<T> {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      return await run();
    } finally {
      vi.useRealTimers();
    }
  }

  it("counts a signed-in vote, sends everyone only totals and the voter's account its own vote, and replaces it on a new vote", async () => {
    const x = await post();
    const watcher = await connectAs(null);
    const a = await connectAs("Ana");
    const otherTab = await connectAs("Ana");
    const bo = await connectAs("Bo");
    expect(last(a, "myVote")).toEqual({ type: "myVote", setupId: null });
    expect(last(watcher, "votes")).toEqual({ type: "votes", counts: {}, closesAt: null, nextSetupId: STANDARD_SETUP_ID });
    await vote(a, x.id);
    expect(last(watcher, "votes")).toEqual({ type: "votes", counts: { [x.id]: 1 }, closesAt: null, nextSetupId: STANDARD_SETUP_ID });
    expect(last(a, "myVote")).toEqual({ type: "myVote", setupId: x.id });
    expect(last(otherTab, "myVote")).toEqual({ type: "myVote", setupId: x.id });
    expect(last(watcher, "myVote")).toBeUndefined();
    // Another account hears only the totals, never Ana's own vote.
    expect(bo.sent.filter((m) => m.includes('"myVote"'))).toEqual([JSON.stringify({ type: "myVote", setupId: null })]);
    await vote(otherTab, STANDARD_SETUP_ID);
    expect(last(watcher, "votes")!.counts).toEqual({ [STANDARD_SETUP_ID]: 1 });
    expect(last(a, "myVote")).toEqual({ type: "myVote", setupId: STANDARD_SETUP_ID });
    // No socket ever gets an account ID, a session or another account's vote.
    const { accountId } = await signIn("Ana");
    for (const c of [watcher, a, otherTab, bo]) expect(c.sent.join("\n")).not.toContain(accountId);
    expect([...storage.data.keys()].filter((k) => k.startsWith("vote:"))).toEqual([`vote:${accountId}`]);
  });

  it("refuses a vote without an account, for an unknown setup, or for a setup with a newer version", async () => {
    const x = await post();
    const guest = await connectAs(null);
    await vote(guest, x.id);
    expect(last(guest, "voteRefused")).toEqual({ type: "voteRefused", reason: "sign_in_required" });
    const a = await connectAs("Ana");
    await vote(a, "no-such-setup");
    expect(last(a, "voteRefused")).toEqual({ type: "voteRefused", reason: "unknown_setup" });
    await post({ seats: 8 }, x.id);
    await vote(a, x.id);
    expect(msgs(a).at(-1)).toEqual({ type: "voteRefused", reason: "unknown_setup" });
    expect(last(a, "votes")!.counts).toEqual({});
  });

  it("refuses a vote from a session that ended after the socket opened", async () => {
    const x = await post();
    const conn: Conn = new FakeConnection(`c${n++}`);
    (mm as unknown as FakeServer).connections.add(conn as never);
    const { cookie } = await signIn("Ana");
    await mm.onConnect(conn as never, { request: new Request("https://mush.test/parties/matchmaker/en", { headers: { Cookie: cookie } }) } as never);
    await store.deleteSession(cookie.split("=")[1]!);
    await vote(conn, x.id);
    expect(last(conn, "voteRefused")).toEqual({ type: "voteRefused", reason: "sign_in_required" });
  });

  it("lets a player vote after joining", async () => {
    const x = await post();
    const [a] = await board(1);
    await vote(a!, x.id);
    expect(last(a!, "myVote")).toEqual({ type: "myVote", setupId: x.id });
  });

  it("closes the round when the open ship fills: the winner is the next ship's setup, from the store", async () => {
    const x = await post({ seats: 6 });
    const voter = await connectAs("Voter");
    await vote(voter, x.id);
    const crew = await board(SEATS);
    // Launched before the round closed: standard.
    expect(roomOf(crew[0]!).setup).toEqual(expect.objectContaining({ id: STANDARD_SETUP_ID }));
    expect(last(voter, "votes")).toEqual({ type: "votes", counts: {}, closesAt: null, nextSetupId: x.id });
    expect(last(voter, "myVote")).toEqual({ type: "myVote", setupId: null });
    expect(last(voter, "queued")).toEqual({ type: "queued", waiting: 0, seats: 6, taken: [], unclaimed: [], lineup: expect.any(Array), openSetupId: null });
    expect(await storage.get("open")).toBeUndefined();
    expect([...storage.data.keys()].some((k) => k.startsWith("vote:"))).toBe(false);
    const [late] = await board(1, SEATS);
    expect(roomOf(late!).setup).toEqual(x);
    expect(last(late!, "queued")).toMatchObject({ openSetupId: x.id });
    // A new round, for the ship after this one, closing with it.
    expect(last(voter, "votes")).toEqual({ type: "votes", counts: {}, closesAt: CLOSES_AT, nextSetupId: null });
  });

  it("closes the round when the deadline alarm fires", async () => {
    const x = await post();
    const [a] = await board(1);
    await vote(a!, x.id);
    expect(last(a!, "votes")).toEqual({ type: "votes", counts: { [x.id]: 1 }, closesAt: CLOSES_AT, nextSetupId: null });
    await at(CLOSES_AT, () => mm.onAlarm());
    expect(last(a!, "votes")).toEqual({ type: "votes", counts: {}, closesAt: null, nextSetupId: x.id });
    expect(storage.alarm).toBeNull();
  });

  it("closes a round whose deadline passed before its alarm fired: a late vote goes to the new round, and a join launches with the winner", async () => {
    const [x, y] = [await post(), await post()];
    const [a] = await board(1);
    await vote(a!, x.id);
    const late = await connectAs("Late");
    await at(CLOSES_AT, async () => {
      await vote(late, y.id);
      expect(last(late, "votes")).toEqual({ type: "votes", counts: { [y.id]: 1 }, closesAt: null, nextSetupId: x.id });
      await queue(late, "Late", "chun");
    });
    expect(matched(late)!.roomId).not.toBe(matched(a!)!.roomId);
    expect(roomOf(late).setup).toEqual(x);
  });

  it("closes the round before a join launches the next ship when the deadline passed with no other message", async () => {
    const x = await post();
    const [a] = await board(1);
    await vote(a!, x.id);
    const late = await connectAs("Late");
    await at(CLOSES_AT, () => queue(late, "Late", "chun"));
    expect(roomOf(late).setup).toEqual(x);
  });

  it("counts a round once when two refreshes see the ship close together, keeping the winner", async () => {
    const x = await post();
    const [a] = await board(1);
    await vote(a!, x.id);
    roomOf(a!).closed = true;
    let release!: () => void;
    statusDelay = new Promise((resolve) => (release = resolve));
    const both = Promise.all([connectAs("W1"), connectAs("W2")]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    const [w1, w2] = await both;
    for (const w of [w1, w2, a!]) expect(last(w, "votes")).toEqual({ type: "votes", counts: {}, closesAt: null, nextSetupId: x.id });
    expect(await storage.get<Setup>("nextSetup")).toEqual(x);
  });

  it("breaks a tie at random among the tied setups", async () => {
    const [x, y] = [await post(), await post()];
    const [first, second] = [x.id, y.id].sort();
    await vote(await connectAs("V1"), x.id);
    await vote(await connectAs("V2"), y.id);
    mm.random = () => 0.99;
    const [a] = await board(SEATS, 2);
    expect(last(a!, "votes")!.nextSetupId).toBe(second);
    await vote(await connectAs("V1"), x.id);
    await vote(await connectAs("V2"), y.id);
    mm.random = () => 0;
    await board(1, SEATS + 2);
    await at(CLOSES_AT, () => mm.onAlarm());
    expect(last(a!, "votes")!.nextSetupId).toBe(first);
  });

  it("ignores votes for a setup that got a newer version before the round closed", async () => {
    const x = await post();
    await vote(await connectAs("V1"), x.id);
    await post({ seats: 8 }, x.id);
    const [a] = await board(SEATS, 1);
    expect(last(a!, "votes")!.nextSetupId).toBe(STANDARD_SETUP_ID);
  });

  it("reports the setup the ship really launched with when it fell back to the standard one", async () => {
    const x = await post();
    await vote(await connectAs("V1"), x.id);
    await board(SEATS, 1);
    fallBack = true;
    const [a] = await board(1, SEATS + 1);
    expect(roomOf(a!).setup).toEqual(x);
    expect(last(a!, "queued")!.openSetupId).toBe(STANDARD_SETUP_ID);
  });

  it("keeps the votes and the next ship's setup across a restart", async () => {
    const [x, y] = [await post(), await post()];
    await vote(await connectAs("V1"), x.id);
    await board(SEATS, 1);
    await vote(await connectAs("V2"), y.id);
    mm = new Matchmaker({ storage } as never, env as never);
    (mm as unknown as { name: string }).name = "en";
    await mm.onStart();
    const again = await connectAs("V2");
    expect(last(again, "votes")).toEqual({ type: "votes", counts: { [y.id]: 1 }, closesAt: null, nextSetupId: x.id });
    expect(last(again, "myVote")).toEqual({ type: "myVote", setupId: y.id });
    const [late] = await board(1, SEATS + 1);
    expect(roomOf(late!).setup).toEqual(x);
  });

  it("drops a banned account's vote at once (#659): the totals, its own vote and storage, and twice is harmless", async () => {
    const x = await post();
    const watcher = await connectAs(null);
    const a = await connectAs("Ana");
    await vote(a, x.id);
    await vote(await connectAs("Bo"), x.id);
    const { accountId } = await signIn("Ana");
    await mm.dropVote(accountId);
    expect(last(watcher, "votes")!.counts).toEqual({ [x.id]: 1 });
    expect(last(a, "myVote")).toEqual({ type: "myVote", setupId: null });
    expect(await storage.get(`vote:${accountId}`)).toBeUndefined();
    const sent = watcher.sent.length;
    await mm.dropVote(accountId);
    expect(watcher.sent.length).toBe(sent);
  });

  it("drops a banned account's vote from a closed round still being counted (#659)", async () => {
    const x = await post();
    await vote(await connectAs("V1"), x.id);
    const { accountId } = await signIn("V1");
    const ballot = SetupStore.prototype.ballot;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    vi.spyOn(SetupStore.prototype, "ballot");
    let counting = false;
    vi.mocked(SetupStore.prototype.ballot).mockImplementationOnce(async function (this: SetupStore, ids) {
      counting = true;
      await held;
      return ballot.call(this, ids);
    });
    const boarding = board(SEATS, 1);
    await vi.waitFor(() => expect(counting).toBe(true));
    await mm.dropVote(accountId);
    release();
    const [a] = await boarding;
    // The round had only that vote: the next ship gets the standard setup, and nothing carries over.
    expect(last(a!, "votes")).toEqual({ type: "votes", counts: {}, closesAt: null, nextSetupId: STANDARD_SETUP_ID });
    expect(await storage.get(`vote:${accountId}`)).toBeUndefined();
  });

  it("carries the votes over and launches the standard setup when the store can't be read at the close", async () => {
    const x = await post();
    await vote(await connectAs("V1"), x.id);
    vi.spyOn(SetupStore.prototype, "ballot").mockRejectedValueOnce(new Error("D1 down"));
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    const [a] = await board(SEATS, 1);
    expect(last(a!, "votes")).toEqual({ type: "votes", counts: { [x.id]: 1 }, closesAt: null, nextSetupId: STANDARD_SETUP_ID });
    // Counted at the next close instead.
    await board(SEATS, 1 + SEATS);
    expect(last(a!, "votes")).toEqual({ type: "votes", counts: {}, closesAt: null, nextSetupId: x.id });
  });
});
