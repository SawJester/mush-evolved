import type { CharacterId } from "./characters.ts";
import type { DoorId } from "./types/state.ts";
import type { FloorSpot } from "./types/player.ts";
import type { ItemTypeId } from "./itemIds.ts";

export * from "./types/chat.ts";
export * from "./types/config.ts";
export * from "./types/plan.ts";
export * from "./types/player.ts";
export * from "./types/state.ts";
export * from "./types/view.ts";

export type PlayerId = string;
export type RoomId = string;
export type Role = "human" | "mush";

/** Which scripted brain drives a bot seat. Absent means "logParrot". */
export type BotKind = "wander" | "logParrot" | "model";

export interface Seat {
  id: PlayerId;
  /** The account's chosen name. Never in a view while the game runs: players know each other only by character. */
  name: string;
  isBot: boolean;
  botKind?: BotKind;
  /** Which crew member this seat plays: their art, and the only name other players see. No effect on the rules. */
  character: CharacterId;
}

/**
 * One line of history. `room` is where it happened (absent = ship-wide, e.g. a
 * new cycle). `visibleTo: "all"` entries are part of that room's history and
 * shown to whoever is in the room; a player list is private to those players,
 * named by body id, so it stays with the body across a Transfer. A view names only its viewer.
 */
export interface LogEntry {
  /** Increasing per game, like `ChatMessage.id`; never reused. Identifies a line once the log is windowed or trimmed. */
  id: number;
  /**
   * Monotonic per-scope sequence number (0, 1, ...) for public entries (`visibleTo === "all"`), counted per room or
   * ship-wide (`GameState.logSeq`). For private entries (`visibleTo !== "all"`), `0` in state; `seatViewFor` replaces it
   * with the viewer's own `privateSeq[you.id]`.
   */
  seq: number;
  /**
   * Per-viewer monotonic sequence numbers for non-public entries (`visibleTo !== "all"`), so private lines never share
   * a counter with public room lines (preventing gaps that would leak hidden actions). Stripped by `seatViewFor`.
   */
  privateSeq?: Partial<Record<PlayerId, number>>;
  /**
   * The acting player who wrote this entry (`withLogActor` in log.ts), cleared by `withoutActor`. Stripped by
   * `seatViewFor`, which sets `own: true` on `LogLine` only when `actor === you.id` (so Ninja lines never leak).
   */
  actor?: PlayerId;
  cycle: number;
  /** Wall-clock ms when the server recorded it. The rules have no clock; GameRoom stamps it. Missing on older games. */
  at?: number;
  /** Message id; the client turns it into text (`logEvent.<key>` in the locale catalogs). */
  key: string;
  /** Data for the message. `room`, `item` and `equipment` params are ids the client names; `name`, `target` and `body` are character ids (never a player's own name). */
  params?: LogParams;
  room?: RoomId;
  visibleTo: "all" | PlayerId[];
  /** Set on entries the crew should take notice of: a secret or covert action that leaked into the room log, or an alarm. */
  level?: LogLevel;
  /**
   * Which writer wrote it (owner, 2026-11-05, #366): `logPrivate`, `logSecret` or `logCovert`; missing for a public
   * line. Sent with every line a seat sees, so a witness learns a line was secret or covert.
   */
  kind?: LogKind;
  /** On a secret or covert line that reached anyone besides the actor: a witness, a camera, or an Outcast's room. */
  leaked?: true;
  /**
   * The real character behind a ninja's masked line (`SOMEONE` in `params`) or a Defacer's `delogged` notice (#486).
   * Stripped by `seatViewFor` (never sent in live views or seat perspective); only all-seeing replay mode (`revealFor`)
   * keeps it.
   */
  maskedActor?: CharacterId;
  /**
   * Written in a room a Defacer had cleared this cycle (#486). Stored with `visibleTo: []` so no live view or seat
   * perspective sees it; only all-seeing replay mode (`revealFor`) shows it, marked as defaced.
   */
  defaced?: true;
  /**
   * Server-only mark that the line came from an aggressive action (#765), for Defacer's stats. Stripped by
   * `publicLogLine`, so it never reaches any view.
   */
  aggressive?: true;
}

