// The player view: `viewFor` is the only place hidden information is stripped from game data sent to a live player, so
// a change here needs a leak check. rules.ts re-exports the public names; never import rules.ts here (it would make an
// import cycle).

import { viewActionOptions } from "./actionOptions.ts";
import { plansView } from "./plans.ts";
import { researchNeedsView } from "./actions/research.ts";
import { equipmentHere } from "./equipment.ts";
import { equipmentSightFor } from "./equipmentView.ts";
import { alertsFor, alertsInRoom, brokenDoors, doorsDetected, doorTouches, fireReported } from "./reports.ts";
import { trackerListSize } from "./theList.ts";
import { relayView } from "./relayView.ts";
import { hasITrackie, itemsIn, seesItem } from "./items.ts";
import { capBreakdown, channelLimit, inventorySlots, movementRules, sporesLeftToday, sporesPerDay, withItemsFrozen } from "./modifiers.ts";
import { contaminationSeenBy } from "./infection.ts";
import { curseStatusesSeenBy, isComatose, showsStatusCountdown, stacksOf, statusesOf, type StatusId } from "./statuses.ts";
import { withoutCurses } from "./curses.ts";
import { hasSkill } from "./skills.ts";
import { publicConfigView } from "./config.ts";
import { chatChannels, chatMarkKey, chatPageOf, heardBy, markedText, readChannels } from "./chat.ts";
import { mentionsView } from "./mentions.ts";
import { activeHack, inReadableBounds, readableCount, readableFrom, type ReadableBounds } from "./radioPiracy.ts";
import { clone, dayOf, findPlayer } from "./helpers.ts";
import { watchTargets } from "./spectator.ts";
import { hasMushDied } from "./death.ts";
import { perceivedRooms, tracksOwnRoom, type PerceivedRoom } from "./watching.ts";
import { inReaderWindow, logWindowOf, privateLogWindow, seesLine } from "./log.ts";
import { deathKnown, livingAlphaMushSeen, otherPlayerView, placePeople, seemingAlive, protectingOf, publicLogLine, roomContentsView, unseenRoomContents, type Sight } from "./sight.ts";
import { planetsOf } from "./planets.ts";
import { canSharePlanets, reportView, sharedPlanetsView } from "./sharedPlanets.ts";
import { canSharePlants, sharedPlantsView } from "./sharedPlants.ts";
import { canSharePilgred, sharedPilgredView } from "./sharedPilgred.ts";
import { canShareProjects, sharedProjectsView } from "./sharedProjects.ts";
import { finalTrackersView } from "./finalTrackers.ts";
import { humansLeftView } from "./humansLeft.ts";
import { canShareTrades, copySharedTrade } from "./sharedTrades.ts";
import { announceFrom } from "./announcement.ts";
import { navigationView, orbitName } from "./navigation.ts";
import { commandTerminalsHere, isPilgredRepaired } from "./pilgred.ts";
import { biosFrozenFor, biosTerminalsHere, canWorkResearch } from "./bios.ts";
import { commsTerminalView, comTerminalsHere, rebelStatuses } from "./comms.ts";
import { playerMinigameView } from "./minigames.ts";
import { itemSightFor, itemView } from "./itemView.ts";
import { shipView } from "./ship.ts";
import { huntersView, turretsHere } from "./hunters.ts";
import { expeditionReturnAt, maxCrew, nextSectorFor, withCrew } from "./expeditions.ts";
import { canScavenge, lostSeen, shipAboard } from "./patrol.ts";
import { titlesView } from "./titles.ts";
import { crewRevealView } from "./victory.ts";
import type {
  Action,
  GameState,
  ActionOption,
  PlayerId,
  PlayerState,
  PlayerView,
  SeqRange,
  SeatView,
  YouView,
  ChannelId,
  ChatLine,
  ChatMessage,
  ExpeditionReportView,
} from "./types.ts";
import { drugEffectsSeenBy } from "./drugs.ts";
import { fruitEffectsSeenBy } from "./fruits.ts";
import { consumeEffectsView } from "./consumeEffects.ts";
import { retellableJokes } from "./jokes.ts";

/**
 * A chat message as a view carries it: field by field, so a name stored by an older build never goes out, with its
 * ticks from `marks` (`GameState.chatMarks`) drawn into the text (`markedText`). A message a Watchman sent through a
 * camera (#713) goes out as the camera's, to its sender too: no `from`, and nothing else about who sent it. Only an
 * all-seeing replay passes `unmask`.
 */
