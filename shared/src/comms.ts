// The communication center (owner, 2026-10-19 and 2026-10-21; plan in docs/plans/archive/comms.md). Anyone can try to
// establish the link with Sol at the Com center terminal; with the link up, the Comms Officer decodes rebel bases'
// calls, contacts Xyloph and updates NERON. The state (`GameState.comms`) is shown read-only to anyone at the
// terminal; the actions' log lines are private to the actor. The link status itself goes to everyone.
//
// Rebel calls are signals (signals.ts; docs/plans/archive/signals.md, step 3): each call is a `rebel` signal in
// `GameState.signals`, seen only with Comms Officer access. Each decode is one exchange in its feed: the officer's line,
// then the base's message at the new progress, which the client garbles less as the progress rises. At 100% the whole
// message comes through and the signal is `reached`.

import { gainMorale } from "./adjustStats.ts";
import { neronAnnounce } from "./chat.ts";
import { grantGlory } from "./glory.ts";
import { BLUEPRINT_ITEM, BOOK_ITEM, DOCUMENT_ITEM, GENOME_DISK_ITEM, MUSH_SAMPLE_ITEM } from "./itemIds.ts";
import { spawnInRoom } from "./items.ts";
import { neronProgress } from "./modifiers.ts";
import { availableProjects, projectActive } from "./projects.ts";
import { commsMinigameView } from "./minigames.ts";
import { completeProject } from "./projectEffects.ts";
import { roll, rollInt, rollWeighted } from "./rng.ts";
import { START_BLUEPRINT_WEIGHTS } from "./config/shipSetup.ts";
import { addSignal, loseSignal, officerSays, type Signal, signalsView, say } from "./signals.ts";
import { hasSkill, rollBookSkill } from "./skills.ts";
import { recordStat } from "./stats.ts";
import { hasTitleAccess } from "./titles.ts";
import type { CommsTerminalView, DeepReadonly, GameConfig, GameState, ItemState, PlayerState, RoomId } from "./types.ts";
import { REBEL_BASES, type RebelBaseId } from "./rebelBases.ts";

export { REBEL_BASES, type RebelBaseId };

/** The Xyloph database's live entries and their draw weights (the original's `xyloph_database.json`, above `$EOF`). */
export const XYLOPH_ENTRIES = {
  NOTHING: 4,
  SNOW_CRASH: 4,
  WIREFLESS_INFIDELITY: 4,
  MUSH_GENOME_DATA: 8,
  LOST_ANALYSIS: 1,
  NILS_CARLSSON_CONTACT: 2,
  NERON_BOOST: 12,
  KIVANC_TERZI_CONTACT: 4,
  COOK_BIBLE: 4,
  ZONG_CHUN_SAMPLE: 8,
  SCHOOL_MANUALS: 4,
  WORKSHOP_MANUALS: 4,
} as const;
export type XylophEntryId = keyof typeof XYLOPH_ENTRIES;
export const XYLOPH_IDS = Object.keys(XYLOPH_ENTRIES) as XylophEntryId[];

export const REBEL_COMPLETE = 100;
export const NERON_UPDATE_COMPLETE = 100;

/** Where Xyloph's items appear: the bridge, as in the original (`COMMAND_CENTER`). */
export const XYLOPH_DROP_ROOM: RoomId = "COMMAND_CENTER";

export interface CommsState {
  /** Whether the link with Sol is up. Public: every view has it. */
  linked: boolean;
  /** Whether the link with Sol has ever been established this game (first-time global morale bonus). */
  everLinked: boolean;
  /** The ship-wide chance (percent) of the next attempt to establish the link, the signal quality. */
  solChance: number;
  /** Xyloph entries drawn so far, in order; never drawn twice. */
  xyloph: XylophEntryId[];
  /** NERON's version (from 1) and the percent done of the next update. */
  neron: { version: number; progress: number };
  /**
   * The blueprints the ship's weighted start draw picked (`randomBlueprints`, not the fixed Sofa and Grenade). Xyloph's
   * workshop manuals never print these (owner, 2026-12-23).
   */
  startBlueprints: string[];
}

/** The state at the start: no link, no calls yet (the first comes with Mush selection, `callNextRebel`). */
export function newComms(config: DeepReadonly<GameConfig>, startBlueprints: readonly string[] = []): CommsState {
  return { linked: false, everLinked: false, solChance: config.comms.sol.startChance, xyloph: [], neron: { version: 1, progress: 0 }, startBlueprints: [...startBlueprints] };
}

