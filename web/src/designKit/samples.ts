// The kit's sample views, built once at load through the fixture (sampleView.ts). Each is a real `viewFor` result.
// Dev-only: this page never ships.

import { CHARACTER_SKILLS, type EquipmentView, type GameState, loseSignal, type PlayerView, postAnnouncement } from "@mush2/shared";
import { arriveMerchant } from "@mush2/shared/src/merchants.ts";
import {
  act,
  addHunters,
  auxiliaryTerminals,
  breakAll,
  channel,
  bodyTaken,
  ended,
  giveItems,
  givePlanet,
  giveTitle,
  goTo,
  kill,
  lastChannel,
  moveTo,
  moveToEquipment,
  offerProject,
  pickSkills,
  SAMPLE_SEAT,
  queue,
  sampleState,
  sampleView,
  say,
  share,
  spend,
  thread,
  workOnProject,
} from "./sampleView.ts";

export const humanView = sampleView(spend(giveTitle(pickSkills(sampleState(), ["pilot"]), "commander"), { ap: 3, mp: 1 }));
export const mushView = sampleView(spend(sampleState({ role: "mush", character: "kuanti" }), { ap: 8 }));
export const freshView = sampleView();
// Lethargy doubles max AP to 24, which wraps the gauge into two columns of 12 (apGauge.ts).
export const lethargyView = sampleView(spend(pickSkills(sampleState({ character: "chun" }), ["lethargy"]), { ap: 3 }));
export const preselectionView = sampleView(sampleState({ preselection: true }));

/** Carrying a weapon, a ration and a heavy machine gun (heavy items show their MP penalty). */
export const itemsView = sampleView(giveItems(sampleState(), ["blaster", "cooked_ration", "machine_gun"]));

/** A broken blaster in your hands and a broken coffee machine in your room (breakable types, flag only). */
export const brokenView = sampleView(breakAll(moveToEquipment(giveItems(sampleState(), ["blaster"]), "COFFEE_DISPENSER"), ["blaster", "COFFEE_DISPENSER"]));

/** An action under way and two waiting behind it: three searches queued through the rules. */
export const queueView = (() => {
  return sampleView(queue(sampleState(), [{ type: "search" }, { type: "search" }, { type: "search" }]));
})();

/** A planet found on the Astro terminal, with one sector analysed. */
const FUGUNYS = {
  id: "planet-1",
  name: "Fugunys",
  direction: "north" as const,
  distance: 3,
  sectors: [
    { tag: "OXYGEN" as const, known: true },
    { tag: "FOREST" as const, known: false },
    { tag: "DESERT" as const, known: false },
  ],
};

/** Each terminal, seen by a Pilot commander standing at it (the Astro terminal with a planet to share). */
const atTerminals = givePlanet(giveTitle(pickSkills(sampleState(), ["pilot"]), "commander"), FUGUNYS);
export const TERMINAL_TYPES = ["RESEARCH_LAB", "NERON_CORE", "PILGRED", "ASTRO_MODULE", "PILOT_MODULE", "COM_CENTER", "NERON_BIOS_TERM"] as const;
export const terminalSamples: { view: PlayerView; terminal: EquipmentView }[] = TERMINAL_TYPES.map((type) => {
  const view = sampleView(moveToEquipment(atTerminals, type));
  const terminal = view.roomEquipment.find((e) => e.type === type);
  if (!terminal) throw new Error(`No ${type} in the sample room`);
  return { view, terminal };
});

/**
 * NERON project relay sessions (#831), one state per sample, on a project partly done before: alone with penalties, a
 * crowded session, your own paused one beside your waiting contributions, and an auxiliary terminal where others'
 * contributions wait, and two ended sessions before your open one.
 */
