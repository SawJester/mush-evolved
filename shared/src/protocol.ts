// Wire messages between clients and the server. Everything arriving from a
// client is untrusted: always go through the parse* functions.

import { ACTIONS, type ActionType } from "./actions.ts";
import { isCheat, isRoleCheat, type Cheat, type RoleCheat } from "./cheats.ts";
import { isKubeOp, type KubeOpId } from "./kube.ts";
import { isCharacterId, type CharacterId } from "./characters.ts";
import { RANDOM_CHARACTER, type CharacterChoice } from "./lineup.ts";
import { chatSearchFilter, MAX_CHANNEL_NAME_LENGTH, MAX_CHAT_LENGTH, MAX_THREAD_NAME_LENGTH, privateChannelId, roomChannelId } from "./chat.ts";
import { nameRawCap } from "./emoteTokens.ts";
import { MAX_CHAT_READ_ENTRIES, type ChatRead } from "./chatRead.ts";
import { parseLogRead, type LogReadMap } from "./logRead.ts";
import { isNoteIcon, isNoteTitle, MAX_NOTE_LENGTH, MAX_NOTE_TABS, type Note } from "./notes.ts";
import { MAX_POST_GAME_COMMENTARY_LENGTH, MAX_POST_GAME_UPVOTES, type PostGameEntry, type PostGameSubmissionView } from "./postGame.ts";
import { isRecord } from "./helpers.ts";
import { parsePlanDraft } from "./plans.ts";
import { PLANET_TAGS, type PlanetTag } from "./planets.ts";
import { MAX_ITEM_NAME_LENGTH } from "./rename.ts";
import { isMinigameType, MAX_HANGMAN_WORD_LENGTH, MAX_SHIP_NAME_LENGTH, SHIP_NAMING_RANKS, type MinigameType, type ShipNamingPicks } from "./minigames.ts";
import { MAX_SHARED_PLANET_LENGTH } from "./sharedPlanets.ts";
import { MAX_SHARED_PLANT_EFFECTS_LENGTH, MAX_SHARED_PLANT_TEXT_LENGTH, MAX_SHARED_PLANTS, parseSharedPlantRow } from "./sharedPlants.ts";
import { MAX_SHARED_PILGRED_TEXT_LENGTH, parseSharedPilgredPercent } from "./sharedPilgred.ts";
import { isSpotCell, isSpotFacing } from "./spot.ts";
import type { ViewDiff } from "./viewDiff.ts";
import {
  ANNOUNCEMENTS_CHANNEL,
  CHAT_CHANNELS,
  GRAVEYARD_CHANNEL,
  MUSH_CHANNEL,
  type Action,
  type AnnounceSource,
  type ChannelId,
  type ChatLine,
  type ChatMark,
  type ItemId,
  type PlanDraft,
  type PlayerId,
  type PlayerView,
  type PrivateChannelId,
  type SharedPlanetId,
  type SharedPlantRow,
  type SpotFacing,
  type ThreadId,
} from "./types.ts";

import { LOBBY_LANGUAGES, MAX_NAME_LENGTH, type LobbyLanguage } from "./lobby.ts";
export { LOBBY_LANGUAGES, MAX_NAME_LENGTH, type LobbyLanguage };
/** A setup's id (setups.ts): a UUID, or "standard". */
export const MAX_SETUP_ID_LENGTH = 64;

// Matchmaker ("matchmaker" party). One room per language: "en", "fr", "es" (LOBBY_LANGUAGES).
// Any connection, joining or just watching, is sent `queued` on connect and whenever the count changes: `waiting` is
// how many are aboard the language's open ship (in pre-selection), out of `seats`, and which characters they hold (`taken`). `queue` boards that ship at once
// (`matched`); `character` is the crew member picked in the lobby, refused if someone aboard already has it. A
// character in `unclaimed` is a body whose player left (#529): picking it takes that body over. `character` may be
// `"random"` (#576): the ship picks one of its free characters (unclaimed bodies included) when the join runs, so two
// Random joins never race for one; `characterTaken` only when none is free. `lineup` is the
// characters the open ship offers (lineup.ts), or with none open the lineup the matchmaker drew for the next ship;
// null only for an open ship stored before lineups.
// `singlePlayer` launches a new single-player game (singlePlayer.ts) instead, for this player alone (`matched`).
// `resume` takes the signed-in account back to the multiplayer ship it is aboard, in any language (#320): `matched`, or
// the error `not_aboard` when it isn't on one any more (the game ended, the ship was retired, or it left), or
// `ship_unavailable` when it is aboard a ship this build can't read (#384; also sent for `queue`, and the game socket
// closes with code 4002).
// Sanctions (#659) refuse with an error too: `site_banned` (queue, resume, vote), `game_banned` (queue onto a new
// ship; resuming one the account is aboard still works) and `warning_unacknowledged` (queue and resume, until the
// account acknowledges its warnings on the site).
//
// Vote round (#236, setups.ts "Voting"). `vote` casts or changes the signed-in account's vote for a setup on the ballot
// (the standard setup, or a listed setup's newest version), for its lobby's queue; it works after joining too. Refused
// with `voteRefused`: `sign_in_required`, `unknown_setup` (not on the ballot), `vote_failed` (the server couldn't
// check it; try again), or `site_banned` / `game_banned` (#659). Every connection gets `votes` on connect and whenever the counts or the round change: the
// counts per setup id (only ever totals, never who voted what), when the round closes (the open ship's deadline, or
// earlier if it fills; null while no ship is open: the round then closes with the next ship launched), and
// `nextSetupId`, the setup already picked for the next ship to launch when no ship is open (null while one is: the
// round under way picks it). `myVote` is the account's own vote, sent only to its connections: on connect when signed
// in, when it votes, and null when a round closes (unless it has already voted in the new one). `queued` carries the
// open ship's setup id (`openSetupId`, null when none is open), and `seats` is the next ship's when none is open.
export type MatchmakerClientMessage =
  | { type: "queue" | "singlePlayer"; name: string; character: CharacterChoice }
  | { type: "resume" }
  | { type: "vote"; setupId: string };
