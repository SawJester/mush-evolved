import type { ActionCost, ActionTag } from "../actions.ts";
import type { CharacterId } from "../characters.ts";
import type { BiosState, CpuPriority } from "../bios.ts";
import type { DrugEffect } from "../drugs.ts";
import type { FruitEffect } from "../fruits.ts";
import type { StatDeltas } from "../consumeEffects.ts";
import type { RebelBaseId, RebelStatuses, XylophEntryId } from "../comms.ts";
import type { CommsMinigameView, PlayerMinigameView } from "../minigames.ts";
import type { SignalView } from "../signals.ts";
import type { MerchantKind } from "../merchants.ts";
import type { TurnSide } from "../navigation.ts";
import type { PlanetDirection, PlanetTag } from "../planets.ts";
import type { TitleId } from "../titles.ts";
import type { DeathCause } from "../death.ts";
import type { Alerts } from "../reports.ts";
import type { CapBreakdown, CapStat } from "../modifiers.ts";
import type { JokeView } from "../jokes.ts";
import type { SpectatorLevel } from "../spectator.ts";
import type { StatusId } from "../statuses.ts";
import type { Action, BotKind, DocumentState, ItemId, LogEntry, LogLine, LogParams, PlayerId, Role, RoomId, SpoilStage } from "../types.ts";
import type { AnnounceFrom, Announcement, ChannelId, ChatLine, ChatMessage, ChatThread, PrivateChannel, SeqRange, SharedPilgredStatus, SharedPlanet, SharedProjectsStatus, SharedPlanetId, SharedPlantStatus } from "./chat.ts";
import type { ItemTypeId } from "../itemIds.ts";
import type { Plan } from "./plan.ts";
import type { MovementRules } from "./config.ts";
import type { ActionInProgress, HeadAxis, PlayerGlory, PlayerState, Spot } from "./player.ts";
import type { ShipStatId, StatId } from "../statIds.ts";
import type { DoorId, ExpeditionReport, GameState, HumansLeft, HunterType, LaunchState, ShipResources } from "./state.ts";

/** Room equipment as a client sees it. */
export interface EquipmentView {
  id: string;
  type: string;
  /** Broken (breakage.ts): it does nothing until repaired. Sent only with your room's equipment, so only to those present. */
  broken?: true;
  /** Green jelly on it: cycle changes left before it breaks. Sent to living Mush only. */
  jelly?: number;
  /** Shielding (actions/reinforce.ts). Sent to living Engineers and Mush only. */
  shield?: number;
  /**
   * A patrol ship's interface whose ship is in flight, or the Icarus while away on an expedition: shown to anyone in its
   * bay, and the ship isn't drawn (owner, 2026-10-24 and 2026-11-07).
   */
  out?: true;
  /** A patrol ship's interface whose ship was destroyed (it is out for good): shown to anyone in its bay. */
  destroyed?: true;
  /** A docked patrol ship's armor, on its interface: shown to anyone in its bay (owner, 2026-10-28). Absent while it is out. */
  armor?: number;
  maxArmor?: number;
  /** A docked patrol ship's charges, on its interface: shown to anyone in its bay, like its armor (owner, 2026-12-12). Absent while it is out, and for the Pasiphae, which has no guns. */
  charges?: number;
  /** The jukebox's song this cycle (jukebox.ts), as the character whose favourite it is: to anyone in its room, unless broken. */
  song?: string;
}

/** An item as a client sees it. */
export interface ItemView {
  id: ItemId;
  /** For a body or support drone on a floor: its cell there (#800); a body's feet are on it, its head the way `head` says. */
  cell?: { x: number; y: number; head?: HeadAxis };
  type: ItemTypeId;
  /** For a corpse: whose body it is (the dead are public, and the world already draws them). */
  of?: PlayerId;
  /** For a blueprint: which recipe it carries (the blueprint is public to whoever can see the item). */
  builds?: string;
  /** For a microwave: express cooks left (public to whoever can see the item, like its type). */
  charges?: number;
  /** For a skill book: the skill it teaches (public to whoever can see the item). */
  teaches?: string;
  /** For a lockbox: the kind of capsule in it, `charges` of them (public to whoever can see the item). */
  holds?: ItemTypeId;
  /** Broken: it can't be used until repaired. Public to whoever can see the item, like its type. */
  broken?: true;
  /** Green jelly on it: cycle changes left before it breaks. Sent to living Mush only. */
  jelly?: number;
  /** Shielding (actions/reinforce.ts). Sent to living Engineers and Mush only. */
  shield?: number;
  /** In your room's storage: you hid it, and nobody else can see it (actions/hide.ts). */
  hidden?: true;
  /** For a food item trapped with Fungal cuisine: its contamination level. Sent to living Mush only. */
  spores?: number;
  /** For perishable food that has spoiled (spoilage.ts). Sent to living Chefs only. */
  spoil?: SpoilStage;
  /**
   * For a planted hydropot. `outsideGarden` is true whenever the plant would make no oxygen where it stands: not in the
   * Hydroponic Garden and no living Green Thumb in its room (public). `sick` and `cyclesLeft` (cycle changes before a sick plant dies untreated: it dies at the
   * one after `cyclesLeft` reaches 1) are there only for the Botanist role; everyone else never gets them.
   */
  plant?: { species: ItemTypeId; age: number | null; thirst: 0 | 1 | 2; outsideGarden?: true; sick?: boolean; cyclesLeft?: number };
  /** For a support drone (#411): its name, serial and upgrades, public to whoever can see it. Never its failure counts. */
  drone?: { name: string; serial: number; upgrades: string[] };
  /** For a document (#394): its kind and rows (characters and marks), public to whoever can see it. */
  document?: DocumentState;
  /** For an owned friendly NPC, plant, customized blaster or iTrackie: the owning player's id, public to whoever can see the item. */
  owner?: PlayerId;
  /** For an iTrackie: the character it is named after (its owner's), public to whoever can see the item (#916). */
  ownerCharacter?: CharacterId;
  /** Custom name set by the owner (`rename.ts`), public to whoever can see the item. */
  customName?: string;
  /** For the Alien Holographic TV: you have already seen its show (actions/public_projection.ts). Only ever about the viewer. */
  seen?: true;
  /** For Schrödinger: infected by a Mush (actions/mush_caress.ts). Sent to living Mush only. */
  mush?: true;
  /** Installed in its room (pneumatic tubes, actions/install.ts): public to whoever can see the item. */
  installed?: true;
  /** For the tabulator: how many names THE List would hold if printed now, blind to who is Mush (theList.ts `shownListSize`). Public; absent before selection and once printed. */
  listSize?: number;
}