export function messageView({ id, seq, cycle, at, channel, from, viaCamera, isBot, text, system, announcement, projects, trade }: Readonly<ChatMessage>, marks: Readonly<GameState["chatMarks"]>, unmask = false): ChatMessage {
  const key = chatMarkKey(channel, seq);
  const shown = markedText(text, Object.hasOwn(marks, key) ? marks[key] : undefined);
  const sender = viaCamera ? { from: unmask ? from : null, viaCamera, isBot: unmask && isBot } : { from, isBot };
  return { id, seq, cycle, ...(at !== undefined && { at }), channel, ...sender, text: shown, ...(system && { system }), ...(announcement !== undefined && { announcement }), ...(projects && { projects: projects.map((c) => ({ ...c })) }), ...(trade && { trade: copySharedTrade(trade) }) };
}

/**
 * Where page `page` of `channel` is for a player asking for it (#355): in the state (the open page or the tail), in
 * storage, or null when they may not have it: a channel they can't read now (`readChannels`: left, no iTrackie, dead,
 * a human asking for the Mush channel) or a page not begun. One null for every refusal, so asking says nothing about a
 * channel you can't read. The server reads storage only after this says "stored".
 */
export function chatPageSource(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, page: number): "state" | "stored" | null {
  const you = findPlayer(state, playerId);
  const bounds = you && readableFrom(state, you).get(channel);
  if (!you || !bounds || !Number.isSafeInteger(page) || page < 0) return null;
  const visible = readableCount(state, channel, bounds);
  if (visible === 0) return null;
  const lastVisible = chatPageOf(visible - 1);
  // A channel read through a Radio Piracy hack starts at the hack; a dead player's death room stops at death (#605).
  if (page > lastVisible || page < chatPageOf(bounds.from)) return null;
  const lastInState = chatPageOf((state.chatSeq[channel] ?? 0) - 1);
  return page >= lastInState - 1 ? "state" : "stored";
}

/**
 * Page `page` of `channel` as `playerId` may read it (#355), projected like a live view's chat (`messageView`, ticks
 * drawn in, no `id`), or null for every refusal (`chatPageSource`). `stored` is the page as the server stored it, read
 * only for a "stored" page; the access check runs again here, so a read that waited on storage can't outlast it.
 */
export function chatPageView(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, page: number, stored?: readonly ChatMessage[]): ChatLine[] | null {
  const source = chatPageSource(state, playerId, channel, page);
  const messages = source === "state" ? state.chat : source === "stored" ? stored : undefined;
  const you = findPlayer(state, playerId);
  if (!messages || !you) return null;
  const bounds = readableFrom(state, you).get(channel);
  return messages.filter((m) => m.channel === channel && chatPageOf(m.seq) === page && inReadableBounds(bounds, m.seq) && heardBy(you, m)).map((m) => {
    const { id: _id, ...line } = messageView(m, state.chatMarks);
    return line;
  });
}

/**
 * Your unheard messages in the channels you read now (`PlayerView.chatUnheard`), or nothing when there are none. A
 * channel read through a Radio Piracy hack (`from` above 0) counts everything before the hack as unheard, so it never
 * shows as unread. Ranges are clamped to `[from, to)` so a dead player's frozen death room never leaks post-death seqs.
 */
function unheardView(you: Readonly<PlayerState>, channels: ReadonlyMap<ChannelId, ReadableBounds>): Pick<PlayerView, "chatUnheard"> {
  const entries = [...channels].flatMap(([c, { from, to }]) => {
    const ranges: SeqRange[] = [
      ...(from > 0 && (to === undefined || to > 0) ? [[0, to === undefined ? from : Math.min(from, to)] as SeqRange] : []),
      ...(you.unheard?.[c] ?? [])
        .map(([a, b]): SeqRange => [Math.max(a, from), to === undefined ? b : Math.min(b, to)])
        .filter(([a, b]) => b > a),
    ];
    return ranges.length > 0 ? [[c, ranges]] : [];
  });
  return entries.length > 0 ? { chatUnheard: Object.fromEntries(entries) } : {};
}

/** Every thread, as a view carries it (for readers of global chat). */
export function threadsView(state: Readonly<Pick<GameState, "threads">>): PlayerView["threads"] {
  return state.threads.map(({ id, name, from, createdBy, cycle }) => ({ id, name, ...(from !== undefined && { from }), createdBy, cycle }));
}