export const SESSION_PROJECT = "ARMOUR_CORRIDOR";
const ship = offerProject(auxiliaryTerminals(sampleState()), SESSION_PROJECT, 20);
const alone = workOnProject(ship, SESSION_PROJECT, "NEXUS_ROOM", 3);
const crowded = ["p1", "p2", "p3", "p4", "p5"].reduce((s, id) => workOnProject(s, SESSION_PROJECT, "NEXUS_ROOM", 3, id), alone);
const paused = goTo(workOnProject(alone, SESSION_PROJECT, "SICK_BAY", 2), "NEXUS_ROOM");
const waiting = goTo(workOnProject(workOnProject(ship, SESSION_PROJECT, "SICK_BAY", 2, "p1"), SESSION_PROJECT, "SICK_BAY", 1, "p2"), "SICK_BAY");
const leaveNexus = (s: GameState, ids: string[]) => ids.reduce((next, id) => goTo(next, "SICK_BAY", id), s);
const twice = leaveNexus(workOnProject(workOnProject(ship, SESSION_PROJECT, "NEXUS_ROOM", 1, "p1"), SESSION_PROJECT, "NEXUS_ROOM", 1, "p2"), ["p1", "p2"]);
const afterSessions = workOnProject(leaveNexus(workOnProject(twice, SESSION_PROJECT, "NEXUS_ROOM", 3, "p3"), ["p3"]), SESSION_PROJECT, "NEXUS_ROOM");
const atCore = (state: GameState, note: string) => {
  const view = sampleView(state);
  const terminal = view.roomEquipment.find((e) => e.type === "NERON_CORE");
  if (!terminal) throw new Error("No NERON_CORE in the sample room");
  return { view, terminal, note };
};
export const projectSessionSamples = {
  alone: atCore(alone, "alone in an open session"),
  crowded: atCore(crowded, "a crowded session"),
  paused: atCore(paused, "your paused session and waiting contributions"),
  waiting: atCore(waiting, "waiting contributions at an auxiliary terminal"),
  ended: atCore(afterSessions, "ended sessions"),
};

/** Hunters attacking: six, every kind once and a second plain hunter, at full hp and a little less. */
const HUNTERS = 6;

/** At a turret, alone and while hunters attack (each hunter's hp and every turret's charges are in the view there); with
    hunters, someone else sits in another turret, which has spent two charges. */
const atTurret = (hunters: number) => {
  const s = structuredClone(moveToEquipment(atTerminals, "TURRET_COMMAND"));
  const other = s.players.find((p) => p.alive && p.id !== SAMPLE_SEAT);
  if (hunters && other) {
    other.room = "LASER_TURRET_B_2";
    other.spot = { kind: "occupancy", equipment: "LASER_TURRET_B_2:TURRET_COMMAND", chair: 0 };
    s.turrets["LASER_TURRET_B_2:TURRET_COMMAND"] = 2;
  }
  const view = sampleView(hunters ? addHunters(s, hunters, true) : s);
  const terminal = view.roomEquipment.find((e) => e.type === "TURRET_COMMAND");
  if (!terminal) throw new Error("No TURRET_COMMAND in the sample room");
  return { view, terminal };
};
export const turretSample = atTurret(0);
export const turretHuntersSample = atTurret(HUNTERS);

/** Hua flying a patrol ship out of bay A (a Pilot's takeoff through the rules), alone and with hunters in sight. */
const inFlight = (() => {
  const s = moveTo(pickSkills(sampleState({ character: "hua" }), ["pilot"]), "SPACESHIP_BAY_A");
  return act(s, { type: "takeoff", equipment: "SPACESHIP_BAY_A:PATROL_SHIP_A_0" });
})();
export const patrolView = sampleView(inFlight);
export const patrolHuntersView = sampleView(addHunters(inFlight, HUNTERS, true));

/**
 * The iTrackie's sample: Hua, a Pilot, shares a planet from the Astro terminal, then flies the Icarus to it (so the
 * room log has the expedition line that opens its report). Global chat has a few lines, one with a checklist, a
 * thread grew from the first, and the Botany feature has a line.
 */