/** One stint holding a ship title, as the post-game reveal shows it (#751). */
export interface CrewTitleSpan {
  from: { day: number; cycle: number };
  /** Absent if the seat still held the title when the game ended. */
  to?: { day: number; cycle: number };
}

/** A title a seat held at any point in the game, for `CrewReveal.titles` (#751). */
export interface CrewTitle {
  id: TitleId;
  /** Chronological stints holding this title; empty for games started before title history was recorded. */
  held: CrewTitleSpan[];
}

/** One seat as the end screen shows it, once the game has ended (#191). Everyone, you included, in seat order. */
export interface CrewReveal {
  id: PlayerId;
  /** The account's name after moderation (`moderateName`); null when nothing of it survives. In a finished game, its name now; missing in a replay until the summary has loaded (#968). */
  name?: string | null;
  /** The account no longer exists (finished games only, #968). */
  deleted?: true;
  isBot: boolean;
  botKind?: BotKind;
  character: CharacterId;
  role: Role;
  alive: boolean;
  /** How they died (#416); absent for the living and for anyone who died before causes were stored. */
  deathCause?: DeathCause;
  /** Their real glory score and its breakdown by cause, sealed gains included (glory.ts). Never their human ledger. */
  glory: Pick<PlayerGlory, "score" | "byCause">;
  /** Their gameplay statistics for the game (stats.ts, #565). Sparse map; revealed only once `phase === "ended"`. */
  stats: Partial<Record<StatId, number>>;
  /** Their human skills, as the inspect panel shows them (#750). Revealed only once ended. */
  skills: string[];
  /** The skill in their book slot, if they read one (#750). */
  bookSkill?: string;
  /** The Mush skills they picked, for a Mush seat only (absent for a human seat) (#750). */
  mushSkills?: string[];
  /** Every title the seat held during the game, in `TITLE_IDS` order (#751). Games started before #751 carry only titles held at the end, with `held: []`. */
  titles: CrewTitle[];
}

export interface OtherPlayerView {
  id: PlayerId;
  /** No `name`: people are known only by character until the game ends. */
  isBot: boolean;
  botKind?: BotKind;
  character: CharacterId;
  /**
   * Your room when they are in it; elsewhere, where their iTrackie is, which may not be where they are (#802). Absent when
   * you can't tell (ACTOPI off, no iTrackie on you, theirs gone), or you see that their marker is wrong (`invalidMarkers`).
   */
  room?: RoomId;
  alive: boolean;
  /** Nobody plays this body: its player left during pre-selection (#529). Public to everyone, wherever they are. */
  unclaimed?: true;
  /**
   * Living (as far as you know, #465), with no free private-channel slot (their own limit, after modifiers), so they can't be invited (#515).
   * Public to everyone, wherever they are; never how many channels they are in or which.
   */
  channelsFull?: true;
  ready: boolean;
  /** Ids of the statuses everyone can see on this person (public ones only; see statuses.ts). */
  statuses: string[];
  /** The bed (equipment id) they are lying in. Public to anyone in your room (empty for people elsewhere). */
  lying?: string;
  /** Aboard the docked Icarus, in the bay (#469). Public to anyone in your room. */
  boarded?: true;
  /** Where they stand in the room (spot.ts). Public to anyone in your room (empty for people elsewhere). */
  spot?: Spot;
  /** Who is pushing their wheelchair. Public to anyone in your room (empty for people elsewhere). */
  pushedBy?: PlayerId;
  /** Who is protecting this player (Bodyguard). Public to anyone in your room (absent for people elsewhere). */
  protectedBy?: PlayerId;
  /** Who this player is protecting (Bodyguard). Public to anyone in your room (absent for people elsewhere). */
  protecting?: PlayerId;
  /** Skills they have chosen. Public to anyone in your room (empty for people elsewhere). */
  skills: string[];
  /** The skill in their book slot, learned from a book. Public to anyone in your room (absent for people elsewhere). */
  bookSkill?: string;
  /** Mush skills they have chosen. Only when you are a living Mush, they are a living Mush, and they are in your room. */
  mushSkills?: string[];
  /** Their contamination, shown as a status. Only when you are Mush, they are a contaminated human, and they are in your room. */
  contamination?: number;
  /** This player is Mush (alive or dead, when you are Mush), or a dead Mush (alpha or beta, visible to everyone; owner, 2026-12-03). */
  mush?: true;
  /**
   * The bar of the timed action they are busy with (server ms), never which action. Only for people in your room, and
   * only when the action's log entry could reach you (`activitySeen` in log.ts).
   */
  busy?: { since: number; until: number };
}

