// Hidden information, bluntly (issues #101 and #102): give every hidden value in a game a unique sentinel, serialize each
// seat's view, and check that each sentinel shows up only in the views allowed to have it. This catches a leak
// through any view field, including ones nobody thought to check. Which state fields exist, and who may see
// each, is in leakFields.ts; a new field fails here until it is listed there.

import { describe, expect, it } from "vitest";
import type { CharacterId } from "../src/characters.ts";
import { roomChannel } from "../src/chat.ts";
import { fullViewFor } from "../src/fullView.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { publicSpectatorView } from "../src/publicSpectator.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { endGame } from "../src/victory.ts";
import { type GameState, MUSH_CHANNEL, type PlayerId } from "../src/types.ts";
import { GAME_STATE_FIELDS, ITEM_STATE_FIELDS, PLAYER_STATE_FIELDS } from "./leakFields.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const HERE = "LABORATORY";
const ELSEWHERE = "REFECTORY";
const SEATS = ["p0", "p1", "p2", "p3"];

interface Sentinel {
  what: string;
  value: string | number;
  /** The seats whose views may contain it. */
  seenBy: PlayerId[];
}

/**
 * p0 (Mush), p1 and p2 (humans) in the laboratory, p3 (human) in the refectory. Every hidden value is a sentinel:
 * a number or string that appears nowhere else in the game.
 */
