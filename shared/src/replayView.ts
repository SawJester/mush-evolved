// What the replay page needs from a finished game's history (#367), kept out of
// components (architecture rule 3): the all-seeing view, the event marks a playback stops on, the step that wrote a
// line, and who plays whom.
//
// THIS MODULE SHOWS EVERY HIDDEN THING BY DESIGN. It runs only on a full view, which leaves the server only for an
// ended game through the replay route (fullView.ts). Only the replay page may import it: Biome forbids it in
// `server/src`. The one exception is publicSpectator.ts (#844), which builds a running game's delayed public view from
// `roomViewFor` with all-seeing off. `Reveal` is its own type rather than new optional fields on
// `PlayerView` (owner, 2026-11-05) for the same reason: the live game builds `PlayerView`, and a field there could one
// day be filled by mistake.
//
// Log and chat are streams (plan, "Prerequisites"): entries leave the front (a trim, a sealed chat page) while new
// ones append at the end, so everything here keys entries by id, never by position or length.

import { actionVisibility } from "./actions.ts";
import { isNinja } from "./actions/ninja.ts";
import { chatPageOf, heardBy, isRoomChannel, roomChannel, roomFromChannel, type ChatSearchFilter } from "./chat.ts";
import { canSeeChat, CHAT_SEARCH_HITS, chatMatcher, matchesChat, type SearchableChat } from "./chatSearch.ts";
import type { CharacterId } from "./characters.ts";
import { rebelStatuses } from "./comms.ts";
import { runningMinigameView } from "./minigames.ts";
import { publicConfigView } from "./config.ts";
import { isCurseId } from "./curses.ts";
import { hasMushDied } from "./death.ts";
import { ALL_EQUIPMENT_SIGHT, equipmentSightFor, projectEquipment, PUBLIC_EQUIPMENT_SIGHT } from "./equipmentView.ts";
import { expeditionReturnAt, maxCrew } from "./expeditions.ts";
import { clone, dayOf } from "./helpers.ts";
import { huntersView } from "./hunters.ts";
import { ALL_ITEM_SIGHT, PUBLIC_ITEM_SIGHT } from "./itemView.ts";
import { activitySeen, inLogWindow, privateLogWindow, seesLine } from "./log.ts";
import { withItemsFrozen } from "./modifiers.ts";
import { navigationView, orbitName } from "./navigation.ts";
import { isSpacePlace, lostSeen } from "./patrol.ts";
import { isPilgredRepaired } from "./pilgred.ts";
import { plansView } from "./plans.ts";
import { PROJECT_COMPLETE } from "./projects.ts";
import { perspective, stateOfFull, type FullView } from "./fullView.ts";
import { bodyOf } from "./mind.ts";
import { inReadableBounds, readableFrom, type ReadableBounds } from "./radioPiracy.ts";
import type { ReplayIndex } from "./replayChunks.ts";
import { alertsFor, brokenDoors, doorsDetected, fireReported } from "./reports.ts";
import { RESEARCH_COMPLETE } from "./research.ts";
import { emptyResources } from "./resources.ts";
import { messageView, sharedPlanetsView, threadsView } from "./rules.ts";
import { sharedPlantsView } from "./sharedPlants.ts";
import { sharedPilgredView } from "./sharedPilgred.ts";
import { retiredProjects } from "./projectEffects.ts";
import { sharedProjectsView } from "./sharedProjects.ts";
import { finalTrackersView } from "./finalTrackers.ts";
import { humansLeftView } from "./humansLeft.ts";
import { shipView } from "./ship.ts";
import { type SeatName, type SeatNames, seatNameOf, withCrewNames } from "./finishedGames.ts";
import { deathKnown, livingAlphaMushSeen, otherPlayerView, placePeople, seemingAlive, publicLogLine, roomContentsView, type Sight } from "./sight.ts";
import { titlesView } from "./titles.ts";
import { crewRevealView } from "./victory.ts";
import { readFrame, type HistoryFrame } from "./viewHistory.ts";
import {
  ANNOUNCEMENTS_CHANNEL,
  CHAT_CHANNELS,
  GRAVEYARD_CHANNEL,
  MUSH_CHANNEL,
  type ChannelId,
  type ChatMessage,
  type GameState,
  type ItemView,
  type LogEntry,
  type PlayerId,
  type PlayerState,
  type RadioHack,
  type RoomId,
  type SeatView,
  type Spot,
  type YouView,
} from "./types.ts";

// ---- Streams ----------------------------------------------------------------

/** Every log line and chat message seen so far, by id (ascending). The full view may have dropped older ones. */
export interface Streams {
  log: LogEntry[];
  chat: ChatMessage[];
}

/** The streams as one full view holds them. */
export function streamsOf(full: Readonly<FullView>): Streams {
  return { log: [...full.log], chat: [...full.chat] };
}

/**
 * `earlier` plus what `full` holds, by id: entries `full` dropped are kept, and where both hold an entry, `full`'s
 * wins. Chat keeps its text as typed; `revealFor` draws the frame's ticks (`chatMarks`). Give it the frames in order.
 * `full` may also be another `Streams`, to join two runs of frames.
 */
export function mergeStreams(earlier: Readonly<Streams>, full: Readonly<Pick<FullView, "log" | "chat">>): Streams {
  return { log: mergeById(earlier.log, full.log), chat: mergeById(earlier.chat, full.chat) };
}

