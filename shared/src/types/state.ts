import type { BiosState } from "../bios.ts";
import type { CharacterId } from "../characters.ts";
import type { DeathCause } from "../death.ts";
import type { ItemTypeId } from "../itemIds.ts";
import type { CommsState } from "../comms.ts";
import type { MinigameState } from "../minigames.ts";
import type { SignalsState } from "../signals.ts";
import type { DrugDispenserState, DrugEffect } from "../drugs.ts";
import type { EdenState } from "../eden.ts";
import type { FruitEffect } from "../fruits.ts";
import type { LostAnalysisState } from "../lostAnalysis.ts";
import type { TheListState } from "../theList.ts";
import type { HostileState } from "../hostiles/hostile.ts";
import type { Joke } from "../jokes.ts";
import type { NpcState } from "../npcs.ts";
import type { TurnSide } from "../navigation.ts";
import type { PlanetDirection, PlanetTag } from "../planets.ts";
import type { ProjectId } from "../projects.ts";
import type { PilgredState } from "../pilgred.ts";
import type { ProjectRelay } from "../projectRelay.ts";
import type { ResearchPool } from "../relay.ts";
import type { ResearchId } from "../research.ts";
import type { RngState } from "../rng.ts";
import type { TitleId } from "../titles.ts";
import type { ItemState, LogEntry, PlayerId, RoomId } from "../types.ts";
import type { Announcement, ChannelId, ChatMark, ChatMessage, ChatOutbox, ChatThread, PrivateChannel, SharedPilgredStatus, SharedPlanet, SharedProjectsStatus, SharedPlantStatus } from "./chat.ts";
import type { DeepReadonly, Equipment, ExpeditionEventKind, GameConfig } from "./config.ts";
import type { Plan } from "./plan.ts";
import type { PlayerState } from "./player.ts";
import type { ShipStatId } from "../statIds.ts";

/** An item floating in space: an item without a container (and no one's hiding place). */
export type SpaceDebris = Omit<ItemState, "at" | "hiddenBy" | "installed" | "spot">;

/** The side that won the game (victory.ts). */
export type Winner = "mush" | "humans";

/** How the game ended (victory.ts): the ship reached Sol or Eden, the last human died, the ship was destroyed, or staff retired it (#353). */
export type Ending = "sol" | "eden" | "humans_dead" | "ship_destroyed" | "retired";

/** Where the Daedalus is headed once intergalactic travel has started (#480). */
export type LaunchDestination = "sol" | "eden";

/** Intergalactic travel under way (#480, owner 2026-11-22): set at launch, ends the game at the next cycle change. */
export interface LaunchState {
  destination: LaunchDestination;
  by: PlayerId;
}

/** The Daedalus's counters (ship.ts). */
export interface ShipResources {
  oxygen: number;
  fuel: number;
  /** Fuel in the combustion chamber: all Travel can burn, and Leave orbit. */
  combustion: number;
  hull: number;
  plasmaShield: number;
}

/** One stint holding a ship title (#751). `from` and `to` are 1-based game cycles (`GameState.cycle`); `to` is absent while held. */
export interface TitleTenure {
  title: TitleId;
  holder: PlayerId;
  from: number;
  to?: number;
}

/** What moved the count of living humans (#912): chosen as Mush at selection, converted, killed while human, or cured. */
export type HumansMomentKind = "chosen" | "converted" | "died" | "cured";

/** One person's change to the count of living humans (#912, humansLeft.ts). Never names a killer or who caused a conversion. */
export interface HumansMoment {
  kind: HumansMomentKind;
  /** The 1-based game cycle (`GameState.cycle`). */
  cycle: number;
  /** The seat it happened to (`PlayerState.mind`), which a replay follows across a Transfer. */
  mind: PlayerId;
  /** The body that seat played at the time. */
  character: CharacterId;
  /** The recorded input it happened in (-1 for the launch): the replay's step. The server stamps it (`stampEntries`). */
  input?: number;
}

/** What a key moment is (#913, moments.ts). Permanent ids: the locales hold what players see. */
export const KEY_MOMENT_KINDS = [
  "mushChosen", "died", "converted", "cured",
  "traveled", "orbited", "leftOrbit", "launched", "expeditionLost",
  "hunterWave", "piratesBoarded", "asteroidImpact", "shieldBreach", "oxygenOut",
  "pilgredDone", "projectDone", "researchDone", "solLinked",
  "titlePassed", "neronInhibited", "neronUninhibited",
] as const;
export type KeyMomentKind = (typeof KEY_MOMENT_KINDS)[number];