/** Com center terminals in the player's room. */
export function comTerminalsHere(state: Readonly<GameState>, player: Readonly<PlayerState>) {
  return (state.equipment[player.room] ?? []).filter((equipment) => equipment.type === "COM_CENTER");
}

/** Whether the player may use the Comms Officer's actions: they hold the title (or bypass titles) and the link is up. */
export function canUseComms(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  return state.comms.linked && hasTitleAccess(state, player, "comms_officer");
}

/**
 * Every rebel call so far, oldest first (`REBEL_BASES` order): the `rebel` signals. A call's window is its signal's
 * `arrivedAt` to `endsAt` (8 to 16 cycles, rolled per base).
 */
export const rebelCalls = (state: Readonly<GameState>): Signal[] => state.signals.list.filter((s) => s.kind === "rebel") as Signal[];

/** The call of `base`, if it has called. */
export const rebelCall = (state: Readonly<GameState>, base: string): Signal | undefined => rebelCalls(state).find((s) => s.rebel!.base === base);

export const isContacted = (call: Readonly<Signal>) => (call.rebel?.progress ?? 0) >= REBEL_COMPLETE;
/** A call that can still be decoded: active, not complete, and its window not over. */
export const isOpen = (state: Readonly<GameState>, call: Readonly<Signal>) => call.status === "active" && !isContacted(call) && state.cycle < call.endsAt;

/** Whether a base's bonus is in effect: it was decoded to 100%. */
export function rebelContacted(state: Readonly<GameState>, base: RebelBaseId): boolean {
  return rebelCalls(state).some((call) => call.rebel!.base === base && isContacted(call));
}

/** A rebel base's status, for the public tracker: reached (decoded to 100%), transmitting (its call is open) or lost (its call ended undecoded). */
export type RebelStatuses = Partial<Record<RebelBaseId, "complete" | "transmitting" | "lost">>;

/** Every base that has called, whether or not the link with Sol is up; one still to call is left out. No progress. */
export function rebelStatuses(state: Readonly<GameState>): RebelStatuses {
  const out: RebelStatuses = {};
  for (const call of rebelCalls(state)) {
    if (isContacted(call)) out[call.rebel!.base] = "complete";
    else if (call.status === "active") out[call.rebel!.base] = "transmitting";
    else if (call.status === "lost") out[call.rebel!.base] = "lost";
  }
  return out;
}

/** Whether a Xyloph entry has been drawn (Kivanç's decoding bonus, Zong Chun's ghost for the researches). */
export const xylophFound = (state: Readonly<GameState>, entry: XylophEntryId) => state.comms.xyloph.includes(entry);

/**
 * The chance (0 to 1) this player establishes the link: the ship's chance, x2 if they are a Radio Expert (the skill's
 * description; owner, 2026-10-21), then x1.5 for each other living Radio Expert in the room with them, multiplied
 * (owner, 2026-12-01: an expert with one expert roommate gets x3, a non-expert with two x2.25). Never above 1.
 */
export function solChance(state: Readonly<GameState>, player: Readonly<PlayerState>): number {
  const { radioExpertFactor, radioExpertRoomFactor } = state.config.comms.sol;
  const helpers = state.players.filter((o) => o.id !== player.id && o.alive && o.room === player.room && hasSkill(o, "radio_expert")).length;
  const factor = (hasSkill(player, "radio_expert") ? radioExpertFactor : 1) * radioExpertRoomFactor ** helpers;
  return Math.min(1, (state.comms.solChance * factor) / 100);
}

/** A failed attempt: the ship's chance goes up by `chancePerFail` (additive). */
export function solFailed(state: GameState): void {
  state.comms.solChance += state.config.comms.sol.chancePerFail;
}

/** The link drops; `qualityLoss` also lowers the chance, never below the start (owner, 2026-10-21). Announces in global chat if it was up and `announce` is true. */
export function loseLink(state: GameState, qualityLoss = 0, announce = true): void {
  const wasLinked = state.comms.linked;
  state.comms.linked = false;
  state.comms.solChance = Math.max(state.config.comms.sol.startChance, state.comms.solChance - qualityLoss);
  if (wasLinked && announce) neronAnnounce(state, "solLinkLost");
}

/** The next base to call, if any are left. */
export const nextRebelBase = (state: Readonly<GameState>): RebelBaseId | undefined => REBEL_BASES[rebelCalls(state).length];