function mergeById<T extends { id: number }>(earlier: readonly T[], now: readonly T[]): T[] {
  const byId = new Map<number, T>();
  for (const e of earlier) byId.set(e.id, e);
  for (const e of now) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

// ---- All-seeing --------------------------------------------------------------

/** One body's hidden side, as its own player saw it, plus what even they didn't (contamination). */
export interface SeatReveal {
  /** The seat (mind) playing the body at this frame. */
  seat: PlayerId;
  /** The body's own `you`: role, alpha, spores, HP, morale, AP, MP and the rest. */
  you: YouView;
  /** Every status, private ones included. */
  statuses: string[];
  /** Badge counts for this seat's fixed-duration timed statuses and stacking statuses. */
  statusCounts: SeatView["statusCounts"];
  /** This seat's disorders currently calmed. */
  calmedStatuses: SeatView["calmedStatuses"];
  inventory: ItemView[];
  /** Its own caps and inventory size (its `PlayerView`'s), for drawing its bars and slots. */
  max: { hp: number; morale: number; ap: number; mp: number };
  inventorySlots: number;
  /**
   * The account's current name, as the end screen shows it. A replay may show it (owner, 2026-11-05): hiding names
   * matters only while a game runs. The frames hold none (#968): `withSeatNames` puts it in, and it is missing until
   * the game's summary has loaded.
   */
  name?: string | null;
  /** The account no longer exists. */
  deleted?: true;
  isBot: boolean;
  /** Hidden from its owner in the live game; 0 for a Mush or a clean human. */
  contamination: number;
}

/** What all-seeing shows that a `PlayerView` has no field for. Only the replay page builds or reads one. */
export interface Reveal {
  /** By body id (the id `PlayerView.players` and `you` use). */
  seats: Record<PlayerId, SeatReveal>;
  /**
   * Who saw a line or message that wasn't public, by its id, as body ids: a log line's `visibleTo`, and a message's
   * channel members (a private channel's members at this frame, or the Mush for the Mush channel). Missing for public
   * ones, and for a message whose private channel no longer exists.
   */
  seenBy: { log: Record<number, PlayerId[]>; chat: Record<number, PlayerId[]> };
}

/**
 * All-seeing channel, chat, plans, threads and shared-tracker projection for `rooms` at `full`, shared by `revealFor`
 * and room-camera replay views (#652, #725). Includes every channel and message, even those a body couldn't hear.
 */
export function allSeeingChat(
  full: Readonly<FullView>,
  rooms: readonly RoomId[],
  streams: Readonly<Streams> = streamsOf(full),
): Pick<
  SeatView,
  "chat" | "chatCounts" | "readChannels" | "privateChannels" | "plans" | "threads" | "sharedPlanets" | "sharedPlants" | "sharedPilgred" | "sharedProjects"
> {
  const readChannels: ChannelId[] = [
    ...rooms.map((room) => roomChannel(room)),
    ...CHAT_CHANNELS,
    ANNOUNCEMENTS_CHANNEL,
    ...full.threads.map((t) => t.id),
    ...full.sharedPlanets.map((s) => s.id),
    MUSH_CHANNEL,
    GRAVEYARD_CHANNEL,
    ...full.channels.map((c) => c.id),
  ];
  // Every message, those the followed body couldn't hear (Damaged or Destroyed Ears) included (owner, 2026-11-17).
  return {
    // The text as typed, with the ticks of this frame (chatMarks).
    chat: streams.chat.map((m) => messageView(m, full.chatMarks, true)),
    chatCounts: Object.fromEntries(
      readChannels.flatMap((c) => {
        const count = full.chatSeq[c] ?? 0;
        return count > 0 ? [[c, count]] : [];
      }),
    ),
    readChannels,
    privateChannels: full.channels.map((c) => ({ ...c, members: [...c.members] })),
    plans: plansView(full, readChannels),
    threads: threadsView(full),
    sharedPlanets: sharedPlanetsView(full, null),
    sharedPlants: sharedPlantsView(full),
    sharedPilgred: sharedPilgredView(full),
    sharedProjects: sharedProjectsView(full),
  };
}

/**
 * The all-seeing mode, following `followSeat` (a mind): its own view (`perspective`) with every hidden line of its
 * room (and of one it watches) added, its own lines from elsewhere, every channel with all its messages (those the followed body couldn't hear
 * included), and no log window. `streams` are the
 * lines and messages seen from the start of the game up to this frame (`mergeStreams`); without them, only what `full`
 * still holds. Throws as `perspective` does.
 */
export function revealFor(full: Readonly<FullView>, followSeat: PlayerId, streams: Readonly<Streams> = streamsOf(full)): { view: SeatView; reveal: Reveal } {
  const own = perspective(full, followSeat);
  const body = full.players.find((p) => p.mind === followSeat)!;
  const shown = new Set(own.log.map((e) => e.id));
  // Theirs, and the one they watch through a camera (#713).
  const rooms = [body.room, ...(own.watching ? [own.watching.room] : [])];
  const log = streams.log.filter(
    (e) => shown.has(e.id) || (e.room !== undefined && rooms.includes(e.room)) || (e.visibleTo !== "all" && e.visibleTo.includes(body.id)) || (e.room === undefined && e.visibleTo === "all"),
  );
  const state = stateOfFull(full);
  const running = runningMinigameView(state, body, { allSeeing: true });
  // What the followed body sees of a room's equipment, but with every death known.
  const equipmentIn = (room: RoomId, seen: SeatView["roomEquipment"]) =>
    (state.equipment[room] ?? []).filter((e) => seen.some((s) => s.id === e.id)).map((e) => projectEquipment(state, e, { ...equipmentSightFor(body), deaths: true }));
  const view: SeatView = {
    ...own,
    ...allSeeingPeople(full, own),
    // The truth on these, even while the followed body doesn't know of a death (#466). Someone in a coma senses none.
    ...(own.titles.length > 0 && { titles: titlesView(state, () => true) }),
    roomEquipment: equipmentIn(body.room, own.roomEquipment),
    watching: own.watching && { ...own.watching, roomEquipment: equipmentIn(own.watching.room, own.watching.roomEquipment) },
    lost: own.lost.filter((l) => full.players.some((p) => p.character === l.name && p.alive)),
    log,
    minigame: { ...own.minigame, running },
    ...allSeeingChat(full, rooms, streams),
  };
  return { view, reveal: revealOf(full, log, streams.chat) };
}

/**
 * The minimap of the all-seeing mode (owner, 2026-12-22, #802): everyone where they are, whatever ACTOPI says, plus every
 * iTrackie away from its owner, the followed body's own included. The dead show as dead, even while the followed body
 * doesn't know (#464). A comatose body's view has no people, so none are placed.
 */
function allSeeingPeople(full: Readonly<FullView>, own: Readonly<SeatView>): Pick<SeatView, "players" | "unidentified" | "invalidMarkers" | "livingAlphaMush"> {
  const { players, unidentified, invalidMarkers, livingAlphaMush } = own;
  if (players.length === 0) return { players, unidentified, invalidMarkers, livingAlphaMush };
  const state = stateOfFull(full);
  const all = { knowsDeath: () => true };
  const placement = placePeople(state, seemingAlive(state.players, all), { inSight: [], actopi: true, tracking: true, seesItem: () => true, allSeeing: true });
  const dead = new Map(state.players.filter((p) => !p.alive).map((p) => [p.id, p]));
  return {
    players: players.map(({ room: _room, ...shown }) => {
      const body = dead.get(shown.id);
      const p = body ? { ...shown, alive: false, ready: body.ready, ...(body.role === "mush" && { mush: true as const }) } : shown;
      const room = placement.rooms.get(p.id);
      return room === undefined || isSpacePlace(room) ? p : { ...p, room };
    }),
    unidentified: placement.unidentified,
    invalidMarkers: placement.invalidMarkers,
    livingAlphaMush: livingAlphaMushSeen(state, all),
  };
}

function revealOf(full: Readonly<FullView>, log: readonly LogEntry[], chat: readonly ChatMessage[]): Reveal {
  const seats: Record<PlayerId, SeatReveal> = {};
  for (const p of full.players) {
    const own = perspective(full, p.mind);
    seats[p.id] = {
      seat: p.mind,
      you: own.you,
      statuses: own.statuses,
      statusCounts: own.statusCounts,
      calmedStatuses: own.calmedStatuses,
      inventory: own.inventory,
      max: { hp: own.maxHp, morale: own.maxMorale, ap: own.maxAp, mp: own.maxMp },
      inventorySlots: own.inventorySlots,
      isBot: p.isBot,
      contamination: full.contamination[p.id] ?? 0,
    };
  }
  const members = new Map<ChannelId, PlayerId[]>(
    // The dead read no private channel, though they stay a member until their death is known (#465).
    full.channels.map((c) => [c.id, c.members.filter((m) => full.players.some((p) => p.id === m && p.alive))]),
  );
  members.set(
    MUSH_CHANNEL,
    full.players.filter((p) => p.role === "mush").map((p) => p.id),
  );
  const seenBy: Reveal["seenBy"] = { log: {}, chat: {} };
  for (const e of log) if (e.visibleTo !== "all") seenBy.log[e.id] = [...e.visibleTo];
  for (const m of chat) {
    const who = members.get(m.channel);
    if (who) seenBy.chat[m.id] = [...who];
  }
  return { seats, seenBy };
}

// ---- Room camera (#652) ------------------------------------------------------

/** Sentinel id for the observer's placeholder `you` in `roomViewFor`. Never matches any real `PlayerId`. */
export const OBSERVER_ID: PlayerId = "__observer__";

/** Player names by body id (a null name for bots), for replay UIs without `Reveal` (#652). `names` comes from the game's summary (#968). */
export function replayPlayerNames(full: Readonly<FullView>, names: SeatNames): Record<PlayerId, SeatName> {
  return Object.fromEntries(full.players.map((p) => [p.id, p.isBot ? { name: null } : seatNameOf(names, p.mind)]));
}

/** A replay view with the players' names put in, by seat: the ended game's crew and the all-seeing reveal (#968). */
export function withSeatNames<T extends { view: SeatView; reveal: Reveal | null }>(shown: T, full: Readonly<FullView>, names: SeatNames): T {
  const { view, reveal } = shown;
  const crew = view.crew && withCrewNames(view.crew, full.players, names);
  if (!reveal) return { ...shown, view: { ...view, crew } };
  const seats = Object.fromEntries(Object.entries(reveal.seats).map(([id, seat]) => [id, { ...seat, ...names[seat.seat] }]));
  return { ...shown, view: { ...view, crew }, reveal: { ...reveal, seats } };
}

/** Public channels readable by a room-public observer (#652, #654): room chat plus public ship-wide channels. */
function publicRoomChannels(full: Readonly<FullView>, room: RoomId): ChannelId[] {
  return [
    roomChannel(room),
    ...CHAT_CHANNELS,
    ANNOUNCEMENTS_CHANNEL,
    ...full.threads.map((t) => t.id),
    ...full.sharedPlanets.map((s) => s.id),
  ];
}

/** Public chat channels and messages for a room-public observer (#652): room chat plus public ship-wide channels only. */
function publicRoomChat(
  full: Readonly<FullView>,
  room: RoomId,
): Pick<
  SeatView,
  "chat" | "chatCounts" | "readChannels" | "privateChannels" | "plans" | "threads" | "sharedPlanets" | "sharedPlants" | "sharedPilgred" | "sharedProjects"
> {
  const readChannels = publicRoomChannels(full, room);
  const allowed = new Set<ChannelId>(readChannels);
  return {
    chat: full.chat.filter((m) => allowed.has(m.channel)).map((m) => messageView(m, full.chatMarks)),
    chatCounts: Object.fromEntries(
      readChannels.flatMap((c) => {
        const count = full.chatSeq[c] ?? 0;
        return count > 0 ? [[c, count]] : [];
      }),
    ),
    readChannels,
    privateChannels: [],
    plans: [],
    threads: threadsView(full),
    sharedPlanets: sharedPlanetsView(full, null),
    sharedPlants: sharedPlantsView(full),
    sharedPilgred: sharedPilgredView(full),
    sharedProjects: sharedProjectsView(full),
  };
}

/** Public expedition status for an observer: no private report id, next sector, or member HP. */
function publicExpeditionView(state: Readonly<GameState>): SeatView["expedition"] {
  const away = state.expedition;
  if (!away) return null;
  const report = state.expeditions.find((r) => r.id === away.report);
  if (!report) return null;
  const shared = state.sharedPlanets.find((e) => e.planet === away.planet)?.id;
  return {
    crew: [...report.crew],
    planet: report.planet,
    returnAt: expeditionReturnAt(state)!,
    steps: away.sectors.length,
    nextAt: away.nextAt,
    ...(report.ship !== undefined && { ship: report.ship }),
    ...(shared !== undefined && { shared }),
  };
}

/** Placeholder `you` placed in `room` for `roomViewFor`. Never drawn, listed or counted as a crewmate. */
function observerYou(full: Readonly<FullView>, room: RoomId): YouView {
  return {
    id: OBSERVER_ID,
    isBot: false,
    character: full.players[0]?.character ?? "ian",
    role: "human",
    alpha: false,
    room,
    ap: 0,
    maxAp: 0,
    mp: 0,
    maxMp: 0,
    hp: 0,
    maxHp: 0,
    morale: 0,
    maxMorale: 0,
    sanity: 0,
    satiety: 0,
    satietyZeroSince: null,
    spores: 0,
    resources: emptyResources(),
    alive: true,
    ready: false,
    skills: [],
    mushSkills: [],
    statuses: [],
    modifiers: [],
    cheats: [],
    current: null,
    queue: [],
    logSeen: 0,
    cpuPriorityChangedToday: false,
    glory: null,
    mentions: {},
  };
}

const EMPTY_CAP = { base: 0, max: 0, sources: [] };

/**
 * A replay view watching `room` instead of a seat (#652), in either all-seeing (`allSeeing: true`, with `reveal`) or
 * room-public (`allSeeing: false`, `reveal: null`) mode. Works for any room at any step, even when empty.
 */
export function roomViewFor(
  full: Readonly<FullView>,
  room: RoomId,
  allSeeing: boolean,
  streams?: Readonly<Streams>,
): { view: SeatView; reveal: Reveal | null } {
  const state = stateOfFull(full);
  const resolvedStreams = allSeeing ? (streams ?? streamsOf(full)) : undefined;
  return withItemsFrozen(() => {
    const you = observerYou(full, room);
    const actopi = state.bios.actopi;
    // Room-public sees known deaths only, as a living human does (#464).
    const knowsDeath = (o: Readonly<PlayerState>) => deathKnown(o, allSeeing);
    const seesItem: Sight["seesItem"] = allSeeing ? () => true : (item) => item.hiddenBy === undefined;
    const placement = placePeople(state, seemingAlive(state.players, { knowsDeath }), { inSight: [room], actopi, tracking: true, seesItem, allSeeing });
    const sight: Sight = {
      here: (r) => r === room,
      placed: (o) => placement.rooms.get(o.id),
      doorSpots: allSeeing,
      curses: allSeeing ? (o) => o.statuses.filter(isCurseId) : () => [],
      knowsDeath,
      seesLivingMush: allSeeing,
      mushSkills: allSeeing,
      contamination: allSeeing
        ? (o) => (o.role === "human" && (state.contamination[o.id] ?? 0) > 0 ? state.contamination[o.id]! : undefined)
        : () => undefined,
      allBusy: allSeeing,
      seesItem,
      items: allSeeing ? ALL_ITEM_SIGHT : PUBLIC_ITEM_SIGHT,
      equipment: allSeeing ? ALL_EQUIPMENT_SIGHT : PUBLIC_EQUIPMENT_SIGHT,
      roomSecrets: allSeeing,
    };

    const players: SeatView["players"] = state.players.map((o) => otherPlayerView(state, o, sight));

    const roomWindow = state.config.logWindow.cycles;
    const log: LogEntry[] = allSeeing
      ? resolvedStreams!.log.filter((e) => e.room === room || (e.room === undefined && e.visibleTo === "all"))
      : state.log
          .filter((e) => e.visibleTo === "all" && (e.room === room || e.room === undefined) && inLogWindow(state, e, roomWindow))
          .map((e) => publicLogLine(e, null));

    const chatPart = allSeeing ? allSeeingChat(full, [room], resolvedStreams!) : publicRoomChat(full, room);

    const view: SeatView = {
      you,
      statuses: [],
      statusCounts: {},
      calmedStatuses: [],
      drugEffects: null,
      fruitEffects: null,
      consumeEffects: {},
      jokes: [],
      players,
      unidentified: placement.unidentified,
      invalidMarkers: placement.invalidMarkers,
      cycle: state.cycle,
      ...dayOf(state),
      phase: state.phase,
      preselection: state.preselection,
      livingAlphaMush: livingAlphaMushSeen(state, sight),
      sleepers: !state.preselection ? [] : state.lineup.filter((c) => !state.players.some((p) => p.character === c)),
      winner: state.winner,
      ending: state.ending,
      crew: crewRevealView(state),
      shipStats: state.phase === "ended" && state.ending !== "retired" ? clone(state.shipStats) : null,
      humansLeft: humansLeftView(state),
      rooms: state.config.rooms,
      inventory: [],
      inventorySlots: 0,
      ...roomContentsView(state, room, sight),
      watching: null,
      burningRooms: allSeeing ? [...state.fires] : state.fires.filter((r) => fireReported(state, r)),
      brokenDoors: allSeeing ? brokenDoors(state) : doorsDetected(state) ? brokenDoors(state) : [],
      alerts: alertsFor(state),
      log,
      logSeen: 0,
      logWindows: { room: roomWindow, private: privateLogWindow(state) },
      startCycle: state.startCycle,
      chatChannels: [],
      ...chatPart,
      finalTrackers: finalTrackersView(state),
      announcement: state.announcement && { ...state.announcement },
      channelLimit: 0,
      movement: {
        mpPerMove: state.config.movement.mpPerMove,
        apPerConversion: state.config.movement.apPerConversion,
        mpPerConversion: state.config.movement.mpPerConversion,
        mpCap: state.config.movement.mpCap,
      },
      bonds: { to: [], from: [] },
      config: publicConfigView(state),
      maxAp: 0,
      maxMp: 0,
      maxHp: 0,
      maxMorale: 0,
      caps: { ap: EMPTY_CAP, mp: EMPTY_CAP, hp: EMPTY_CAP, morale: EMPTY_CAP },
      ship: shipView(state),
      hunters: huntersView(state, false),
      research: Object.fromEntries(Object.entries(state.research).filter(([, p]) => p >= RESEARCH_COMPLETE)),
      projects: Object.fromEntries(Object.entries(state.projects).filter(([, p]) => p >= PROJECT_COMPLETE)),
      discardedProjects: retiredProjects(state),
      pilgred: null,
      relay: { research: {}, projects: {}, pilgred: null },
      yourTokens: { research: {}, pilgred: 0 },
      researchNeeds: null,
      pilgredRepaired: isPilgredRepaired(state),
      edenComputed: state.eden.computed,
      humanTankFull: hasMushDied(state),
      comms: { linked: state.comms.linked, rebels: rebelStatuses(state), terminal: null },
      minigame: { running: runningMinigameView(state, undefined, { allSeeing }), canOpen: false },
      ...(state.shipName !== undefined && { shipName: state.shipName }),
      bios: null,
      biosFrozen: 0,
      cpuPriority: state.bios.cpu_priority,
      expeditions: [],
      expedition: publicExpeditionView(state),
      icarusSeats: maxCrew(state),
      lost: lostSeen(state, knowsDeath).map((p) => ({ name: p.character, planet: orbitName(state) ?? "" })),
      maxPlanets: state.config.astro.maxPlanets,
      canSharePlanets: false,
      canSharePlants: false,
      canSharePilgred: false,
      canShareProjects: false,
      canShareTrades: false,
      announceFrom: { itrackie: false, megaphone: false },
      planets: [],
      patrolShip: null,
      navigation: navigationView(state, { seesHeading: false, readsAstrophysics: true }),
      titles: titlesView(state, knowsDeath),
      launchKeys: null,
      launched: state.launched ? { ...state.launched } : null,
      actions: [],
    };
    return { view, reveal: allSeeing ? revealOf(full, log, resolvedStreams!.chat) : null };
  });
}

// ---- Event marks ---------------------------------------------------------------

/** What a mark is about, for its pip's colour: the most notable thing the step added. */
export type MarkKind = "death" | "conversion" | "fire" | "chat" | "cycle" | "other";

/** A step a playback stops on (decision 3): it added a log line or a message, or started a cycle. */
export interface Mark {
  /** The record position of the input (`ChunkInfo.firstInput` plus its place in the chunk). */
  step: number;
  kind: MarkKind;
}

const DEATH_KEYS = new Set(["died"]);
const CONVERSION_KEYS = new Set(["converted"]);
// A fire starting or going out, not each cycle it burns (fireBurns), which would put a pip on every one (owner, 2026-11-05).
const FIRE_KEYS = new Set(["ignited", "fireStarted", "fireExtinguished", "fireExtinguishedSprinklers", "extinguishFailed"]);

const maxId = (list: readonly { id: number }[]): number => list.reduce((m, e) => Math.max(m, e.id), 0);

interface StepDelta {
  prev: Readonly<FullView> | undefined;
  cycle: boolean;
  lines: readonly LogEntry[];
  messages: readonly ChatMessage[];
}

/** Tail-scans `list` for entries added since `prevList`, or falls back to `from` / `viewCycle` on a chunk's first step. */
function addedSince<T extends { id: number; cycle: number; at?: number }>(
  list: readonly T[],
  prevList: readonly T[] | undefined,
  viewCycle: number,
  from: number | undefined,
): readonly T[] {
  if (prevList === list) return [];
  if (prevList === undefined) {
    return list.filter((e) => (from !== undefined && e.at !== undefined ? e.at >= from : e.cycle >= viewCycle));
  }
  const after = prevList.length === 0 ? 0 : prevList[prevList.length - 1]!.id;
  let i = list.length;
  while (i > 0 && list[i - 1]!.id > after) i--;
  return i === list.length ? [] : list.slice(i);
}

/** What one step added to `log` and `chat`, and whether it started a new cycle. */
function stepDelta(view: Readonly<FullView>, prev: Readonly<FullView> | undefined, from?: number): StepDelta {
  const cycle = prev === undefined || view.cycle > prev.cycle;
  const lines = addedSince(view.log ?? [], prev?.log, view.cycle, from);
  const messages = addedSince(view.chat ?? [], prev?.chat, view.cycle, from);
  return { prev, cycle, lines, messages };
}

/**
 * The marks of `frames`, a chunk's frames whose first input is record position `firstStep`, in order. Each step is
 * compared with the view before its input: its `base` when it carries one (a room restart's copy is never an event
 * itself, owner, 2026-11-05), else the frame before it, else `before` (the last frame of the chunk before). It
 * compares the highest id, never lengths, since a trim can drop entries in the step that adds one. A chunk's first
 * step without `base` or `before` is a cycle's full copy: what its input added is told by the server stamp, every line
 * stamped at `from` (its `ChunkInfo.from`) or later. That catches a death at the cycle change, which carries the old
 * cycle. Without `from` or stamps (older games), everything of its new cycle counts as added.
 * Reads frames as recorded, not through `readFrame`: only log and chat ids and keys, so a whole chunk costs no
 * normalizing.
 */
export function stepMarks(frames: readonly Pick<HistoryFrame, "base" | "view">[], firstStep: number, before?: Readonly<FullView>, from?: number): Mark[] {
  const marks: Mark[] = [];
  frames.forEach((frame, i) => {
    const prev = frame.base ?? frames[i - 1]?.view ?? before;
    const { cycle, lines, messages } = stepDelta(frame.view, prev, from);
    if (!cycle && lines.length === 0 && messages.length === 0) return;
    const keys = [...lines.map((e) => e.key), ...messages.flatMap((m) => (m.system ? [m.system.key] : []))];
    const kind: MarkKind = keys.some((k) => DEATH_KEYS.has(k))
      ? "death"
      : keys.some((k) => CONVERSION_KEYS.has(k))
        ? "conversion"
        : keys.some((k) => FIRE_KEYS.has(k))
          ? "fire"
          : cycle
            ? "cycle"
            : messages.some((m) => m.from !== null)
              ? "chat"
              : "other";
    marks.push({ step: firstStep + i, kind });
  });
  return marks;
}

// ---- Per-step activity (#651) --------------------------------------------------

/** Viewer-independent facts about one replay step: who acted, which rooms it touched, and which channels got messages. */
export interface StepActivity {
  /** The record position of the input (`ChunkInfo.firstInput` plus its place in the chunk). */
  step: number;
  /** Seats (minds, across a Transfer) that acted in this step. */
  seats: readonly PlayerId[];
  /** Rooms touched by this step (log line, room chat, enter/leave/join, or in-room action by a living seat). */
  rooms: readonly RoomId[];
  /** Chat channels that gained at least one message in this step (system messages included). */
  channels: readonly ChannelId[];
}

const SHARE_SYSTEM_KEYS = new Set([
  "planetShared",
  "planetShareUpdated",
  "plantShared",
  "plantShareUpdated",
  "pilgredShared",
  "pilgredShareUpdated",
  "projectsShared",
  "tradeShared",
]);

/** The body a hack posts as in a recorded frame: the hacked iTrackie's owner, or the hack's `target` in a frame stored before version 131. */
function hackedBody(view: Readonly<FullView>, hack: Readonly<RadioHack>): PlayerId | undefined {
  return view.items?.find((i) => i.id === hack.item)?.owner ?? (hack as { target?: PlayerId }).target;
}

const RECALL_SYSTEM_KEYS = new Set(["patrolRecalled", "icarusRecalled"]);

const STEALTH_STATUSES = ["ninja", "nimble", "hidden_symptoms"] as const;

function sameSpot(a: Readonly<Spot> | undefined, b: Readonly<Spot> | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "cell" && b.kind === "cell") return a.x === b.x && a.y === b.y && Boolean(a.sitting) === Boolean(b.sitting);
  if (a.kind === "door" && b.kind === "door") return a.door === b.door;
  if (a.kind === "occupancy" && b.kind === "occupancy") return a.equipment === b.equipment && a.chair === b.chair && (a.stand ?? 0) === (b.stand ?? 0);
  return false;
}