export const chatView = (() => {
  let s = moveToEquipment(givePlanet(pickSkills(sampleState({ character: "hua" }), ["pilot"]), FUGUNYS), "ASTRO_MODULE");
  s = share(s, FUGUNYS.id, ["OXYGEN", null, "CRISTAL_FIELD"], "Fugunys, north, 3 fuel. Oxygen in one sector; two still unknown.");
  s = say(s, "global", "Morning crew. Who has the **blaster**?");
  s = say(s, "global", "Not me. I'm on the hydroponics.", "p1");
  s = say(s, "global", "Plan for today:\n- [ ] fix the hull\n- [x] water the plants\n- [ ] scan for planets", "p2");
  s = thread(s, "Who has the blaster", 0);
  s = say(s, "botany", "The banana tree is thirsty again.", "p3");
  const announced = postAnnouncement(giveTitle(s, "comms_officer"), "p0", "All hands: oxygen is low, keep the greenhouse watered.", "itrackie");
  if (announced.ok) s = announced.state;
  s = structuredClone(moveTo(s, "ICARUS"));
  s.navigation.orbit = FUGUNYS.id;
  s = act(s, { type: "board_icarus", equipment: "ICARUS:ICARUS_COMMAND" });
  s = act(s, { type: "icarus_takeoff" });
  return sampleView(s);
})();

/**
 * Kuan Ti, Mush, talks with the other Mush seat on the Mush channel, and has a private channel with two crewmates
 * (Mush players have private channels like anyone).
 */
export const mushChatView = (() => {
  let s = sampleState({ role: "mush", character: "kuanti" });
  const other = s.players.find((p) => p.role === "mush" && p.id !== "p0");
  if (!other) throw new Error("No second Mush seat");
  s = say(s, "mush", "I'll take the lab tonight. Keep them busy in the kitchen.");
  s = say(s, "mush", "Fine. Who do we spore first?", other.id);
  s = say(s, "mush", "Whoever is still awake at the cycle change.");
  s = channel(s, "Night shift", ["p1", "p2"]);
  const pc = lastChannel(s);
  s = say(s, pc, "Anyone seen who keeps leaving the lab open?");
  s = say(s, pc, "No, but the fuel went down again.", "p1");
  s = say(s, pc, "I'll watch the engine room after dinner.", "p2");
  return sampleView(s);
})();

export const deadView = sampleView(kill(sampleState()));
export const deadMushView = sampleView(kill(sampleState({ role: "mush", character: "kuanti" })));
export const bodyTakenView = sampleView(bodyTaken(sampleState({ character: "eleesha" }), "kuanti"));
/** A Mush from the start carries the pop-up already (`createGame`); a convert is the same without `alpha`. */
export const chosenMushView = sampleView(sampleState({ role: "mush", character: "kuanti" }));
export const convertedView = (() => {
  const s = sampleState({ role: "mush", character: "kuanti" });
  s.players.find((p) => p.id === SAMPLE_SEAT)!.alpha = false;
  return sampleView(s);
})();
/** One crewmate died first, so the end screen shows a cause of death (#416). */
const withDeadCrewmate = (s: GameState) => kill(s, s.players.find((p) => p.id !== SAMPLE_SEAT)!.id, "asphyxia");
/** Everyone has their first two skills, the first seat a book skill and the Mush a Mush skill, for the post-game rows (#750). */
const withSkills = (state: GameState) => {
  const s = structuredClone(state);
  for (const p of s.players) {
    p.skills = CHARACTER_SKILLS[p.character].slice(0, 2);
    if (p.role === "mush") p.mushSkills = ["fertile"];
  }
  s.players[0]!.bookSkill = CHARACTER_SKILLS[s.players[1]!.character][2] ?? "pilot";
  return s;
};
export const edenView = sampleView(ended(withSkills(withDeadCrewmate(sampleState())), "humans", "eden"));
export const mushWinView = sampleView(ended(sampleState({ role: "mush", character: "kuanti" }), "mush", "humans_dead"));

/**
 * The Com center's Signals tab, seen by the Comms Officer at the terminal with the link up: Wolf's call decoded twice,
 * one transport contacted (deals on offer), one still hailing, one refused and one lost. Built through the rules.
 */