/** One key moment of the game, for the replay's timeline (#913, moments.ts). Never names a killer or who caused a conversion. */
export interface KeyMoment {
  kind: KeyMomentKind;
  /** The 1-based game cycle (`GameState.cycle`). */
  cycle: number;
  /** Everyone's view or NERON's announcements told it, so following a room without All-seeing shows it too. */
  public?: true;
  /** The seats (`PlayerState.mind`) who knew of it when it happened. */
  knownBy: PlayerId[];
  /** Who died, was converted or cured, was lost on an expedition, or took the title. */
  character?: CharacterId;
  /** What they died of (`died`, #737). Missing in a replay from before it was kept. */
  cause?: DeathCause;
  title?: TitleId;
  project?: ProjectId;
  research?: ResearchId;
  /** Where the ship was launched to (`launched`). */
  destination?: LaunchDestination;
  /** The recorded input it happened in (-1 for the launch) and its server time (ms). The server stamps both (`stampEntries`). */
  input?: number;
  at?: number;
}

/** The count of living humans over the game (#912): `start` people aboard at Mush selection, then every change in order. */
export interface HumansLeft {
  start: number;
  moments: HumansMoment[];
}

/**
 * The game's own data: every `GameState` field except the config (resolved from the overrides on each load), the RNG and
 * the chat outbox. Both the live game (`GameState`) and a replay frame (`FullView`) extend it, and its normalizer
 * (#384) covers it once for both.
 */