function sameCurrent(a: Readonly<PlayerState["current"]>, b: Readonly<PlayerState["current"]>): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.since === b.since && a.until === b.until && a.action.type === b.action.type;
}

function sameHistory(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) if (la[i] !== lb[i]) return false;
  return true;
}

/**
 * Per-step activity for `frames` (1-to-1 with `frames`, starting at record position `firstStep`). Reads frames as
 * recorded, comparing shared references where `rebuildHistory` keeps them and using safe defaults for older state
 * shapes. Never mutates frames.
 */
export function stepActivity(frames: readonly Pick<HistoryFrame, "base" | "view">[], firstStep: number, before?: Readonly<FullView>, from?: number): StepActivity[] {
  return frames.map((frame, i) => {
    const prev = frame.base ?? frames[i - 1]?.view ?? before;
    const { view } = frame;
    const { cycle, lines, messages } = stepDelta(view, prev, from);
    const seats = new Set<PlayerId>();
    const rooms = new Set<RoomId>();
    const channels = new Set<ChannelId>();

    const viewPlayers = view.players ?? [];
    const postById = new Map<PlayerId, Readonly<PlayerState>>();
    const postByChar = new Map<string, Readonly<PlayerState>>();
    for (const p of viewPlayers) {
      postById.set(p.id, p);
      postByChar.set(p.character, p);
    }
    const postMind = (bodyId: PlayerId): PlayerId => postById.get(bodyId)?.mind ?? bodyId;

    for (const e of lines) {
      if (e.room !== undefined) rooms.add(e.room);
      if (!cycle && e.actor !== undefined) seats.add(postMind(e.actor));
    }

    for (const m of messages) {
      channels.add(m.channel);
      if (isRoomChannel(m.channel)) rooms.add(roomFromChannel(m.channel));
      if (cycle) continue;
      if (m.from !== null) {
        const sender = postById.get(m.from);
        if (sender && !heardBy(sender, m)) {
          // Radio Piracy spoof: the target never hears their own spoofed message; attribute to the hacker(s).
          for (const h of viewPlayers) {
            if (h.alive && h.role === "mush" && h.radioHack && hackedBody(view, h.radioHack) === m.from) seats.add(postMind(h.id));
          }
        } else {
          seats.add(postMind(m.from));
        }
      } else if (m.system && SHARE_SYSTEM_KEYS.has(m.system.key)) {
        const who = typeof m.system.params?.name === "string" ? postByChar.get(m.system.params.name) : undefined;
        if (who) seats.add(postMind(who.id));
      }
    }

    if (prev !== undefined) {
      const prevPlayers = prev.players ?? [];
      const prevById = new Map<PlayerId, Readonly<PlayerState>>();
      for (const p of prevPlayers) prevById.set(p.id, p);
      const preMind = (bodyId: PlayerId): PlayerId => prevById.get(bodyId)?.mind ?? bodyId;

      const thrownTargets = new Set<string>();
      for (const e of lines) {
        if (e.key === "threwOut" && typeof e.params?.target === "string") thrownTargets.add(e.params.target);
      }
      const recalled = messages.some((m) => m.system !== undefined && RECALL_SYSTEM_KEYS.has(m.system.key));
      const expeditionChanged = view.expedition !== prev.expedition;
      const now = view.now ?? 0;
      const prevNow = prev.now ?? 0;
      const clearedCandidates: Readonly<PlayerState>[] = [];
      let anyMindSwapped = false;

      const recordInRoom = (body: Readonly<PlayerState>, seat: PlayerId) => {
        seats.add(seat);
        if (body.alive) rooms.add(body.room);
      };

      for (const p of viewPlayers) {
        const prevP = prevById.get(p.id);
        if (!prevP) {
          // New player joined in pre-selection.
          rooms.add(p.room);
          if (!cycle) seats.add(postMind(p.id));
          continue;
        }
        if (prevP === p) continue;

        const roomChanged = prevP.room !== p.room;
        if (roomChanged) {
          rooms.add(prevP.room);
          rooms.add(p.room);
        }
        if (cycle) continue;

        const mindSwapped = (prevP.mind ?? prevP.id) !== (p.mind ?? p.id);
        if (mindSwapped) anyMindSwapped = true;
        const died = prevP.alive && !p.alive;
        // The countdown only rises when a coma starts (or restarts); its per-cycle tick down is not entering one.
        const enteredComa = (p.statusCycles?.coma ?? 0) > (prevP.statusCycles?.coma ?? 0);
        const thrown = thrownTargets.has(p.character);

        // Pre-selection join (takeover of unclaimed body) / leave.
        if (prevP.unclaimed === true && p.unclaimed !== true) {
          seats.add(postMind(p.id));
          rooms.add(p.room);
        } else if (prevP.unclaimed !== true && p.unclaimed === true) {
          seats.add(preMind(p.id));
          rooms.add(p.room);
        }

        // Character swapped in pre-selection.
        if (prevP.character !== p.character) recordInRoom(p, preMind(p.id));

        // Action history changed (including when capped).
        if (!sameHistory(prevP.history, p.history)) recordInRoom(p, preMind(p.id));

        // Queue grew, or current bar started / changed / finished on a tick.
        const prevQueueLen = prevP.queue?.length ?? 0;
        const postQueueLen = p.queue?.length ?? 0;
        const prevCur = prevP.current ?? null;
        const postCur = p.current ?? null;
        if (postQueueLen > prevQueueLen) {
          recordInRoom(p, preMind(p.id));
        } else if (postCur !== null && !sameCurrent(prevCur, postCur)) {
          recordInRoom(p, preMind(p.id));
        } else if (prevCur !== null && postCur === null) {
          const clearedByOther = died || mindSwapped || enteredComa || thrown || p.unclaimed === true || view.phase !== prev.phase;
          if (!clearedByOther && now >= prevCur.until && now > prevNow) {
            recordInRoom(p, preMind(p.id));
          } else if (!clearedByOther && now === prevNow) {
            clearedCandidates.push(p);
          }
        } else if (postQueueLen < prevQueueLen && !died && !mindSwapped && !enteredComa && !thrown && p.unclaimed !== true && view.phase === prev.phase && now === prevNow) {
          clearedCandidates.push(p);
        }

        // Room or spot changed by own move, walk or terminal access (wheelchair attributed to pusher).
        if (roomChanged) {
          const pusher = p.pushedBy ?? prevP.pushedBy;
          if (pusher !== undefined) {
            seats.add(preMind(pusher));
          } else if (!thrown && !recalled && !expeditionChanged) {
            recordInRoom(p, preMind(p.id));
          }
        } else if (p.spot !== undefined && !sameSpot(prevP.spot, p.spot)) {
          // `ready` is instant and public, so `actNow` calls `standUp` (dropping `sitting` at the same cell while updating `now`).
          // The second clause skips every stand-up in place, not just `ready`'s: that is safe only while `standUp` runs
          // inside an action already counted elsewhere (`queue.ts`'s public actions, `summon`) or excluded (`ready`).
          // A player-chosen "stand up" action would be missed here and must be counted on its own.
          const stoodUpOnReady =
            (!prevP.ready && p.ready) ||
            (now !== prevNow &&
              prevP.spot?.kind === "cell" &&
              p.spot.kind === "cell" &&
              prevP.spot.sitting === true &&
              !p.spot.sitting);
          // Something took them away from a terminal (`leaveTerminal`): not their doing. Closing its window is a `walk`, which leaves `now`.
          const tookSeat = now !== prevNow && prevP.spot?.kind === "occupancy" && p.spot.kind === "cell";
          if (!stoodUpOnReady && !tookSeat) {
            if (p.pushedBy !== undefined) {
              seats.add(preMind(p.pushedBy));
              if (p.alive) rooms.add(p.room);
            } else {
              recordInRoom(p, preMind(p.id));
            }
          }
        }

        // Instant stealth status toggled (`ninja`, `nimble`, `hidden_symptoms`), excluding death/Transfer/vaccinate.
        if (p.statuses !== prevP.statuses && !died && !mindSwapped && !enteredComa) {
          const prevStatuses = prevP.statuses ?? [];
          const postStatuses = p.statuses ?? [];
          if (STEALTH_STATUSES.some((s) => prevStatuses.includes(s) !== postStatuses.includes(s))) {
            recordInRoom(p, preMind(p.id));
          }
        }
      }

      // Own `clearQueue`: only one player's queue/current cleared with no other state change (not `dropQueues` or `summon`).
      if (!cycle && clearedCandidates.length === 1 && lines.length === 0 && messages.length === 0 && view.phase === prev.phase) {
        const who = clearedCandidates[0]!;
        const prevWho = prevById.get(who.id)!;
        const startResolves = view.config?.action?.resolveAt === "start";
        // Under `resolveAt: "start"`, `clearQueue` never clears `current` — only `dropQueues` does.
        const validClear = !startResolves || ((prevWho.queue?.length ?? 0) > 0 && sameCurrent(prevWho.current ?? null, who.current ?? null));
        if (validClear) recordInRoom(who, preMind(who.id));
      }

      // Private channels created or left.
      if (!cycle && view.channels !== prev.channels) {
        const prevChannels = prev.channels ?? [];
        const postChannels = view.channels ?? [];
        const prevChanById = new Map(prevChannels.map((c) => [c.id, c]));
        const postChanById = new Map(postChannels.map((c) => [c.id, c]));
        for (const c of postChannels) {
          if (!prevChanById.has(c.id)) seats.add(postMind(c.createdBy));
        }
        for (const prevC of prevChannels) {
          const postC = postChanById.get(prevC.id);
          if (!postC) {
            // Channel deleted when its last living member left (not when they died).
            for (const m of prevC.members) {
              if (postById.get(m)?.alive) seats.add(postMind(m));
            }
          } else if (postC.members !== prevC.members) {
            for (const m of prevC.members) {
              if (!postC.members.includes(m) && postById.get(m)?.alive) seats.add(postMind(m));
            }
          }
        }
      }

      // Threads created.
      if (!cycle && view.threads !== prev.threads) {
        const prevThreadIds = new Set((prev.threads ?? []).map((t) => t.id));
        for (const t of view.threads ?? []) {
          if (!prevThreadIds.has(t.id)) seats.add(postMind(t.createdBy));
        }
      }

      // Plans posted (and plan slot actions: claim, withdraw, mark_done, cancel, summon).
      if (!cycle && view.plans !== prev.plans) {
        const prevPlans = prev.plans ?? [];
        const postPlans = view.plans ?? [];
        const prevPlanById = new Map(prevPlans.map((pl) => [pl.id, pl]));
        for (const pl of postPlans) {
          const prevPl = prevPlanById.get(pl.id);
          if (!prevPl) {
            seats.add(postMind(pl.author));
            continue;
          }
          if (prevPl === pl) continue;
          // A living author's cancel is their own `cancel_plan` or leaving the channel; a dead author's is their death.
          if (prevPl.status === "open" && (pl.status === "called" || (pl.status === "cancelled" && postById.get(pl.author)?.alive))) {
            seats.add(postMind(pl.author));
          }
          for (let s = 0; s < pl.slots.length; s++) {
            const prevS = prevPl.slots[s];
            const postS = pl.slots[s];
            if (!prevS || !postS || prevS === postS) continue;
            if (prevS.holder === null && postS.holder !== null) seats.add(postMind(postS.holder));
            // Only the holder frees a slot (`withdraw_slot`, or `leavePlans` as they leave or die); a death doesn't count.
            else if (prevS.holder !== null && postS.holder === null && postById.get(prevS.holder)?.alive) seats.add(postMind(prevS.holder));
            else if (prevS.kind === "task" && postS.kind === "task" && !prevS.done && postS.done && postS.holder !== null) seats.add(postMind(postS.holder));
          }
        }
      }

      // Comms Officer minigames (#742-#745): schedule, Ship naming submissions & votes, Hangman guesses.
      // (`cancelMinigame` has no actor on state and is unattributable.)
      if (!cycle && view.minigame !== prev.minigame) {
        const prevMg = prev.minigame;
        const postMg = view.minigame;
        if (!prevMg?.scheduled && postMg?.scheduled) {
          seats.add(postMind(postMg.scheduled.by));
        }
        const prevSn = prevMg?.running?.shipNaming;
        const postSn = postMg?.running?.shipNaming;
        if (postSn && postSn !== prevSn) {
          const prevEntryIds = new Set((prevSn?.entries ?? []).map((e) => e.id));
          for (const entry of postSn.entries) {
            if (!prevEntryIds.has(entry.id)) seats.add(postMind(entry.by));
          }
          const prevBallots = new Map((prevSn?.ballots ?? []).map((b) => [b.voter, b.picks]));
          const postBallots = new Map(postSn.ballots.map((b) => [b.voter, b.picks]));
          for (const [voter, picks] of postBallots) {
            const prevPicks = prevBallots.get(voter);
            if (!prevPicks || prevPicks[1] !== picks[1] || prevPicks[2] !== picks[2] || prevPicks[3] !== picks[3]) {
              seats.add(postMind(voter));
            }
          }
          for (const voter of prevBallots.keys()) {
            if (!postBallots.has(voter)) seats.add(postMind(voter));
          }
        }
        const prevHm = prevMg?.running?.hangman;
        const postHm = postMg?.running?.hangman;
        if (postHm && postHm !== prevHm && !anyMindSwapped) {
          if (postHm.guessed.length > (prevHm?.guessed.length ?? 0) && postHm.lastLetterGuesser !== undefined) {
            seats.add(postMind(postHm.lastLetterGuesser));
          }
          const prevWordCycles = prevHm?.wordGuessCycle ?? {};
          for (const [pid, cyc] of Object.entries(postHm.wordGuessCycle)) {
            if (prevWordCycles[pid] !== cyc) seats.add(postMind(pid));
          }
        }
      }
    }

    return { step: firstStep + i, seats: [...seats], rooms: [...rooms], channels: [...channels] };
  });
}