/**
 * `base` calls now: a new rebel signal, decodable until its window (rolled per base) closes. NERON announces it in crew
 * chat only while the link is up; a call missed that way still shows in the Signals tab and can be decoded until it
 * expires. Mutates a state the caller already cloned.
 */
export function callRebel(state: GameState, base: RebelBaseId): Signal {
  const { windowMin, windowMax } = state.config.comms.rebel;
  const signal = addSignal(state, "rebel", state.cycle + roll(state, [windowMin, windowMax]), { rebel: { base, progress: 0 } });
  if (state.comms.linked) neronAnnounce(state, "rebelCalling", { base });
  return signal;
}

/** The next base calls, if any are left: once at Mush selection, then once a day in the same cycle (owner, 2026-10-21). */
export function callNextRebel(state: GameState): void {
  const base = nextRebelBase(state);
  if (base) callRebel(state, base);
}

/**
 * The ship travels or leaves orbit: every open call ends at once and is lost, partly decoded or not (owner, 2026-11-07,
 * as upstream, where both fire the travel event).
 */
export function endRebelCalls(state: GameState): void {
  for (const call of rebelCalls(state)) loseSignal(state, call);
}

/**
 * At a cycle change: calls whose window is over are lost, then the next base calls a day after the last one. Mutates a
 * state the caller already cloned.
 */
export function commsCycle(state: GameState): void {
  for (const call of rebelCalls(state)) if (state.cycle >= call.endsAt) loseSignal(state, call);
  const last = rebelCalls(state).at(-1);
  if (last && state.cycle === last.arrivedAt + state.config.cyclesPerDay) callNextRebel(state);
}

/** The feed's key for a base's message, which the client garbles from the progress it is said with. */
export const rebelMessageKey = (base: RebelBaseId): string => `signals.rebel.message.${base}`;

/**
 * One decode (actions/decode_rebel.ts) as an exchange in the call's feed: the officer's line, then the base's message
 * at the new progress. At 100% the message is whole and closes the conversation: the base is reached and its bonus
 * applies. Returns whether it was reached. Mutates a state the caller already cloned.
 */
export function decodeRebel(state: GameState, call: Signal, officer: PlayerState, gain: number): boolean {
  const rebel = call.rebel!;
  const before = rebel.progress;
  rebel.progress = Math.min(REBEL_COMPLETE, rebel.progress + gain);
  const added = rebel.progress - before;
  if (added > 0) recordStat(state, officer, "rebel_decode_progress", added);
  officerSays(state, call, officer, "signals.officer.decode");
  const message = { from: "signal", key: rebelMessageKey(rebel.base), params: { progress: rebel.progress } } as const;
  if (rebel.progress < REBEL_COMPLETE) {
    say(state, call, message);
    return false;
  }
  say(state, call, { ...message, closes: true });
  call.status = "reached";
  recordStat(state, officer, "rebel_bases_decoded");
  rebelReached(state, rebel.base);
  return true;
}

/**
 * One decode's progress: the average of two draws in [1, gainMax], rounded down (the original), or the higher of the
 * two once Spatial wave radar (`RADAR_TRANS_VOID`) is complete, plus +100% each for each living
 * Radio Expert (any state, the decoder included) on the Bridge, and for having contacted Kivanç Terzi
 * (additive: two make it x3; owner, 2026-10-21, 2026-11-16, 2026-12-07). The Rebel skill no longer adds to it (owner, 2026-12-07).
 */
export function rollRebelGain(state: GameState): number {
  return rollRebelBase(state) * rebelFactor(state);
}

/** The rolled part of `rollRebelGain`, before its factor. Draws from the seeded RNG. */
export function rollRebelBase(state: GameState): number {
  const { gainMax } = state.config.comms.rebel;
  const a = rollInt(state, gainMax) + 1;
  const b = rollInt(state, gainMax) + 1;
  return projectActive(state, "RADAR_TRANS_VOID") ? Math.max(a, b) : Math.floor((a + b) / 2);
}

/** The living Radio Experts on the Bridge, each adding to a decode's factor (`rebelFactor`) and credited for it (#761). */
export const bridgeRadioExperts = (state: GameState): PlayerState[] =>
  state.players.filter((o) => o.alive && o.room === state.config.comms.rebel.radioExpertRoom && hasSkill(o, "radio_expert"));

