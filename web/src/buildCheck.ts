// Tells a player whose tab is running an older build than the server that a reload will update it. A deploy drops
// every game and matchmaker socket; PartySocket reconnects the open tab, still on the old code, and the new server's
// first message is its build (`BuildMessage`, shared/src/protocol.ts). The page is never reloaded for the player,
// since that could throw away a half-typed message or a planned action.
//
// Durable Objects switch to new code as soon as a deploy lands (`code_update_strategy: immediate`, server/wrangler.jsonc),
// but a reconnect racing the rollout can still reach the previous version, so one mismatching build message isn't proof
// the tab is stale. The notice waits `GRACE_MS`, and any matching build message in that time (on any socket) calls it
// off.

import { type BuildMessage, wikiPatchNotesUrl } from "@mush2/shared";
import i18n from "i18next";
import type PartySocket from "partysocket";
import { showUpdateAvailable, type ToastLink } from "./Toasts.tsx";

/** This client's build (`RULES_VERSION`, web/vite.config.ts). */
export const CLIENT_BUILD = __RULES_VERSION__;
console.info(`[build] client build: ${CLIENT_BUILD}`);

/** How long a mismatch must go unanswered by a matching build before the notice shows. */
export const GRACE_MS = 5000;
/** How long `GameScreen` waits before reconnecting after a mismatched build on initial connect (a DO finishing rollout). */
export const MISMATCH_RETRY_MS = 2000;
/** How many of those reconnects before giving up (a truly stale client, e.g. a cached page; the update notice covers it). */
export const MAX_MISMATCH_RETRIES = 10;

/**
 * Whether the server runs a different build from this client. "dev" on either side (the dev server, or a local
 * wrangler behind `npm run preview`) never counts, so local work doesn't nag.
 */
export function isOutdated(serverBuild: string, clientBuild: string): boolean {
  return serverBuild !== "dev" && clientBuild !== "dev" && serverBuild !== clientBuild;
}

/**
 * Feeds server builds in and calls `notify` once with the latest mismatch's release tag (or null), `GRACE_MS` after a
 * mismatch, unless a matching build arrives first. Separate from the sockets and the toast so it can be tested with
 * fake timers.
 */
export function buildWatcher(
  clientBuild: string,
  notify: (release: string | null) => void,
): (serverBuild: string, release?: string | null) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latestRelease: string | null = null;
  let shown = false;
  return (serverBuild, release = null) => {
    if (shown) return;
    if (!isOutdated(serverBuild, clientBuild)) {
      clearTimeout(timer);
      timer = undefined;
      latestRelease = null;
      return;
    }
    latestRelease = release;
    timer ??= setTimeout(() => {
      shown = true;
      notify(latestRelease);
    }, GRACE_MS);
  };
}

/** Builds the update toast's "What's new" link for a release with patch notes, or undefined when there is none (#720). */
export function updateLink(lang: string, release: string | null, label: string): ToastLink | undefined {
  if (!release) return undefined;
  try {
    return { label, href: wikiPatchNotesUrl(lang, release) };
  } catch {
    return undefined;
  }
}

/** The view gate `GameScreen` keeps per game socket (`createBuildGate`). */
export interface BuildGate {
  /** The socket (re)connected: forget the last build until the server sends its new one. */
  onOpen(): void;
  /** The server sent its build. */
  onBuild(serverBuild: string): void;
  /** Whether to show a view that just arrived. */
  acceptView(): boolean;
  /** Cancels a pending reconnect. */
  dispose(): void;
}

/**
 * Keeps a new client from rendering an older server's view before it has shown any (the server rolling over during a
 * deploy, when the old view lacks fields the new client reads). A room always sends `build` before `view`, so until the
 * first view is accepted, a mismatched socket's views are dropped and `retry` reconnects after `MISMATCH_RETRY_MS`, at
 * most `MAX_MISMATCH_RETRIES` times; a build still mismatched after that means this tab is the stale one, and `giveUp`
 * is called once (GameScreen reloads, since the screen shows only Connecting and nothing would be lost). Once a view is on screen every view is accepted: a tab left open across a deploy
 * keeps playing, and the update notice (`watchBuild`) offers the reload, rather than freezing on its last view.
 */
export function createBuildGate(clientBuild: string, retry: () => void, giveUp: () => void = () => {}): BuildGate {
  let mismatched = false;
  let gaveUp = false;
  let hasView = false;
  let retries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    onOpen() {
      mismatched = false;
      clear();
    },
    onBuild(serverBuild) {
      mismatched = !hasView && isOutdated(serverBuild, clientBuild);
      if (!mismatched) {
        clear();
      } else if (retries >= MAX_MISMATCH_RETRIES) {
        if (!gaveUp) {
          gaveUp = true;
          giveUp();
        }
      } else if (timer === undefined) {
        timer = setTimeout(() => {
          timer = undefined;
          retries++;
          retry();
        }, MISMATCH_RETRY_MS);
      }
    },
    acceptView() {
      if (mismatched) return false;
      hasView = true;
      return true;
    },
    dispose: clear,
  };
}

const onBuild = buildWatcher(CLIENT_BUILD, (release) => {
  console.info(`[build] showing the update notice: client ${CLIENT_BUILD}, no matching server build in ${GRACE_MS}ms`);
  const link = updateLink(i18n.language, release, i18n.t(($) => $.update.whatsNew));
  showUpdateAvailable(i18n.t(($) => $.update.available), i18n.t(($) => $.update.reload), () => location.reload(), link);
});

/** Whether the newest build any socket reported differs from this client's (`CrashBoundary` reloads a stale tab). */
let lastServerOutdated = false;
export function clientLooksStale(): boolean {
  return lastServerOutdated;
}

/** Listens on `socket` for the server's build and offers a reload once per page if it stays different. Returns `socket`. */
export function watchBuild(socket: PartySocket): PartySocket {
  socket.addEventListener("message", (e: MessageEvent<string>) => {
    const msg = JSON.parse(e.data) as { type: string };
    if (msg.type !== "build") return;
    const build = msg as BuildMessage;
    const serverBuild = build.version;
    const release = build.release ?? null;
    lastServerOutdated = isOutdated(serverBuild, CLIENT_BUILD);
    const verdict = lastServerOutdated ? "MISMATCH" : "ok";
    console.info(`[build] server build ${serverBuild} from ${socket.partySocketOptions.party ?? "default"}/${socket.room}, client ${CLIENT_BUILD}: ${verdict}`);
    onBuild(serverBuild, release);
  });
  return socket;
}