/** Whether `o` has an in-progress action publicly visible in `room` (matching `roomViewFor` room-public mode). */
function hasPublicBusy(state: Readonly<GameState>, room: RoomId, o: Readonly<PlayerState>): boolean {
  return (
    o.alive &&
    o.room === room &&
    o.current !== null &&
    !isNinja(o) &&
    activitySeen(state, room, actionVisibility(o.current.action.type, o), o)
  );
}

/**
 * Whether `frame` had a step publicly visible in `room` (for the room-public room filter, #654): a public log line
 * in `room`, a message in `room`'s channel, someone entering/leaving/joining/swapping in `room`, a visible walk in
 * `room` (not covert door listening), or a publicly visible in-room action bar starting, changing, or ending.
 * Hidden lines, covert/ninja actions, stealth toggles, and queuing are excluded. Normalizes via `readFrame` only
 * when a player's `current` action bar changed in `room`; throws `HistoryError` if that frame can't be read.
 */
export function roomPublicStep(
  frame: Pick<HistoryFrame, "base" | "view" | "build">,
  prev: Readonly<FullView> | undefined,
  room: RoomId,
  from?: number,
): boolean {
  const prior = frame.base ?? prev;
  const { view } = frame;
  const { cycle, lines, messages } = stepDelta(view, prior, from);
  if (lines.some((e) => e.room === room && e.visibleTo === "all")) return true;
  if (messages.some((m) => isRoomChannel(m.channel) && roomFromChannel(m.channel) === room)) return true;
  if (prior === undefined) return false;

  const viewPlayers = view.players ?? [];
  const prevById = new Map<PlayerId, Readonly<PlayerState>>();
  for (const p of prior.players ?? []) prevById.set(p.id, p);
  const now = view.now ?? 0;
  const prevNow = prior.now ?? 0;
  const busyCandidates: PlayerId[] = [];

  for (const p of viewPlayers) {
    const prevP = prevById.get(p.id);
    if (!prevP) {
      if (p.room === room) return true;
      continue;
    }
    if (prevP === p) continue;
    const roomChanged = prevP.room !== p.room;
    if (roomChanged && (prevP.room === room || p.room === room)) return true;
    if (cycle || p.room !== room) continue;

    // Pre-selection takeover/leave or character swap in this room.
    if ((prevP.unclaimed === true) !== (p.unclaimed === true)) return true;
    if (prevP.character !== p.character) return true;

    // Visible walk in this room (covert door-listening spots are omitted in room-public view).
    if (
      p.alive &&
      p.spot !== undefined &&
      p.spot.kind !== "door" &&
      prevP.spot?.kind !== "door" &&
      !sameSpot(prevP.spot, p.spot)
    ) {
      const stoodUpOnReady =
        (!prevP.ready && p.ready) ||
        (now !== prevNow &&
          prevP.spot?.kind === "cell" &&
          p.spot.kind === "cell" &&
          prevP.spot.sitting === true &&
          !p.spot.sitting);
      if (!stoodUpOnReady) return true;
    }

    // Publicly visible action bar started, changed, or cleared in this room.
    if (p.alive && !sameCurrent(prevP.current ?? null, p.current ?? null)) {
      busyCandidates.push(p.id);
    }
  }

  if (busyCandidates.length === 0) return false;
  const postState = stateOfFull(readFrame(frame));
  const prevState = stateOfFull(readFrame({ view: prior, build: frame.build }));
  for (const id of busyCandidates) {
    const postP = postState.players.find((p) => p.id === id);
    const prevP = prevState.players.find((p) => p.id === id);
    if ((postP && hasPublicBusy(postState, room, postP)) || (prevP && hasPublicBusy(prevState, room, prevP))) {
      return true;
    }
  }
  return false;
}

