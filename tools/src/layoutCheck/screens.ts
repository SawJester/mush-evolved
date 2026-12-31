// The screens `npm run layout-check` opens, how it gets to each, and the deliberate exceptions. No runtime import from
// `@mush2/shared` here: plain Node runs this file.

import type { Page } from "playwright";

/** The clock every screen is opened at. */
export const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
export const NEXT_CYCLE_AT = NOW + 95 * 60_000;
export const THREAD_NAME = "Filler thread with quite a long name";
export const CHANNEL_NAME = "Filler channel name";
/** The terminal the terminal screen opens, in the room the made-up game is in. */
const TERMINAL = "Research lab";
/** NERON's core, in the Nexus. */
const CORE = "NERON's core";

/** The communications terminal, in the Command center. */
const COMS = "Communications center";

/** Whose view of the made-up game (fakeGame.ts) a screen shows. */
export type Seat = "human" | "mush" | "dead" | "watchman" | "watching" | "projects" | "session" | "ended" | "texts" | "comms" | "scheduled" | "hangman" | "hangmanWon" | "namingSubmit" | "namingVote" | "namingWon";
/** A seat's view, or a spectator's (#846). */
export type Viewer = Seat | "spectator";
/** The finished game the replay screen opens (fakeGame.ts `fakeReplay`). */
export const REPLAY_ID = "replay-test";
/** A ship whose spectator socket is refused (sign in first), and replays that fail to load or are too old to read. */
export const REFUSED_SHIP_ID = "ship-refused";
export const FAILED_REPLAY_ID = "replay-failed";
export const OLD_REPLAY_ID = "replay-old";

export const SIZES = {
  // 360px wide: the narrowest width we support (web/CLAUDE.md).
  phone: { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1600, height: 1000 } },
} as const;
export type Size = keyof typeof SIZES;

export interface Screen {
  /** Opened in the game as this seat; without it the screen starts at the lobby. */
  seat?: Seat;
  /** Opened at this address instead, once `ready` is on the page. */
  at?: { path: string; ready: string };
  /** From the lobby or the game's first screen to this one. */
  open: (page: Page, size: Size) => Promise<void>;
}

const stay = async () => {};

/** The window of the room's terminal called `name`. */
const terminal = (name: string, seat: Seat = "human"): Screen => ({
  seat,
  open: async (page, size) => {
    await selectInRoom(page, "equipment", name);
    const actions = page.locator(size === "phone" ? ".peek-actions" : ".inspect-actions");
    await actions.getByRole("button", { name: /^Access/ }).click({ clickCount: 2 }); // actions take a double press
    await page.locator(".terminal-popup").waitFor();
  },
});

/** The Com center's Minigames tab (#742). */
const commsMinigames = (seat: Seat, then: (page: Page) => Promise<void> = stay): Screen => ({
  seat,
  open: async (page, size) => {
    await terminal(COMS, seat).open(page, size);
    await page.locator(".terminal-popup").getByRole("tab", { name: "Minigames" }).click();
    await then(page);
  },
});

/** The post-it you carry, opened from your inventory (#978). */
const postIt = (then: (page: Page) => Promise<void> = stay): Screen => ({
  seat: "texts",
  open: async (page, size) => {
    await page.locator(".inventory-overlay .inventory-toggle").click();
    await page.locator('.inventory-popup [data-zone="inventory"]').getByRole("button", { name: /Post-it/ }).first().click();
    await panel(page, size, "Inspect");
    await page.locator(".inspect-actions").getByRole("button", { name: "Read" }).click();
    await page.locator(".document-popup").waitFor();
    await then(page);
  },
});

/** The running minigame, opened from the iTrackie you carry. */
const minigame = (seat: Seat): Screen => ({
  seat,
  open: async (page, size) => {
    await page.locator(".inventory-overlay .inventory-toggle").click();
    await page.locator('.inventory-popup [data-zone="inventory"]').getByRole("button", { name: /iTrackie/ }).first().click();
    await page.locator(size === "phone" ? ".peek-actions" : ".inspect-actions").getByRole("button", { name: "Open minigame" }).click();
    await page.locator(".minigame-dialog").waitFor();
  },
});

async function panel(page: Page, size: Size, name: "Inspect" | "iTrackie"): Promise<void> {
  if (size === "phone") await page.locator(".bottom-nav").getByRole("button", { name: new RegExp(name) }).click();
}

const tab = (name: string, seat: Seat = "human", then: (page: Page) => Promise<void> = stay): Screen => ({
  seat,
  open: async (page, size) => {
    await panel(page, size, "iTrackie");
    await page.locator(".itrackie-tabs").getByRole("tab", { name: new RegExp(`^${name}`) }).click();
    await then(page);
  },
});

/** The tracker panel on one feature's tab, once `ready` is on it. */
const tracker = (name: string, ready: string): Screen => ({
  seat: "human",
  open: async (page) => {
    await page.getByRole("button", { name: /^Trackers/ }).filter({ visible: true }).first().click();
    await page.locator(".trackers-card").waitFor();
    await page.getByRole("tab", { name: new RegExp(`^${name}`) }).filter({ visible: true }).click();
    await page.locator(`.trackers-card ${ready}`).waitFor();
  },
});