/** What one seat is allowed to know. This is the only game data a client or bot receives. */
/** The slice of `GameConfig` sent to every client. Same for everyone, so nothing hidden. */
export interface PublicConfig {
  /** MP added to each move while carrying a heavy item (before modifiers). */
  heavyMpPenalty: number;
  /** How many actions may wait behind the one under way. */
  actionQueueCap: number;
  /** The setup this ship launched with (public by design), or null; the client looks up its name by id (#237). */
  setupId: string | null;
  /** AP the Command terminal's Sol and Eden buttons cost, so the greyed-out ones can show it. */
  returnToSolAp: number;
  edenAp: number;
  /** AP the Command terminal's steering buttons cost, so the greyed-out ones can show it. */
  turnAp: number;
  travelAp: number;
  leaveOrbitAp: number;
  xylophAp: number;
  /** AP closing a merchant's deal costs, for the greyed-out deals at the Com center. */
  merchantDealAp: number;
  /** AP the Commander's Issue mission grants its recipient (#462), for the crewmate picker. */
  missionApGranted: number;
  /** Chance an honest research sample spoils at its assay (`research.spoilChance`), so Progress can show its odds. */
  researchSpoilChance: number;
  /** The percents a research is assayed at (`research.assayMarks`), where its bar is divided. */
  researchAssayMarks: number[];
  /** The percents PILGRED's repair stages end at (`pilgred.stageMarks`), where its bar is divided. */
  pilgredStageMarks: number[];
  /**
   * Base AP prices of the actions a bot plans to walk to (server/src/bots/goals/), before modifiers and free skill points:
   * a bot sees a real price only for actions in its own room. Never used to work out legality.
   */
  researchAp: number;
  projectAp: number;
  pilgredAp: number;
  hullRepairAp: number;
  turretAp: number;
  /** A patrol ship's takeoff, landing and one shot (`patrol` in config.ts): a pilot bot keeps the landing's AP while it flies. */
  takeoffAp: number;
  landAp: number;
  patrolShotAp: number;
  /** AP gained at each cycle change, before modifiers. */
  apPerCycle: number;
  showerAp: number;
  lieDownAp: number;
  waterAp: number;
  sowAp: number;
  cookAp: number;
  scanAp: number;
  astrophysicistScanDiscount: number;
  analyzeAp: number;
  orbitAnalyzeAp: number;
  contactSolAp: number;
  rebelAp: number;
  neronAp: number;
  /** The garden (`botany.gardenRoom`): where plants produce oxygen, and where bots look for plants and bananas. */
  gardenRoom: RoomId;
  /** Cycles in one day (24 / `cycleHours`), so the client can turn a log or chat entry's global `cycle` into day and cycle-of-day. */
  cyclesPerDay: number;
  /** Seats on this ship (pre-selection's `seats`, else the crew size); the crew bar draws unfilled ones as cryo sleepers. */
  seats: number;
  /** Maximum slots in one channel plan (`plans.slotsPerPlan`), for the composer's cap display. */
  planSlotsPerPlan: number;
  /** Days after posting until an open plan expires (`plans.expiryDays`), for the card's expiry header. */
  planExpiryDays: number;
}

/**
 * Your own state, minus your account name (nobody's name is in a view while the game runs) and what is never sent to
 * you (your mind, Transfer use, action history, when you were last seen, the raw inactivity field); the queue is plain
 * actions (the recorded adjustments stay on the server).
 */
export type YouView = Omit<
  PlayerState,
  | "name"
  | "mind"
  | "transferUsed"
  | "epigeneticsUsed"
  | "massMoulderingUsed"
  | "fairyRingUsed"
  | "history"
  | "current"
  | "queue"
  | "lastSeenAt"
  | "inactivity"
  | "pendingDiseases"
  | "diseaseImmunity"
  | "badLuckBy"
  | "statusCycles"
  | "statusStacks"
  | "calmedDisorders"
  | "fungalVisionToday"
  | "statementsUsed"
  | "missedLogs"
  | "privateLogSeq"
  | "radioHack"
  | "radioHackedOwners"
  | "watching"
  | "deathCutoff"
  | "deathUnknown"
  | "deathHolds"
  | "pendingDeathGlory"
  | "chatMentions"
  | "glory"
  | "stats"
  | "deathCause"
> & {
  current: ActionInProgress | null;
  queue: Action[];
  protecting?: PlayerId;
  /** With the `the_list` status (living Trackers only): how many names THE List would hold if printed now (theList.ts `trackerListSize`). */
  listSize?: number;
  /** Living Mush only: how many spores the Mush, all together, may still extract today (modifiers.ts `sporesLeftToday`). */
  sporesLeftToday?: number;
  /** Living Mush only, with `sporesLeftToday`: today's cap it is counted from, Fairy Rings and Antispore gas included (modifiers.ts `sporesPerDay`). */
  sporesPerDay?: number;
  /** Your glory and your human ledger, sealed gains left out; null while blind, and never the breakdown by cause while playing (glory.ts). */
  glory: Pick<PlayerGlory, "score" | "asHuman"> | null;
  /** Recent message positions (`seq`) that mentioned you, by channel, for channels you can read now and from where you can read them (#636). */
  mentions: Partial<Record<ChannelId, number[]>>;
};

/** A hunter as a turret or a patrol ship's cockpit shows it: its kind, hp, and an asteroid's cycle changes to impact (null otherwise). */
export interface HunterView {
  id: string;
  type: HunterType;
  hp: number;
  countdown: number | null;
}

/** A merchant in space as a gunner sees it (owner, 2026-11-21): its signal id, kind, name ("Transport 2") and hp. */
export interface MerchantTargetView {
  id: string;
  kind: MerchantKind;
  name: { key: string; params?: LogParams };
  hp: number;
}

/** A hostile NPC as a player in its room sees it. Never its AP or MP. */
export interface HostileView {
  id: string;
  kind: string;
  /** Its own name, if its kind has names (the pirate): public, as its log lines show it. */
  name?: string;
  hp: number;
  maxHp: number;
  /** Its cell in the room (#800). */
  cell?: { x: number; y: number };
  /** Public statuses over its head (`guardian` for the pirate, guard.ts `hostileStatuses`); absent when none. */
  statuses?: string[];
  /** A Mush vermin (owner, 2026-12-08): sent to Mush players only, never to a human. */
  mush?: true;
}

/** A corner badge count on one of your statuses: remaining cycles for fixed-duration timed effects, or stacks for stacking statuses (#732). */
export interface StatusCount {
  kind: "cycles" | "stacks";
  count: number;
}

/** An iTrackie's minimap marker whose owner isn't there. `character` is absent with ACTOPI off: you can't tell whose it is. */
export interface InvalidMarker {
  room: RoomId;
  character?: CharacterId;
}

/** The contents of the room you watch through a camera, field for field as your own room's. */
export interface WatchedRoomView
  extends Pick<PlayerView, "roomItems" | "roomEquipment" | "hostiles" | "doors" | "roomOnFire" | "roomDefaced" | "roomCeasefire" | "roomTrapped" | "roomFairyRing"> {
  room: RoomId;
  /** How many cycles of its log you see (a Tracker's), as `logWindows.room` is for your own room. */
  logWindow: number;
  /** How many of its log lines you have seen arrive since you started watching it; `PlayerView.logSeen` leaves them out. */
  logSeen: number;
}