/**
 * Whether `seat` (a mind, across a Transfer) could read and hear at least one message added to `channel` in `frame`
 * (respecting iTrackie, room, private channel membership, `deathCutoff`, coma, `radioHack` and deaf `unheard`).
 * Normalizes `frame` via `readFrame` only when the step actually added a message to `channel`; like `perspective`, it
 * throws `HistoryError` when that frame can't be read by this build.
 */
export function seatSawChannelStep(
  frame: Pick<HistoryFrame, "base" | "view" | "build">,
  prev: Readonly<FullView> | undefined,
  seat: PlayerId,
  channel: ChannelId,
  from?: number,
): boolean {
  const prior = frame.base ?? prev;
  const { messages: rawMessages } = stepDelta(frame.view, prior, from);
  if (!rawMessages.some((m) => m.channel === channel)) return false;
  const full = readFrame(frame);
  const state = stateOfFull(full);
  const body = bodyOf(state, seat);
  const you = body === undefined ? undefined : state.players.find((p) => p.id === body);
  if (!you) return false;
  const bounds = readableFrom(state, you).get(channel);
  if (!bounds) return false;
  const { messages } = stepDelta(full, prior, from);
  return messages.some((m) => m.channel === channel && inReadableBounds(bounds, m.seq) && heardBy(you, m));
}