export { sharedPlanetsView };

/**
 * The only way game data leaves the server. Everything hidden (other players'
 * roles, private log entries, RNG state) must be stripped here. It is
 * `seatViewFor` without log ids (`PlayerView.log` says why).
 */
export function viewFor(state: GameState, playerId: PlayerId): PlayerView {
  const view = seatViewFor(state, playerId);
  return { ...view, log: view.log.map(({ id: _id, ...line }) => line), chat: view.chat.map(({ id: _id, ...line }) => line) };
}

/**
 * `viewFor` with each log line's id, for the replay (`perspective`). Never send one to a live player: Biome forbids it
 * in `server/src`.
 */
export function seatViewFor(state: GameState, playerId: PlayerId): SeatView {
  return withItemsFrozen(() => buildSeatView(state, playerId));
}

function buildSeatView(state: GameState, playerId: PlayerId): SeatView {
  const you = findPlayer(state, playerId);
  if (!you) throw new Error(`Unknown player ${playerId}`);
  // Comatose while the game runs (#489): total blindness, see `blindView`. The end screen still works once ended.
  const blind = state.phase === "playing" && isComatose(you);
  // Your own channels, and the ones you read only through a Radio Piracy hack, each from its first readable message.
  const readable = readableFrom(state, you);
  // A living Tracker's private `the_list` status and its count, while a print is possible (theList.ts).
  const listSize = trackerListSize(state, you);
  // A dead Mush may watch a living Mush teammate (#514); they already know who the Mush are and who is alive.
  const watchable = watchTargets(state, you.id);
  return {
    // What a coma hides. A field added below instead reaches a comatose player: list it in COMA_FIELDS (leakFields.ts).
    ...(blind ? blindView() : sensedView(state, you, readable)),
    you: youView(state, you, { blind, readable, listSize }),
    ...statusesView(state, you, listSize),
    ...chatView(state, you, readable),
    ...sharedEntriesView(state, you, readable),
    phase: state.phase,
    winner: state.winner,
    ending: state.ending,
    // Names and roles are hidden while the game runs, and when staff retire a ship (#353: neutral notice, no role reveal).
    crew: crewRevealView(state),
    shipStats: state.phase === "ended" && state.ending !== "retired" ? clone(state.shipStats) : null,
    humansLeft: humansLeftView(state),
    rooms: state.config.rooms,
    inventorySlots: inventorySlots(state, you),
    logSeen: you.logSeen,
    logWindows: { room: logWindowOf(state, you), private: privateLogWindow(state) },
    movement: movementRules(state, you),
    config: publicConfigView(state),
    maxAp: you.maxAp,
    maxMp: you.maxMp,
    maxHp: you.maxHp,
    maxMorale: you.maxMorale,
    caps: capBreakdown(state, you),
    maxPlanets: state.config.astro.maxPlanets,
    ...(state.shipName !== undefined && { shipName: state.shipName }),
    actions: viewActionOptions(state, you),
    ...(watchable.length > 0 && { watchable }),
  };
}