export type VoteRefusal = "sign_in_required" | "unknown_setup" | "vote_failed" | "site_banned" | "game_banned";
export type MatchmakerServerMessage =
  | { type: "queued"; waiting: number; seats: number; taken: CharacterId[]; unclaimed: CharacterId[]; lineup: CharacterId[] | null; openSetupId: string | null }
  | { type: "votes"; counts: Record<string, number>; closesAt: number | null; nextSetupId: string | null }
  | { type: "myVote"; setupId: string | null }
  | { type: "voteRefused"; reason: VoteRefusal }
  | { type: "characterTaken" }
  | { type: "matched"; roomId: string; token: string }
  | BuildMessage
  // `waitMs`: for `join_cooldown` (#627), how long until the account may board a multiplayer ship again.
  | { type: "error"; message: string; waitMs?: number };

/**
 * Why a game's model bots are waiting, so the cycle (which waits for them) is paused (owner, 2026-10-24, #114):
 * `unavailable` while calls fail and are retried, `key` once the provider refused the key or the request (bad key, no credit, unknown model, a refused setting),
 * `budget` once the game's call budget is spent. Never sent where bots have no key: those play scripted.
 */
export type BotPause = "unavailable" | "key" | "budget";

/**
 * Model providers a player may bring their own key for (BYOK, single player). The server maps each to its base URL
 * (server/src/model.ts); clients never send a URL. OpenRouter only for now (owner, 2026-10-24); more in #217.
 */
export const MODEL_PROVIDERS = ["openrouter"] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