/** Whether `seat` changed body, died, or entered or left a coma between `prior` and `you`: a change it notices even with no line to read. */
function seatConditionChanged(prior: Readonly<FullView> | undefined, seat: PlayerId, you: Readonly<PlayerState>): boolean {
  const before = prior?.players?.find((p) => (p.mind ?? p.id) === seat);
  if (before === undefined || before.id !== you.id) return true;
  const wasComatose = (before.statusCycles?.coma ?? 0) > 0;
  const comatose = (you.statusCycles?.coma ?? 0) > 0;
  return before.alive !== you.alive || wasComatose !== comatose;
}

/**
 * Whether `seat` (a mind, across a Transfer) could notice `frame`'s step, for the stops in a seat's own view: a cycle
 * started, it could read a line or message the step added, or its own condition changed (`seatConditionChanged`).
 * Only for steps `stepMarks` marked. Throws `HistoryError` when this build can't read the frame.
 */
export function seatNoticedStep(
  frame: Pick<HistoryFrame, "base" | "view" | "build">,
  prev: Readonly<FullView> | undefined,
  seat: PlayerId,
  from?: number,
): boolean {
  const prior = frame.base ?? prev;
  if (stepDelta(frame.view, prior, from).cycle) return true;
  const full = readFrame(frame);
  const state = stateOfFull(full);
  const body = bodyOf(state, seat);
  const you = state.players.find((p) => p.id === body);
  if (!you) return false;
  if (seatConditionChanged(prior, seat, you)) return true;
  const { lines, messages } = stepDelta(full, prior, from);
  if (lines.some((e) => seesLine(state, e, you))) return true;
  if (messages.length === 0) return false;
  const readable = readableFrom(state, you);
  return messages.some((m) => {
    const bounds = readable.get(m.channel);
    return bounds !== undefined && inReadableBounds(bounds, m.seq) && heardBy(you, m);
  });
}