export interface GameCore {
  cycle: number;
  /** The cycle of day 1 the ship launched in (#24). Public: the Room tab marks the start of the game's history there. */
  startCycle: number;
  phase: "playing" | "ended";
  /** True from launch until Mush are chosen (preselection.ts): nobody is Mush yet and players may still join. */
  preselection: boolean;
  /**
   * The characters this ship offers (lineup.ts), rolled at launch: each alternate (Derek, Andie) may have taken the
   * place of the one it replaces (owner, 2026-12-03). Public: the lobby's picker shows it.
   */
  lineup: CharacterId[];
  /** Who won, once `phase` is "ended" (victory.ts); null while playing. Public: every view has it. */
  winner: Winner | null;
  /** How it ended, set with `winner`; null while playing. Public: every view has it. */
  ending: Ending | null;
  players: PlayerState[];
  /** Every item in the game, wherever it is. */
  items: ItemState[];
  nextItemId: number;
  /** Hostile NPCs aboard (hostiles.ts). Never in `players`: they don't count as crew. */
  hostiles: HostileState[];
  /** The number the next hostile's id gets (`hostile:<n>`). */
  nextHostileId: number;
  /**
   * Equipment in each room: the map's (`config.equipment`, copied at launch) plus what players build or install, minus
   * what they dismantle or uninstall. Lives in the state, not the config, since the config isn't stored with the game.
   */
  equipment: Record<RoomId, Equipment[]>;
  /** Cycle in which each dispenser (equipment id) last gave something out. One use per cycle per machine. */
  dispensedOn: Record<string, number>;
  /** What each drug item type does in this ship, drawn at launch (drugs.ts). Never sent to players. */
  drugs: Record<string, DrugEffect>;
  /** What each alien fruit species does in this ship, drawn at launch (fruits.ts). Never sent to players except via `view.fruitEffects`. */
  fruits: Record<string, FruitEffect>;
  /** The Drug Dispenser's current list and whether it has been used (drugs.ts). Never sent; `view.actions` offers the viewer's own options. */
  drugDispenser: DrugDispenserState;
  log: LogEntry[];
  /** The next `LogEntry.id`. */
  nextLogId: number;
  /** Public log lines ever written per room or ship-wide (`"ship"`), so the next `LogEntry.seq`. Missing means none. */
  logSeq: Partial<Record<RoomId | "ship", number>>;
  /**
   * Each channel's open page and the page before it (the tail), in `id` order (#355, `pushChat`). Older pages are in
   * the server's storage.
   */
  chat: ChatMessage[];
  nextChatId: number;
  /** Messages ever posted in each channel, so the next `seq`. Missing means none. */
  chatSeq: Partial<Record<ChannelId, number>>;
  /** Each checklist message's ticks, by `chatMarkKey` (chat.ts). Never sent as is: views apply them to the text. */
  chatMarks: Record<string, ChatMark>;
  channels: PrivateChannel[];
  nextChannelId: number;
  /**
   * Private channels' plans (plans.ts, docs/plans/on-call.md): each channel's open plan and its latest finished ones
   * (`config.plans.finishedKept`). Members of the channel see them, without anyone's stop reason.
   */
  plans: Plan[];
  nextPlanId: number;
  /** Threads under global chat. */
  threads: ChatThread[];
  nextThreadId: number;
  /**
   * NERON's BIOS switches (bios.ts), both on at the start. `actopi`: while on, everyone sees who is in which room;
   * while off, you still see how many people are in each room, but only know who they are for the room you are in.
   * `death_announcements`: whether a death is announced in global chat. The values go only to the living at a BIOS
   * terminal (their effects are visible to everyone).
   */
  bios: BiosState;
  /** The cycle a Mush last used NERON's Depression, or null: it starts the BIOS freeze and the Mush's shared cooldown (bios.ts). Only the freeze's cycles left are sent (`PlayerView.biosFrozen`). */
  biosFrozenOn: number | null;
  /**
   * Bonds, by who made them: `bonds[a]` lists everyone `a` has bonded to. They
   * last forever. STT and Flirt need both directions. Visible only to the two
   * partners (see `PlayerView.bonds`).
   */
  bonds: Record<PlayerId, PlayerId[]>;
  /**
   * Flirts, by who made them: `flirts[a]` lists everyone `a` has flirted with. Like bonds they last forever and go one
   * way; Flirt needs a bond both ways, and DTT needs a flirt both ways (owner, 2026-12-16). Never sent in a view.
   */
  flirts: Record<PlayerId, PlayerId[]>;
  /** The last day (1-based) each player took part in a DTT or STT. Both partners are blocked for the rest of that day. */
  sharedOnDay: Record<PlayerId, number>;
  /**
   * Contamination per human, from spikes and DTT with a Mush. Hidden from everyone,
   * including its owner: seeing it would tell a human who is Mush. Reaching the
   * capacity converts them to Mush at once and removes their entry (`infection.ts`).
   */
  contamination: Record<PlayerId, number>;
  /** The ship's resources. Public: sent to everyone (owner, 2026-10-19). */
  ship: ShipResources;
  /** Spores the Mush faction has extracted today; reset at each day boundary. Never sent as is: living Mush get what is left of the cap and the cap (`you.sporesLeftToday`, `you.sporesPerDay`). */
  sporesToday: number;
  /** What the Mush did on each day, oldest first (mushLedger.ts), for Fungal Vision's statements. Days spent wholly in pre-selection are left out. Never sent. */
  mushLedger: MushDay[];
  /**
   * The Mush-only actions Mush have done this game (mushLedger.ts), those their action history hides left out: the latest,
   * and how many times each. `totals` is null in a game that was under way before they were kept. Never sent.
   */
  mushActions: MushActions;
  /** How many Mush actions were done in each room this game, and how often a Mush came into it through a door (mushLedger.ts); null in a game that was under way before they were kept. Never sent. */
  mushRooms: MushRooms;
  /** How many cycles this game ended with two or more living Mush in one room of the Daedalus (mushLedger.ts `recordCycleEnd`); null in a game that was under way before it was kept. Never sent. */
  mushTogether: number | null;
  /** How many messages players sent in the Mush channel in each cycle since the Mush were chosen, oldest first (mushLedger.ts). Never sent. */
  mushChat: MushCycle[];
  /** Whether the Commander has issued a mission today (issue_mission.ts, #462); reset at each day boundary. Never sent. */
  missionIssuedToday: boolean;
  /** Whether the Pheromodem has been queried today, ship-wide (query_pheromodem.ts, #518); reset at each day boundary. Not sent (the use itself is a public log line). */
  pheromodemUsedToday: boolean;
  /** The 1-based day the Nerox machine last printed a blueprint, or null if never used (print_blueprint.ts; owner, 2026-11-29). Not sent (the print is a public room line and the action shows disabled on cooldown). */
  neroxPrintDay: number | null;
  /** The jokes told today (jokes.ts): their text, who heard them, who may still retell them. Dropped at each day boundary. Never sent; a reteller sees the text of the jokes they may retell (`PlayerView.jokes`). */
  jokes: Joke[];
  /** The cycle each Mush's spike cooldown started (their first spike since the last one ended). Hidden from everyone. */
  spikedOn: Record<PlayerId, number>;
  /** How many spikes each Mush made since `spikedOn`, for the Infector skill's charges (spike.ts); ignored once the cooldown ends. Hidden from everyone. */
  spikeCount: Record<PlayerId, number>;
  /** Percent done of each research that has been started (absent = 0), by research id (research.ts): the best arrangement of its verified samples (assay.ts). Only the living in the lab see it until it is complete. */
  research: Record<string, number>;
  /** Percent done of each NERON project that has been started (absent = 0), by project id (projects.ts). Offered ones and completed ones reach NERON's core; elsewhere only completed ones. */
  projects: Record<string, number>;
  /** Remaining NERON projects in draw order; the first `config.project.offerCount` unfinished ones are offered at NERON's core. Never sent. */
  projectDeck: ProjectId[];
  /** NERON projects a merchant took (TECHNO_REWRITE, merchants.ts): back to 0% and never proposed, finished or traded again (owner, 2026-11-21). Never sent. */
  lostProjects: ProjectId[];
  /**
   * Research sample pools (`research`, assay.ts) and per-project relay sessions and waiting tokens (`projects`, projectRelay.ts).
   * Research contributor and value go only to the living in the lab (rolls and contamination never); a project's sessions, ended ones included, and waiting tokens go only to the living who can work at a NERON core, without rolls, and a paused session only to its contributor.
   */
  relay: { research: Record<string, ResearchPool>; projects: Record<string, ProjectRelay> };
  /**
   * PILGRED's repair (pilgred.ts): percent done and its relay tokens (relay.ts). Both go only to the living in a room
   * with the PILGRED terminal, the tokens as contributor and value; rolls are never sent. `stages` are the finished repair
   * stages, sent there as day and cycle. `held` and what is banked meanwhile go there too.
   */
  pilgred: PilgredState;
  /**
   * The communication center (comms.ts). `linked` goes to everyone; the rest only to the living at a Com center
   * terminal, read-only.
   */
  comms: CommsState;
  /** Each player's planets, found at the Astro terminal (planets.ts). Private: only the finder's own view has them, without the unknown sectors' tags. */
  planets: Record<PlayerId, Planet[]>;
  nextPlanetId: number;
  /** Planets shared in the Astrophysics feature (chat.ts, `sharePlanet`), oldest first. `planet` is never sent. */
  sharedPlanets: SharedPlanetState[];
  nextSharedPlanetId: number;
  /**
   * Expedition reports (expeditions.ts), oldest first: who went (by body), the planet's name, and what happened. Each
   * goes only to its members' views (owner, 2026-10-31).
   */
  expeditions: ExpeditionReport[];
  nextExpeditionId: number;
  /** Latest greenhouse plant status shared from the Hydroponics center (sharedPlants.ts), pinned in the Botany feature. */
  sharedPlants: SharedPlantStatus | null;
  /** Latest PILGRED repair progress shared from the PILGRED terminal (sharedPilgred.ts), pinned in the PILGRED feature. */
  sharedPilgred: SharedPilgredStatus | null;
  /** Latest NERON project share (sharedProjects.ts), for the NERON projects tracker. */
  sharedProjects: SharedProjectsStatus | null;
  /** The current general announcement (announcement.ts, #393), public; null until the first is posted. */
  announcement: Announcement | null;
  /**
   * The expedition under way, if any (expeditions.ts, phase 2; owner, 2026-11-07): the crew is in the Icarus
   * (`config.expedition.craft`) until its last step. Who is out, the planet and when they are back are public; the
   * sectors left and the members' items are never sent.
   */
  expedition: ActiveExpedition | null;
  /**
   * The Icarus was left behind on a planet when the ship jumped without Magnetic return (`strandExpedition`, owner,
   * 2026-11-07): no more expeditions this game. Public, as the Icarus Bay is drawn empty (`out` on the Icarus).
   */
  icarusLost: boolean;
  /**
   * The ship's heading and the planet it orbits, by id, if any (navigation.ts). `orbit` is public as "in orbit or
   * not" and the planet's name (`orbitName`, owner 2026-10-31); its sectors stay its finder's. `heading` goes only to the living at a Command terminal. `arriving` is the
   * jump in progress (owner, 2026-10-29): set when the Commander travels or leaves orbit, it lasts until the next cycle
   * change, when the ship arrives (`arriveShip`, navigation.ts) and `planet` (null: empty space) becomes the orbit.
   * Only whether it is set goes out, as `traveling`; the planet stays its finder's. `lastTurn` is the latest quarter
   * turn (`n` counts them all), public to everyone aboard (owner, 2026-10-29), so every player's stars turn with the ship.
   */
  navigation: { heading: PlanetDirection; orbit: string | null; arriving: { planet: string | null } | null; lastTurn: { n: number; side: TurnSide } | null };
  /**
   * Hunters attacking the ship (hunters.ts). `points` is the wave pool and `since` the cycle the hunters started, with
   * the opening wave (null before, only in a pre-selection ship stored before the opening wave existed): never sent.
   * Each hunter's hp goes to the living in a turret room; its hit chance and target never; how many there are, to
   * everyone.
   */
  hunters: { points: number; since: number | null; list: Hunter[]; nextId: number };
  /**
   * Every signal that reached the Daedalus, active and inactive, with its conversation (signals.ts; merchants.ts for
   * merchant ships, #143). Shown only to the living with Comms Officer access at a Com center terminal
   * (`comms.terminal.signals`); `nextId` never.
   */
  signals: SignalsState;
  /** Charges left in each turret, by its `TURRET_COMMAND` equipment id; absent = full. To the living in a turret room. */
  turrets: Record<string, number>;
  /**
   * Each patrol ship by its room id (patrol.ts): its armor, its charges (always 0 for the Pasiphae, which can't shoot),
   * whether it is out (in flight), and whether it was destroyed (for good; a destroyed ship stays out). Out and destroyed
   * are known to anyone in its bay (owner, 2026-10-24); armor and charges go to its pilot only, for now. `onPlanet` is
   * the pilot who landed it on the orbited planet (owner, 2026-11-09, #359), null otherwise: it stays out, hunters can't
   * aim at it, and it is lost for good if that pilot dies before it docks. Never sent as such.
   */
  patrolShips: Record<RoomId, { armor: number; charges: number; out: boolean; destroyed: boolean; onPlanet: PlayerId | null }>;
  /**
   * Debris floating around the Daedalus (docs/plans/archive/patrol.md, phase 5): what destroyed hunters drop and what floats off
   * a destroyed patrol ship, as items with no container. Lost when the ship jumps. Never sent, except how many pieces
   * there are, to whoever flies a patrol ship (owner, 2026-10-28).
   */
  space: SpaceDebris[];
  /** Failures in a row per player and action type, raising that action's next chance by its failure multiplier; reset by a success (action.ts; owner, 2026-11-05). Never sent. */
  failureStreaks: Record<PlayerId, Record<string, number>>;
  /** The incident pool (incidents.ts): points earned each cycle change and spent on incidents. Never sent to anyone (#189). */
  incidentPoints: number;
  /** The cycle the last plant disease incident struck (incidents.ts); null if none has. Never sent. */
  plantDiseaseCycle: number | null;
  /**
   * The room an expedition came back to since the last cycle change, if it resolved a sector listed in
   * `incidents.vermin.sectors` (expeditions.ts): where the vermin incident can strike at the next cycle change, which
   * clears it (owner, 2026-12-09). Never sent.
   */
  verminRoom: RoomId | null;
  /** The cycle the last vermin incident struck (incidents.ts); null if none has. Never sent. */
  verminCycle: number | null;
  /** AP the crew has paid for actions since the day began (difficulty.ts, #241); reset after a new day's first cycle change. Never sent. */
  apSpentToday: number;
  /**
   * Doors' state (doors.ts, #330), by `doorId`: only doors that aren't working are listed. A door's state reaches only
   * the living in either room it joins (`PlayerView.doors`).
   */
  doors: Record<DoorId, DoorState>;
  /** Burning rooms (fire.ts), in the order they caught fire. Only the living in a burning room see it (`PlayerView.roomOnFire`). */
  fires: RoomId[];
  /** Active ceasefires by room id: cycles remaining (ceasefire.ts). Only the living in that room see it (`PlayerView.roomCeasefire`). */
  ceasefires: Record<RoomId, number>;
  /**
   * Problems players reported (reports.ts, #444): a fire by its room, a breakdown by its equipment id, and who
   * reported it. Each lasts until the problem is fixed (`pruneReports`). Detector coverage is never stored. Sent only
   * as `PlayerView.alerts` and `burningRooms`, to the living.
   */
  reports: Report[];
  /** Rooms a Pyromaniac set to catch fire at the next cycle change (actions/ignite.ts). Never sent. */
  pendingFires: RoomId[];
  /**
   * The mind (`PlayerState.mind`) behind a pending or burning room's fire, when a Mush Pyromaniac set it or it spread
   * from one they set (fire.ts), for their `FIRE_CASCADE` glory. Stale for a room that is neither. Never sent.
   */
  fireBy: Partial<Record<RoomId, PlayerId>>;
  /**
   * By body, then disease: the mind that started the chain the disease came down, when a Mush Bacteriophile gave it or
   * it spread from one they gave (diseases.ts), for their `DISEASE_CASCADE` glory. Cleared on cure. Never sent.
   */
  diseaseBy: Partial<Record<PlayerId, Partial<Record<string, PlayerId>>>>;
  /** Hull points lost over the game, any cause; repairs don't lower it. Every 10 is `HULL_LOST` glory (ship.ts). Never sent. */
  hullLost: number;
  /** Alien species Ian has sown, each paying his `NATURALIST` glory once (#547). Never sent. */
  naturalistSown: string[];
  /** Titles Stephen has been paid `AMBITIOUS` glory for, each once a game (#548). Never sent. */
  ambitiousTitles: TitleId[];
  /** Rooms booby-trapped with a spore by a Mush Trapper (traps.ts, #473). Only whether your current room is trapped reaches a living Mush (`PlayerView.roomTrapped`). */
  trappedRooms: RoomId[];
  /** Who set each room's trap: the mind (`PlayerState.mind`), for their glory when it contaminates (glory.ts). Never sent. */
  trapSetBy: Partial<Record<RoomId, PlayerId>>;
  /**
   * Fairy Rings grown by Mush with Mycelium Spirit (fairyRings.ts; owner, 2026-11-25), one per room at most. `owner` is
   * the creator's mind (`PlayerState.mind`); `tapped` marks the ring drawn from today. Only whether your current room
   * has one reaches a living Mush (`PlayerView.roomFairyRing`).
   */
  fairyRings: FairyRing[];
  /** Rooms a Defacer cleared this cycle (log.ts `deface`): nothing is written there until the cycle ends. Never sent as a list: those in the room get its `delogged` notice and `PlayerView.roomDefaced`. */
  deloggedRooms: RoomId[];
  /** Mind (`PlayerState.mind`) that cleared each defaced room this cycle (#765), for Defacer's stats. Never sent. */
  deloggedBy: Partial<Record<RoomId, PlayerId>>;
  /** A Gravity Simulator was repaired this cycle and gravity comes back at the next cycle change (owner, 2026-11-22, `gravity.ts`). Public: the alert bar shows it. */
  gravityRestarting: boolean;
  /** Progress toward Eden (eden.ts, #478). An object so the star map tree can extend it. Public: Compute's success is logged and the Command terminal shows it. */
  eden: EdenState;
  /** Who holds each title (titles.ts); null while vacant. Public: every view has the holders and the lines. */
  titles: Record<TitleId, PlayerId | null>;
  /** Every stint holding a title over the game (#751). Never sent while playing; revealed in `CrewReveal.titles` once ended. */
  titleHistory: TitleTenure[];
  /**
   * Which titles' launch keys are in at the Command terminal (#480, owner 2026-11-22): all three are needed to travel to
   * Sol or Eden. Only that title's holder flips its key (actions/set_launch_key.ts); it goes off when the title changes hands
   * (`setTitleHolder`). Only the living in a room with a Command terminal see it (`PlayerView.launchKeys`).
   */
  launchKeys: Record<TitleId, boolean>;
  /**
   * Intergalactic travel under way (#480, owner 2026-11-22): set when Return to Sol or Travel to Eden is pressed; the
   * game ends at the next cycle change with no cycle-change processing. Public: every view has it.
   */
  launched: LaunchState | null;
  /** Comms Officer minigames (#741, #742): scheduled (Comms Officer access only), running (public part), and per-type uses. */
  minigame: MinigameState;
  /** Custom ship name chosen by the Ship naming minigame (#744); absent keeps "Daedalus". Public. */
  shipName?: string;
  /**
   * Explicit ship-wide gameplay statistics (#564, #566): sparse map, written only through `stats.ts`.
   * Stripped from every view while playing; revealed as `PlayerView.shipStats` once `phase === "ended"`.
   */
  shipStats: Partial<Record<ShipStatId, number>>;
  /**
   * The count of living humans since Mush selection (#912, humansLeft.ts). Null before selection, and in a game whose
   * selection came before this was stored. Never sent while playing; revealed as `PlayerView.humansLeft` once ended.
   */
  humansLeft: HumansLeft | null;
  /**
   * Server time (ms) of the latest action input or tick (queue.ts); 0 before the first. The rules' only clock, for
   * deadlines such as accommodation offers. Never sent.
   */
  now: number;
}