/** `rollRebelGain`'s factor: +100% per Radio Expert on the Bridge (less `withoutExperts` of them) and for Kivanç's contact. */
export function rebelFactor(state: GameState, withoutExperts = 0): number {
  const { radioExpertBonus, kivancBonus } = state.config.comms.rebel;
  return 1 + (bridgeRadioExperts(state).length - withoutExperts) * radioExpertBonus + (xylophFound(state, "KIVANC_TERZI_CONTACT") ? kivancBonus : 0);
}

/** A base's bonus when it is reached, for the ones with a one-off effect (Kaladaan's and Cygni's morale, Wolf's glory). */
export function rebelReached(state: GameState, base: RebelBaseId): void {
  if (base === "WOLF") grantGlory(state, "REBEL_WOLF", "humans"); // #544: Wolf's only effect
  grantGlory(state, "REBEL_CONTACT", "all"); // #548: Eleesha's, whoever decoded it
  const morale = base === "KALADAAN" ? state.config.comms.rebel.kaladaanMorale : base === "CYGNI" ? state.config.comms.rebel.cygniMorale : 0;
  if (morale === 0) return;
  for (const p of state.players) if (p.alive) /*p.morale = Math.min(p.maxMorale, p.morale + morale)*/gainMorale(state, p, morale);
}

/** Extra AP a ration gives once Sirius has been reached. */
export function rationApBonus(state: Readonly<GameState>, itemType: string): number {
  const ration = itemType === "uncooked_ration" || itemType === "cooked_ration";
  return ration && rebelContacted(state, "SIRIUS") ? state.config.comms.rebel.siriusRationAp : 0;
}

/** Cygni's extra damage on every patrol ship hit once it has been reached (owner, 2026-11-07). */
export const patrolDamageBonus = (state: Readonly<GameState>) => (rebelContacted(state, "CYGNI") ? state.config.comms.rebel.cygniPatrolDamage : 0);

/** Luyten-Ceti's brain probes: once reached, nobody needs an iTrackie for global chat. */
export const noITrackieNeeded = (state: Readonly<GameState>) => rebelContacted(state, "LUYTEN_CETI");

/** The entries Xyloph has left; the action is gone once this is empty. */
export const xylophLeft = (state: Readonly<GameState>): XylophEntryId[] => XYLOPH_IDS.filter((id) => !xylophFound(state, id));

/** Draws one entry by weight from those left, with the seeded RNG. */
export function drawXyloph(state: GameState): XylophEntryId | null {
  const left = xylophLeft(state);
  const total = left.reduce((sum, id) => sum + XYLOPH_ENTRIES[id], 0);
  if (total === 0) return null;
  const pick = rollInt(state, total);
  let acc = 0;
  for (const id of left) {
    acc += XYLOPH_ENTRIES[id];
    if (pick < acc) return id;
  }
  return null;
}

function dropItem(state: GameState, item: Omit<ItemState, "id" | "at">): void {
  spawnInRoom(state, XYLOPH_DROP_ROOM, item.type, 1, item);
}

function randomOf<T>(state: GameState, list: readonly T[]): T {
  return list[rollInt(state, list.length)]!;
}

/**
 * The workshop manuals' blueprints (owner, 2026-12-23 and 2026-12-24): `count` different ones, drawn by the start
 * draw's weights (`START_BLUEPRINT_WEIGHTS`, as the Nerox machine), none the start draw picked
 * (`comms.startBlueprints`). Fewer come out if fewer than `count` are left to pick from.
 */
export function workshopBlueprints(state: GameState, count: number): string[] {
  const pool = Object.entries(START_BLUEPRINT_WEIGHTS).filter(([id]) => !state.comms.startBlueprints.includes(id));
  const picked: string[] = [];
  while (picked.length < count && pool.length > 0) picked.push(pool.splice(rollWeighted(state, pool.map(([, w]) => w)), 1)[0]![0]);
  return picked;
}

/**
 * An entry's effect (owner, 2026-10-21). Items appear on the bridge floor; Finola's lost analysis prints as a document
 * (#394, lostAnalysis.ts). Zong Chun's ghost
 * (read through `xylophFound` by the researches) and Kivanç (besides the decoding bonus) are only recorded here.
 * Mutates a state the caller already cloned.
 */
