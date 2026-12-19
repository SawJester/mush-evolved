import type { Cheat } from "../cheats.ts";
import type { CharacterId } from "../characters.ts";
import type { Action, ChannelId, PlayerId, Role, RoomId, Seat, SeqRange } from "../types.ts";
import type { DiseaseTracker } from "../diseases.ts";
import type { PendingDisease } from "../fruits.ts";
import type { TitleId } from "../titles.ts";
import type { DeathCause } from "../death.ts";
import type { PlanetTag } from "../planets.ts";

export type ResourceId = "eng" | "exp" | "comp" | "garden" | "core" | "shoot" | "cook" | "heal" | "pilgred";

/**
 * Why glory was earned: the original's `glory_event` id where one exists. Each glory story adds the causes it wires up
 * (#354), with its numbers in `GameConfig.glory`.
 */
export type GloryCause = "CYCLE_HUMAN" | "INFECT" | "NEW_MUSH" | "HUMAN_DEAD" | "CHUN_DEAD" | "MUSHICIDE" | "MUSH_CURED"
  | "RESEARCH_SMALL" | "RESEARCH_STANDARD" | "RESEARCH_BRILLIANT" | "SOL_CONTACT" | "NEW_PLANET" | "EXPEDITION" | "DAEDALUS_DEFENDER" | "REBEL_WOLF" | "NICE_SURGERY"
  | "REPAIR" | "HULL_REPAIR" | "FIRE_PUT_OUT" | "HEAL_OTHER" | "HULL_LOST" | "SABOTAGE" | "GREEN_JELLY" | "SPORE_EXTRACTED" | "DOOR_SABOTAGE"
  | "EXPEDITION_SABOTAGE" | "MASS_MUSHIFICATION" | "FIRE_CASCADE" | "DISEASE_CASCADE"
  | "CHUN_LIVES" | "PRECIOUS_BODY" | "MUSH_SPECIALIST" | "PILGRED_MOTHER" | "PILGRED_MOTHER_DONE" | "MAGELLAN_ARK" | "NATURALIST" | "ROBOTIC_GRAAL"
  | "REBEL_CONTACT" | "LOOKING_FOR_KIVANC" | "PLANET_SEARCHER" | "PLANET_FINDER" | "FAST_FORWARD" | "HUNTER_NEMESIS" | "EXPLORATOR"
  | "PSYCHOPAT" | "MUSH_FEAR" | "AMBITIOUS" | "PRETTY_COOK" | "ALIEN_FRIEND" | "TR_ANATHEM"
  | "RETURN_TO_SOL" | "SOL_MUSH_INTRUDER" | "SOL_MUSH_INVASION" | "MUSH_VICTORY" | "EDEN_AT_LEAST" | "EDEN_ONE_MAN" | "EDEN_SEXY"
  | "EDEN_CAT" | "EDEN_NO_CAT" | "EDEN_MUSH_CAT" | "EDEN_MICROBES" | "EDEN_ALIEN_PLANT" | "EDEN_ALIEN_PLANT_PLUS" | "EDEN_ENGINEERS"
  | "EDEN_BIOLOGISTS" | "PREGNANT_IN_EDEN" | "EDEN_PREGNANT" | "EDEN_COMPUTED" | "EDEN_MUSH_INTRUDER";

/** How many gains of one cause, and their points. */
export interface GloryTally {
  n: number;
  points: number;
  /** Points folded in from `PlayerGlory.sealed` at the end (`settleGlory`), so the end screen can mark them (#550). */
  sealed?: number;
}

/** A mind's glory (glory.ts). */
export interface PlayerGlory {
  /** The real score: the gains of the player's current team; sealed gains excluded until the end. */
  score: number;
  /** The human ledger: every unsealed human (or both) gain, whatever the role. A single running total, never broken down. */
  asHuman: number;
  /** `score`'s totals per cause (not a list of every gain). Never holds a human-ledger-only gain. */
  byCause: Partial<Record<GloryCause, GloryTally>>;
  /** Real-score gains hidden until the end, when `settleGlory` folds them into `score` and `byCause`. */
  sealed: Partial<Record<GloryCause, { n: number; points: number }>>;
}