/** Your own seat, without what is kept even from you. `listSize` is `trackerListSize`'s. */
function youView(state: GameState, you: PlayerState, { blind, readable, listSize }: { blind: boolean; readable: ReadonlyMap<ChannelId, ReadableBounds>; listSize: number | null }): YouView {
  // Nobody's account name goes out while the game runs, not even your own: people are known by character.
  // Who cursed you is never sent, even to you; nor which seat plays you, whether you used Transfer, or your action
  // history (only Interrogate and Chitchat reveal it, history.ts), nor Lethargy's count (`lyingSince`; only its AP shows).
  const {
    name: _name,
    outcastBy: _outcastBy,
    mind: _mind,
    transferUsed: _transferUsed,
    epigeneticsUsed: _epigeneticsUsed,
    massMoulderingUsed: _massMoulderingUsed,
    fairyRingUsed: _fairyRingUsed,
    history: _history,
    lastSeenAt: _lastSeenAt,
    inactivity: _inactivity,
    inactiveFrom: _inactiveFrom,
    lyingSince: _lyingSince,
    enteredFrom: _enteredFrom,
    enteredRoomAt: _enteredRoomAt,
    pendingDiseases: _pendingDiseases,
    diseaseImmunity: _diseaseImmunity,
    badLuckBy: _badLuckBy,
    statusCycles: _statusCycles,
    statusStacks: _statusStacks,
    calmedDisorders: _calmedDisorders,
    fungalVisionToday: _fungalVisionToday,
    statementsUsed: _statementsUsed,
    missedLogs: _missedLogs,
    privateLogSeq: _privateLogSeq,
    unheard: _unheard,
    chatMentions: _chatMentions, // filtered by readable channels and sent as `you.mentions`
    watching: _watching, // the view's own `watching` has the room, checked (`watchedRoom`)
    radioHack: _radioHack, // the view's `radioHack` says what the hacker may use
    radioHackedOwners: _radioHackedOwners, // server-only set of hacked iTrackie owners for Radio Piracy stats (#765)
    deathUnknown: _deathUnknown,
    deathHolds: _deathHolds,
    pendingDeathGlory: _pendingDeathGlory,
    deathCutoff: _deathCutoff, // never sent; `viewFor` applies it to the death room's log and chat (#605)
    compulsionGrace: _compulsionGrace, // Pyromania's grace is hidden even from its owner
    glory: _glory, // only its totals go out (below); the breakdown and sealed gains wait for the end
    deathCause: _deathCause, // never sent on `you`; everyone's cause reaches `crew` once ended (#416)
    stats: _stats, // never sent on `you`; everyone's stats reach `crew` once `phase === "ended"` (#565)
    ...yours
  } = you;
  const protecting = protectingOf(state, you.id);
  return {
    ...yours,
    ...(protecting !== undefined ? { protecting } : {}),
    ...(listSize !== null ? { listSize } : {}),
    // The faction's shared count and cap, so living Mush only (owner, 2026-12-27).
    ...(you.role === "mush" && you.alive && !blind ? { sporesLeftToday: sporesLeftToday(state, you), sporesPerDay: sporesPerDay(state, you) } : {}),
    // Your own curses are never sent, in any form (curses.ts).
    modifiers: withoutCurses(you.modifiers),
    statuses: withoutCurses(you.statuses),
    mushSkills: [...you.mushSkills],
    current: you.current && { action: you.current.action, since: you.current.since, until: you.current.until },
    queue: you.queue.map((q) => q.action),
    glory: blind ? null : { score: you.glory.score, asHuman: you.glory.asHuman },
    mentions: mentionsView(you, readable),
  };
}

/** Your own statuses, with their badge counts and which disorders are calmed. `listSize` is `trackerListSize`'s. */
function statusesView(state: GameState, you: PlayerState, listSize: number | null): Pick<PlayerView, "statuses" | "statusCounts" | "calmedStatuses"> {
  const statuses = listSize === null ? withoutCurses(statusesOf(state, you)) : [...withoutCurses(statusesOf(state, you)), "the_list"];
  const statusCounts: PlayerView["statusCounts"] = {};
  for (const id of statuses) {
    const cycles = showsStatusCountdown(id) ? (you.statusCycles[id] ?? 0) : 0;
    const stacks = stacksOf(you, id);
    if (cycles > 0) statusCounts[id] = { kind: "cycles", count: cycles };
    else if (stacks > 0) statusCounts[id] = { kind: "stacks", count: stacks };
  }
  if (listSize !== null) statusCounts["the_list"] = { kind: "stacks", count: listSize };
  const calmedStatuses: StatusId[] = you.calmedDisorders
    ? Object.keys(you.calmedDisorders).filter((id) => statuses.includes(id) && (you.calmedDisorders![id] ?? 0) > 0)
    : [];
  return { statuses, statusCounts, calmedStatuses };
}

type ChatFields = "chat" | "chatCounts" | "chatUnheard" | "chatChannels" | "readChannels" | "radioHack" | "plans" | "threads" | "announcement" | "announceFrom" | "channelLimit";