/** Severity level on a log entry (`warning` in amber, `danger` in red). */
export type LogLevel = "warning" | "danger";

/** A log line's kind besides public; the same names as `ActionVisibility`'s. */
export type LogKind = "private" | "secret" | "covert";

/** A log line as a live view sends it: no `id`, `actor`, `privateSeq`, or `aggressive` (`PlayerView.log` says why); `own` is true only for your own actions. */
export type LogLine = Omit<LogEntry, "id" | "actor" | "privateSeq" | "aggressive"> & { own?: true };

/** Values a log message can interpolate. */
export type LogParams = Record<string, string | number>;

export type ItemId = string;

/** How far a perishable food has spoiled (spoilage.ts), one stage per day change: unstable, then hazardous, then decomposing. */
export type SpoilStage = "unstable" | "hazardous" | "decomposing";

/**
 * Where an item is: a player's inventory, a room's (unlimited) storage, or a hostile NPC's inventory (hostiles.ts; its
 * `id` is the hostile's, up to its kind's `inventorySlots`, never sent to anyone, dropped to its room when it dies).
 */
export type Container = { kind: "player"; id: PlayerId } | { kind: "room"; id: RoomId } | { kind: "hostile"; id: string };

export interface ItemState {
  id: ItemId;
  /** Key into ITEM_TYPES (itemTypes.ts). */
  type: ItemTypeId;
  at: Container;
  /** For a corpse: whose body it is. */
  of?: PlayerId;
  /** For a blueprint: the key of the recipe it carries (BLUEPRINTS in blueprints.ts). */
  builds?: string;
  /** Uses left: a microwave's express cooks, a lockbox's capsules, ... (charges.ts). */
  charges?: number;
  /** For a skill book: the skill id it teaches (SKILLS in skills.ts). */
  teaches?: string;
  /** For a lockbox: the capsules in it, `charges` of them (lockbox.ts). Public to whoever can see the item. */
  holds?: ItemTypeId;
  /** For a food item a Mush filled with spores (Fungal cuisine): the contamination it passes to a human who eats it. Mush-only in views. */
  spores?: number;
  /** The minds (`PlayerState.mind`) that added each of `spores`, in order, for their glory (glory.ts). Never sent. */
  sporedBy?: PlayerId[];
  /** For an item hidden in its room (actions/hide.ts): who hid it. Only they can see or use it, until someone searches the room. */
  hiddenBy?: PlayerId;
  /** For a body or support drone on a floor: its cell there (spot.ts `settleSpots`). Shown to whoever sees the item there (`ItemView.cell`). */
  spot?: FloorSpot;
  /** For a hydropot with something growing in it (botany.ts). An empty pot has none. */
  plant?: PlantState;
  /** Broken (breakage.ts `breakItem`): it can't be used until repaired. It can still be carried, dropped, given, examined and dismantled. */
  broken?: true;
  /** Green jelly (actions/green_jelly.ts): cycle changes left before it breaks. Mush-only in views. */
  jelly?: number;
  /** For perishable food (spoilage.ts): how far it has spoiled; none while fresh. Chef-only in views. */
  spoil?: SpoilStage;
  /** Shielding from an Engineer's Reinforce (actions/reinforce.ts), up to `config.reinforce.max`. Engineers and Mush see it in views. No effect yet. */
  shield?: number;
  /** For a support drone (drones.ts): its name, serial number, upgrades and failure counts. */
  drone?: DroneState;
  /** For a document (`DOCUMENT_ITEM`, lostAnalysis.ts) or a post-it (`POST_IT_ITEM`): what is printed or written on it. Public to whoever can see the item. */
  document?: DocumentState;
  /** For a friendly NPC (drone, Schrödinger), planted pot, customized blaster or iTrackie (which is named after them, #916): the body that owns it. Public to whoever can see the item. */
  owner?: PlayerId;
  /** Custom name given by the item's owner (`rename.ts`). Public to whoever can see the item. */
  customName?: string;
  /** For Schrödinger (`CAT_ITEM`, actions/mush_caress.ts): infected by a Mush. Mush-only in views. */
  mush?: true;
  /** The mind (`PlayerState.mind`) that infected the cat, for their glory (glory.ts). Never sent. */
  mushBy?: PlayerId;
  /** For the Alien Holographic TV (actions/public_projection.ts): who has gained morale from its show. Never sent; each viewer gets only their own `ItemView.seen`. */
  watchedBy?: PlayerId[];
  /** Installed in its room (pneumatic tubes, actions/install.ts): stays visible on the room floor, works there, and cannot be taken or hidden until uninstalled. Public to whoever can see the item. */
  installed?: true;
}