export const signalsSample = (() => {
  const s = structuredClone(moveToEquipment(giveTitle(sampleState(), "comms_officer"), "COM_CENTER"));
  s.comms.linked = true;
  const terminal = Object.values(s.equipment).flat().find((e) => e.type === "COM_CENTER")!.id;
  const lost = arriveMerchant(s, "transport");
  loseSignal(s, lost);
  const refused = arriveMerchant(s, "transport");
  const offers = arriveMerchant(s, "transport");
  arriveMerchant(s, "transport");
  let next: GameState = s;
  next = act(next, { type: "contact_signal", equipment: terminal, signal: refused.id });
  next = act(next, { type: "refuse_signal", equipment: terminal, signal: refused.id });
  next = act(next, { type: "contact_signal", equipment: terminal, signal: offers.id });
  const wolf = next.signals.list.find((x) => x.kind === "rebel")!;
  next = act(next, { type: "decode_rebel", equipment: terminal, base: "WOLF" });
  next = act(next, { type: "decode_rebel", equipment: terminal, base: "WOLF" });
  const view = sampleView(next);
  const equipment = view.roomEquipment.find((e) => e.type === "COM_CENTER")!;
  return { view, terminal: equipment, merchant: offers.id, rebel: wolf.id };
})();

/** The same terminal seen by a crew member without Comms Officer access: one line, no count. */
export const signalsNoAccessSample = (() => {
  const view = sampleView(moveToEquipment(sampleState(), "COM_CENTER"));
  return { view, terminal: view.roomEquipment.find((e) => e.type === "COM_CENTER")! };
})();

/**
 * The expedition screen's samples (ExpeditionTimeline.tsx): Jin Su away on a planet with Chun and Kuan Ti, four steps in.
 * Hand-built, not played through the rules. The U-turn holder's sample also sees the next sector. Kuan Ti shared the
 * planet in the Astrophysics feature, so the shared strip shows under the timeline.
 */
export const expeditionSamples = (() => {
  const now = Date.now();
  const report: PlayerView["expeditions"][number] = {
    id: "sample-expedition",
    crew: ["jinsu", "chun", "kuanti"],
    planet: "Sicyrus",
    away: true,
    events: [
      { sector: "LANDING", kind: "nothing" },
      { sector: "FOREST", kind: "harvest", item: "fruit_banana", amount: 2 },
      { sector: "RUINS", kind: "again" },
      {
        sector: "RUINS",
        kind: "fight",
        creature: "ZOMBI",
        amount: 15,
        fight: { strength: 13, grenades: 1, won: true },
        found: [{ item: "magellan_liquid_map", count: 1 }],
        hurt: [
          { name: "kuanti", hp: 3 },
          { name: "chun", hp: 2 },
        ],
      },
    ],
  };
  const hp = [
    { name: "jinsu", hp: 11 },
    { name: "chun", hp: 6 },
    { name: "kuanti", hp: 9 },
  ];
  const kuanti = humanView.players.find((p) => p.character === "kuanti")!.id;
  const sharedPlanets: PlayerView["sharedPlanets"] = [
    { id: "sp-1", name: report.planet, sectors: ["OXYGEN", "FOREST", null, "RUINS", null, null, "MOUNTAIN"], text: "Sicyrus, east, 4 fuel. Ruins!", by: kuanti, day: 2, cycleOfDay: 3, stale: false, reports: [] },
  ];
  const expedition = { crew: report.crew, planet: report.planet, returnAt: now + 3 * 3600_000, report: report.id, steps: 3, nextAt: now + 372_000, hp, shared: "sp-1" as const };
  // Chun and Kuan Ti stand in the Icarus with you, on its podiums.
  const players = humanView.players.map((p) => (p.character === "chun" || p.character === "kuanti" ? { ...p, room: humanView.you.room } : p));
  const away = { ...humanView, players, expeditions: [report], expedition, sharedPlanets } as PlayerView;
  const uTurn = { ...away, expedition: { ...expedition, next: "OCEAN" } } as PlayerView;
  const lostReport = { ...report, away: undefined, events: [...report.events.slice(0, 2), { sector: "MOUNTAIN", kind: "lost", who: "jinsu" }] } as PlayerView["expeditions"][number];
  const lost = { ...humanView, expeditions: [lostReport], expedition: null, lost: [{ name: "jinsu", planet: report.planet }] } as PlayerView;
  return { away, uTurn, lost };
})();