// Game room ("game-room" party). The seat token goes in the connection URL (?token=). With `?spectate=1` instead, the
// connection is a spectator's (#845, server/src/spectatorFeed.ts): no seat, the ship's public room view eight cycles
// late, and only a ping, `resync` and `chatPage` are accepted (anything else is `spectator_read_only`).
export type GameClientMessage =
  | { type: "action"; action: Action }
  // Cancels your queued actions and the one under way (queue.ts).
  | { type: "clearQueue" }
  // Closes the pop-up telling a Transfer's victim who took their body (mind.ts).
  | { type: "acknowledgeTransfer" }
  // Closes the pop-up telling a converted player their new goal as Mush (mind.ts).
  | { type: "acknowledgeConversion" }
  // Walk to a cell of your room, sitting if it's a chair (spot.ts). Free; not an action. Pushing a wheelchair, the
  // cell is where it goes, and `behind` where you end up behind it. A cell a roommate holds is answered with
  // `walkRefused` (#799), unless `crowded`: the client found no free cell, so people share. Only the client knows the floor.
  | { type: "walk"; x: number; y: number; sitting: boolean; behind?: { x: number; y: number }; facing?: SpotFacing; crowded?: true }
  // `as`: posts as your Radio Piracy target (radioPiracy.ts `spoofChat`); it must be the body your hack is on.
  | { type: "chat"; channel: ChannelId; text: string; as?: PlayerId }
  // A message is named by its channel and `seq`, never its game-wide id (ChatMessage.id says why).
  | { type: "toggleCheckbox"; channel: ChannelId; seq: number; line: number }
  // One page of a channel (#355), answered with `chatPage`. Read-only: not an input, never recorded.
  | { type: "chatPage"; channel: ChannelId; page: number }
  // Searches the chat the seat reads now, the whole game's history included (#617, chatSearch.ts), answered with
  // `chatSearch`. `query` is 2 to 100 characters, or empty with an `author`: the body that posted (#619,
  // `chatSearchFilter`). Read-only: not an input, never recorded.
  | { type: "chatSearch"; query: string; author?: PlayerId }
  // Every message of one channel the seat can read now, oldest first (#701, chatExport.ts), answered with
  // `chatExport`. Read-only: not an input, never recorded.
  | { type: "chatExport"; channel: ChannelId }
  // How far the seat has read each channel (#400, chatRead.ts). Never answered: a refusal, a rate limit and a count
  // that is no news all look the same. Not an input, never recorded.
  | { type: "chatRead"; read: ChatRead }
  // How far the seat has read each room log scope (#513, logRead.ts). Never answered, like `chatRead`.
  // Not an input, never recorded.
  | { type: "logRead"; read: LogReadMap }
  // Sets one tab of the seat's private notes (#503, notes.ts), its text and icon (an emote id; none when absent);
  // `tab` one past the last adds a tab. Not answered when stored. Not an input, never recorded.
  | { type: "note"; tab: number; text: string; icon?: string; title?: string }
  // Deletes one tab of the seat's private notes; the later tabs move up one. Not answered when done. Not an input.
  | { type: "noteDelete"; tab: number }
  | { type: "createChannel"; name?: string; members?: PlayerId[] }
  // A thread under global chat, started from the global message whose `seq` is `from`, or on its own. A non-blank
  // `text` is its first message, posted in the same input under every chat rule (#589): both or neither.
  | { type: "createThread"; name: string; from?: number; text?: string }
  // Shares one of your planets in the Astrophysics feature: its sector slots and free text (sharedPlanets.ts).
  | { type: "sharePlanet"; planet: string; sectors: (PlanetTag | null)[]; text: string }
  // Shares the greenhouse plant status in the Botany feature: editable plant rows and optional free text (sharedPlants.ts).
  | { type: "sharePlants"; plants: SharedPlantRow[]; text: string }
  // Shares PILGRED's repair progress in the PILGRED feature: editable percent and optional free text (sharedPilgred.ts).
  | { type: "sharePilgred"; percent: number; text: string }
  // Posts the offered NERON projects' true progress to the NERON feature as cards (sharedProjects.ts). No free text.
  | { type: "shareProjects" }
  // Posts a contacted merchant's deals to the Comms feature as a card (sharedTrades.ts). No free text.
  | { type: "shareTrade"; signal: string }
  | { type: "invite"; channel: PrivateChannelId; player: PlayerId }
  | { type: "leaveChannel"; channel: PrivateChannelId }
  | { type: "renameChannel"; channel: PrivateChannelId; name: string }
  // Renames an owned friendly NPC, plant, or customized blaster (rename.ts). Free, instant, silent; moderated by the server.
  | { type: "renameItem"; item: ItemId; name: string }
  // The channel's creator posts its plan (plans.ts, docs/plans/on-call.md). Chat-like, since a draft can't be
  // enumerated as an action; claiming, withdrawing, Done, cancelling and Go are ordinary actions. No free text.
  | { type: "postPlan"; plan: PlanDraft }
  // A general announcement (announcement.ts, #393, #581): free text, moderated like chat. Replaces the current one.
  | { type: "announce"; text: string; source: AnnounceSource }
  // Closes the pop-up of the general announcement `id` (announcement.ts): it shows once per announcement.
  | { type: "seeAnnouncement"; id: number }
  // Comms Officer minigames (minigames.ts, #742): schedule for the next ship day (optional word moderated by server) or cancel.
  | { type: "scheduleMinigame"; minigame: MinigameType; word?: string }
  | { type: "cancelMinigame" }
  // Ship naming submission (minigames.ts, #743): free text, moderated by server like chat; rejected if censored.
  | { type: "submitShipName"; name: string }
  // Ship naming ranked ballot (minigames.ts, #744): picks for ranks 1 (3 pts), 2 (2 pts), 3 (1 pt).
  | { type: "voteShipName"; picks: ShipNamingPicks }
  // Hangman minigame guesses (minigames.ts, #745): a single letter or a whole-word guess (neither is shown to others).
  | { type: "hangmanLetter"; letter: string }
  | { type: "hangmanWord"; word: string }
  // Single player only, from the human seat: the player's own model key for the bots (BYOK, #216). Never an input:
  // inputs are recorded, so the key would be stored. Held in memory until the seat's last connection closes, so the
  // client sends it again on reconnect. `clearModel` drops it.
  | { type: "setModel"; provider: ModelProvider; model: string; apiKey: string }
  | { type: "clearModel" }
  // Development only: the server refuses it unless cheats are enabled (cheats.ts).
  | { type: "cheat"; cheat: Cheat; on: boolean }
  | { type: "roleCheat"; role: RoleCheat }
  // Development only: takes the sender to the cheat room (#170), on a ship that has one. Not an action.
  | { type: "cheatRoom" }
  // Development only: one Superkube option (kube.ts, #170), from a human in the cheat room. Not an action.
  | { type: "kube"; op: KubeOpId; arg?: string | number }
  // Development only (dev servers, never a deployment: multiplayer has no bots): the Superkube's Crew tab seats a bot
  // as `character`, or in every free seat without one, during pre-selection. Handled by the room, never an input.
  | { type: "spawnBot"; character?: CharacterId }
  // Leave the ship (#529): during pre-selection the server turns it into a `leave` input (the body stays, unclaimed)
  // and frees the sender's account, so the lobby offers other ships. Afterwards it frees a dead sender in single player
  // (which has no post-game); in multiplayer the dead leave by submitting `postGame` (#630). Otherwise refused with
  // `cant_leave_ship`, except as a developer cheat (`ALLOW_CHEATS`), which frees the account without the rules seeing it.
  | { type: "leaveShip" }
  // A dead Mush watches a living Mush teammate's view (#514), by body id, or stops with null. The room stores the
  // teammate's mind, so the watch follows a Transfer; refused with `cant_watch` when not allowed (spectator.ts). Handled
  // by the room, never an input.
  | { type: "watch"; target: PlayerId | null }
  // Post-game commentary and upvotes (#630): multiplayer only, once per player and final. Allowed for dead players
  // while the game runs (which also leaves the ship) and for any player once the game has ended. Handled by the room,
  // never an input.
  | { type: "postGame"; commentary: string; upvotes: PlayerId[] }
  // Asks for a full `view` after a missed or unapplicable `viewDiff` (#338). Handled by the room, never an input.
  | { type: "resync" };

// Every GameClientMessage type is in exactly one of these three groups (checked below), and GameRoom.onMessage
// dispatches by group. Add a new message type to one of them.