/**
 * Whether a room-public observer of `room` (`roomViewFor` with all-seeing off) could notice `frame`'s step: a cycle
 * started, something public happened in the room (`roomPublicStep`), or a public ship-wide line or message was added.
 * Only for steps `stepMarks` marked. Throws `HistoryError` when this build can't read the frame.
 */
export function roomNoticedStep(
  frame: Pick<HistoryFrame, "base" | "view" | "build">,
  prev: Readonly<FullView> | undefined,
  room: RoomId,
  from?: number,
): boolean {
  const prior = frame.base ?? prev;
  if (stepDelta(frame.view, prior, from).cycle) return true;
  if (roomPublicStep(frame, prev, room, from)) return true;
  const full = readFrame(frame);
  const { lines, messages } = stepDelta(full, prior, from);
  if (lines.some((e) => e.room === undefined && e.visibleTo === "all")) return true;
  const readable = new Set(publicRoomChannels(full, room));
  return messages.some((m) => readable.has(m.channel));
}

/**
 * The record position of the step whose frame first holds log line or message `id`, for click-to-jump: one before
 * `firstStep` when the chunk's starting copy (`frames[0].base`, the launch state for chunk 0) already holds it, null
 * when these frames never do. Ids only grow, so the first frame whose highest id reaches `id` holds it.
 */