/**
 * Per-mind gameplay statistic id (`PlayerState.stats`, stats.ts, #564/#566): v1 Core catalog.
 */
export type StatId =
  // Movement, Time & Resources
  | "rooms_moved"
  | "ap_spent"
  | "mp_spent"
  | "cycles_survived"
  | "cycles_slept"
  | "actions_performed"
  | "actions_failed"
  // Food, Drink & Hygiene
  | "rations_eaten"
  | "coffees_drunk"
  | "meals_cooked"
  | "showers_taken"
  | "spiked_food_eaten"
  // Health & Medical
  | "hp_lost"
  | "hp_healed"
  | "heals_given"
  | "diseases_treated"
  | "surgeries_performed"
  | "diseases_caught"
  | "injuries_sustained"
  | "disorders_gained"
  // Engineering, Maintenance & Fire
  | "repairs_completed"
  | "hull_repaired"
  | "fires_extinguished"
  | "fires_started"
  | "fuel_injected"
  // Science, Research, Projects, PILGRED & Botany
  | "research_progress_added"
  | "research_completed"
  | "projects_progress_added"
  | "projects_completed"
  | "pilgred_progress_added"
  | "pilgred_repaired"
  | "plants_watered"
  // Navigation, Space Combat & Expeditions
  | "planets_scanned"
  | "planets_analyzed"
  | "sectors_explored"
  | "expeditions_joined"
  | "hunters_killed"
  | "asteroids_destroyed"
  | "patrol_takeoffs"
  // Social & Chat
  | "chat_messages_total"
  | "jokes_told"
  | "comforts_given"
  // Combat & Security
  | "damage_dealt_to_crew"
  | "humans_killed"
  | "mush_killed"
  | "hostiles_killed"
  // Mush
  | "spores_extracted"
  | "spores_placed"
  | "conversions"
  | "sabotages"
  | "secret_actions_leaked";

/** Multi-player per-mind stats whose ship-wide counterpart is recorded once per event under its own id. */
export type MultiPlayerStatId = "sectors_explored" | "expeditions_joined";

/** Pure ship-wide v1 Core stats (#564): tracked on `GameState.shipStats`, never on a single player. */
export type PureShipStatId =
  | "total_cycles"
  | "total_days"
  | "hull_lost_total"
  | "lowest_hull_reached"
  | "lowest_oxygen_reached"
  | "lowest_fuel_reached"
  | "cycles_at_zero_oxygen"
  | "hunters_arrived"
  | "hunters_destroyed"
  | "hunters_escaped"
  | "asteroids_arrived"
  | "asteroids_hit"
  | "asteroids_escaped"
  | "incidents_occurred"
  | "jumps_completed"
  | "planets_orbited"
  | "ship_sectors_explored"
  | "expeditions_launched"
  | "expeditions_lost_or_stranded"
  | "patrol_ships_lost"
  | "icarus_lost"
  | "humans_survived"
  | "mush_survived"
  | "total_deaths"
  | "total_conversions"
  | "total_mush_cured"
  | "fruits_harvested";

/**
 * Ship-wide gameplay statistic id (`GameState.shipStats`, stats.ts, #564/#566): every single-player per-mind stat
 * plus the pure ship-wide v1 Core stats.
 */
export type ShipStatId = Exclude<StatId, MultiPlayerStatId> | PureShipStatId;

/** Inactive, then super inactive (inactivity.ts, #145). */
export type Inactivity = "inactive" | "super_inactive";

export interface ActionInProgress {
  action: Action;
  since: number;
  until: number;
}

/** How far modifiers moved an action's price (`Action.adjustment`), recorded when it was queued. */
export interface CostAdjustment {
  ap: number;
  mp: number;
}

/**
 * A queued action and the modifier adjustment its price had when the player queued it. If the adjustment is
 * different when its turn comes (Ian walked in), it is cancelled rather than charging a surprise (owner, 2026-10-18).
 */