/** Chat as you read it: the messages, plans and threads of your `readable` channels, and where you may post. */
function chatView(state: GameState, you: PlayerState, readable: ReadonlyMap<ChannelId, ReadableBounds>): Pick<SeatView, ChatFields> {
  const hack = activeHack(state, you);
  return {
    chat: state.chat.filter((m) => inReadableBounds(readable.get(m.channel), m.seq) && heardBy(you, m)).map((m) => messageView(m, state.chatMarks)),
    chatCounts: Object.fromEntries(
      [...readable].flatMap(([c, bounds]) => {
        const count = readableCount(state, c, bounds);
        return count > 0 ? [[c, count]] : [];
      }),
    ),
    ...unheardView(you, readable),
    chatChannels: chatChannels(state, you),
    readChannels: [...readable.keys()],
    ...(hack && { radioHack: { target: hack.target.id, channels: hack.channels } }),
    // Your own channels' only: a hack doesn't show plans.
    plans: plansView(state, readChannels(state, you)),
    threads: readable.has("global") ? threadsView(state) : [],
    // Public (#393): everyone gets it, the dead and those without an iTrackie included.
    announcement: state.announcement && { ...state.announcement },
    announceFrom: announceFrom(state, you),
    channelLimit: channelLimit(state, you),
  };
}

type SharedEntryFields =
  | "sharedPlanets"
  | "sharedPlants"
  | "sharedPilgred"
  | "sharedProjects"
  | "finalTrackers"
  | "canSharePlanets"
  | "canSharePlants"
  | "canSharePilgred"
  | "canShareProjects"
  | "canShareTrades";

/** What the crew shared in the iTrackie's feature channels, to whoever reads each one, and what you may share now. */
function sharedEntriesView(state: GameState, you: PlayerState, readable: ReadonlyMap<ChannelId, ReadableBounds>): Pick<PlayerView, SharedEntryFields> {
  return {
    sharedPlanets: readable.has("astrophysics") ? sharedPlanetsView(state, you.id) : [],
    sharedPlants: readable.has("botany") ? sharedPlantsView(state) : null,
    sharedPilgred: readable.has("pilgred") ? sharedPilgredView(state) : null,
    sharedProjects: readable.has("neron") ? sharedProjectsView(state) : null,
    finalTrackers: finalTrackersView(state),
    canSharePlanets: canSharePlanets(state, you),
    canSharePlants: canSharePlants(state, you),
    canSharePilgred: canSharePilgred(state, you),
    canShareProjects: canShareProjects(state, you),
    canShareTrades: canShareTrades(state, you),
  };
}

/**
 * What you see of the room and the ship while comatose (#489): nothing. Its keys are the fields a coma hides
 * (`SensedView`), so a field added here or to `sensedView` doesn't compile until the other has it too. A new field
 * that a comatose player shouldn't get belongs in these two, not in `buildSeatView`. Exported for the test that checks
 * every other field is in COMA_FIELDS (tools/tests/leaks/fields.test.ts).
 */
export function blindView() {
  return {
    ...noLivingView(),
    drugEffects: null,
    fruitEffects: null,
    consumeEffects: {},
    jokes: [],
    players: [],
    unidentified: [],
    invalidMarkers: [],
    cycle: 0,
    day: 0,
    cycleOfDay: 0,
    startCycle: 0,
    preselection: false,
    livingAlphaMush: 0,
    sleepers: [],
    inventory: [],
    log: [],
    privateChannels: [],
    bonds: { to: [], from: [] },
    ship: null,
    hunters: { count: 0, targeting: 0, list: null, merchants: null, turrets: null, gunners: null, hostilesAboard: 0 },
    research: {},
    projects: {},
    discardedProjects: [],
    pilgred: null,
    relay: { research: {}, projects: {}, pilgred: null },
    yourTokens: { research: {}, pilgred: 0 },
    pilgredRepaired: false,
    edenComputed: false,
    humanTankFull: false,
    comms: { linked: false, rebels: {}, terminal: null },
    minigame: { running: null, canOpen: false },
    expedition: null,
    icarusSeats: 0,
    lost: [],
    planets: [],
    patrolShip: null,
    navigation: { orbiting: false, traveling: false, orbitPicture: null, orbitName: null, heading: null, lastTurn: null },
    titles: [],
    launched: null,
  } satisfies Partial<SeatView>;
}

/** The fields a coma hides: all of `blindView`'s. */
type SensedView = Pick<SeatView, keyof ReturnType<typeof blindView>>;