export interface PlayerView {
  you: YouView;
  /** Every status you have, public and private, stored and derived (statuses.ts). */
  statuses: string[];
  /** Badge counts for your own fixed-duration timed statuses (`cycles`) and stacking statuses (`stacks`). */
  statusCounts: Partial<Record<StatusId, StatusCount>>;
  /** Your own disorders currently calmed (without their remaining timers). */
  calmedStatuses: StatusId[];
  players: OtherPlayerView[];
  /**
   * One entry per iTrackie outside your room whose owner you can't tell
   * (ACTOPI off): the room it is in, sorted by room so the order says
   * nothing about who they are. Its owner may be elsewhere, even in your room (#802). Empty while ACTOPI is on. Never the lost
   * (their place names them): `lost` lists them.
   */
  unidentified: RoomId[];
  /** Minimap markers you can see are wrong: an iTrackie away from its owner (#802). Never people present in that room. */
  invalidMarkers: InvalidMarker[];
  /** Global cycle counter (never resets). */
  cycle: number;
  /** 1-based day, and 1-based cycle within that day, derived from `cycle`. */
  day: number;
  cycleOfDay: number;
  phase: GameState["phase"];
  /** Mush haven't been chosen yet; the ship is still taking crew. */
  preselection: boolean;
  /** How many living alpha Mush are aboard (owner, 2026-11-29): shown to humans as anonymous Mush icons in the crew bar; 0 in pre-selection or while blind. */
  livingAlphaMush: number;
  /** In pre-selection, the characters of the ship's lineup (public, lineup.ts) nobody aboard plays, in crew order: the cryo sleepers. Empty otherwise or while blind. */
  sleepers: CharacterId[];
  /** Who won, once the game has ended; null while playing. */
  winner: GameState["winner"];
  /** How it ended (Sol, Eden, or the last human dead); null while playing. */
  ending: GameState["ending"];
  /** Every seat's name, character, role and fate, only once the game has ended; null while playing. */
  crew: CrewReveal[] | null;
  /** Explicit ship-wide gameplay statistics, only once the game has ended; null while playing (#564, #566). */
  shipStats: Partial<Record<ShipStatId, number>> | null;
  /** The count of living humans over the game (#912), only once the game has ended; null while playing, on a staff-retired ship, and in a game from before it was kept. */
  humansLeft: HumansLeft | null;
  rooms: Readonly<Record<RoomId, readonly RoomId[]>>;
  /** What you carry. Other players' inventories are never sent. */
  inventory: ItemView[];
  /** What each drug does in this ship (drugs.ts); null unless you are a living Biologist, Medic, Nurse or Mush. */
  drugEffects: Record<string, DrugEffect> | null;
  /** What each alien fruit species does in this ship (fruits.ts); null unless you are a living Botanist, Skilful, Chef or Mush. */
  fruitEffects: Record<string, FruitEffect> | null;
  /**
   * What each consumable type gives a human with no personal modifiers (consumeEffects.ts, #734): the item table plus the
   * ship-wide bonuses (Sirius, Guarana Cappuccino), and a drug's or fruit's effects only where `drugEffects` /
   * `fruitEffects` reveal them. The same for Mush (owner, 2026-12-17). Zero stats left out; empty while comatose.
   */
  consumeEffects: Partial<Record<ItemTypeId, StatDeltas>>;
  /** The jokes you heard today and may still retell (jokes.ts), with their text, which you were told. Nobody else's. */
  jokes: JokeView[];
  /** Your inventory size, after modifiers. */
  inventorySlots: number;
  /** Hostile NPCs in the room you are in (hostiles.ts): kind and HP only. Other rooms' are never sent; empty for the dead. */
  hostiles: HostileView[];
  /** Items stored in the room you are in. Other rooms' items are never sent. */
  roomItems: ItemView[];
  /** Equipment in the room you are in. */
  roomEquipment: EquipmentView[];
  /** The doors of the room you are in (doors.ts, #330): where each leads and whether it is broken. Empty for the dead. */
  doors: DoorView[];
  /** Whether the room you are in is on fire (fire.ts). Only the living in a burning room learn it; the crew-wide notice names no room. */
  roomOnFire: boolean;
  /** Whether the room you are in is defaced this cycle (Defacer, log.ts, #827), never by whom. Always false for the dead and the comatose. */
  roomDefaced: boolean;
  /** Cycles remaining on an active Ceasefire in the room you are in (ceasefire.ts), or null if none (and null for the dead). */
  roomCeasefire: number | null;
  /** Whether the room you are in is booby-trapped with a spore (traps.ts, #473). Only to living Mush in that room; always false for humans, the dead, and blind players. */
  roomTrapped: boolean;
  /** Whether the room you are in has a Fairy Ring (fairyRings.ts). Only to living Mush in that room; always false for humans, the dead, and blind players. */
  roomFairyRing: boolean;
  /**
   * The room you are watching through its camera (Watchman, #713), as a Tracker standing there sees it, or null. Its
   * people are in `players`, its log lines in `log` and its chat in `chat`, beside your own room's. Yours only.
   */
  watching: WatchedRoomView | null;
  /** Burning rooms reported ship-wide, by a player or by Fire detectors (reports.ts, #444). Only to the living. */
  burningRooms: RoomId[];
  /** Broken doors aboard, only once Defective piston sensors (`DOOR_SENSOR`) is complete (reports.ts, #330). Empty before then and for the dead. */
  brokenDoors: DoorId[];
  /**
   * The alert bar (reports.ts, #444, #330): how many fires and broken pieces of equipment/doors there are aboard,
   * reported or not, and where the reported ones are. Unreported ones are only counted. Zero and empty for the dead.
   */
  alerts: Alerts;
  /**
   * History of the room you are in (public entries) plus every entry private
   * to you. Other rooms' public history is never sent. Without ids: they come from one counter per game, so a gap
   * would show that a line you can't see was written (for example a witness's view skipping a conversion).
   */
  log: LogLine[];
  /**
   * How many log lines you have ever been able to see, those that have left the window since included (#365). The
   * client compares it with the last one to find the new lines at the end of `log`. It counts only lines you saw.
   * Lines of a room you watch through a camera are in `watching.logSeen` instead.
   */
  logSeen: number;
  /**
   * How many cycles of log you see (#578): `room` for room lines (8, or 16 with Tracker or as a Watchman by a working camera), `private` for your own
   * private lines (16 for everyone). The Room tab draws a divider where each history starts. Your own info only.
   */
  logWindows: { room: number; private: number };
  /** The cycle the ship launched in: where the game's history starts. The same for everyone, 0 in a coma (as `cycle`). */
  startCycle: number;
  /**
   * Messages in `readChannels`: each one's open page and the page before it (#355). Older pages come by request. No
   * `id` (`ChatLine`).
   */
  chat: ChatLine[];
  /** Messages ever posted in each of `readChannels`, so its pages and its newest `seq`. Missing means none. */
  chatCounts: Partial<Record<ChannelId, number>>;
  /**
   * Messages in your readable channels you couldn't hear (Damaged or Destroyed Ears, `PlayerState.unheard`, which also
   * holds the Radio Piracy spoofs posted as you), and in a channel you read through a hack, everything before it: never
   * sent, and not unread (`unreadCount`). Missing when there are none.
   */
  chatUnheard?: Partial<Record<ChannelId, SeqRange[]>>;
  /** Channels you may post to right now. */
  chatChannels: ChannelId[];
  /**
   * Channels you may read: `chatChannels`, or for the dead the public ones (and the Mush channel for a dead Mush), plus
   * the private channels you read through a Radio Piracy hack (from the hack on; what came before is in `chatUnheard`).
   */
  readChannels: ChannelId[];
  /**
   * Private channels you belong to, and those you read through a Radio Piracy hack (`tapped`). Channels you can't
   * read are never sent.
   */
  privateChannels: (PrivateChannel & { tapped?: true })[];
  /**
   * Your Radio Piracy hack while you can use it (radioPiracy.ts): whose iTrackie, and the channels you may post in as
   * them (`chat` with `as`). Sent to the hacker only; missing otherwise.
   */
  radioHack?: { target: PlayerId; channels: ChannelId[] };
  /**
   * Plans of the private channels you belong to (plans.ts): the open one and the latest finished ones. Holders are
   * members, known to members; why a summoned holder stopped is only in that holder's own log.
   */
  plans: Plan[];
  /** Threads under global chat, when you can read it. */
  threads: ChatThread[];
  /** Planets shared in the Astrophysics feature, oldest first, when you can read it. Never which planet each came from. */
  sharedPlanets: SharedPlanetView[];
  /** Latest greenhouse plant status shared in the Botany feature (sharedPlants.ts), to whoever can read that feature. */
  sharedPlants: SharedPlantStatus | null;
  /** Latest PILGRED repair progress shared in the PILGRED feature (sharedPilgred.ts), to whoever can read that feature. */
  sharedPilgred: SharedPilgredStatus | null;
  /** Latest NERON project share (sharedProjects.ts), to whoever can read the NERON feature, where it was posted. */
  sharedProjects: SharedProjectsStatus | null;
  /**
   * True final state for the post-game tracker tabs (#767, finalTrackers.ts): every research, project, garden plant,
   * PILGRED repair percent, and shared planet with real sector tags. Always null while playing or when retired.
   */
  finalTrackers: FinalTrackers | null;
  /** The current general announcement (announcement.ts, #393), to everyone, the dead included. Whether you saw it is `you.announcementSeen`. */
  announcement: Announcement | null;
  /** Where you may post a general announcement from now (`announceFrom`): iTrackie (Comms Officer access) and/or carried Megaphone. */
  announceFrom: AnnounceFrom;
  /** How many private channels you may belong to, after modifiers. */
  channelLimit: number;
  /** Your effective movement rules, after modifiers. */
  movement: MovementRules;
  maxMp: number;
  /**
   * Base config numbers the client may show in descriptions. Not modified per player and never used to work out legality;
   * a player does that sum in their head.
   */
  config: PublicConfig;
  /** AP cap (for drawing the AP bar). */
  maxAp: number;
  /** Caps for drawing your HP and morale bars. */
  maxHp: number;
  maxMorale: number;
  /**
   * Why each of your caps is what it is (`capBreakdown`, modifiers.ts, #267): the configured base and each modifier or
   * project that changed it, for the stat cards. Derived on every view, never stored; your own seat only. Display only:
   * `maxAp`, `maxMp`, `maxHp` and `maxMorale` stay the caps in force (the stored ones).
   */
  caps: Record<CapStat, CapBreakdown>;
  /** Bonds you are part of, with people in any room. Others' bonds are never sent. */
  bonds: {
    /** People you have bonded to. */
    to: PlayerId[];
    /** People who have bonded to you. */
    from: PlayerId[];
  };
  /**
   * The ship's oxygen, fuel, hull and plasma shield, public to everyone (owner, 2026-10-19), with their caps. Not the
   * combustion chamber's level: nobody sees it, the Commander included, except by checking the chamber (owner, 2026-10-28).
   * Null while comatose (#489).
   */
  ship: (Omit<ShipResources, "combustion"> & { max: Omit<ShipResources, "combustion"> }) | null;
  /**
   * Percent done of each research that has been started: all of them while you are alive in the lab, otherwise only the
   * completed ones (owner, 2026-10-31; relayView.ts).
   */
  research: Record<string, number>;
  /**
   * Which of each research's requirements the lab meets (`researchNeedsMet`, in `researchNeedOrder`'s order), counting
   * items carried by anyone there and a drawn ZONG_CHUN_SAMPLE (owner, 2026-10-28). Only while you are alive in a room
   * with a research terminal; otherwise null. Researches with no requirements are left out.
   */
  researchNeeds: Record<string, boolean[]> | null;
  /** Percent done of each NERON project: currently offered ones while you are alive at NERON's core (all unfinished with unrestricted terminals), plus completed ones everywhere. */
  projects: Record<string, number>;
  /**
   * NERON projects that will never be offered again though unfinished: the other offered ones when one completes, and
   * those a merchant took. Ids only (no progress), in project order, to whoever can read the NERON feature (owner, 2026-12-26)
   * and the living who can work at a NERON core; otherwise empty.
   */
  discardedProjects: string[];
  /** PILGRED's repair, percent done, only while you are alive in a room with its terminal (owner, 2026-10-21); otherwise null. */
  pilgred: number | null;
  /**
   * Relay status of the targets whose room you are alive in: every research in the lab (with samples), each offered
   * project at NERON's core (gain range only, no tokens), and PILGRED at its terminal (with tokens). Empty (or null) elsewhere.
   */
  relay: { research: Record<string, RelayTargetView>; projects: Record<string, RelayTargetView>; pilgred: RelayTargetView | null };
  /** How many relay tokens you have made on each pooled target, wherever you are (your own information). Targets you never worked on are left out. */
  yourTokens: { research: Record<string, number>; pilgred: number };
  /** Whether PILGRED is repaired, public to everyone: its completion is announced to the whole crew (repair_pilgred.ts). */
  pilgredRepaired: boolean;
  /** Whether Eden's coordinates are computed (eden.ts), public: the success is logged and the Command terminal shows it. */
  edenComputed: boolean;
  /** Whether a Mush has died on the ship (public): the human_tank in Sick Bay shows a person in it. */
  humanTankFull: boolean;
  /**
   * The communication center. `linked` (the link with Sol) is public; `terminal`, what the Com center terminal shows
   * read-only to anyone, only while you are alive in a room with one (owner, 2026-10-21), otherwise null. `rebels`, for
   * the iTrackie's rebel base tracker (owner, 2026-12-03), is public like completed research: each base that was reached,
   * is transmitting (its call is open; owner, 2026-12-26) or was lost (`rebelStatuses`), no progress; a base not listed
   * has not called yet.
   */
  comms: { linked: boolean; rebels: RebelStatuses; terminal: CommsTerminalView | null };
  /** Comms Officer minigame running today and whether you can open its panel through your iTrackie (#742). */
  minigame: PlayerMinigameView;
  /** Custom ship name chosen by the Ship naming minigame (#744); absent keeps "Daedalus". */
  shipName?: string;
  /** NERON's BIOS settings, read-only, only while you are alive in a room with a BIOS terminal (owner, 2026-10-21); otherwise null. */
  bios: BiosState | null;
  /** Cycles left before the BIOS settings can be changed again after NERON's Depression, only with `bios`; 0 when not frozen or not at a terminal. */
  biosFrozen: number;
  /** NERON's current CPU priority, visible ship-wide to all living players (owner, 2026-11-10); null for dead players. */
  cpuPriority: CpuPriority | null;
  /**
   * Hunters attacking the ship (owner, 2026-10-24): how many, to everyone. `list` (each hunter's hp) only while you are
   * alive in a turret room or flying a ship (owner, 2026-10-28), with its kind and an asteroid's countdown (#388); `turrets` (charges by turret equipment id)
   * and `gunners` (the character on each turret's chair, by turret equipment id; an empty chair is absent) to the same viewers (owner, 2026-12-10).
   * Otherwise null.
   */
  /** `targeting`: how many of `count` have picked a target (public, like the count; owner, 2026-12-05). Asteroids never do. */
  hunters: {
    count: number;
    targeting: number;
    list: HunterView[] | null;
    merchants: MerchantTargetView[] | null;
    turrets: Record<string, number> | null;
    gunners: Record<string, CharacterId> | null;
    /** How many hostile NPCs (hostiles.ts) are aboard, every kind, to everyone like `count` (owner, 2026-12-06). Never where. */
    hostilesAboard: number;
  };
  /**
   * Reports of the expeditions you went on, oldest first, while you are alive (owner, 2026-10-31): nobody else's, and
   * without the members' seat ids (the crew is by character).
   */
  expeditions: ExpeditionReportView[];
  /**
   * The expedition under way, public to everyone (owner, 2026-11-07): who is out, by character, the planet's name, and
   * when they are back (server ms; if every member dies the crew is back at once and this is null). `report` is its report's id, only for a
   * member still with the crew (alive and not lost), whose view holds it in `expeditions`. `next` is the next sector's
   * tag, only to a member with U-turn or Traitor still with the crew (owner, 2026-11-17, `nextSectorFor`). `steps` (the
   * steps left, the next included) and `nextAt` (when the next resolves, server ms) are public, as the timer already
   * reveals them (docs/plans/archive/expedition-ui.md). `hp` is each member's exact HP by character as of the latest step (not
   * live: losses between steps only humans take would show), only to a member still with the crew, and only for those
   * still with it: never a lost member's, never a max HP (owner, 2026-11-19). `shared` is the Astrophysics entry shared
   * from the planet being explored, to whoever reads that feature (its `sharedPlanets` holds the entry).
   */
  expedition: {
    crew: CharacterId[];
    planet: string;
    returnAt: number;
    steps: number;
    nextAt: number;
    report?: string;
    ship?: RoomId;
    next?: PlanetTag;
    hp?: { name: CharacterId; hp: number }[];
    shared?: SharedPlanetId;
  } | null;
  /** How many the Icarus holds (`maxCrew`, expeditions.ts): public, since it follows a public project. The Icarus panel draws one pedestal each. */
  icarusSeats: number;
  /**
   * Who is lost on a planet, and its name, public to everyone (owner, 2026-11-08, #357): a crew-wide alert while they
   * are alive and lost, or died there without the viewer knowing, until the ship leaves (`lostSeen`, #466). Seat order. You are in it yourself while lost.
   */
  lost: { name: CharacterId; planet: string }[];
  /** Your own planets (private, owner 2026-10-19). Unknown sectors are null: their tags are never sent. */
  planets: PlanetView[];
  /** Whether you may share your planets in the Astrophysics feature now (sharedPlanets.ts): alive at an Astro terminal with an iTrackie. */
  canSharePlanets: boolean;
  /** Whether you may share the greenhouse plant status in the Botany feature now (sharedPlants.ts): alive at a working Hydroponics center with an iTrackie. */
  canSharePlants: boolean;
  /** Whether you may share the PILGRED repair progress in the PILGRED feature now (sharedPilgred.ts): alive at a PILGRED terminal with an iTrackie. */
  canSharePilgred: boolean;
  /** Whether you may share the offered NERON projects' progress in the NERON feature now (sharedProjects.ts): alive at a working NERON core with an iTrackie. */
  canShareProjects: boolean;
  /** Whether you may share a contacted merchant's deals in the Comms feature now (sharedTrades.ts): alive at a Com center with Comms Officer access and an iTrackie. */
  canShareTrades: boolean;
  /** How many planets one player can hold (a config constant, public). */
  maxPlanets: number;
  /**
   * Whether the ship is in orbit, public to everyone (the planet fills the portholes), with the planet's name
   * (`orbitName`, owner 2026-10-31); its sectors are only in its finder's `planets`; `orbitPicture` is only which picture it is drawn with (`planetPicture`, cosmetic, owner 2026-10-28),
   * so everyone sees the same planet out of the window. `orbitShared` is the Astrophysics entry shared from the orbited
   * planet, to whoever reads that feature (`sharedPlanets` holds the entry). `heading` only while you are alive at a Command terminal (owner, 2026-10-22); otherwise null.
   * `lastTurn` is the ship's latest quarter turn (`n` counts them, so a new one shows), public to everyone aboard (owner, 2026-10-29).
   */
  navigation: { orbiting: boolean; traveling: boolean; orbitPicture: number | null; orbitName: string | null; orbitShared?: SharedPlanetId; heading: PlanetDirection | null; lastTurn: { n: number; side: TurnSide } | null };
  /**
   * The patrol ship you are flying (its room id) with its armor and charges (null for the Pasiphae, which can't shoot),
   * while you are alive aboard (patrol.ts); otherwise null. `debris` is how many pieces float around the Daedalus, not
   * which (owner, 2026-10-28), and null in a patrol ship while the Pasiphae exists, since it can't collect (owner, 2026-11-11).
   */
  patrolShip: { id: string; armor: number; maxArmor: number; charges: number | null; debris: number | null } | null;
  /** Every title in `TITLE_IDS` order, public to everyone (owner, 2026-10-20). */
  titles: TitleView[];
  /**
   * Which titles' launch keys are in (#480), only while you are alive in a room with a Command terminal (owner,
   * 2026-11-22: only someone on the bridge sees them, the holders included); otherwise null.
   */
  launchKeys: Record<TitleId, boolean> | null;
  /** Intergalactic travel under way (#480, owner 2026-11-22): public to everyone; null before launch. */
  launched: LaunchState | null;
  /**
   * Everything you could do right now, plus what you could do if you had the AP or MP (so the client can show
   * it disabled and say why). Affordable ones come first. Only candidates on things you can already see, so
   * nothing hidden is revealed. The client never computes legality; it reads this.
   */
  actions: ActionOption[];
  /**
   * The living Mush teammates a dead Mush may watch now (#514, `watchTargets`), body ids in crew order. Missing for
   * anyone else, or when there is none. Not sent while watching: `spectating.targets` has them then.
   */
  watchable?: PlayerId[];
  /**
   * Set only on a spectator view (#514, `spectatorViewFor`): the rest of this view is the watched teammate's (`you` is
   * them), with nothing to act on. `viewer` is the watcher's own body, `targets` every teammate they may watch now
   * (the watched one included). Watching is the only thing that sets it.
   */
  spectating?: { level: SpectatorLevel; viewer: PlayerId; targets: PlayerId[] };
}