function ship(): { state: GameState; sentinels: Sentinel[] } {
  const s = createGame(makeSeats(4), testConfig({ startInventory: [ITRACKIE_ITEM] }), 1, { p0: "mush" });
  const sentinels: Sentinel[] = [];
  let next = 734_101;
  const num = (what: string, seenBy: PlayerId[]): number => {
    const value = (next += 7);
    sentinels.push({ what, value, seenBy });
    return value;
  };
  const str = (what: string, seenBy: PlayerId[]): string => {
    const value = `sentinel-${what}`;
    sentinels.push({ what, value, seenBy });
    return value;
  };

  s.incidentPoints = num("incidentPoints", []);
  s.apSpentToday = num("apSpentToday", []);
  s.hullLost = num("hullLost", []);
  s.naturalistSown = [str("naturalistSown", [])];
  s.titleHistory.push({ title: "commander", holder: str("titleHistoryHolder", []), from: num("titleHistoryFrom", []), to: num("titleHistoryTo", []) });
  for (const p of s.players) {
    const own = [p.id];
    p.room = p.id === "p3" ? ELSEWHERE : HERE;
    p.name = str(`name-${p.id}`, []);
    p.mind = str(`mind-${p.id}`, []);
    p.transferUsed = true;
    p.epigeneticsUsed = true;
    p.massMoulderingUsed = true;
    p.fairyRingUsed = true;
    p.compulsionGrace = num(`compulsionGrace-${p.id}`, []);
    p.history = [str(`history-${p.id}`, [])];
    // A hack's iTrackie and counts are never sent, not even to the hacker (the view carries only `radioHack`).
    p.radioHack = { item: str(`radioHackItem-${p.id}`, []), chatSeq: { global: num(`radioHack-${p.id}`, []) } };
    p.radioHackedOwners = [str(`radioHackedOwners-${p.id}`, [])];
    p.badLuckBy = str(`badLuckBy-${p.id}`, []);
    // Watching through a camera (#713) is in no view as such; without a camera it isn't even going on.
    p.watching = { from: p.room, room: str(`watching-${p.id}`, []), seen: num(`watchingSeen-${p.id}`, []) };
    // A dead player's frozen death-room cutoff is never sent, not even to the owner (#605).
    p.deathCutoff = { room: p.room, log: num(`deathCutoff-log-${p.id}`, []), chat: num(`deathCutoff-chat-${p.id}`, []) };
    // Whose glory waits on this death (#464).
    p.pendingDeathGlory = [{ mind: str(`pendingDeathGloryMind-${p.id}`, []), cause: "MUSH_FEAR", points: num(`pendingDeathGlory-${p.id}`, []), real: true }];
    p.chatMentions = {
      global: [num(`chatMentions-global-${p.id}`, own)],
      "pc-1": [num(`chatMentions-private-${p.id}`, p.id === "p1" || p.id === "p3" ? own : [])],
    };
    p.bodyTakenBy = str(`bodyTakenBy-${p.id}`, own) as typeof p.character;
    p.ap = num(`ap-${p.id}`, own);
    p.mp = num(`mp-${p.id}`, own);
    p.hp = num(`hp-${p.id}`, own);
    p.morale = num(`morale-${p.id}`, own);
    p.sanity = num(`sanity-${p.id}`, own);
    p.maxMorale = num(`maxMorale-${p.id}`, own);
    p.satiety = num(`satiety-${p.id}`, own);
    p.satietyZeroSince = num(`satietyZeroSince-${p.id}`, own);
    p.lastSeenAt = num(`lastSeenAt-${p.id}`, []);
    p.inactiveFrom = num(`inactiveFrom-${p.id}`, []);
    p.statusCycles = {
      cold_disease: num(`diseaseDuration-${p.id}`, []),
      bad_luck_curse: num(`curseDuration-${p.id}`, []),
      immune: num(`immuneCycles-${p.id}`, p.modifiers.includes("immunity") ? [] : own),
      treat_disease: num(`treatDiseaseCycles-${p.id}`, own),
      energize: num(`energizeCycles-${p.id}`, own),
      perception: num(`perceptionCycles-${p.id}`, own),
    };
    p.statusStacks = { independent: num(`statusStacks-${p.id}`, own) };
    p.statementsUsed = [str(`statementsUsed-${p.id}`, [])];
    p.calmedDisorders = { depression_disorder: num(`calmedDisorderCycles-${p.id}`, []) };
    p.diseaseImmunity = { [str(`diseaseImmunity-${p.id}`, [])]: num(`diseaseImmunityAt-${p.id}`, []) };
    p.pendingDiseases = [{ id: str(`pendingDisease-${p.id}`, []), atCycle: num(`pendingDiseaseAt-${p.id}`, []) }];
    p.spores = num(`spores-${p.id}`, own);
    p.glory = {
      score: num(`gloryScore-${p.id}`, own),
      asHuman: num(`gloryAsHuman-${p.id}`, own),
      byCause: { CYCLE_HUMAN: { n: num(`gloryByCauseN-${p.id}`, []), points: num(`gloryByCausePoints-${p.id}`, []) } },
      sealed: { CYCLE_HUMAN: { n: num(`glorySealedN-${p.id}`, []), points: num(`glorySealedPoints-${p.id}`, []) } },
    };
    p.stats = { rooms_moved: num(`stats-${p.id}`, []) };
    for (const r of Object.keys(p.resources) as (keyof typeof p.resources)[]) p.resources[r] = num(`resources.${r}-${p.id}`, own);
    p.modifiers.push(str(`modifier-${p.id}`, own));
    // Unknown status ids count as private; skills and beds show to the living in the same room.
    p.statuses.push(str(`status-${p.id}`, own));
    const room = p.room === HERE ? ["p0", "p1", "p2"] : ["p3"];
    p.skills.push(str(`skill-${p.id}`, room));
    p.bookSkill = str(`bookSkill-${p.id}`, room);
    p.mushSkills.push(str(`mushSkill-${p.id}`, own));
    p.lyingIn = str(`lyingIn-${p.id}`, room);
    p.lyingSince = num(`lyingSince-${p.id}`, []);
    p.enteredRoomAt = num(`enteredRoomAt-${p.id}`, []);
    // A door spot says where they came from: only a Tracker roommate sees it (logWindow.test.ts), and nobody here is one.
    p.spot = { kind: "door", door: str(`spot-${p.id}`, own) };
    p.pushedBy = str(`pushedBy-${p.id}`, room);
    p.protectedBy = str(`protectedBy-${p.id}`, room);
    p.accommodationOffers = [{ by: str(`accommodationOffers-${p.id}`, own), until: num(`accommodationOfferUntil-${p.id}`, own) }];
    p.current = {
      action: { type: "take", item: str(`current-${p.id}`, own) },
      since: 1,
      until: 2,
      adjustment: { ap: 0, mp: 0 },
    };
    p.queue = [{ action: { type: "take", item: str(`queue-${p.id}`, own) }, adjustment: { ap: 0, mp: 0 } }];
    s.items.push({ id: str(`inventory-${p.id}`, own), type: "wrench", at: { kind: "player", id: p.id } });
    s.failureStreaks[p.id] = { scan_planet: num(`failureStreaks-${p.id}`, []) };
    s.pendingFires = [str("pendingFires", [])];
    s.trappedRooms = [str("trappedRooms", [])];
    s.deloggedBy[HERE] = str("deloggedBy", []);
    s.trapSetBy[HERE] = str("trapSetBy", []);
    // Who started a fire or disease chain, for their glory (#545), goes to nobody, the Mush included.
    s.fireBy[HERE] = str("fireBy", []);
    s.diseaseBy[p.id] = { cold_disease: str(`diseaseBy-${p.id}`, []) };
    s.fairyRings = [{ room: str("fairyRingRoom", []), owner: str(`fairyRingOwner-${p.id}`, []), tapped: true }];
    s.sharedOnDay[p.id] = num(`sharedOnDay-${p.id}`, []);
    s.planets[p.id] = [
      {
        id: str(`planet-${p.id}`, own),
        name: str(`planetName-${p.id}`, own),
        direction: "north",
        distance: num(`planetDistance-${p.id}`, own),
        sectors: [
          { tag: "FOREST", known: true },
          // biome-ignore lint/suspicious/noExplicitAny: a tag no real planet has, so it can be searched for
          { tag: str(`unknownTag-${p.id}`, []) as any, known: false },
        ],
      },
    ];
    s.log.push({ id: 10_000 + s.log.length, cycle: s.cycle, key: "test", params: { x: str(`privateLog-${p.id}`, own) }, room: p.room, visibleTo: [p.id], aggressive: true });
  }

  // Contamination is hidden from its owner; only a living Mush in their room sees it (p1 here, not p3 elsewhere).
  s.contamination.p1 = num("contamination-p1", ["p0"]);
  s.contamination.p3 = num("contamination-p3", []);
  s.rng = num("rng", []);
  s.npcs = { rng: num("npcRng", []), droneNames: [str("nextDroneName", [])] };
  // The unprinted lost analysis (#394) reaches nobody.
  s.lostAnalysis = { rng: num("lostAnalysisRng", []), rows: [{ character: str("lostAnalysisRow", []) as CharacterId, negative: true }] };
  // THE List's state (#266) reaches nobody, the starting Mush bodies included.
  s.theList = { rng: num("theListRng", []), startingMush: [str("theListStartingMush", []) as CharacterId], selectedAt: num("theListSelectedAt", []), printed: false };
  // The merchants' stream (#143) and the signals' id counter reach nobody.
  s.merchantRng = num("merchantRng", []);
  // The jukebox's seed (#477) reaches nobody.
  s.jukeboxSeed = num("jukeboxSeed", []);
  // Hybrids not yet grafted (#438) reach nobody, lore holders included.
  s.hybrids = { graft_fruit01_fruit02: { ap: 0, morale: 0, hp: 0, buffs: [], diseases: [], growCycles: num("hybridGrowCycles", []) } };
  s.signals.nextId = num("signalsNextId", []);
  s.sporesToday = num("sporesToday", []);
  s.mushTogether = num("mushTogether", []);
  s.mushChat = [{ cycle: 1, sent: num("mushChat-sent", []) }];
  s.mushLedger = [{ day: 1, pulled: num("mushLedger-pulled", []), used: num("mushLedger-used", []), ap: num("mushLedger-ap", []), actions: { [str("mushLedger-action", [])]: num("mushLedger-uses", []) }, met: [str("mushLedger-met", [])] }];
  s.mushActions = { last: str("mushActions-last", []), totals: { [str("mushActions-total", [])]: num("mushActions-uses", []) } };
  s.mushRooms = { actions: { [str("mushRooms-action", [])]: num("mushRooms-actions", []) }, entries: { [str("mushRooms-entry", [])]: num("mushRooms-entries", []) } };
  s.spikedOn.p0 = num("spikedOn-p0", []);
  s.spikeCount.p0 = num("spikeCount-p0", []);
  s.dispensedOn.anything = num("dispensedOn", []);
  s.nextItemId = num("nextItemId", []);
  s.nextLogId = num("nextLogId", []);
  s.nextChatId = num("nextChatId", []);
  s.nextThreadId = num("nextThreadId", []);
  s.nextPlanetId = num("nextPlanetId", []);
  s.nextSharedPlanetId = num("nextSharedPlanetId", []);
  // A shared planet's entry goes to every reader of the Astrophysics feature, but never the planet it came from.
  s.sharedPlanets.push({ id: "sp-1", planet: str("sharedPlanetSource", []), name: "Shared", sectors: [null], text: "Shared", by: "p0", day: 1, cycleOfDay: 1, stale: false, reports: [] });
  s.now = num("now", []);
  // An expedition report goes to its living members only (p1 here), never its seat ids.
  s.nextExpeditionId = num("nextExpeditionId", []);
  s.expeditions.push({
    id: str("expeditionId", ["p1"]),
    members: ["p1", str("expeditionMember", []) as PlayerId],
    crew: [],
    planet: str("expeditionPlanet", ["p1"]),
    events: [{ sector: "OXYGEN", kind: "oxygen", amount: num("expeditionOxygen", ["p1"]) }],
  });
  // Nobody is in a turret room, so no one sees a hunter's hp, id or countdown, or a turret's charges; only the count is public.
  s.hunters = { points: num("hunterPoints", []), since: num("huntersSince", []), nextId: num("hunterNextId", []), list: [{ id: str("hunterId", []), hp: num("hunterHp", []), hitChance: num("hunterHitChance", []), target: { kind: "ship" }, type: "asteroid", countdown: num("hunterCountdown", []), loot: [{ id: str("hunterLootId", []), type: str("hunterLootType", []) }] }] };
  s.turrets["LASER_TURRET_A_0:TURRET_COMMAND"] = num("turretCharges", []);
  // Nobody is aboard a patrol ship, so no one sees its armor or charges, or a hunter's hp from there.
  s.patrolShips.PATROL_SHIP_A_0!.armor = num("patrolArmor", []);
  s.patrolShips.PATROL_SHIP_A_0!.charges = num("patrolCharges", []);
  s.space.push({ id: str("debrisId", []), type: str("debrisType", []) });

  // Relay pools (relay.ts): progress only to the living in the target's room, rolls to nobody. The lab is HERE; nobody is
  // at NERON's core or the PILGRED terminal.
  // Below 100 (so not complete, which is public): a fraction of a sentinel.
  const scaled = (what: string, scale: number, seenBy: PlayerId[]) => {
    const value = (next += 7) / scale;
    sentinels.push({ what, value, seenBy });
    return value;
  };
  s.research.STEROIDS = scaled("researchProgress", 1e4, ["p0", "p1", "p2"]);
  s.projects.PLASMA_SHIELD = scaled("projectProgress", 1e4, []);
  s.projectDeck = ["PLASMA_SHIELD", ...s.projectDeck.filter((id) => id !== "PLASMA_SHIELD"), str("projectDeck", []) as never];
  s.lostProjects = [str("lostProjects", []) as never];
  s.pilgred.progress = scaled("pilgredProgress", 1e4, []);
  const roll = (what: string) => scaled(what, 1e7, []);
  // Pending samples' rolls and who contaminated one go to nobody (assay.ts), nor an assay batch's raw cycle (the lab gets its day and cycle, #722; spoiled makers are tested in assay.test.ts); nobody here is at a NERON core, so a project's session and waiting tokens go to nobody (who sees them there: projectRelay.test.ts).
  s.relay.research.STEROIDS = { tokens: [{ by: "p3", base: 6, roll: roll("researchRoll") }], pending: [{ by: "p3", base: 6, roll: roll("pendingRoll"), contaminatedBy: str("contaminatedBy", []) }], batches: [{ cycle: num("assayBatchCycle", []), spoiled: [{ by: "p3" }] }] };
  s.relay.projects.PLASMA_SHIELD = {
    batches: [
      { room: "NEXUS_ROOM", status: "open", holders: [str("sessionHolder", [])], tokens: [{ by: str("sessionToken", []), base: 6, roll: roll("sessionRoll") }] },
      { room: "SICK_BAY", status: "waiting", holders: [], tokens: [{ by: str("waitingToken", []), base: 6, roll: roll("waitingRoll") }] },
    ],
  };
  s.pilgred.pool.tokens.push({ by: "p3", base: 1, roll: roll("pilgredRoll") });
  s.pilgred.stages = [{ tokens: 1, cycle: num("pilgredStageCycle", []), mark: 50 }];
  s.shipStats = { rooms_moved: num("shipStats", []) };
  s.humansLeft = { start: num("humansLeftStart", []), moments: [{ kind: "converted", cycle: num("humansLeftCycle", []), mind: str("humansLeftMind", []), character: "chun", input: num("humansLeftInput", []) }] };
  s.keyMoments = [{ kind: "converted", cycle: num("keyMomentCycle", []), knownBy: [str("keyMomentKnownBy", [])], character: "chun", input: num("keyMomentInput", []), at: num("keyMomentAt", []) }];
  s.items.push({ id: str("floor-here", ["p0", "p1", "p2"]), type: "wrench", at: { kind: "room", id: HERE } });
  s.items.push({ id: str("floor-elsewhere", ["p3"]), type: "wrench", at: { kind: "room", id: ELSEWHERE } });
  // Who spiked food or infected the cat, kept for their glory (#543), goes to nobody, the Mush included.
  s.items.push({ id: "spiked-here", type: "fruit_banana", at: { kind: "room", id: HERE }, spores: 1, sporedBy: [str("sporedBy", [])] });
  s.items.push({ id: "cat-here", type: "body_cat", at: { kind: "room", id: HERE }, mush: true, mushBy: str("mushBy", []) });
  // A drone's name and serial go with the item to whoever sees it; its failure counts to nobody (#411).
  s.items.push({
    id: "drone-here",
    type: "support_drone",
    at: { kind: "room", id: HERE },
    drone: { name: str("droneName", ["p0", "p1", "p2"]), serial: num("droneSerial", ["p0", "p1", "p2"]), upgrades: [], failures: { repair: num("droneRepairFailures", []), extinguish: num("droneExtinguishFailures", []), shoot: num("droneShootFailures", []) } },
  });
  s.log.push({ id: 10_000 + s.log.length, cycle: s.cycle, key: "test", params: { x: str("roomLog-elsewhere", ["p3"]) }, room: ELSEWHERE, visibleTo: "all" });
  // Ninja's real actor and lines swallowed by a Defacer stay out of every live view (#486).
  s.log.push({ id: 10_000 + s.log.length, cycle: s.cycle, key: "test", params: { name: "someone" }, room: HERE, visibleTo: "all", maskedActor: str("maskedActor", []) as CharacterId });
  s.log.push({ id: 10_000 + s.log.length, cycle: s.cycle, key: "test", params: { x: str("defacedLog", []) }, room: HERE, visibleTo: [], defaced: true });
  // A message's game-wide id never goes out (a gap in it would show posts you can't read, #355); its `seq` does.
  s.chat.push({ id: num("chatId-mush", []), seq: 0, cycle: s.cycle, channel: MUSH_CHANNEL, from: "p0", isBot: false, text: str("mushChat", ["p0"]) });
  s.chatSeq[MUSH_CHANNEL] = num("chatSeq-mush", ["p0"]);
  s.chat.push({ id: num("chatId-roomHere", []), seq: 0, cycle: s.cycle, channel: roomChannel(HERE), from: "p1", isBot: false, text: str("roomChat-here", ["p0", "p1", "p2"]) });
  s.chatSeq[roomChannel(HERE)] = num("chatSeq-roomHere", ["p0", "p1", "p2"]);
  s.chat.push({ id: num("chatId-roomElsewhere", []), seq: 0, cycle: s.cycle, channel: roomChannel(ELSEWHERE), from: "p3", isBot: false, text: str("roomChat-elsewhere", ["p3"]) });
  s.chatSeq[roomChannel(ELSEWHERE)] = num("chatSeq-roomElsewhere", ["p3"]);
  s.bonds.p1 = ["p2"];
  s.channels.push({ id: "pc-1", name: str("channelName", ["p1", "p3"]), members: ["p1", "p3"], createdBy: "p1", day: 1, cycleOfDay: 1 });
  s.chat.push({ id: num("chatId-private", []), seq: 0, cycle: s.cycle, channel: "pc-1", from: "p1", isBot: false, text: str("privateChat", ["p1", "p3"]) });
  s.chatSeq["pc-1"] = num("chatSeq-private", ["p1", "p3"]);
  // Pages on their way to storage go to no one.
  s.chatOutbox.sealed.push({ channel: "global", page: 0, messages: [{ id: 3, seq: 0, cycle: s.cycle, channel: "global", from: "p0", isBot: false, text: str("sealedChat", []) }] });
  // Ticks go out only drawn into the text of a message you can read, never as the entries themselves.
  s.chatMarks["pc-1:0"] = { from: "p1", tasks: [num("chatMarkTask", [])], checked: [num("chatMarkChecked", [])] };
  // A plan goes to its channel's members only (plans.ts).
  s.plans.push({ id: "plan-1", channel: "pc-1", author: "p1", room: str("planRoom", ["p1", "p3"]), purpose: "meal", slots: [{ kind: "onCall", holder: "p3" }], status: "open", postedDay: 1 });
  s.nextPlanId = num("nextPlanId", []);
  // Who wrote a joke or a post-it (#978) goes to the server's storage only.
  s.chatOutbox.texts.push({ kind: "joke", id: str("writtenJoke", []), writer: str("jokeWriter", []) as PlayerId, cycle: s.cycle });
  s.chatOutbox.texts.push({ kind: "post_it", id: "note", writer: str("postItWriter", []) as PlayerId, cycle: s.cycle });
  s.chatOutbox.texts.push({ kind: "heard", line: 1, joke: str("heardJokeId", []) });
  // A joke's text reaches only those who may still retell it (p2 here); who told it first, who heard it, and its id's day, nobody (jokes.ts).
  s.jokes.push({ id: str("jokeId", ["p2"]), text: str("jokeText", ["p2"]), tellerMind: str("jokeTellerMind", []) as PlayerId, heard: ["p0", str("jokeHeard", []) as PlayerId], retellers: ["p2"] });
  s.players.find((p) => p.id === "p0")!.jokeToldToday = true;
  // A scheduled minigame reaches only Comms Officer access at the Com center (nobody here is there); a running Hangman
  // word reaches only Comms Officer access until the game ends (#742, #745).
  s.minigame.scheduled = { type: "hangman", day: 2, by: "p0", word: str("scheduledMinigameWord", []) };
  s.minigame.running = {
    type: "hangman",
    day: 1,
    by: "p0",
    word: str("runningMinigameWord", s.titles.comms_officer ? [s.titles.comms_officer] : []),
    hangman: { guessed: [], wrong: 0, wordGuessCycle: {}, officers: s.titles.comms_officer ? [s.titles.comms_officer] : [], outcome: null },
  };
  return { state: s, sentinels };
}