/** Handled by the room itself and never an input (so never recorded): reads, private notes, post-game, the model key, Leave ship, bot spawning, watching, view resync. */
export const ROOM_MESSAGE_TYPES = ["setModel", "clearModel", "leaveShip", "postGame", "chatPage", "chatSearch", "chatExport", "chatRead", "logRead", "note", "noteDelete", "spawnBot", "watch", "resync"] as const;
export type RoomMessageType = (typeof ROOM_MESSAGE_TYPES)[number];
/** Become an input as they are, under the general rate limit only. */
export const DIRECT_INPUT_TYPES = ["action", "walk", "clearQueue", "acknowledgeTransfer", "acknowledgeConversion", "seeAnnouncement", "voteShipName", "hangmanLetter", "cheat", "roleCheat", "cheatRoom", "kube"] as const;
export type DirectInputType = (typeof DIRECT_INPUT_TYPES)[number];
/** Chat, channels and shares (`GameRoom.social`): the chat rate limit, then moderation of any free text, then an input. */
export const SOCIAL_TYPES = [
  "chat",
  "toggleCheckbox",
  "createChannel",
  "createThread",
  "sharePlanet",
  "sharePlants",
  "sharePilgred",
  "shareProjects",
  "shareTrade",
  "invite",
  "leaveChannel",
  "renameChannel",
  "renameItem",
  "postPlan",
  "announce",
  "scheduleMinigame",
  "cancelMinigame",
  "submitShipName",
  "hangmanWord",
] as const;
export type SocialType = (typeof SOCIAL_TYPES)[number];
export type SocialMessage = Extract<GameClientMessage, { type: SocialType }>;
/** Development only: refused unless cheats are enabled (also the Warp action, see `isCheatMessage`). */
export const CHEAT_TYPES = ["cheat", "roleCheat", "cheatRoom", "kube", "spawnBot"] as const;

// A type missing from the groups, or in two of them, fails here.
type Unlisted = Exclude<GameClientMessage["type"], RoomMessageType | DirectInputType | SocialType>;
type Overlap = (RoomMessageType & DirectInputType) | (RoomMessageType & SocialType) | (DirectInputType & SocialType);
const groupsAreExact: [Unlisted | Overlap] extends [never] ? true : never = true;
void groupsAreExact;

const includes = <T extends string>(list: readonly T[], type: string): type is T => (list as readonly string[]).includes(type);

export function isSocialMessage(msg: GameClientMessage): msg is SocialMessage {
  return includes(SOCIAL_TYPES, msg.type);
}

/** A developer cheat: one of `CHEAT_TYPES`, or the Warp action. */
export function isCheatMessage(msg: GameClientMessage): boolean {
  return includes(CHEAT_TYPES, msg.type) || (msg.type === "action" && msg.action.type === "warp_to_planet");
}
/**
 * The server's build (`RULES_VERSION`, the deployed commit) and, when this deploy is a release with a patch-notes
 * section on the wiki, its release tag (`PATCH_NOTES_RELEASE`, otherwise null, #720). Sent first on every connect by
 * the game rooms and the matchmakers. A deploy drops every socket, so an open tab hears this on its reconnect and, if
 * it is an older build, offers a reload (web/src/buildCheck.ts). Not game state, the same for everyone.
 */
export type BuildMessage = { type: "build"; version: string; release: string | null };
/** Envelope metadata sent alongside every live `view` and `viewDiff`. */
export interface ViewMeta {
  /** The server's dev flag, so the client knows whether to offer cheats. Not game state. */
  cheatsAllowed: boolean;
  /** True on a dev server while the ship is in pre-selection: the Superkube offers its Crew tab. */
  botSpawning: boolean;
  /** The server's clock when sent, so the client can draw action bars (server ms) against its own clock. */
  now: number;
  /** When the next cycle begins on the server's clock (the same for everyone, so not hidden); null in single player or while comatose. */
  nextCycleAt: number | null;
  /** Why model bots are waiting instead of playing, or null (see BotPause). */
  botsPaused: BotPause | null;
}

export type GameServerMessage =
  // Full view sent on connect, after a DO wake, on body swap, or in response to `resync` (#338).
  | ({ type: "view"; seq: number; view: PlayerView } & ViewMeta)
  // Incremental diff from the connection's last sent view (`base`) to `seq` (#338); `diff` is omitted when only metadata changed.
  | ({ type: "viewDiff"; base: number; seq: number; diff?: ViewDiff } & ViewMeta)
  // A checklist's ticks changed on a message two or more pages back, which no view carries (#355): the reader redraws a
  // copy it fetched (`markedText`). Only to connections whose body reads the channel; never an `id`.
  | { type: "chatEdit"; channel: ChannelId; seq: number; mark: Pick<ChatMark, "tasks" | "checked"> }
  // The page a `chatPage` asked for, as a view carries chat (ticks drawn in, no `id`). Every refusal is the one error
  // `chat_page_unavailable`, so it can't tell a channel you can't read from a page not begun.
  | { type: "chatPage"; channel: ChannelId; page: number; messages: ChatLine[] }
  // The answer to a `chatSearch` (#617): the newest hits across the channels the seat reads now, newest first, as a
  // view carries chat (no `id`), and whether there were more. `query` and `author` are the filter asked, so a client can
  // drop an answer to an older one. A channel the seat can't read just gives no hits: there is no refusal to tell channels apart.
  | { type: "chatSearch"; query: string; author?: PlayerId; hits: ChatLine[]; more: boolean }
  // The answer to a `chatExport` (#701): the whole channel as `chatPage` would show it, page by page, oldest first.
  // Every refusal is the one error `chat_export_unavailable`, so a channel you can't read looks like an empty one.
  | { type: "chatExport"; channel: ChannelId; messages: ChatLine[] }
  // The seat's read counts for the channels its body reads now (#400, `chatReadFor`): on connect after the view, and to
  // the seat's other connections when they rise. Only ever to that seat.
  | { type: "chatRead"; read: ChatRead }
  // How far the seat has read each room log scope (#513, logRead.ts): on connect after the view, and to the seat's
  // other connections when counts rise. Only ever to that seat.
  | { type: "logUnread"; read: LogReadMap }
  // The seat's private notes (#503): on connect after the view, and to the seat's other connections when one changes.
  // Only ever to that seat.
  | { type: "notes"; notes: Note[] }
  // Post-game commentary and upvote counts (#630): multiplayer only, sent only to dead seats while playing and to
  // every seat once ended, never to a living seat while the game runs. Upvote counts are null until the game has ended.
  // Nobody sees who upvoted whom except `mine`.
  | { type: "postGame"; entries: PostGameEntry[]; mine: PostGameSubmissionView | null }
  // The answer to a client message sent with a `reqId` (#587, `parseGameEnvelope`), on the connection that sent it
  // only: `error` is the refusal's code, absent when the message was applied. Exactly one per request, even when the
  // client resends it; replaces `error` for that message.
  | { type: "ack"; id: string; error?: string }
  // The answer to `PING_FRAME`, always exactly `PONG_FRAME`.
  | { type: "pong" }
  // A roommate holds the cell you asked to walk to (#799): the cell as you sent it, so the client can tell which walk
  // was refused and pick another cell. Nothing is shown.
  | { type: "walkRefused"; x: number; y: number }
  // To a spectator only (#845), on connect and when `status` changes. A full `view` follows "watching"; with any other
  // status there is no view, and one shown before is over. `delayMs` is how far behind the present the feed is.
  | { type: "spectator"; status: SpectatorStatus; delayMs: number }
  | BuildMessage
  | { type: "error"; message: string };