/** One line of a printed document: a character (a body) and whether it is marked "negative" (not Mush). */
export interface DocumentRow {
  character: CharacterId;
  negative: boolean;
}

/**
 * What a document says, by kind. Finola's lost analysis (#394), and THE List (#266, theList.ts): the characters it
 * names, at least one of them Mush when printed; empty means it says no Mush are left aboard.
 */
export type DocumentState =
  | { kind: "lost_analysis"; rows: DocumentRow[] }
  | { kind: "the_list"; characters: CharacterId[] }
  /** A post-it (`POST_IT_ITEM`, actions/write_post_it.ts): the text its writer gave, after the server's moderation. */
  | { kind: "post_it"; text: string };

/** A support drone's own state (#411; drones.ts). Its name, serial and upgrades are public with the item; the failure counts never leave the server. */
export interface DroneState {
  /** One of `DRONE_NAMES` (drones.ts); a proper name, not translated. */
  name: string;
  /** 1 to 99, shown after the name so two drones rarely look alike. */
  serial: number;
  /** Upgrade ids (`DRONE_UPGRADES`, drones.ts). */
  upgrades: string[];
  /** Failed tries in a row at each task; each multiplies that task's next chance by `config.drones.failureMultiplier`, and a success resets it (owner, 2026-11-11). */
  failures: { repair: number; extinguish: number; shoot: number };
  /** The patrol ship it took off in and is flying, and the cycle it took off (Pilot, #415). Absent when it flies none: carried or dropped in a player's ship, it doesn't fly it. Never sent. */
  flight?: DroneFlight;
}

export interface DroneFlight {
  ship: RoomId;
  since: number;
}

/** A plant in a hydropot (owner, 2026-10-22; docs/scratchpad/archive/botany-plan.md, Pass 1). */
export interface PlantState {
  /** The fruit item type it grows from and produces: `fruit_banana`, an alien species or a hybrid. */
  species: ItemTypeId;
  /** Cycles since it was sown while young; null once adult. */
  age: number | null;
  /** 0 healthy, 1 thirsty, 2 dried. Public. */
  thirst: 0 | 1 | 2;
  /** Hidden: only the Botanist role sees it (`isBotanistRole`). */
  sick: boolean;
  /** Cycles the plant has been sick (1 on the cycle it fell sick, +1 each cycle while sick; cleared on treat). Past `botany.diseaseDeathCycles` it dies. Hidden like `sick`. */
  sickCycles?: number;
}

/**
 * Something a player can inspect and act on: a person, a piece of room
 * equipment, an item, or a door.
 */
export type Target =
  | { kind: "player"; id: PlayerId }
  | { kind: "equipment"; id: string }
  | { kind: "item"; id: ItemId }
  | { kind: "door"; id: DoorId }
  // A hostile NPC (hostiles.ts): its `hostile:<n>` id.
  | { kind: "hostile"; id: string };

export type { Action } from "./actions.ts";