const row = (name: string) => async (page: Page) => {
  await page.locator(".thread-row", { hasText: name }).filter({ visible: true }).click();
  await page.locator(".tabbed-title", { hasText: name }).waitFor();
};

/** Selects something in the room through the screen reader's list, which needs no canvas. */
async function selectInRoom(page: Page, group: "people" | "equipment", name?: string): Promise<void> {
  const buttons = page.locator(`[data-group="${group}"] button`);
  await (name ? buttons.filter({ hasText: name }) : buttons).first().dispatchEvent("click");
}

export const SCREENS: Record<string, Screen> = {
  lobby: { open: stay },
  "watch-list": { at: { path: "/watch", ready: ".watch-ship" }, open: stay },
  watch: { at: { path: "/watch/ship-test", ready: '[data-art="ready"]' }, open: stay },
  "watch-chat": {
    at: { path: "/watch/ship-test", ready: '[data-art="ready"]' },
    open: async (page, size) => {
      await panel(page, size, "iTrackie");
      await page.locator(".itrackie-tabs").getByRole("tab", { name: /^Global chat/ }).click();
    },
  },
  // The system panel in place of a watched ship or a replay (#943); a replay too old has its summary card in a popover.
  "watch-refused": { at: { path: `/watch/${REFUSED_SHIP_ID}`, ready: '.system-panel [role="alert"]' }, open: stay },
  "replay-failed": { at: { path: `/replay/${FAILED_REPLAY_ID}`, ready: '.system-panel [role="alert"]' }, open: stay },
  "replay-too-old": { at: { path: `/replay/${OLD_REPLAY_ID}`, ready: '.system-panel [role="alert"]' }, open: stay },
  "replay-summary": {
    at: { path: `/replay/${OLD_REPLAY_ID}`, ready: '.system-panel [role="alert"]' },
    open: async (page) => {
      await page.getByRole("button", { name: "Results" }).click();
      await page.locator(".replay-summary .games-card").waitFor();
    },
  },
  // The player's sanctions with an appeal form open (#662), and the staff appeals queue with a resolve form open.
  rules: { at: { path: "/rules", ready: ".text-page-body h3" }, open: stay },
  privacy: { at: { path: "/privacy", ready: ".text-page-body h2" }, open: stay },
  // The lobby's name step after a first sign-in, with its privacy link (#966).
  signup: {
    open: async (page) => {
      await page.route("**/api/me", (route) => route.fulfill({ json: { status: "signup", suggestedName: "Alice" } }));
      await page.reload();
      await page.locator(".pod-privacy-link").waitFor();
    },
  },
  sanctions: {
    at: { path: "/sanctions", ready: ".sanction-card" },
    open: async (page) => {
      await page.getByRole("button", { name: "Appeal", exact: true }).and(page.locator(":enabled")).click();
      await page.locator(".appeal-form").waitFor();
    },
  },
  "staff-appeals": {
    at: { path: "/staff/appeals", ready: ".staff-appeals .staff-card" },
    open: async (page) => {
      await page.getByRole("button", { name: "Accept" }).and(page.locator(":enabled")).click();
      await page.locator(".staff-resolve").waitFor();
    },
  },
  // A finished game's disqualifications (#663), choosing one player and reversing another's.
  "staff-game": {
    at: { path: "/staff/games/ship-0123456789abcdef0123456789", ready: "#staff-game-form" },
    open: async (page) => {
      await page.getByRole("radio", { name: "Chosen players" }).click();
      await page.getByRole("checkbox", { name: /Filler player 2/ }).click();
      await page.getByRole("button", { name: "Reverse" }).click();
      await page.locator(".staff-revoke-form").waitFor();
      // The clicks scrolled the page, under the fixed Menu button as any page scrolls.
      await page.evaluate("window.scrollTo(0, 0)");
    },
  },
  // A player's staff record, with an answer from its Discord check (#970).
  "staff-player": {
    at: { path: "/staff/players/acc_2", ready: ".staff-discord" },
    open: async (page) => {
      await page.getByLabel("Discord user ID").fill("123456789012345678");
      await page.getByRole("button", { name: "Check", exact: true }).click();
      await page.locator('.staff-discord [role="status"]').waitFor();
      await page.evaluate("window.scrollTo(0, 0)");
    },
  },
  // The staff reports queue (#961) with a group open and the step that links a sanction showing.
  "staff-reports": {
    at: { path: "/staff/reports", ready: ".staff-reports .staff-card" },
    open: async (page) => {
      await page.getByRole("button", { name: "Show the reports" }).click();
      await page.getByRole("button", { name: "Link to a sanction" }).click();
      await page.locator(".staff-report-close").waitFor();
    },
  },
  picker: {
    open: async (page) => {
      await page.getByRole("button", { name: /English/ }).click();
      await page.locator(".pod-character").filter({ visible: true }).first().waitFor();
    },
  },
  room: { seat: "human", open: stay },
  // The post-game page, its graph of humans left (#912) with a point's text showing.
  "end-screen": { seat: "ended", open: (page) => page.locator(".humans-point").nth(5).focus() },
  // The report dialog (#74), its reasons with the code-of-conduct rules each covers (#290).
  report: {
    seat: "ended",
    open: async (page) => {
      await page.locator(".end-screen").getByRole("button", { name: /^Report/ }).filter({ visible: true }).first().click();
      await page.locator(".report-dialog").waitFor();
    },
  },
  // A replay with key moments (#913) alone and grouped, one's text showing.
  replay: {
    at: { path: `/replay/${REPLAY_ID}`, ready: '[data-art="ready"]' },
    open: (page) => page.locator(".replay-moment").last().focus(),
  },
  inventory: {
    seat: "human",
    open: async (page) => {
      await page.locator(".inventory-overlay .inventory-toggle").click();
      await page.locator(".inventory-popup").waitFor();
    },
  },
  notes: {
    seat: "human",
    open: async (page) => {
      await page.locator(".notes-overlay .inventory-toggle").click();
      await page.locator(".notes-card").waitFor();
    },
  },
  inspect: { seat: "human", open: (page, size) => panel(page, size, "Inspect") },
  "inspect-person": {
    seat: "human",
    open: async (page, size) => {
      await selectInRoom(page, "people");
      await panel(page, size, "Inspect");
    },
  },
  // A Watchman (#713) picking a camera, then watching the room it is in.
  "camera-picker": {
    seat: "watchman",
    open: async (page, size) => {
      await panel(page, size, "Inspect");
      await page.locator(".inspect-actions").getByRole("button", { name: /^Watch a camera/ }).click({ clickCount: 2 });
      await page.locator(".watch-rooms").waitFor();
    },
  },
  "camera-room": { seat: "watching", open: stay },
  "camera-tab": tab("Room log", "watching"),
  "tab-room": tab("Room log"),
  "tab-announcements": tab("Announcements"),
  "tab-global": tab("Global chat"),
  "tab-threads": tab("Threads"),
  "tab-private": tab("Private"),
  "tab-mush": tab("Mush", "mush"),
  "tab-graveyard": tab("Graveyard", "dead"),
  "tab-search": tab("Search"),
  thread: tab("Threads", "human", row(THREAD_NAME)),
  "private-channel": tab("Private", "human", row(CHANNEL_NAME)),
  terminal: terminal(TERMINAL),
  // NERON's core with no project session open, then with one that has contributions.
  "terminal-projects": terminal(CORE, "projects"),
  "terminal-session": terminal(CORE, "session"),
  "comms-minigames": commsMinigames("comms", (page) => page.getByRole("radio", { name: "Hangman" }).click()),
  "comms-scheduled": commsMinigames("scheduled"),
  "post-it": postIt(),
  "post-it-report": postIt(async (page) => {
    await page.locator(".document-popup").getByRole("button", { name: "Report a post-it" }).click();
    await page.locator(".report-dialog").waitFor();
  }),
  // The ⋯ menu of a joke you were told.
  "joke-menu": tab("Room log", "texts", async (page) => {
    const joke = page.locator(".entry", { hasText: "tells you a joke" });
    await joke.hover();
    await joke.getByRole("button", { name: "Message options" }).click();
    await page.locator(".menu-popup").waitFor();
  }),
  hangman: minigame("hangman"),
  "hangman-won": minigame("hangmanWon"),
  "naming-submit": minigame("namingSubmit"),
  "naming-vote": minigame("namingVote"),
  "naming-won": minigame("namingWon"),
  "tracker-comms": tracker("Comms", ".rebel-bases"),
  "tracker-research": tracker("Research", ".signal-groups"),
  "tracker-neron": tracker("NERON", ".signal-groups"),
  settings: {
    seat: "human",
    open: async (page, size) => {
      if (size === "phone") {
        await page.locator(".top-bar button[aria-haspopup='menu']").click();
        await page.getByRole("menuitem", { name: /Settings/ }).click();
      } else await page.getByRole("button", { name: /Settings/ }).click();
      await page.getByRole("dialog").waitFor();
    },
  },
};

export type ProblemKind = "sideways" | "cut" | "overlap";

/** A problem that is deliberate. This list is the only place for them. */
export interface Exception {
  kind: ProblemKind;
  /** The element (for `overlap`, either of the two), as a CSS selector. */
  selector: string;
  /** For `overlap`: the other one. Without it, whatever overlaps `selector` is fine. */
  other?: string;
  reason: string;
}

export const EXCEPTIONS: readonly Exception[] = [
  { kind: "overlap", selector: ".item-tile", other: ".status-icon", reason: "An item's marks (Heavy, Broken) are badges on its tile, each with its own tooltip." },
  { kind: "overlap", selector: ".unread-bar", reason: "The new messages bar floats over the top of the feed, which scrolls under it." },
  { kind: "overlap", selector: ".end-screen *", other: ":not(.end-screen *)", reason: "The post-game page covers the whole room view, which stays mounted underneath (your ID card)." },
  { kind: "cut", selector: ".overhead-name", reason: "Names over heads move with the room, which the camera shows only part of." },
];