/**
 * What a spectator (#845) has to watch: `too_young` until the ship is `SPECTATOR_DELAY_CYCLES` cycles old, `no_room`
 * while no room has two people the camera counts (publicSpectator.ts `busiestRoom`).
 */
export type SpectatorStatus = "watching" | "too_young" | "no_room";

/**
 * Why a spectator's socket is closed (the close reason with `SPECTATE_CLOSE`): `ended` points to the game's replay,
 * `stopped` is a ship that isn't running with nothing to point to (staff retired it, or there is none to watch), `full`
 * the ship's spectator cap, `aboard` the account plays a living character on this ship (also sent when it joins while
 * watching), `site_banned` a site ban, `unavailable` a failure, worth trying again.
 */
export type SpectateRefusal = "sign_in_required" | "site_banned" | "aboard" | "ended" | "stopped" | "full" | "unavailable";

/**
 * A liveness ping (#587): exactly this string, nothing else (no `reqId`, no spaces), answered by exactly `PONG_FRAME`,
 * so the runtime can one day answer it without waking the room (`setWebSocketAutoResponse`, #476). Not a
 * `GameClientMessage`: it never reaches the handlers. Any other spelling is `malformed_message`.
 */
export const PING_FRAME = '{"type":"ping"}';
export const PONG_FRAME = '{"type":"pong"}';
/** The largest client message the game room reads (#587), in UTF-8 bytes; anything longer is `malformed_message`. */
export const MAX_MESSAGE_BYTES = 32 * 1024;
/** Close code for a socket refused because its address already has too many open in that room or lobby (#626). */
export const TOO_MANY_SOCKETS_CLOSE = 4029;
/**
 * Close code for a game socket refused because the account's standing blocks resuming (#659): a site ban or a warning
 * not acknowledged yet. The close reason is the `StandingRefusal`; the client goes back to the lobby, whose Resume says why.
 */
export const STANDING_CLOSE = 4003;
/** Close code for a spectator's socket (#845); the close reason is a `SpectateRefusal`. */
export const SPECTATE_CLOSE = 4004;
/**
 * Message types never acked, so a `reqId` on one is `malformed_message` (#587): a ping is only ever `PING_FRAME`, reads and walks need no answer, and an
 * ack would turn `chatRead`/`logRead` into an oracle (they are never answered on purpose) or let `walk` churn the
 * remembered ids. The model key is held in memory only, so a resend is harmless.
 */
export const NEVER_ACKED_TYPES = ["ping", "walk", "chatRead", "logRead", "chatPage", "chatExport", "setModel", "clearModel", "resync"] as const satisfies readonly (GameClientMessage["type"] | "ping")[];
/** A client message the server acks, so one that may carry a `reqId` (#590: never a `walk`). */
export type AckedClientMessage = Exclude<GameClientMessage, { type: (typeof NEVER_ACKED_TYPES)[number] }>;
/** A request id: what a client sends as `reqId` and gets back in its `ack`. */
const REQ_ID = /^[\w-]{1,64}$/;

/**
 * A game room message with its optional request id (#587). `msg` is null when it is malformed: too long, not JSON, an
 * unknown or invalid message, a `reqId` that isn't one, or a `reqId` on a `NEVER_ACKED_TYPES` type. `reqId` is set only
 * when it is valid and the type is acked, so a malformed message with one is answered with an ack. The `reqId` never
 * reaches `msg`: every parser builds its message from the fields it knows.
 */
export interface GameEnvelope {
  msg: GameClientMessage | null;
  reqId?: string;
}