/** One action you are offered: what it costs, its chance of success, and which of your points fall short. */
/** One pooled target as seen from its room (relayView.ts). */
export interface RelayTargetView {
  /** Progress held back only for lack of other contributors (docs/plans/archive/relay-tokens.md). */
  waiting: number;
  /** How much the target goes up if you contribute now (for a NERON project, in a session on it), over your token's roll. */
  gain: { min: number; max: number };
  /** Contributing now would take a relay penalty (already in `gain`). */
  penalized?: true;
  /**
   * Its tokens in the order they were made: who made each and what it is worth in the best arrangement. A research's
   * are only its `pending` samples, waiting for the next assay, worth their value among the pending samples alone
   * (docs/plans/archive/research-sabotage.md, #721), each with its relay `penalty` in that arrangement when it has one
   * (#722). Its verified samples are in `batches`. `day` is the day it was made (owner, 2026-12-19), missing on tokens
   * made before that was recorded. PILGRED's are only the repairs made since its last stage, each with its `penalty` too;
   * the earlier ones are in `batches`.
   */
  tokens: { by: PlayerId; value: number; pending?: true; penalty?: number; day?: number }[];
  /** Research only: the striped segment, what the pending samples are worth together if they all pass. */
  pending?: number;
  /** Research: its verified batches in assay order (#722). NERON projects: their ended sessions, oldest first, dated by the last contribution, nothing spoiled. PILGRED: its finished repair stages, nothing spoiled. */
  batches?: ResearchBatchView[];
  /** PILGRED only, while its progress is held at a stage mark until the next cycle change: the percent already repaired past the mark (0 if none). */
  banked?: number;
  /** NERON projects only: the ship's open session if it is on this project (then only it can be worked on), or your own paused one (#830; at most one). `tokens` stays empty. */
  sessions?: ProjectSessionView[];
  /** NERON projects only: contributions made with no session open, in games from before sessions were started by hand; they count from the project's next contribution, each shown at what the waiting ones are worth together. */
  waitingTokens?: { by: PlayerId; room: RoomId; value: number; penalty?: number; day?: number }[];
  /** NERON projects only: the crew isn't offered it. It is here through your unrestricted terminals cheat, or because someone with that cheat started the open session on it. */
  cheat?: true;
}