export function lineStep(frames: readonly Pick<HistoryFrame, "base" | "view">[], kind: "log" | "chat", id: number, firstStep = 0): number | null {
  const reaches = (v: Readonly<FullView> | undefined) => v !== undefined && maxId(v[kind]) >= id;
  if (reaches(frames[0]?.base)) return firstStep - 1;
  const i = frames.findIndex((f) => reaches(f.view));
  return i < 0 ? null : firstStep + i;
}

// ---- Seats -----------------------------------------------------------------------

/** A seat at one frame, for the perspective switcher. */
export interface SeatAt {
  /** The seat (mind). */
  seat: PlayerId;
  /** The body it plays now, and that body's character. */
  body: PlayerId;
  character: CharacterId;
  /** The character it started in (`ReplayIndex.seats`). */
  start: CharacterId;
  /** A Transfer moved it out of the body it started in. */
  moved: boolean;
}

/** Every seat aboard at this frame, in the index's order. A seat still to board (pre-selection) is left out. */
export function seatsAt(full: Readonly<FullView>, index: Readonly<Pick<ReplayIndex, "seats">>): SeatAt[] {
  return index.seats.flatMap(({ seat, character: start }) => {
    const p = full.players.find((b) => b.mind === seat);
    // A body's id is the id of the seat that boarded in it, so a seat elsewhere was moved by a Transfer.
    return p ? [{ seat, body: p.id, character: p.character, start, moved: p.id !== seat }] : [];
  });
}

// ---- Replay chat search and paging (#606) --------------------------------------

/** A replay search's answer: the newest hits, newest first, with `id` kept for replay badges, and whether there were more. */
export interface ReplayChatSearchResults {
  hits: ChatMessage[];
  more: boolean;
}

/**
 * Which chat a replay frame shows: `"all"` in all-seeing, the followed body and its readable channel bounds at that
 * frame, or a room-public observer's readable channels (#654). Worked out once per frame and passed to
 * `replayChatSearch` and `replayChatPage`.
 */
export type ReplayChatAccess =
  | "all"
  | { body: PlayerState; readable: Map<ChannelId, ReadableBounds> }
  | { channels: ReadonlySet<ChannelId> };

/** The chat access at `full` for `seat` (null if none or not aboard), or `"all"` when `allSeeing`. */
export function replayChatAccess(full: Readonly<FullView>, seat: PlayerId | null, allSeeing: boolean): ReplayChatAccess | null {
  if (allSeeing) return "all";
  if (seat === null) return null;
  const state = stateOfFull(full);
  const bodyId = bodyOf(state, seat);
  const body = bodyId === undefined ? undefined : state.players.find((p) => p.id === bodyId);
  return body ? { body, readable: readableFrom(state, body) } : null;
}

/** The chat access at `full` when following `room` (#654): `"all"` in all-seeing, or the room's public channels. */
export function replayRoomChatAccess(full: Readonly<FullView>, room: RoomId, allSeeing: boolean): ReplayChatAccess {
  if (allSeeing) return "all";
  return { channels: new Set(publicRoomChannels(full, room)) };
}

function accessAllowsChat(access: ReplayChatAccess, m: Readonly<ChatMessage>): boolean {
  if (access === "all") return true;
  if ("channels" in access) return access.channels.has(m.channel);
  return canSeeChat(access.body, access.readable, m);
}

/**
 * Searches `chat` (from `chat.json.gz`, folded by `searchableChat`) at frame `full` (#606): only messages posted up to
 * `full` (`id < nextChatId`, no spoilers). When following (`access` from `replayChatAccess` or `replayRoomChatAccess`),
 * only messages the perspective can read and hear; a Transfer before `full` uses the new body. In all-seeing, every
 * channel is searched; with no access (seat not aboard), nothing. Applies `full.chatMarks` so checklist ticks match
 * the frame.
 */
export function replayChatSearch(
  full: Readonly<FullView>,
  chat: readonly SearchableChat[],
  filter: Readonly<ChatSearchFilter>,
  access: ReplayChatAccess | null,
): ReplayChatSearchResults {
  const matcher = chatMatcher(filter);
  if (!matcher || !access) return { hits: [], more: false };
  const limit = full.nextChatId;
  const unique = new Map<number, ChatMessage>();
  for (const { message: m, folded } of chat) {
    if (m.id >= limit) continue;
    if (!matchesChat(m, matcher, folded, access === "all")) continue;
    if (!accessAllowsChat(access, m)) continue;
    unique.set(m.id, m);
  }
  const sorted = [...unique.values()].sort((a, b) => b.id - a.id);
  const hits = sorted.slice(0, CHAT_SEARCH_HITS).map((m) => messageView(m, full.chatMarks, access === "all"));
  return { hits, more: sorted.length > CHAT_SEARCH_HITS };
}

/**
 * One page of `channel` at frame `full` from `messages` (from `chat.json.gz`, #606): only messages up to `full`
 * (`id < nextChatId`), filtered by `access` (`replayChatAccess` / `replayRoomChatAccess`; nothing with none), with
 * `full.chatMarks` applied, in `seq` order. Used by the replay viewer's `ChatPages` source for older pages and jumping
 * to search hits.
 */
export function replayChatPage(
  full: Readonly<FullView>,
  messages: readonly ChatMessage[],
  channel: ChannelId,
  page: number,
  access: ReplayChatAccess | null,
): ChatMessage[] {
  if (!access) return [];
  if (access !== "all" && ("channels" in access ? !access.channels.has(channel) : !access.readable.has(channel))) return [];
  const limit = full.nextChatId;
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (m.id >= limit) continue;
    if (m.channel !== channel || chatPageOf(m.seq) !== page) continue;
    if (!accessAllowsChat(access, m)) continue;
    out.push(messageView(m, full.chatMarks, access === "all"));
  }
  return out.sort((a, b) => a.seq - b.seq);
}