/** Whether `value` appears in `json` as a whole token (so 734108 doesn't match inside 1734108). */
function contains(json: string, value: string | number): boolean {
  if (typeof value === "string") return json.includes(value);
  return new RegExp(`(?<![\\w.])${value}(?![\\w.])`).test(json);
}

describe("hidden information in views", () => {
  const { state, sentinels } = ship();
  const views = Object.fromEntries(SEATS.map((id) => [id, JSON.stringify(viewFor(state, id))]));

  it.each(SEATS)("%s's view has no sentinel it may not see", (id) => {
    const leaked = sentinels.filter((s) => !s.seenBy.includes(id) && contains(views[id]!, s.value)).map((s) => s.what);
    expect(leaked).toEqual([]);
  });

  it.each(SEATS)("%s's view has every sentinel it may see (so the check above isn't vacuous)", (id) => {
    const missing = sentinels.filter((s) => s.seenBy.includes(id) && !contains(views[id]!, s.value)).map((s) => s.what);
    expect(missing).toEqual([]);
  });

  it("a bond is in its two partners' views only", () => {
    const bonds = (id: PlayerId) => viewFor(state, id).bonds;
    expect(bonds("p1")).toEqual({ to: ["p2"], from: [] });
    expect(bonds("p2")).toEqual({ to: [], from: ["p1"] });
    for (const id of ["p0", "p3"]) expect(bonds(id)).toEqual({ to: [], from: [] });
  });

  it("no view's log carries ids: one counter per game, so a gap would show that a hidden line was written", () => {
    const hidden = state.log.filter((e) => e.visibleTo !== "all");
    expect(hidden.length, "the ship has hidden lines to leave gaps").toBeGreaterThan(0);
    for (const id of SEATS) expect(viewFor(state, id).log.filter((e) => "id" in e)).toEqual([]);
  });

  it("no human's view mentions the Mush role, and the Mush's does", () => {
    for (const id of ["p1", "p2", "p3"]) expect(views[id]).not.toMatch(/"mush"|"alpha":true/);
    expect(player(state, "p0").role).toBe("mush");
    expect(views.p0).toMatch(/"role":"mush"/);
  });
});