/** One cycle of Mush chat (mushLedger.ts): the global cycle number and the messages players sent. */
export interface MushCycle {
  cycle: number;
  sent: number;
}

/** One day of the Mush's record (mushLedger.ts): spores pulled and used, and AP paid for Mush-only actions. */
export interface MushDay {
  day: number;
  pulled: number;
  used: number;
  ap: number;
  /** How many times each Mush-only action was used, by name (`mushActionName`); absent = 0. */
  actions: Record<string, number>;
  /** The humans who ended a cycle of it in a room of the Daedalus with a living Mush, each once. */
  met: PlayerId[];
}

/** `GameState.mushRooms`. */
export interface MushRooms {
  actions: Record<RoomId, number> | null;
  entries: Record<RoomId, number> | null;
}

/** `GameState.mushActions`. */
export interface MushActions {
  last: string | null;
  totals: Record<string, number> | null;
}

/** Full authoritative state. Server-only: never send this to a client. */
export interface GameState extends GameCore {
  /** Read-only: the stored game keeps only its overrides and resolves this again on each load, so a write here is lost. */
  readonly config: DeepReadonly<GameConfig>;
  rng: RngState;
  /** The NPCs' own stream and queues (npcs.ts), seeded apart from `rng`. Not in the full view. */
  npcs: NpcState;
  /** Finola's lost analysis (#394): its own stream, then the rows rolled at Mush selection. Server-only until printed; not in the full view. */
  lostAnalysis: LostAnalysisState;
  /** THE List (#266): its own stream, the starting Mush bodies, when they were chosen, and whether the one print is spent. Server-only; the full view keeps only `selectedAt` and `printed` (fullView.ts). */
  theList: TheListState;
  /** The merchants' own stream (merchants.ts), seeded apart from `rng` so arrivals don't shift the rest of the game. Not in the full view. */
  merchantRng: RngState;
  /** Seeds the jukebox's song for each cycle (jukebox.ts `songAt`), derived from the game seed. Server-only: it would tell every song to come. Not in the full view. */
  jukeboxSeed: RngState;
  /** Every pair's graft hybrid (#438), drawn at launch; a hybrid is copied into `fruits` once grafted. Server-only: not in the full view, never sent to anyone. */
  hybrids: Record<string, FruitEffect>;
  /** The key moments so far (#913, moments.ts), null in a game that was under way before they were kept. Server-only until the game ends, then in the replay's index: not in the full view. */
  keyMoments: KeyMoment[] | null;
  /** Pages to store and delete, which the server takes after every input. Not in the full view. */
  chatOutbox: ChatOutbox;
}