/** What you see of the room and the ship, dead or alive, unless comatose (`blindView`). */
function sensedView(state: GameState, you: PlayerState, readable: ReadonlyMap<ChannelId, ReadableBounds>): SensedView {
  const others = state.players.filter((p) => p.id !== you.id);
  const readsAstrophysics = readable.has("astrophysics");
  // Beyond your own room you track the ship only through your own iTrackie (`hasITrackie`; owner, 2026-12-08, 2026-12-28):
  // other people's places (ACTOPI's names and the unidentified dots alike), fires, broken equipment and broken doors.
  const tracking = you.alive && hasITrackie(state, you);
  // The dead see nothing that depends on a room (decided 2026-10-16, #45): no room log, items, equipment, or anyone's
  // location or room-only details.
  const perceived = you.alive ? perceivedRooms(state, you) : [];
  // Without ACTOPI, anyone outside your room is a room-only dot: no identity, so no room on their entry.
  // A dead body is a corpse item, not a person in a room: nobody gets a dead player's room.
  // The Mush and the dead always know who is dead; a living human only the known deaths (owner, 2026-12-06, #464).
  const knowsDeath = (o: Readonly<PlayerState>) => deathKnown(o, you.role === "mush" || !you.alive);
  const placement = placePeople(state, seemingAlive(others, { knowsDeath }), { self: you.id, inSight: perceived.map((r) => r.room), actopi: state.bios.actopi, tracking, seesItem: (item) => seesItem(item, you) });
  // Your eyes, on no room yet: how you see people out of sight. `sightInto` turns them on a room you perceive.
  const sight: Sight = {
    here: () => false,
    placed: (o) => placement.rooms.get(o.id),
    doorSpots: hasSkill(you, "hunt"),
    curses: (o) => curseStatusesSeenBy(you, o),
    knowsDeath,
    seesLivingMush: you.role === "mush",
    mushSkills: you.role === "mush",
    contamination: (o) => contaminationSeenBy(state, you, o),
    allBusy: false,
    seesItem: (item) => seesItem(item, you),
    items: itemSightFor(you),
    equipment: equipmentSightFor(you),
    roomSecrets: you.alive && you.role === "mush",
  };
  const sightInto = ({ room, tracker }: PerceivedRoom): Sight => ({ ...sight, here: (r) => r === room, doorSpots: tracker });
  const sights = new Map(perceived.map((r) => [r.room, sightInto(r)]));
  const camera = perceived.find((r) => r.viaCamera);
  const watching = camera ? { room: camera.room, logWindow: state.config.logWindow.tracker, logSeen: you.watching?.seen ?? 0, ...roomContentsView(state, camera.room, sightInto(camera)) } : null;
  // At a turret or flying a ship: sees what is in space to shoot at.
  const gunner = you.alive && (turretsHere(state, you).length > 0 || shipAboard(you) !== undefined);
  const logWindow = logWindowOf(state, you);
  const tracksHere = tracksOwnRoom(state, you);
  const drugEffects = drugEffectsSeenBy(state, you);
  const fruitEffects = fruitEffectsSeenBy(state, you);
  return {
    drugEffects,
    fruitEffects,
    consumeEffects: consumeEffectsView(state, drugEffects, fruitEffects),
    jokes: retellableJokes(state, you).map(({ id, text }) => ({ id, text })),
    players: others.map((o) => otherPlayerView(state, o, sights.get(o.room) ?? sight)),
    // The lost and anyone in space are left out (`placePeople`).
    unidentified: placement.unidentified,
    invalidMarkers: placement.invalidMarkers,
    cycle: state.cycle,
    ...dayOf(state),
    startCycle: state.startCycle,
    preselection: state.preselection,
    livingAlphaMush: livingAlphaMushSeen(state, sight),
    sleepers: state.preselection ? state.lineup.filter((c) => !state.players.some((p) => p.character === c)) : [],
    inventory: itemsIn(state, { kind: "player", id: you.id }).map((item) => itemView(state, item, you)),
    ...(you.alive ? livingView(state, you, { sight: sights.get(you.room) ?? sight, tracking, watching }) : noLivingView()),
    // `seesLine` (log.ts) says which lines are yours; room lines only within your window (#365), your private lines
    // within `privateLogWindow` (16 cycles for everyone, #578).
    // A private line names only you in the view: no one learns who else saw it (`leaked` marks a secret line others saw).
    // `kind` and `leaked` go with every line you see (#366). A crew move's direction only with Tracker (`moveLineFor`).
    // `maskedActor`, `defaced`, `actor`, and `privateSeq` are stripped here (`own: true` is set only when `actor === you.id`).
    // A line of the room you watch (#713), or of your own as a Watchman with a working camera there (`tracksOwnRoom`),
    // keeps a Tracker's window and directions, whether or not you have the skill.
    log: state.log.flatMap((e) => {
      const viaCamera = camera !== undefined && e.room === camera.room && e.visibleTo === "all";
      return seesLine(state, e, you) && inReaderWindow(state, e, viaCamera ? state.config.logWindow.tracker : logWindow) ? [publicLogLine(e, you, viaCamera || (tracksHere && e.room === you.room))] : [];
    }),
    // A channel read through a hack is listed too, marked `tapped` (its plans stay its members'). The dead see none, though
    // they stay a member until their death is known (#465).
    privateChannels: state.channels
      .filter((c) => (you.alive && c.members.includes(you.id)) || readable.has(c.id))
      .map((c) => ({ ...c, members: [...c.members], ...(!c.members.includes(you.id) && { tapped: true as const }) })),
    bonds: {
      to: [...(state.bonds[you.id] ?? [])],
      from: state.players.filter((o) => state.bonds[o.id]?.includes(you.id)).map((o) => o.id),
    },
    // While the BIOS has the shield off, it shows as 0 (Claude's default, 2026-10-24); its points are kept.
    ship: shipView(state),
    // How many, to everyone; each hunter's hp and every turret's charges, to the living in a turret room (owner, 2026-10-24);
    // the hunters' hp also to a living pilot in flight (owner, 2026-10-28).
    hunters: huntersView(state, gunner),
    ...relayView(state, you, readable.has("neron")),
    pilgredRepaired: isPilgredRepaired(state),
    edenComputed: state.eden.computed,
    humanTankFull: hasMushDied(state),
    comms: { linked: state.comms.linked, rebels: rebelStatuses(state), terminal: you.alive && comTerminalsHere(state, you).length > 0 ? commsTerminalView(state, you) : null },
    minigame: playerMinigameView(state, you),
    expedition: expeditionView(state, you, readsAstrophysics),
    icarusSeats: maxCrew(state),
    // Who is lost, and where: a public alert (owner, 2026-11-08, #357; phase 2 accepted it); an unknown death there stays listed until the ship leaves (#466).
    lost: lostSeen(state, knowsDeath).map((p) => ({ name: p.character, planet: orbitName(state) ?? "" })),
    // Your own planets only, and only the tags an analysis revealed (owner, 2026-10-19).
    planets: planetsOf(state, you.id).map((p) => ({
      id: p.id,
      name: p.name,
      direction: p.direction,
      distance: p.distance,
      sectors: p.sectors.map((s) => (s.known ? s.tag : null)),
      ...(p.id === state.navigation.orbit && { orbited: true as const }),
    })),
    patrolShip: patrolShipView(state, you),
    navigation: navigationView(state, { seesHeading: you.alive && commandTerminalsHere(state, you).length > 0, readsAstrophysics }),
    titles: titlesView(state, knowsDeath),
    launched: state.launched ? { ...state.launched } : null,
  };
}