export interface QueuedAction {
  action: Action;
  adjustment: CostAdjustment;
}

/**
 * Where someone stands in their room (spot.ts): a floor cell of the room's layout (sitting on the chair there, if
 * `sitting`), in front of the door from the room `door` (they came in by it and haven't walked off), or at the
 * terminal `equipment` while its window is open (#192): on its chair number `chair` (`ShipRoom` equipment's `chairs`),
 * or standing at it when every chair is taken or it has none, at its standing place `stand` (0 when left out; the
 * client maps it to one of the cells around the terminal, so people standing at one don't overlap). `kind` tells them apart, as every union in the stored
 * state has a discriminant (#384). A cell spot's `facing` is the way they last stepped, along a grid axis (left out when
 * the walk sending it had no step, or before facings were kept): the client draws them turned that way when it first
 * sees them there (after a reload, or coming into the room), instead of the default.
 */
/** A way along the room's grid: +x is down-right on screen, +y down-left (the iso view's `gridToPx`). */
export type SpotFacing = "+x" | "-x" | "+y" | "-y";

export type Spot =
  | { kind: "cell"; x: number; y: number; sitting?: true; facing?: SpotFacing }
  | { kind: "door"; door: RoomId }
  | { kind: "occupancy"; equipment: string; chair?: number; stand?: number };

/**
 * Where a dead player's view of their death room froze (`killPlayer` in death.ts; owner, 2026-12-05, #605):
 * the room they died in, the next log id right after the death line (`id < log`), and the death room's chat count
 * at death (`seq < chat`). Never sent, not even to the owner.
 */
export interface DeathCutoff {
  room: RoomId;
  log: number;
  chat: number;
}