/**
 * What a hunter is aiming at (hunters.ts): the Daedalus or a patrol ship in flight, by its room id. Players out in space
 * come with Mush auto-ejection (docs/plans/archive/patrol.md, "Later"; owner, 2026-10-28).
 */
/** A problem a player reported (reports.ts, #444, #330): a fire by its room, a breakdown by its equipment's id, or a broken door by its id. `by` is the reporter. */
export type Report =
  | { kind: "fire"; room: RoomId; by: PlayerId }
  | { kind: "equipment"; equipment: string; by: PlayerId }
  | { kind: "door"; door: DoorId; by: PlayerId };

/** A Fairy Ring (fairyRings.ts): its room, the creator's mind, and whether a Mush drew from it today. */
export type FairyRing = { room: RoomId; owner: PlayerId; tapped?: true };

export type HunterTarget = { kind: "ship" } | { kind: "patrol"; id: RoomId } | { kind: "hunter"; id: string };

/**
 * The kinds of hunter (owner, 2026-11-12, #388; eMush's `HunterEnum`). Permanent ids: what players see is in the
 * locales (`spider` is the Arack, `dice` the D1000).
 */
export const HUNTER_TYPES = ["hunter", "spider", "asteroid", "dice", "trax", "pirate_ship"] as const;
export type HunterType = (typeof HUNTER_TYPES)[number];