/** What only the living see, for someone who doesn't: the dead and the comatose. Its keys are `LivingView`'s. */
function noLivingView() {
  return {
    ...unseenRoomContents(),
    watching: null,
    burningRooms: [],
    brokenDoors: [],
    alerts: { fires: 0, broken: 0, doors: 0, reports: [], gravity: null, lowOxygen: false, lowHull: false, famine: false },
    researchNeeds: null,
    bios: null,
    biosFrozen: 0,
    cpuPriority: null,
    expeditions: [],
    launchKeys: null,
  } satisfies Partial<SeatView>;
}

/** The fields only the living see: all of `noLivingView`'s. */
type LivingView = Pick<SeatView, keyof ReturnType<typeof noLivingView>>;

/** What only the living see: `you` is alive and not `blind` (`buildSeatView`). `tracking`: they have an iTrackie (`hasITrackie`). */
function livingView(state: GameState, you: PlayerState, { sight, tracking, watching }: { sight: Sight; tracking: boolean; watching: SeatView["watching"] }): LivingView {
  const alerts = alertsFor(state);
  return {
    ...roomContentsView(state, you.room, sight),
    watching,
    // Reported fires, by players or Fire detectors (#444); an unreported fire's room reaches nobody.
    // Without an iTrackie, only your own room's (`tracking`).
    burningRooms: state.fires.filter((room) => fireReported(state, room) && (tracking || room === you.room)),
    // Broken doors aboard, only once Defective piston sensors is complete (#330); without an iTrackie, your room's.
    brokenDoors: doorsDetected(state) ? brokenDoors(state).filter((d) => tracking || doorTouches(d, you.room)) : [],
    // The ship's alerts; without an iTrackie, only your own room's.
    alerts: tracking ? alerts : alertsInRoom(alerts, state, you.room),
    researchNeeds: canWorkResearch(state, you) && equipmentHere(state, you, "RESEARCH_LAB").length > 0 ? researchNeedsView(state, you.room) : null,
    bios: biosTerminalsHere(state, you).length > 0 ? { ...state.bios, disabledProjects: [...state.bios.disabledProjects] } : null,
    biosFrozen: biosTerminalsHere(state, you).length > 0 ? biosFrozenFor(state) : 0,
    cpuPriority: state.bios.cpu_priority,
    // Only the crew sees a report (owner, 2026-10-31), and only while alive, like their private log lines.
    expeditions: expeditionReportsView(state, you),
    launchKeys: commandTerminalsHere(state, you).length > 0 ? { ...state.launchKeys } : null,
  };
}