/**
 * A NERON project's relay session (#830, projectRelay.ts). `room` is where it was opened, `percent` its share
 * of the project's progress. Who holds it open is not sent: it would tell an auxiliary terminal who is in the Nexus now
 * (owner, 2026-12-24). Tokens are as in `RelayTargetView`.
 */
export interface ProjectSessionView {
  room: RoomId;
  status: "open" | "paused";
  percent: number;
  tokens: { by: PlayerId; value: number; penalty?: number; day?: number }[];
}

/**
 * One assay's verified batch (#722). `number` 0 is the samples verified before batches existed: no `at` and no spoil
 * record. `percent` is what it adds to the research (the batches add up to its verified progress). Each sample's value
 * includes its hidden roll; `penalty` is its relay penalty in the batch, when it has one. `spoiled` names whose samples
 * spoiled, one entry each, never why.
 */
export interface ResearchBatchView {
  number: number;
  at?: { day: number; cycle: number };
  percent: number;
  tokens: { by: PlayerId; value: number; penalty?: number }[];
  spoiled: { by: PlayerId }[];
}

export interface ActionOption {
  action: Action;
  cost: ActionCost;
  /** 0 to 1. */
  chance: number;
  /** Your odds, 0 to 1, of getting dirty doing it (before an apron or Stickler stops it), after your modifiers. */
  dirt: number;
  /** Your odds, 0 to 1, of hurting yourself doing it (before gloves stop it), after your modifiers. */
  injury: number;
  /** What kind of action it is (aggressive, spore), so the UI can mark it. Fixed per action type. */
  tags: ActionTag[];
  /**
   * Empty when you can do it now; otherwise the points, the inventory space, or the cleanliness ("clean": you are dirty)
   * you lack, or for Collect scrap, "debris" (none out there) or "pasiphae" (a patrol ship can't while the Pasiphae exists), or for Travel and turns, "reactor" (the reactor it needs is broken), or for Travel and Leave orbit, "arack" (an Arack is around), or for Hack, "preselection" (titles aren't assigned yet), or for Board the Icarus and Take off, "explored" (every sector of the planet is explored) or "icarusLost", or for Consume on a drug, "drugTaken" (one drug per cycle), or for Listen at the jukebox, "notYourSong" or "listenedToday", or for spore actions, "sporesFull" (your own holding limit), or for drawing from a Fairy Ring, "ringTapped" (already drawn today), or for Watch, "broken" (the camera here), "cameraBroken" (the one in that room) or "noOtherCamera" (none in any other room). See `affordable`.
   */
  lacks: ("ap" | "mp" | "space" | "cooldown" | "capacity" | "clean" | "debris" | "pasiphae" | "reactor" | "arack" | "preselection" | "explored" | "icarusLost" | "vertigo" | "crewLock" | "traveling" | "spacesuit" | "antisocial" | "notBonded" | "sharedToday" | "notAlone" | "germaphobe" | "fullBelly" | "drugTaken" | "mushNotSelected" | "listPrinted" | "broken" | "notYourSong" | "listenedToday" | "fragments" | "travelUnderway" | "notInPlanRoom" | "notInNexus" | "sporesFull" | "ringTapped" | "noOutputTube" | "ceasefire" | "cameraBroken" | "noOtherCamera")[];
  /** Cycles until it is ready, when `lacks` has "cooldown". */
  cooldown?: number;
  /** On an action a skill point pays for (`cost.paidBy`): the AP it costs you once you have no skill points left. */
  apWithoutPoint?: number;
  /** On a patrol ship's or the Pasiphae's Take off: the AP landing it would cost you, for the landing warning (landingWarning.ts). */
  landAp?: number;
}