export function parseGameEnvelope(raw: string): GameEnvelope {
  // Bytes are at most 3 per UTF-16 unit, and at least 1: only a borderline length needs counting.
  if (raw.length > MAX_MESSAGE_BYTES || (raw.length * 3 > MAX_MESSAGE_BYTES && utf8Length(raw) > MAX_MESSAGE_BYTES)) return { msg: null };
  const obj = parseJson(raw);
  if (!obj) return { msg: null };
  if (!Object.hasOwn(obj, "reqId")) return { msg: parseGameObject(obj) };
  const reqId = obj.reqId;
  if (typeof reqId !== "string" || !REQ_ID.test(reqId) || (typeof obj.type === "string" && includes(NEVER_ACKED_TYPES, obj.type))) return { msg: null };
  return { msg: parseGameObject(obj), reqId };
}

/** A string's length in UTF-8 bytes (a lone surrogate counts 3, as its replacement character would). */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export function parseMatchmakerMessage(raw: string): MatchmakerClientMessage | null {
  const msg = parseJson(raw);
  if (msg?.type === "resume") return { type: "resume" };
  if (msg?.type === "vote") {
    const { setupId } = msg;
    return typeof setupId === "string" && setupId !== "" && setupId.length <= MAX_SETUP_ID_LENGTH ? { type: "vote", setupId } : null;
  }
  if ((msg?.type !== "queue" && msg?.type !== "singlePlayer") || typeof msg.name !== "string" || (msg.character !== RANDOM_CHARACTER && !isCharacterId(msg.character))) return null;
  const name = msg.name.trim().slice(0, MAX_NAME_LENGTH);
  if (!name) return null;
  return { type: msg.type, name, character: msg.character as CharacterChoice };
}

/** A chat channel's id from untrusted input, or null. */
function channelId(value: unknown): ChannelId | null {
  return (value === MUSH_CHANNEL ? MUSH_CHANNEL : value === GRAVEYARD_CHANNEL ? GRAVEYARD_CHANNEL : value === ANNOUNCEMENTS_CHANNEL ? ANNOUNCEMENTS_CHANNEL : undefined) ?? CHAT_CHANNELS.find((c) => c === value) ?? privateChannelId(value) ?? threadId(value) ?? sharedPlanetId(value) ?? roomChannelId(value);
}

/** A game room message without its envelope (no length cap, any `reqId` ignored). Kept for existing callers. */
export function parseGameMessage(raw: string): GameClientMessage | null {
  return parseGameObject(parseJson(raw));
}