/**
 * A hunter (hunters.ts). `hitChance` (0 to 1) and `target` (null until it picks one) are never sent; only how many
 * hunters have a target is (`PlayerView.hunters.targeting`). `countdown` is the cycle changes left before an
 * asteroid hits the Daedalus or a pirate ship sends its boarders (null for every other kind, and for a pirate ship
 * once it has). Its kind, hp and countdown go
 * to the living in a turret room or flying a patrol ship.
 */
export interface Hunter {
  id: string;
  type: HunterType;
  hp: number;
  hitChance: number;
  target: HunterTarget | null;
  countdown: number | null;
  /**
   * What departed pirates left aboard it (a pirate ship; owner, 2026-12-06, hostiles/actions/depart.ts), as it will float
   * in space if it is shot down; absent when it holds nothing. Never sent.
   */
  loot?: SpaceDebris[];
}

/**
 * A shared planet's entry, with the id of the finder's planet it came from (never sent: it ties entries to planets), and
 * the reports of the expeditions that explored it (`ExpeditionReport.id`), published when each ended, oldest first
 * (owner, 2026-12-09, #676). Readers get their contents (`SharedPlanetView.reports`).
 */
export interface SharedPlanetState extends SharedPlanet {
  planet: string;
  reports: string[];
}

/** One sector's event in an expedition report. `sector` is a planet tag, or LANDING. */
export interface ExpeditionEvent {
  sector: string;
  kind: ExpeditionEventKind;
  /** Oxygen or fuel the ship gained, items found (on the Icarus Bay's floor), or the creature's strength. */
  amount?: number;
  /** The item type found (harvest, provision, artifact, starmap) or destroyed (lostItem). */
  item?: ItemTypeId;
  /** For a destroyed iTrackie (lostItem): the character it was named after (#916). */
  owner?: CharacterId;
  /** A fight's creature (`expedition.creatures`). */
  creature?: string;
  /** What a won fight brought back, by item type. */
  found?: { item: ItemTypeId; count: number }[];
  /** A fight: the crew's strength, grenades included, how many grenades were used up, and whether the crew won. */
  fight?: { strength: number; grenades: number; won: boolean };
  /** HP each member lost, after Survival, by character. */
  hurt?: { name: CharacterId; hp: number }[];
  /** Members who died here, by character. */
  died?: CharacterId[];
  /** Who got lost (lost), was found alive (found) or dead (foundDead), stayed in the Icarus without a spacesuit (noSpacesuit, old reports only), or turned back (uTurn), by character. */
  who?: CharacterId;
  /** An Accident the victim was spared by an item they carry (a rope), by character and item type. */
  avoided?: { name: CharacterId; item: ItemTypeId };
}