/** The reports of the expeditions you went on. */
function expeditionReportsView(state: GameState, you: PlayerState): ExpeditionReportView[] {
  return state.expeditions
    .filter((r) => r.members.includes(you.id))
    .map((report) => {
      // A member who got lost sees the report up to that line (owner, 2026-11-08, #357), and no more of it.
      const away = state.expedition?.report === report.id && report.lostAt?.[you.id] === undefined;
      return { ...reportView(report, you.id), ...(away && { away: true as const }) };
    });
}

/** Whether you can do an offered action now, rather than lacking the points for it. */
export const affordable = (option: Readonly<ActionOption>): boolean => option.lacks.length === 0;

/** The actions a view lets you do right now: its affordable options. */
export const legalIn = (view: Pick<PlayerView, "actions">): Action[] => view.actions.filter(affordable).map((o) => o.action);

/**
 * The expedition under way, to everyone (owner, 2026-11-07): who is out, the planet, when they are back; the report's
 * id only to a living member, who already has the report.
 */
function expeditionView(state: GameState, you: PlayerState, readsAstrophysics: boolean): PlayerView["expedition"] {
  const away = state.expedition;
  if (!away) return null;
  const report = state.expeditions.find((r) => r.id === away.report)!;
  // The Astrophysics entry shared from the planet being explored, to whoever reads that feature (owner, 2026-11-19):
  // the link stays on the server, so the entries never carry a planet id.
  const shared = readsAstrophysics ? state.sharedPlanets.find((e) => e.planet === away.planet)?.id : undefined;
  // The next sector, to a U-turn or Traitor holder still with the crew (owner, 2026-11-17).
  const next = nextSectorFor(state, you);
  const member = withCrew(state, you) && report.members.includes(you.id);
  // Each member's exact HP as of the latest step (`away.hp`), to a member still with the crew, for those still with it
  // (owner, 2026-11-19): a lost member's screen shows them alone, and the crew no longer sees theirs.
  const hp = member
    ? report.members
        .map((id) => state.players.find((p) => p.id === id)!)
        .filter((p) => withCrew(state, p) && away.hp[p.id] !== undefined)
        .map((p) => ({ name: p.character, hp: away.hp[p.id]! }))
    : undefined;
  return {
    crew: [...report.crew],
    planet: report.planet,
    returnAt: expeditionReturnAt(state)!,
    // Public, as the timer already reveals both (docs/plans/archive/expedition-ui.md).
    steps: away.sectors.length,
    nextAt: away.nextAt,
    // The patrol ship that landed (owner, 2026-11-09, #359): public, as its bay shows it out and the crew is named.
    ...(report.ship !== undefined && { ship: report.ship }),
    ...(member && { report: report.id }),
    ...(next !== undefined && { next }),
    ...(hp && { hp }),
    ...(shared !== undefined && { shared }),
  };
}

/** Your own ship's armor and charges, and how much debris is out there (only if it may collect), while you fly it. */
function patrolShipView(state: GameState, you: PlayerState): PlayerView["patrolShip"] {
  const ship = you.alive ? shipAboard(you) : undefined;
  if (!ship) return null;
  const { armor, charges } = state.patrolShips[ship.id]!;
  return { id: ship.id, armor, maxArmor: state.config.patrol.armor[ship.kind], charges: ship.kind === "pasiphae" ? null : charges, debris: canScavenge(state, ship) ? state.space.length : null };
}