/** One message from a parsed JSON object. Builds a new message from the fields it knows, so nothing else gets through. */
function parseGameObject(msg: Record<string, unknown> | null): GameClientMessage | null {
  if (msg?.type === "chat") {
    // Generous bound here; moderation and the rules enforce the real limit.
    const channel = channelId(msg.channel);
    if (!channel || typeof msg.text !== "string" || msg.text.length > MAX_CHAT_LENGTH * 4) return null;
    if (msg.as !== undefined && (typeof msg.as !== "string" || msg.as.length > 64)) return null;
    return { type: "chat", channel, text: msg.text, ...(typeof msg.as === "string" && { as: msg.as }) };
  }
  if (msg?.type === "toggleCheckbox") {
    const { seq, line } = msg;
    const channel = channelId(msg.channel);
    return channel && Number.isSafeInteger(seq) && (seq as number) >= 0 && Number.isSafeInteger(line) && (line as number) >= 0
      ? { type: "toggleCheckbox", channel, seq: seq as number, line: line as number }
      : null;
  }
  if (msg?.type === "chatPage") {
    const channel = channelId(msg.channel);
    return channel && Number.isSafeInteger(msg.page) && (msg.page as number) >= 0 ? { type: "chatPage", channel, page: msg.page as number } : null;
  }
  if (msg?.type === "chatExport") {
    const channel = channelId(msg.channel);
    return channel ? { type: "chatExport", channel } : null;
  }
  if (msg?.type === "chatSearch") {
    const filter = chatSearchFilter(msg.query, msg.author);
    return filter === null ? null : { type: "chatSearch", ...filter };
  }
  if (msg?.type === "chatRead") {
    const read = parseChatRead(msg.read);
    return read && { type: "chatRead", read };
  }
  if (msg?.type === "logRead") {
    const read = parseLogRead(msg.read);
    return read && { type: "logRead", read };
  }
  if (msg?.type === "note") {
    const { tab, text, icon, title } = msg;
    if (icon !== undefined && !isNoteIcon(icon)) return null;
    if (title !== undefined && !isNoteTitle(title)) return null;
    return Number.isSafeInteger(tab) && (tab as number) >= 0 && (tab as number) < MAX_NOTE_TABS && typeof text === "string" && text.length <= MAX_NOTE_LENGTH
      ? { type: "note", tab: tab as number, text, ...(icon !== undefined && { icon }), ...(title !== undefined && { title }) }
      : null;
  }
  if (msg?.type === "noteDelete") {
    const { tab } = msg;
    return Number.isSafeInteger(tab) && (tab as number) >= 0 && (tab as number) < MAX_NOTE_TABS ? { type: "noteDelete", tab: tab as number } : null;
  }
  if (msg?.type === "createChannel") {
    if (msg.name !== undefined && (typeof msg.name !== "string" || msg.name.length > nameRawCap(MAX_CHANNEL_NAME_LENGTH))) return null;
    const name = msg.name === undefined ? {} : { name: msg.name };
    if (msg.members === undefined) return { type: "createChannel", ...name };
    // Ships have at most 16 seats; the rules skip anyone who can't join.
    const members = msg.members;
    if (!Array.isArray(members) || members.length > 16 || !members.every((m) => typeof m === "string" && m.length <= 64)) return null;
    return { type: "createChannel", ...name, members };
  }
  if (msg?.type === "createThread") {
    if (typeof msg.name !== "string" || msg.name.length > nameRawCap(MAX_THREAD_NAME_LENGTH)) return null;
    // The starter message: as chat's text (#589).
    if (msg.text !== undefined && (typeof msg.text !== "string" || msg.text.length > MAX_CHAT_LENGTH * 4)) return null;
    const text = typeof msg.text === "string" ? { text: msg.text } : {};
    if (msg.from === undefined) return { type: "createThread", name: msg.name, ...text };
    return Number.isSafeInteger(msg.from) && (msg.from as number) >= 0 ? { type: "createThread", name: msg.name, from: msg.from as number, ...text } : null;
  }
  if (msg?.type === "sharePlanet") {
    // Generous bound here, as for chat; moderation and the rules enforce the real limit.
    if (typeof msg.planet !== "string" || msg.planet.length > 64 || typeof msg.text !== "string" || msg.text.length > MAX_SHARED_PLANET_LENGTH * 4) return null;
    // One slot per sector, each a tag or null (unknown); the rules check the count against the planet.
    const sectors = msg.sectors;
    if (!Array.isArray(sectors) || sectors.length > 32 || !sectors.every((tag) => tag === null || (typeof tag === "string" && Object.hasOwn(PLANET_TAGS, tag)))) return null;
    return { type: "sharePlanet", planet: msg.planet, sectors: sectors as (PlanetTag | null)[], text: msg.text };
  }
  if (msg?.type === "sharePlants") {
    if (!Array.isArray(msg.plants) || msg.plants.length > MAX_SHARED_PLANTS || typeof msg.text !== "string" || msg.text.length > MAX_SHARED_PLANT_TEXT_LENGTH * 4) return null;
    const plants: SharedPlantRow[] = [];
    for (const row of msg.plants) {
      const parsed = parseSharedPlantRow(row, MAX_SHARED_PLANT_EFFECTS_LENGTH * 4);
      if (!parsed) return null;
      plants.push(parsed);
    }
    return { type: "sharePlants", plants, text: msg.text };
  }
  if (msg?.type === "sharePilgred") {
    const percent = parseSharedPilgredPercent(msg.percent);
    if (percent === null || typeof msg.text !== "string" || msg.text.length > MAX_SHARED_PILGRED_TEXT_LENGTH * 4) return null;
    return { type: "sharePilgred", percent, text: msg.text };
  }
  if (msg?.type === "shareProjects") return { type: "shareProjects" };
  if (msg?.type === "shareTrade") return typeof msg.signal === "string" && msg.signal.length <= 64 ? { type: "shareTrade", signal: msg.signal } : null;
  if (msg?.type === "invite") {
    const channel = privateChannelId(msg.channel);
    return channel && typeof msg.player === "string" ? { type: "invite", channel, player: msg.player } : null;
  }
  if (msg?.type === "leaveChannel") {
    const channel = privateChannelId(msg.channel);
    return channel ? { type: "leaveChannel", channel } : null;
  }
  if (msg?.type === "renameChannel") {
    const channel = privateChannelId(msg.channel);
    if (!channel || typeof msg.name !== "string" || msg.name.length > nameRawCap(MAX_CHANNEL_NAME_LENGTH)) return null;
    return { type: "renameChannel", channel, name: msg.name };
  }
  if (msg?.type === "renameItem") {
    if (typeof msg.item !== "string" || !msg.item || msg.item.length > 64 || typeof msg.name !== "string" || msg.name.length > MAX_ITEM_NAME_LENGTH * 4) return null;
    return { type: "renameItem", item: msg.item, name: msg.name };
  }
  if (msg?.type === "postPlan") {
    const plan = parsePlanDraft(msg.plan);
    return plan && { type: "postPlan", plan };
  }
  if (msg?.type === "announce") {
    // Generous bound here, as for chat; moderation and the rules enforce the real limit.
    if (msg.source !== "itrackie" && msg.source !== "megaphone") return null;
    return typeof msg.text === "string" && msg.text.length <= MAX_CHAT_LENGTH * 4 ? { type: "announce", text: msg.text, source: msg.source } : null;
  }
  if (msg?.type === "seeAnnouncement") {
    return Number.isSafeInteger(msg.id) && (msg.id as number) > 0 ? { type: "seeAnnouncement", id: msg.id as number } : null;
  }
  if (msg?.type === "scheduleMinigame") {
    if (!isMinigameType(msg.minigame)) return null;
    if (msg.word !== undefined && (typeof msg.word !== "string" || msg.word.length > MAX_HANGMAN_WORD_LENGTH * 4)) return null;
    return msg.word === undefined ? { type: "scheduleMinigame", minigame: msg.minigame } : { type: "scheduleMinigame", minigame: msg.minigame, word: msg.word };
  }
  if (msg?.type === "cancelMinigame") return { type: "cancelMinigame" };
  if (msg?.type === "submitShipName") {
    return typeof msg.name === "string" && msg.name.length <= MAX_SHIP_NAME_LENGTH * 4 ? { type: "submitShipName", name: msg.name } : null;
  }
  if (msg?.type === "voteShipName") {
    if (!isRecord(msg.picks)) return null;
    const allowed = new Set(SHIP_NAMING_RANKS.map(String));
    const picks: ShipNamingPicks = {};
    for (const [key, val] of Object.entries(msg.picks)) {
      if (!allowed.has(key)) return null;
      if (val === undefined) continue;
      if (typeof val !== "number" || !Number.isSafeInteger(val) || val <= 0) return null;
      picks[Number(key) as 1 | 2 | 3] = val;
    }
    return { type: "voteShipName", picks };
  }
  if (msg?.type === "hangmanLetter") {
    return typeof msg.letter === "string" && msg.letter.length > 0 && msg.letter.length <= 8 ? { type: "hangmanLetter", letter: msg.letter } : null;
  }
  if (msg?.type === "hangmanWord") {
    return typeof msg.word === "string" && msg.word.length <= MAX_HANGMAN_WORD_LENGTH * 4 ? { type: "hangmanWord", word: msg.word } : null;
  }
  if (msg?.type === "cheat") {
    return isCheat(msg.cheat) && typeof msg.on === "boolean" ? { type: "cheat", cheat: msg.cheat, on: msg.on } : null;
  }
  if (msg?.type === "setModel") {
    const { provider, model, apiKey } = msg;
    // Printable ASCII without spaces: the key goes into a header, and a model name into the request body.
    if (!MODEL_PROVIDERS.some((p) => p === provider) || typeof model !== "string" || !/^[\w.:/@-]{1,128}$/.test(model)) return null;
    if (typeof apiKey !== "string" || !/^[\x21-\x7e]{1,512}$/.test(apiKey)) return null;
    return { type: "setModel", provider: provider as ModelProvider, model, apiKey };
  }
  if (msg?.type === "clearModel") return { type: "clearModel" };
  if (msg?.type === "clearQueue") return { type: "clearQueue" };
  if (msg?.type === "acknowledgeTransfer") return { type: "acknowledgeTransfer" };
  if (msg?.type === "acknowledgeConversion") return { type: "acknowledgeConversion" };
  if (msg?.type === "leaveShip") return { type: "leaveShip" };
  if (msg?.type === "watch") {
    const { target } = msg;
    if (target === null) return { type: "watch", target: null };
    return typeof target === "string" && target !== "" && target.length <= 64 ? { type: "watch", target } : null;
  }
  if (msg?.type === "resync") return { type: "resync" };
  if (msg?.type === "postGame") {
    const { commentary, upvotes } = msg;
    if (typeof commentary !== "string" || commentary.length > MAX_POST_GAME_COMMENTARY_LENGTH) return null;
    if (!Array.isArray(upvotes) || upvotes.length > MAX_POST_GAME_UPVOTES) return null;
    if (!upvotes.every((u) => typeof u === "string" && u.length > 0 && u.length <= 64)) return null;
    if (new Set(upvotes).size !== upvotes.length) return null;
    return { type: "postGame", commentary, upvotes: [...upvotes] };
  }
  if (msg?.type === "walk") {
    const { x, y, sitting, behind, facing, crowded } = msg;
    if (!isSpotCell(x, y) || typeof sitting !== "boolean") return null;
    if (facing !== undefined && !isSpotFacing(facing)) return null;
    if (crowded !== undefined && crowded !== true) return null;
    const extra = { ...(facing !== undefined && { facing }), ...(crowded && { crowded: true as const }) };
    if (behind === undefined) return { type: "walk", x: x as number, y: y as number, sitting, ...extra };
    return isRecord(behind) && isSpotCell(behind.x, behind.y)
      ? { type: "walk", x: x as number, y: y as number, sitting, behind: { x: behind.x as number, y: behind.y as number }, ...extra }
      : null;
  }
  if (msg?.type === "roleCheat") return isRoleCheat(msg.role) ? { type: "roleCheat", role: msg.role } : null;
  if (msg?.type === "cheatRoom") return { type: "cheatRoom" };
  if (msg?.type === "spawnBot") {
    if (msg.character === undefined) return { type: "spawnBot" };
    return isCharacterId(msg.character) ? { type: "spawnBot", character: msg.character } : null;
  }
  if (msg?.type === "kube") {
    const { op, arg } = msg;
    if (!isKubeOp(op)) return null;
    if (arg === undefined) return { type: "kube", op };
    // The option checks the argument's kind (applyKube); here only its shape and size.
    return (typeof arg === "string" && arg.length <= 64) || Number.isSafeInteger(arg) ? { type: "kube", op, arg: arg as string | number } : null;
  }
  if (msg?.type !== "action" || !isRecord(msg.action)) return null;
  const a = msg.action;
  // `hasOwn`, not `in` or a lookup: those would find "constructor" and the like on the prototype.
  if (typeof a.type !== "string" || !Object.hasOwn(ACTIONS, a.type)) return null;
  const action = ACTIONS[a.type as ActionType].parse(a);
  return action && { type: "action", action };
}

/** A `chatRead` body from untrusted input: valid channel ids to safe non-negative counts, at most MAX_CHAT_READ_ENTRIES. */
function parseChatRead(value: unknown): ChatRead | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length > MAX_CHAT_READ_ENTRIES) return null;
  const read: ChatRead = {};
  // Own keys only, each a valid channel id, so "__proto__" and the like never reach `read`.
  for (const key of keys) {
    const channel = channelId(key);
    const count = value[key];
    if (!channel || !Number.isSafeInteger(count) || (count as number) < 0) return null;
    read[channel] = count as number;
  }
  return read;
}

function threadId(value: unknown): ThreadId | null {
  return typeof value === "string" && /^th-\d{1,9}$/.test(value) ? (value as ThreadId) : null;
}

function sharedPlanetId(value: unknown): SharedPlanetId | null {
  return typeof value === "string" && /^sp-\d{1,9}$/.test(value) ? (value as SharedPlanetId) : null;
}

function parseJson(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}
