// The web client in a real browser with no Worker behind it: Vite started in-process, and the account, the matchmaker
// and the game room faked on the browser context, so nothing reaches a real one. Used by `npm run layout-check` and `tools/tests/browser/`.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ChunkEntry, FinishedGame, GameServerMessage, PlayerView, ReplayIndex } from "@mush2/shared";
import type { BrowserContext } from "playwright";
import { build, createServer, preview } from "vite";
import { FAILED_REPLAY_ID, OLD_REPLAY_ID, REFUSED_SHIP_ID } from "./screens.ts";

const WEB = resolve(import.meta.dirname, "../../../web");

export interface Web {
  /** No trailing slash. */
  url: string;
  close: () => Promise<void>;
}

/** Serves the client from Vite's dev server on a free port. */
export async function startWeb(): Promise<Web> {
  const vite = await createServer({
    root: WEB,
    configFile: resolve(WEB, "vite.config.ts"),
    logLevel: "silent",
    server: { port: 0, hmr: false },
  });
  await vite.listen();
  return { url: vite.resolvedUrls!.local[0]!.replace(/\/$/, ""), close: () => vite.close() };
}

/**
 * Serves a bundle of the client on a free port, built into a temporary folder (never `web/dist`). The build takes a few
 * seconds, but a page then makes a tenth of the dev server's requests, so it is faster for more than a few pages.
 */
export async function startBuiltWeb(): Promise<Web> {
  const outDir = mkdtempSync(join(tmpdir(), "mush2-web-"));
  const clean = () => rmSync(outDir, { recursive: true, force: true });
  const configFile = resolve(WEB, "vite.config.ts");
  try {
    await build({ root: WEB, configFile, logLevel: "error", build: { outDir, emptyOutDir: true, minify: false, reportCompressedSize: false } });
    const server = await preview({ root: WEB, configFile, logLevel: "error", build: { outDir }, preview: { port: 0 } });
    const close = async () => {
      await server.close();
      clean();
    };
    return { url: server.resolvedUrls!.local[0]!.replace(/\/$/, ""), close };
  } catch (e) {
    clean();
    throw e;
  }
}

/** `SPECTATE_CLOSE` in shared, which plain Node can't import. */
const SPECTATE_CLOSE: typeof import("@mush2/shared").SPECTATE_CLOSE = 4004;

/** The summary of the game whose replay is too old to read. */
const OLD_GAME: FinishedGame = {
  id: OLD_REPLAY_ID,
  language: "en",
  startedAt: Date.UTC(2025, 5, 1),
  endedAt: Date.UTC(2025, 5, 8),
  cycles: 56,
  cyclesPerDay: 8,
  winner: "mush",
  ending: "humans_dead",
  crew: (["andie", "chao", "chun", "derek", "eleesha", "finola", "frieda", "gioele", "hua", "ian", "janice", "jinsu", "kuanti", "paola", "raluca", "roland"] as const).map((character, i) => ({
    seat: `p${i}`,
    name: `Filler player ${i}`,
    isBot: false,
    startCharacter: character,
    endCharacter: character,
    startRole: i > 1 ? "human" : "mush",
    endRole: i > 4 ? "human" : "mush",
    alive: i < 5,
    commentary: null,
    upvotes: 0,
    glory: 12,
  })),
  singlePlayer: false,
};

/** A finished game's replay as its routes answer. */
export interface FakeReplay {
  index: ReplayIndex;
  chunks: readonly (readonly ChunkEntry[])[];
}

export interface FakeSite {
  /** What the game room sends on connecting. */
  view: PlayerView;
  /** The server's clock (ms). */
  now?: number;
  nextCycleAt?: number | null;
  /** The account already has a seat, so the lobby offers Resume. */
  aboard?: boolean;
  replay?: FakeReplay;
}

/** Answers `/api/me`, `/api/games`, the matchmaker and the game room. Other messages the client sends get no answer. */
export async function fakeSite(context: BrowserContext, { view, now = Date.now(), nextCycleAt = null, aboard = false, replay }: FakeSite): Promise<void> {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const lineup = { waiting: 1, seats: 16, taken: [], unclaimed: [] };
  // Playwright tries the latest route first, so this one gets what the others don't: never a Worker that happens to run.
  await context.route(/\/(api|auth|parties)\//, (route) => route.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
  await context.route("**/api/me", (route) =>
    route.fulfill(
      json({
        status: "signed_in",
        account: {
          id: "acc_1",
          publicId: "0123456789abcdef01234567",
          displayName: "Alice",
          providers: ["google"],
          renameAllowedAt: null,
          aboard,
          staffRoles: [],
          unreadNotifications: 0,
          doubleMushOdds: false,
          standing: { siteBan: null, gameBan: null, pendingWarnings: [] },
        },
        singlePlayer: true,
      }),
    ),
  );
  await context.route("**/api/games*", (route) => route.fulfill(json({ games: [], next: null })));
  await context.route(`**/api/games/${FAILED_REPLAY_ID}/replay`, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await context.route(`**/api/games/${OLD_REPLAY_ID}`, (route) => route.fulfill(json(OLD_GAME)));
  if (replay) {
    const base = `**/api/games/${replay.index.roomId}/replay`;
    await context.route(base, (route) => route.fulfill(json(replay.index)));
    // The same in a history format this client can't read.
    await context.route(`**/api/games/${OLD_REPLAY_ID}/replay`, (route) => route.fulfill(json({ ...replay.index, v: 0 })));
    await context.route(`${base}/*`, (route) => {
      const chunk = replay.chunks[Number(new URL(route.request().url()).pathname.split("/").at(-1))];
      return chunk ? route.fulfill(json(chunk)) : route.fallback();
    });
  }
  await context.route("**/api/watch", (route) =>
    route.fulfill(json({ ships: [{ id: "ship-test", language: "en", day: 3 }, { id: "ship-other", language: "fr", day: 12 }] })),
  );
  await context.route("**/parties/matchmaker/*", (route) => route.fulfill(json({ ...lineup, lineup: [] })));
  await context.routeWebSocket(/\/parties\/matchmaker\//, (ws) => {
    // The picker stays hidden until the queue's first message; a null lineup offers every character.
    ws.send(JSON.stringify({ type: "queued", ...lineup, lineup: null }));
    ws.onMessage((raw) => {
      const { type } = JSON.parse(String(raw)) as { type?: string };
      if (type === "queue" || type === "resume" || type === "singlePlayer") ws.send(JSON.stringify({ type: "matched", roomId: "ship-test", token: "tok-test" }));
    });
  });
  await context.routeWebSocket(/\/parties\/game-room\//, (ws) => {
    const msg: GameServerMessage = { type: "view", seq: 1, view, cheatsAllowed: false, botSpawning: false, now, nextCycleAt, botsPaused: null };
    ws.onMessage(() => {});
    if (ws.url().includes(`/${REFUSED_SHIP_ID}`)) return void ws.close({ code: SPECTATE_CLOSE, reason: "sign_in_required" });
    if (new URL(ws.url()).searchParams.has("spectate")) {
      const status: GameServerMessage = { type: "spectator", status: "watching", delayMs: 24 * 60 * 60_000 };
      ws.send(JSON.stringify(status));
    }
    ws.send(JSON.stringify(msg));
  });
}