/** One of your planets as you see it: `null` for a sector no analysis has revealed yet. */
export interface PlanetView {
  id: string;
  name: string;
  direction: PlanetDirection;
  /** In fuel. */
  distance: number;
  sectors: (PlanetTag | null)[];
  /** True for the planet the ship orbits; absent otherwise. */
  orbited?: true;
}

/** A title as everyone sees it: who holds it, by character (null while vacant), and its line of succession as it stands on this ship. */
export interface TitleView {
  id: TitleId;
  holder: CharacterId | null;
  /** The crew aboard (dead included), in order of succession. */
  line: CharacterId[];
}

/** The Com center terminal's read-only screen. */
export interface CommsTerminalView {
  /** The ship's chance (percent) of establishing the link, before Radio Expert. */
  solChance: number;
  /**
   * The next base to call and the cycle it does so (the schedule is fixed); absent before the first call, once all
   * have called, and, like `signals`, for anyone without Comms Officer access.
   */
  nextRebel?: { base: RebelBaseId; at: number };
  /** How many Xyloph entries are left to draw. */
  xylophLeft: number;
  /** The entries drawn so far, in database order (not draw order), for the terminal's grid of deciphered cells. */
  xylophFound: XylophEntryId[];
  /** NERON's update; `gain` is what one update by you would add now, over its draw. */
  neron: { version: number; progress: number; gain: { min: number; max: number } };
  /**
   * The Signals tab (signals.ts): every signal so far, active and inactive, oldest first, with its conversation. Only
   * for a viewer with access to the Comms Officer title; absent for anyone else, with no count (owner, 2026-11-16). The
   * officer's options come from `view.actions` (`contact_signal`, `close_deal`, `refuse_signal`, `decode_rebel`).
   */
  signals?: SignalView[];
  /**
   * The Minigames tab (minigames.ts, #742): scheduled minigame (including its form), per-type uses, and permissions.
   * Only for a viewer with Comms Officer access at the Com center; absent for anyone else.
   */
  minigame?: CommsMinigameView;
}