/** An expedition's report (expeditions.ts). `members` are body ids; `crew` the same members by character, for display. */
export interface ExpeditionReport {
  id: string;
  members: PlayerId[];
  crew: CharacterId[];
  planet: string;
  events: ExpeditionEvent[];
  /**
   * Members who got lost on the planet, by body id: how many of `events` each still sees, up to the line where they got
   * lost (owner, 2026-11-08, #357). A member found again by the same expedition sees it all.
   */
  lostAt?: Record<PlayerId, number>;
  /** The patrol ship that landed, by its room id, for a pilot's solo landing (owner, 2026-11-09, #359); absent for the Icarus. */
  ship?: RoomId;
}

/**
 * An expedition away (expeditions.ts), landed at takeoff: its report (`ExpeditionReport.id`), the planet (by id), the
 * sectors still to explore (indices, in order, drawn at takeoff), and when the next one happens (server ms). `carried`
 * is what each member set out with, by item id, for `deadKeepItems: false`. `sabotaged` once a Traitor aboard used
 * their Sabotage; `sabotageNext` until the sector it covers is resolved.
 */
export interface ActiveExpedition {
  report: string;
  planet: string;
  sectors: number[];
  nextAt: number;
  carried: Record<PlayerId, string[]>;
  /** A Traitor sabotaged it (owner, 2026-11-08, #358): once per expedition. Never sent. */
  sabotaged: boolean;
  /** The next sector is sabotaged (owner, 2026-11-17): it draws only negative events. Never sent. */
  sabotageNext: boolean;
  /** A Rebel used Divert on the next sector (owner, 2026-12-07): once per sector, cleared as each one resolves. Never sent. */
  diverted: boolean;
  /** Who sabotaged it: spared as the target of the sabotaged sector's event unless nobody else can be (owner, 2026-12-02). Never sent. */
  saboteur?: PlayerId;
  /**
   * Each member's HP as of the latest step (the landing, then each sector), by seat: what the crew sees of each other
   * (`PlayerView.expedition.hp`). Taken only as a step resolves (owner, 2026-11-19), so a loss between steps (hunger or a
   * disease at a cycle change, which only humans take) doesn't show until the next step.
   */
  hp: Record<PlayerId, number>;
  /**
   * The patrol ship that landed, by its room id, for a pilot's solo landing (owner, 2026-11-09, #359); null for the
   * Icarus. Its room is the craft the crew is in while away (`expeditionCraft`).
   */
  ship: RoomId | null;
  /**
   * Oxygen and fuel found so far (owner, 2026-12-01): held until the return, when they go into the ship's tanks if anyone
   * comes back with the crew, and lost otherwise. Never sent (the report has each find).
   */
  found: { oxygen: number; fuel: number };
}

/** A planet a player found. Its size is the number of sectors. */
export interface Planet {
  id: string;
  /** Generated; a proper noun, not translated. */
  name: string;
  /** Where it lies: no two planets on the ship share a direction and distance (in fuel). */
  direction: PlanetDirection;
  distance: number;
  /**
   * In a fixed shuffled order; `known` once an analysis revealed the sector. `explored` once an expedition explored it
   * (expeditions.ts): each sector is explored once. Never sent, not even to the finder (owner, 2026-10-31).
   */
  sectors: { tag: PlanetTag; known: boolean; explored?: true }[];
  /** Development only: the Superkube's Warp made it (kube.ts), and an expedition never marks its sectors explored. */
  inexhaustible?: true;
}

/** A door between two rooms (doors.ts, #330): the two room ids, sorted and joined with `|` (`doorId`). */
export type DoorId = string;

/** A door's stored state. A working door has no entry in `GameState.doors`. */
export interface DoorState {
  broken?: true;
}