export function applyXyloph(state: GameState, entry: XylophEntryId): void {
  const { xyloph } = state.config.comms;
  switch (entry) {
    case "SNOW_CRASH":
      loseLink(state);
      return;
    case "WIREFLESS_INFIDELITY":
      loseLink(state, xyloph.qualityLoss);
      return;
    case "MUSH_GENOME_DATA":
      dropItem(state, { type: GENOME_DISK_ITEM });
      return;
    case "LOST_ANALYSIS": {
      // Rolled at Mush selection; null only if no selection happened yet.
      const rows = state.lostAnalysis.rows;
      if (rows) dropItem(state, { type: DOCUMENT_ITEM, document: { kind: "lost_analysis", rows: rows.map((r) => ({ ...r })) } });
      return;
    }
    case "NILS_CARLSSON_CONTACT":
      dropItem(state, { type: MUSH_SAMPLE_ITEM });
      return;
    case "KIVANC_TERZI_CONTACT":
      grantGlory(state, "LOOKING_FOR_KIVANC", "all"); // #548: Paola's
      return;
    case "NERON_BOOST":
      advanceNeron(state, xyloph.neronBoostPercent);
      return;
    case "COOK_BIBLE":
      dropItem(state, { type: BOOK_ITEM, teaches: "cook" });
      return;
    case "SCHOOL_MANUALS":
      for (let i = 0; i < xyloph.schoolBooks; i++) dropItem(state, { type: BOOK_ITEM, teaches: rollBookSkill(state) });
      return;
    case "WORKSHOP_MANUALS":
      for (const builds of workshopBlueprints(state, xyloph.workshopBlueprints)) dropItem(state, { type: BLUEPRINT_ITEM, builds });
      return;
    default:
      return;
  }
}

/**
 * One NERON update's progress (eMush's `NeronMinorVersionIncrementService`; owner, 2026-11-29): draws a uniform
 * integer in [1, rollMax] (1..100) and divides by the current major version, rounded up, so each version gets
 * progressively harder to reach ([1, 100] at v1, [1, 50] at v2, [1, 34] at v3, ...).
 */
export function rollNeronGain(state: GameState): number {
  const draw = rollInt(state, state.config.comms.neron.rollMax) + 1;
  return neronGainOf(state, draw);
}

/** What a `draw` of 1 to rollMax is worth at NERON's current version. */
const neronGainOf = (state: Readonly<GameState>, draw: number): number => Math.ceil(draw / Math.max(1, state.comms.neron.version));

/** How much one update by `player` would add now, over its draw, capped at what is left. Pure: nothing is drawn. */
export function neronGainRange(state: Readonly<GameState>, player: Readonly<PlayerState>): { min: number; max: number } {
  const left = NERON_UPDATE_COMPLETE - state.comms.neron.progress;
  const gain = (draw: number) => Math.min(left, neronProgress(state, player, neronGainOf(state, draw)));
  return { min: gain(1), max: gain(state.config.comms.neron.rollMax) };
}

/**
 * Moves NERON's update forward. At 100% NERON's version goes up by one, progress starts again, and a random
 * unfinished NERON project is completed at once (owner, 2026-10-21). Returns the project completed, if any.
 */
export function advanceNeron(state: GameState, percent: number): string | undefined {
  const neron = state.comms.neron;
  neron.progress = Math.min(NERON_UPDATE_COMPLETE, neron.progress + percent);
  if (neron.progress < NERON_UPDATE_COMPLETE) return undefined;
  neron.version += 1;
  neron.progress = 0;
  const unfinished = availableProjects(state);
  if (unfinished.length === 0) return undefined;
  const project = randomOf(state, unfinished);
  completeProject(state, project);
  return project;
}

/**
 * What the Com center terminal shows anyone standing at it. The drawn Xyloph entries are listed in database order, so
 * the draw order stays out. The signals, rebel calls included, and the next call's schedule go only to a viewer with
 * Comms Officer access (owner, 2026-11-16).
 */
export function commsTerminalView(state: Readonly<GameState>, viewer: Readonly<PlayerState>): CommsTerminalView {
  const { comms } = state;
  const view: CommsTerminalView = {
    solChance: comms.solChance,
    xylophLeft: xylophLeft(state).length,
    xylophFound: XYLOPH_IDS.filter((id) => xylophFound(state, id)),
    neron: { ...comms.neron, gain: neronGainRange(state, viewer) },
  };
  const signals = signalsView(state, viewer);
  if (!signals) return view;
  const last = rebelCalls(state).at(-1);
  const upcoming = nextRebelBase(state);
  const minigame = commsMinigameView(state, viewer);
  return { ...view, signals, ...(minigame && { minigame }), ...(last && upcoming && { nextRebel: { base: upcoming, at: last.arrivedAt + state.config.cyclesPerDay } }) };
}