/** An expedition report as its members see it (expeditions.ts). */
export type ExpeditionReportView = Omit<ExpeditionReport, "members" | "lostAt"> & {
  /** Still under way: more steps to come (phase 2). */
  away?: true;
};

/** One real plant in the Hydroponic Garden for the post-game Botany tracker (#767, finalTrackers.ts). */
export interface FinalPlantRow {
  species: ItemTypeId;
  thirst: 0 | 1 | 2;
  /** Cycle changes left before dying untreated, or null when healthy. */
  cyclesLeft: number | null;
  young: boolean;
  /** Human resource deltas for this fruit (base + ship-wide bonuses + alien fruit stats). */
  deltas: StatDeltas;
  /** Alien fruit buffs and disease odds, when the species is an alien fruit or graft hybrid. */
  fruit?: Pick<FruitEffect, "buffs" | "diseases">;
}

/** True final state for the post-game tracker tabs (#767, finalTrackers.ts). */
export interface FinalTrackers {
  /** Real progress of every research that has been started (absent = 0), unfinished ones included. */
  research: Record<string, number>;
  /** Real progress of every offered project at the end, completed project, and any other project with progress. */
  projects: Record<string, number>;
  /** Unfinished projects that could never be offered again, with or without progress. */
  discardedProjects: string[];
  /** Real planted hydropots in the garden room, with true status and fruit effects. */
  plants: FinalPlantRow[];
  /** Real PILGRED repair percentage. */
  pilgred: number;
  /** Same shared planet cards, none marked `stale`, with each card's sectors replaced by the planet's real tags (when the planet still exists). */
  planets: SharedPlanetView[];
}

/**
 * A planet's entry in the Astrophysics feature, with the reports of the expeditions that explored it, published when
 * each ended, oldest first (owner, 2026-12-09, #676). A reader who got lost on one sees it up to that line only.
 */
export interface SharedPlanetView extends SharedPlanet {
  reports: ExpeditionReportView[];
}

/**
 * A seat's view with its log lines' and chat messages' ids, for the replay only (`perspective`, `seatViewFor`):
 * click-to-jump and paging key lines by id. A live view never carries them (see `PlayerView.log`, `ChatMessage.id`). Its own type rather than an optional `id` on
 * the live one, so a live view can't be filled with ids by mistake.
 */
export interface SeatView extends Omit<PlayerView, "log" | "chat"> {
  log: (LogEntry & { own?: true })[];
  chat: ChatMessage[];
}

/** One door of your room, as `PlayerView.doors` lists it. */
export interface DoorView {
  id: DoorId;
  /** The room on its other side. */
  to: RoomId;
  broken?: true;
}