export interface PlayerState extends Seat {
  /**
   * The seat (the player: account, seat token, bot) playing this body, by the id of the body it started in. Equal to
   * `id` until a Mush's Transfer swaps two bodies' minds (body_transfer.ts); the server resolves tokens through it
   * (`bodyOf`). Never sent.
   */
  mind: PlayerId;
  /** The Mush in this mind has used Transfer (one use per game); moves with the mind. Never sent. */
  transferUsed?: true;
  /** The Mush in this mind has used Epigenetics (one use per game); moves with the mind. Never sent. */
  epigeneticsUsed?: true;
  /** The Mush in this mind has used Mass Mouldering (one use per game); moves with the mind. Never sent. */
  massMoulderingUsed?: true;
  /** The Mush in this mind has grown its Fairy Ring (Mycelium Spirit, one per mind); moves with the mind. Never sent. */
  fairyRingUsed?: true;
  /** This body used Apprenticeship (the copy replaced Apprentice), so Apprentice can't be picked again. Your own view only; stays with the body. */
  apprenticeUsed?: true;
  /** This body used Eureka moment (become_genius), once per game. Your own view only; stays with the body. */
  geniusUsed?: true;
  /** This body used Ceasefire (ceasefire), once per game. Your own view only; stays with the body. */
  ceasefireUsed?: true;
  /** The room of the Ceasefire this body started, while it may still be active (end_ceasefire.ts); cleared when it ends. Your own view only; stays with the body. */
  ceasefireRoom?: RoomId;
  /** This body has already claimed the one-time morale bonus from caressing Schrödinger (actions/caress.ts). Your own view only; stays with the body. */
  caressedCat?: true;
  /**
   * Set on a Transfer's victim, in their new body: the character who took their old body, for the pop-up they must
   * acknowledge (`acknowledgeTransfer`). Your own view only.
   */
  bodyTakenBy?: CharacterId;
  /**
   * Set when this mind becomes Mush, chosen at the start (`selectMush`, or `createGame` without pre-selection) or
   * converted (`convert`), for the pop-up explaining its goal, until acknowledged
   * (`acknowledgeConversion`) or cured. Your own view only.
   */
  convertedNotice?: true;
  /**
   * The last general announcement (`Announcement.id`) this mind saw the pop-up of, or posted (announcement.ts, #393).
   * Follows the mind on a Transfer. Your own view only.
   */
  announcementSeen?: number;
  role: Role;
  /** Mush chosen at the start ("alpha"; later infections are "beta"). Counted in the crew bar while alive (owner, 2026-11-29). */
  alpha: boolean;
  room: RoomId;
  /** Where you stand in `room` (spot.ts). Unset until you walk or move: the client spreads such people out. Public to your room (`OtherPlayerView.spot`). */
  spot?: Spot;
  /** The room whose door you came in by (spot.ts `arrive`); unset if you came another way. Only a guardian in your room reads it (guard.ts). Never sent. */
  enteredFrom?: RoomId;
  /** Server time (ms) when this body entered its current room; unset until its first room change (wheelchair.ts). Never sent. */
  enteredRoomAt?: number;
  ap: number;
  maxAp: number;
  /** The bed (equipment id) you are lying in, while you have the `lying_down` modifier. Public to your room (`OtherPlayerView.lying`). */
  lyingIn?: string;
  /** The cycle the player lay down in, while lying down (Lethargy counts from it). Never sent. */
  lyingSince?: number;
  /** Cold Blooded's stacks while the `cold_blooded` status is on (modifiers/skills/cold_blood.ts). Yours only. */
  coldBloodStacks?: number;
  /** Independent's stacks, one per cycle spent alone (modifiers/skills/unconcerned.ts); the `independent` status while above 0. Yours only. */
  independentStacks?: number;
  /** An Independent holder has shared a room with another living player since the last cycle change (unconcerned.ts). Yours only. */
  metThisCycle?: true;
  /**
   * Aboard the docked Icarus (actions/board_icarus.ts, #469): you stay in the Icarus Bay until takeoff moves the crew
   * into the craft. Public to your room (`OtherPlayerView.boarded`).
   */
  boardedIcarus?: true;
  /** A Mush aboard the docked Icarus chose to keep their critical items at takeoff (critical.ts, #517). In their own view only. */
  keepsCritical?: true;
  /**
   * Expo Plan (expoPlan.ts, actions/expo_plan.ts): per U-turn, Traitor or Rebel skill, the sectors on which its expedition
   * action is used automatically. Kept until changed; an empty list is removed. In your own view only.
   */
  expoPlans?: Partial<Record<"fast_backward" | "traitor" | "rebel", PlanetTag[]>>;
  /** Who is pushing your wheelchair (accommodate.ts). Public to your room (`OtherPlayerView.pushedBy`, the `accommodated` status). */
  pushedBy?: PlayerId;
  /** The Persecutor whose Anathema made this player an Outcast (anathema.ts). Never sent; the public `outcast` status is. */
  outcastBy?: PlayerId;
  /** The Bodyguard protecting this player (actions/protect.ts). Public to the room (`OtherPlayerView.protectedBy`, the `protected` status). */
  protectedBy?: PlayerId;
  /** A Politician's coup is pending: they take this title at the next cycle change if still eligible (coup.ts). Sent to its owner only. */
  coupPending?: TitleId;
  /**
   * When this player was last connected (server ms; inactivity.ts, reported by the server's `seen` input). Unset until
   * the rules first hear of them. Moves with the mind in a Transfer (`MIND_FIELDS`, mind.ts). Never sent.
   */
  lastSeenAt?: number;
  /**
   * Unset while active (inactivity.ts). Stays with the body in a Transfer. The field is never sent; the public
   * `inactive` and `super_inactive` statuses are.
   */
  inactivity?: Inactivity;
  /**
   * Set with `inactivity`: the first cycle this player was already inactive at its start (inactivity.ts). Going
   * inactive at a cycle change gives that cycle; going inactive partway through one gives the next. Pre-selection's
   * kick (#714, preselection.ts `kickInactive`) reads it. Cleared with `inactivity`. Never sent.
   */
  inactiveFrom?: number;
  /**
   * Its player left the ship during pre-selection (#529, preselection.ts `leaveShip`): nobody plays the body until a
   * joiner picks its character and takes it over. One left at selection stays unclaimed for good. Public: the
   * `unclaimed` status and `OtherPlayerView.unclaimed`.
   */
  unclaimed?: true;
  /** True once the Motivator has given today's Boring speech (speech.ts); cleared at day start. Never sent. */
  boringToday?: boolean;
  /** The Fertile skill's free spore extraction was used today (reset each day; moves with the mind in a Transfer). */
  fertileToday?: boolean;
  /** The Doorman skill's free door sabotage was used today (reset each day; moves with the mind in a Transfer). */
  doormanToday?: boolean;
  /** True once this player has chitchatted with a Confident today (chitchat.ts); cleared at day start. Never sent. */
  chitchatToday?: boolean;
  /** True once this Optimist has told today's joke (actions/tell_joke.ts); cleared at day start. Sent to the owner only. */
  jokeToldToday?: boolean;
  /** True once this player has showered today (shower.ts); only Aquaphobia reads it. Cleared at day start. Never sent to others. */
  showeredToday?: boolean;
  /** Pyromania: cycle changes left in the compulsion to start a fire (modifiers/status/disorder/pyromania_disorder.ts). Own view only. */
  compelledCycles?: number;
  /** Pyromania: cycle changes left in the hidden grace after a compulsion, with no roll. Never sent, not even to the owner. */
  compulsionGrace?: number;
  /** True once the Torturer has interrogated someone today (interrogate.ts); cleared at day start. Never sent. */
  interrogatedToday?: boolean;
  /** True once this Defacer has cleared a room's logs today (actions/delog.ts); cleared at day start; moves with the mind in a Transfer. Sent to the owner only. */
  delogToday?: boolean;
  /** The storage rooms this Scrapper has snooped in today (snoop.ts); cleared at day start. Sent to the owner only. */
  snoopedToday?: string[];
  /** True once this character has checked their spores on the MycoScan today (check_spores.ts); cleared at day start; stays with the body. Sent to the owner only. */
  mycoscannedToday?: boolean;
  /** True once this character has tried to contact Sol today (actions/contact_sol.ts); cleared at day start; stays with the body in a Transfer. Sent to the owner only. */
  solTriedToday?: boolean;
  /** The day this character last got Listen's morale at the jukebox (actions/listen_jukebox.ts): once a day, so no reset is needed; stays with the body. Sent to the owner only. */
  jukeboxDay?: number;
  /** The cycle this character last took a drug (actions/consume.ts): one drug per cycle, Mush included, so no reset is needed; stays with the body. Sent to the owner only. */
  drugCycle?: number;
  /** True once this player has changed NERON's CPU priority today (bios.ts); cleared at day start. Sent to the owner only. */
  cpuPriorityChangedToday: boolean;
  /**
   * Damaged or Destroyed Ears (owner, 2026-11-17): the messages, by channel and position, other players posted while this
   * body was deaf (`pushChat`). They are never sent to it, even after it is cured (`heardBy` in chat.ts), and don't count
   * as unread. The owner gets its own, for readable channels, as `PlayerView.chatUnheard`.
   */
  unheard?: Partial<Record<ChannelId, SeqRange[]>>;
  /**
   * Positions (`seq`) of the last `MAX_MENTIONS` messages in each channel that mentioned this character (`@username`,
   * mentions.ts, #636) while they could read and hear the message. Belongs to the body (stays on Transfer). Filtered by
   * `readableFrom` and sent only to the owner as `you.mentions`.
   */
  chatMentions?: Partial<Record<ChannelId, number[]>>;
  /**
   * The cycle (`GameState.cycle`) this body last posted `@everyone` where it alerts (#639): one per cycle across every
   * channel. Belongs to the body, so a Radio Piracy "Post as" uses the target's. Absent until the first.
   */
  everyoneCycle?: number;
  /**
   * This hacker's Radio Piracy hack (radioPiracy.ts; owner, 2026-11-18): whose iTrackie it sits on, and each channel's
   * message count when it was placed (`GameState.chatSeq` then), so the hacker reads only what came after. Ended by the
   * target's factory reset, the next hack, either one's death, or the hacker's Transfer. Stays with the body (the
   * Transfer that would move it ends it). Never sent, not even to its owner: the view carries `radioHack` instead.
   */
  radioHack?: RadioHack;
  /** Frozen cutoff for the room this player died in (death.ts, #605). Never sent, not even to the owner. */
  deathCutoff?: DeathCutoff;
  /** True once this hacker has placed a Radio Piracy hack today; cleared at day start; moves with the mind. Sent to the owner only. */
  radioHackToday?: boolean;
  /** Equipment ids in the current room hacked with a hacker kit (actions/hack.ts); cleared on leaving the room. Sent to the owner only. */
  hackedEquipment?: string[];
  /**
   * This body's recent actions, oldest first (history.ts): action types only, capped. It stays with the body in a
   * Transfer (owner, 2026-10-24). Never sent, not even to the owner; Interrogate and Chitchat reveal parts of it.
   */
  history: string[];
  /**
   * How many log lines this body has ever been able to see (log.ts `seesLine`), counted as each is written, aged-out
   * and pruned ones included (#365). A Transfer starts it over for both bodies (`swapMinds`), so a new occupant learns
   * nothing about what the body saw before. Sent in
   * your own view as `PlayerView.logSeen`, so the client can tell new lines once the window drops old ones.
   */
  logSeen: number;
  /**
   * Non-public log lines (`visibleTo !== "all"`) this body has been able to see, used as the next `privateSeq` for
   * this body. Reset by `startLogSeen` on Transfer so a new mind never learns how many pruned private lines the body saw.
   */
  privateLogSeq: number;
  /**
   * Who has offered to push your wheelchair, for you to accept, and the server time (ms) each offer expires. Your
   * own view only (the offers themselves are in the room log).
   */
  accommodationOffers?: { by: PlayerId; until: number }[];
  /** Movement points. Start at 0; topped up by converting AP when moving. */
  mp: number;
  maxMp: number;
  /** Health points. Private: only in your own view. Nothing changes them yet. */
  hp: number;
  maxHp: number;
  /** Morale points. Private: only in your own view. Lose `moralePerDay` at the end of each day. */
  morale: number;
  maxMorale: number;
  /** Sanity (sanity.ts): starts at `config.sanity.start`, never below 0, lost when humans die. Private: only in your own view; stays with the body. */
  sanity: number;
  /** Saw a human die in their room since the last cycle change: rolls for a disorder at the next one (sanity.ts). Own view only. */
  witnessedDeath?: true;
  /** Dealt a human a fatal blow since the last cycle change: rolls for a disorder at the next one (sanity.ts). Own view only. */
  killedHuman?: true;
  /** Satiety (humans only; Mush stay at 0 and never get hungry). Never below 0. Private: only in your own view. */
  satiety: number;
  /** The cycle satiety last reached 0 (or the game began at 0); null while satiety is above 0 or for Mush. Counts toward hunger. */
  satietyZeroSince: number | null;
  /** Stored status effects (statuses.ts); full belly and hungry are derived from satiety, so only `dirty` is stored for now. */
  statuses: string[];
  /** Disease Trackers, these store the progress of a disease healing */
  diseaseTrackers: DiseaseTracker[];
  /** First cycle the player is no longer immune to infection (`antic_perfume` or fruit `resistance`); unset or past means not immune. Private: your own view only, as the `immune` status. */
  immuneUntil?: number;
  /** First cycle the player is no longer in a coma (`state.cycle < comaUntil`, RFS vaccination, #489). Stays with the body on Transfer; never sent (public `coma` status is). */
  comaUntil?: number;
  /** Log entry ids written while this body was comatose (#489): permanently hidden even after waking (`log.ts`). Stays with the body on Transfer; never sent. */
  missedLogs?: SeqRange[];
  /** Last cycle (`next.cycle <= treatDiseaseUntil`) a fruit's Treat Disease buff still accelerates disease recovery. Private: your own view only, as the `treat_disease` status. */
  treatDiseaseUntil?: number;
  /** First cycle a fruit's Energize buff is over (`state.cycle < energizeUntil`). Private: your own view only, as the `energize` status. */
  energizeUntil?: number;
  /** First cycle a fruit's Perception buff is over (`state.cycle < perceptionUntil`). Private: your own view only, as the `perception` status. */
  perceptionUntil?: number;
  /** Disease id -> first cycle the player can catch it again, after it wore off naturally (`diseaseTrackerCycleChange`; owner, 2026-12-02). Never sent. */
  diseaseImmunity?: Record<string, number>;
  /** Delayed diseases rolled on eating an alien fruit, triggering at `atCycle` (`diseaseTrackerCycleChange`). Never sent to anyone. */
  pendingDiseases?: PendingDisease[];
  /** Spores this player carries. Only Mush ever gain any; visible in your own view only (teammates' counts will be shown to Mush later). */
  spores: number;
  /**
   * This mind's glory (glory.ts, #542): changed only by `grantGlory` and `settleGlory`. Moves with the mind in a
   * Transfer (`MIND_FIELDS`). `score` and `asHuman` reach your own view only (null while blind); `byCause` and
   * `sealed` no view while playing; everyone's `score` and `byCause` reach every view in `crew` once ended. `asHuman`
   * is never revealed to others.
   */
  glory: PlayerGlory;
  /**
   * This mind's gameplay statistics (stats.ts, #565): sparse map (untouched keys omitted), changed only by
   * `recordStat`. Moves with the mind in a Transfer (`MIND_FIELDS`). Stripped from every view while playing;
   * revealed on every `crew` entry once `phase === "ended"`.
   */
  stats: Partial<Record<StatId, number>>;
  /** Extra point counters (resources.ts). Private: only in your own view. Nothing earns or spends them yet. */
  resources: Record<ResourceId, number>;
  /**
   * Ids of active rule modifiers (from items, skills, statuses). Resolved
   * against the registry in modifiers.ts; state holds ids only so it stays JSON.
   */
  modifiers: string[];
  /**
   * Skill ids in the player's human skill slots (SKILL_SLOTS). Each is a modifier id in
   * modifiers.ts. Picked for good with the `pick_skill` action. Roommates see them in `OtherPlayerView.skills`.
   */
  skills: string[];
  /** The skill in the book slot (the fourth), learned for good from a skill book (`read_book`). Unset until then. Roommates see it in `OtherPlayerView.bookSkill`. */
  bookSkill?: string;
  /**
   * Mush skill ids in the Mush skill slots (MUSH_SKILL_SLOTS), picked for good with `pick_skill` while Mush. Each is a
   * modifier id too. Visible to yourself (`you.mushSkills`) and to living Mush in the same room (`OtherPlayerView.mushSkills`), never to humans or Mush elsewhere.
   */
  mushSkills: string[];
  alive: boolean;
  /**
   * How they died (#416): the cause of the first death, set by `killPlayer`; unset while alive, and for anyone who died
   * before the field existed. Never sent while the game runs, not even to them; only `CrewReveal` carries it, once ended.
   */
  deathCause?: DeathCause;
  /** Finished acting for this cycle. */
  ready: boolean;
  /**
   * The timed action under way (queue.ts), from `since` to `until` in server ms. Roommates see only its bar, and only
   * when its log entry could reach them (`OtherPlayerView.busy`); the action itself is in your own view only.
   */
  current: (ActionInProgress & QueuedAction) | null;
  /** Actions waiting behind `current`, oldest first, at most `config.action.queueCap`. Your own view only. */
  queue: QueuedAction[];
  /** Development cheats switched on (cheats.ts). Always empty unless the server allows cheats. Only in your own view. */
  cheats: Cheat[];
  /** Development cheat: overrides ACTOPI for what this player sees only. The game's ACTOPI is unchanged. */
}


/** A Radio Piracy hack (`PlayerState.radioHack`). */
export interface RadioHack {
  /** The hacked body. */
  target: PlayerId;
  /** Each channel's message count when the hack was placed; a channel missing here had none. */
  chatSeq: Partial<Record<ChannelId, number>>;
}
