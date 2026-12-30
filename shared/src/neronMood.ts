// NERON's mood (owner, 2026-12-05, #555). The original game's announcements come in three tones: inhibited (the
// neutral text every announcement already has), crazy and uninhibited. While the BIOS's AI inhibitors are on, each
// announcement with mood lines is crazy `config.bios.crazyChance` (25%) of the time and neutral otherwise; while
// they are off, it is always uninhibited (eMushpedia's NERON page). The mood and line are chosen once, when the
// announcement is posted, and stored on it, so an old line keeps the tone it had.
//
// Only announcements matching one of the original's events (Mush/derived/data/DataEvents/events.json) have mood
// lines, plus the Pheromodem's answer (the owner's own lines, #957); the rest stay neutral in every mood. Some
// uninhibited lines (and the crazy project line) end with a quip drawn from one of the original's pools
// (Mush/data/dataGen.xml); its index is rolled here and stored with the line.
// The mood is a seeded roll and the switch is ship-wide, so it never depends on anyone's role.

import type { CharacterId } from "./characters.ts";
import { rollFloat, rollInt } from "./rng.ts";
import type { NeronMood, SystemMessage } from "./types/chat.ts";
import type { GameState, LogParams } from "./types.ts";

/** The original's quip pools and how many entries each has (duplicates included, so the odds match). The texts are `neronQuips.<pool>.<index>` in the locales. */
export const QUIP_POOLS = {
  rosette: 8,
  projectComplete: 14,
  motivator: 5,
  motivatorFire: 8,
  lolDeath: 7,
  titleMove: 9,
  intoTheSun: 11,
  fantasy: 7,
  fantasyError: 12,
} as const satisfies Record<string, number>;
export type QuipPool = keyof typeof QUIP_POOLS;

type MoodLine = { pools?: readonly QuipPool[] };
type MoodLines = { crazy: MoodLine; uninhibited: MoodLine };

const plain: MoodLines = { crazy: {}, uninhibited: {} };
const uninhibitedQuip = (pool: QuipPool): MoodLines => ({ crazy: {}, uninhibited: { pools: [pool] } });

/** NERON announcements with mood lines (`neronLines.<key>_crazy` and `<key>_uninhibited`), by the original event each matches. */
export const NERON_MOOD_LINES: Readonly<Record<string, MoodLines>> = {
  rebelCalling: uninhibitedQuip("rosette"), // REBEL_SIGNAL_DETECTED
  merchantHailing: plain, // NERON_TRADE_ARRIVED
  merchantLeft: plain, // NERON_TRADE_LEFT
  merchantTraded: plain, // NERON_TRADE_TRANSFERED
  neronProjectCompleted: { crazy: { pools: ["fantasyError", "fantasy"] }, uninhibited: { pools: ["projectComplete"] } }, // PROJECT_COMPLETE
  equipmentBroken: uninhibitedQuip("motivator"), // NERON_EQUIPMENT_FAILURE
  gravityRestarted: plain, // GRAV_SIM_ON
  fireExtinguishedSprinklers: plain, // NERON_EXTINGUISH_SINGLE
  oxygenSavedDucts: plain, // EV_OXY_MORE
  fireReported: uninhibitedQuip("motivatorFire"), // NERON_FIRE_SIGNALED
  equipmentReported: plain, // NERON_EQUIP_SIGNALED
  doorReported: plain, // NERON_EQUIP_SIGNALED (a door is equipment in the original)
  diedHuman: uninhibitedQuip("lolDeath"), // NERON_HERO_DEATH
  diedMush: uninhibitedQuip("lolDeath"), // NERON_HERO_DEATH
  titlePassed: uninhibitedQuip("titleMove"), // TITLE_MOVE
  pilgredDoneCrew: plain, // PILGRED_DONE
  leftOrbit: plain, // SHIP_CHANGED_ORBIT
  shipInOrbit: uninhibitedQuip("intoTheSun"), // DAEDALUS_ARRIVED
  shipMoving: plain, // SHIP_MOVED
  solLinkLost: plain, // SHIP_NO_MORE_COM
  neronStartGame: plain, // NERON_START_GAME
  crewLost: plain, // NERON_HERO_DISAPEAR
  neronIntrusion: plain, // NERON_DEPRESSED
  // Not in the original: the owner's lines (2026-12-30, #957).
  pheromodemYes: plain,
  pheromodemNo: plain,
};

/** Characters whose death NERON mourns with a line of its own in every mood (NERON_HERO_DEATH_JANICE / _RALUCA). */
const MOURNED: readonly CharacterId[] = ["janice", "raluca"];
const DEATH_KEYS: readonly string[] = ["diedHuman", "diedMush"];

/** The quip pools a stored mood line draws from, in order (none for a line without quips or an unknown one). */
export function neronLinePools(line: string): readonly QuipPool[] {
  return LINE_POOLS.get(line) ?? [];
}

const LINE_POOLS: ReadonlyMap<string, readonly QuipPool[]> = new Map(
  Object.entries(NERON_MOOD_LINES).flatMap(([key, lines]) => [
    [`${key}_crazy`, lines.crazy.pools ?? []],
    [`${key}_uninhibited`, lines.uninhibited.pools ?? []],
  ]),
);

/** Every mood line key, for the locale checks. */
export const NERON_LINE_KEYS: readonly string[] = [
  ...LINE_POOLS.keys(),
  ...DEATH_KEYS.flatMap((key) => MOURNED.flatMap((who) => [`${key}_${who}`, `${key}_${who}_uninhibited`])),
];

/** NERON's mood right now, rolling for a crazy line while inhibited. Advances `state.rng` only while inhibited. */
function rollMood(state: GameState): NeronMood {
  if (!state.bios.ai_inhibitors) return "uninhibited";
  return rollFloat(state) < state.config.bios.crazyChance ? "crazy" : "neutral";
}

/**
 * The mood, line and quips for an announcement NERON posts now: nothing for one without mood lines (and no roll), and
 * nothing for a neutral NERON (absent means neutral), so the neutral text shows. Janice's and Raluca's deaths use their own line in every mood, the inhibited one for a
 * neutral or crazy NERON. Mutates `state.rng`.
 */
export function neronVoice(state: GameState, key: string, params: LogParams | undefined): Pick<SystemMessage, "mood" | "line" | "quips"> {
  const lines = NERON_MOOD_LINES[key];
  if (!lines) return {};
  const mood = rollMood(state);
  const name = params?.name;
  if (DEATH_KEYS.includes(key) && MOURNED.some((who) => who === name)) {
    return { mood, line: mood === "uninhibited" ? `${key}_${name}_uninhibited` : `${key}_${name}` };
  }
  if (mood === "neutral") return {};
  const pools = lines[mood].pools ?? [];
  const line = `${key}_${mood}`;
  return pools.length === 0 ? { mood, line } : { mood, line, quips: pools.map((pool) => rollInt(state, QUIP_POOLS[pool])) };
}