describe("hidden information in a public spectator's view (#844)", () => {
  const { state, sentinels } = ship();
  const view = publicSpectatorView(fullViewFor(state, null), HERE)!;
  const json = JSON.stringify(view);
  // What everyone in the room sees, the Mush and both humans, is what the room shows a plain human.
  const inRoom = (s: Sentinel) => ["p0", "p1", "p2"].every((id) => s.seenBy.includes(id));

  it("has no sentinel that isn't open to everyone in the room", () => {
    expect(sentinels.filter((s) => !inRoom(s) && contains(json, s.value)).map((s) => s.what)).toEqual([]);
  });

  it("has every sentinel that is (so the check above isn't vacuous), except research in progress", () => {
    // Progress is read off the laboratory's terminal; the room camera shows finished research only.
    expect(sentinels.filter((s) => inRoom(s) && !contains(json, s.value)).map((s) => s.what)).toEqual(["researchProgress"]);
  });

  it("names no role and carries no log or chat ids", () => {
    expect(json).not.toMatch(/"mush"|"role":"mush"|"alpha":true/);
    expect([...view.log, ...view.chat].filter((e) => "id" in e)).toEqual([]);
    expect(view.log.filter((e) => "aggressive" in e)).toEqual([]);
  });
});

describe("glory once the game has ended", () => {
  const { state } = ship();
  for (const [i, p] of state.players.entries()) {
    p.glory = { score: 900_100 + i, asHuman: 900_200 + i, byCause: { CYCLE_HUMAN: { n: 900_300 + i, points: 900_400 + i } }, sealed: { CYCLE_HUMAN: { n: 1, points: 900_500 + i } } };
    p.stats = { rooms_moved: 900_600 + i };
  }
  state.shipStats = { rooms_moved: 900_700 };
  // A human win, so the ending pays nothing of its own (#546) and only the settlement shows.
  endGame(state, "humans", "humans_dead");
  const views = Object.fromEntries(SEATS.map((id) => [id, JSON.stringify(viewFor(state, id))]));

  it.each(SEATS)("%s's view has everyone's settled score, breakdown, and stats in `crew`, and no one else's human ledger", (id) => {
    const view = viewFor(state, id);
    const crew = view.crew!;
    expect(view.shipStats?.rooms_moved).toBe(900_700);
    for (const [i, p] of state.players.entries()) {
      expect(crew.find((c) => c.id === p.id)?.glory).toEqual({ score: 900_100 + i + 900_500 + i, byCause: { CYCLE_HUMAN: { n: 900_300 + i + 1, points: 900_400 + i + 900_500 + i, sealed: 900_500 + i } } });
      expect(crew.find((c) => c.id === p.id)?.stats).toEqual({ rooms_moved: 900_600 + i });
      if (p.id !== id) expect(contains(views[id]!, 900_200 + i)).toBe(false);
    }
  });
});

describe("leakFields.ts lists every state field", () => {
  const { state } = ship();
  const keys = (objects: object[]) => [...new Set(objects.flatMap((o) => Object.keys(o)))].sort();
  const missing = (objects: object[], listed: object) => keys(objects).filter((k) => !(k in listed));

  it("GameState", () => expect(missing([state], GAME_STATE_FIELDS)).toEqual([]));
  it("PlayerState", () => expect(missing(state.players, PLAYER_STATE_FIELDS)).toEqual([]));
  it("ItemState", () => expect(missing(state.items, ITEM_STATE_FIELDS)).toEqual([]));
});
