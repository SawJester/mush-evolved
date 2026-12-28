// Ship titles and their lines of succession (#144, decided 2026-10-13 and 2026-10-20). Titles are
// handed out with Mush selection, to the first person in each line, whatever their role. A title
// stays with its holder while they are eligible; when they stop being eligible it passes to the
// first eligible person in the line. A former holder who becomes eligible again does not take it
// back: they get it only through that same succession. With nobody eligible the title is vacant
// until somebody is. The lines and who holds each title are public. The wiki words these rules by hand (`wiki.title.*`,
// the titles overview, #904): update it with them.

import { neronAnnounce } from "./chat.ts";
import { recordPublicMoment } from "./moments.ts";
import type { CharacterId } from "./characters.ts";
import { grantGlory } from "./glory.ts";
import { dayOf, seemsAlive } from "./helpers.ts";
import { EQUIPMENT_TYPES, isEquipmentEnabled } from "./equipment.ts";
import type { CrewTitle, CrewTitleSpan, GameState, PlayerId, PlayerState, TitleTenure, TitleView } from "./types.ts";
import { hasSkill } from "./skills.ts";

export const TITLE_IDS = ["commander", "neron_admin", "comms_officer"] as const;
export type TitleId = (typeof TITLE_IDS)[number];

export const isTitleId = (v: unknown): v is TitleId => typeof v === "string" && (TITLE_IDS as readonly string[]).includes(v);

/**
 * Each title's line of succession, first in line first: a commenter's proposal on #144, adopted by
 * the owner 2026-10-20. Andie and Derek are alternates (lineup.ts), so on a ship without them they are skipped, as
 * anyone nobody plays.
 */
export const SUCCESSION: Readonly<Record<TitleId, readonly CharacterId[]>> = {
  commander: [
    "jinsu", "chao", "derek", "gioele", "stephen", "kuanti", "hua", "terrence", "roland",
    "frieda", "andie", "eleesha", "paola", "chun", "janice", "raluca", "finola", "ian",
  ],
  neron_admin: [
    "janice", "raluca", "kuanti", "terrence", "stephen", "eleesha", "frieda", "paola", "jinsu",
    "andie", "finola", "gioele", "chun", "hua", "ian", "chao", "derek", "roland",
  ],
  comms_officer: [
    "paola", "eleesha", "andie", "janice", "stephen", "finola", "roland", "hua", "derek",
    "jinsu", "kuanti", "gioele", "chun", "ian", "terrence", "frieda", "chao", "raluca",
  ],
};

/**
 * A title's line as it stands now: `SUCCESSION[id]` with every Outcast (anathema.ts) moved to the bottom, keeping their
 * usual order among themselves (owner, 2026-11-25: the Persecutor's curse as the Politician's opposite). The curse ending
 * puts them back in their usual place. Public, like the lines themselves.
 */
export function successionLine(state: Readonly<Pick<GameState, "players">>, id: TitleId): readonly string[] {
  const line = SUCCESSION[id] as readonly string[];
  const outcast = (c: string): boolean => state.players.some((p) => p.character === c && p.outcastBy !== undefined);
  return [...line.filter((c) => !outcast(c)), ...line.filter(outcast)];
}

/** Who may hold a title: the living who aren't inactive (inactivity.ts, #145). */
export function eligibleForTitle(p: Readonly<PlayerState>): boolean {
  return p.alive && p.inactivity === undefined;
}

/** `eligibleForTitle` as far as the crew knows: an unknown death doesn't show (#466). */
const seemsEligible = (p: Readonly<PlayerState>): boolean => seemsAlive(p) && p.inactivity === undefined;

/**
 * Whether a player can use what a title locks without holding it. Today only the freeHacking cheat,
 * which bypasses every title; passing the title keeps the check ready for title-specific access such
 * as the Hacker Kit (not built). The kit stands in for the Commander only while that title is vacant
 * (docs/rules/rules-design.md).
 */
export function bypassesTitles(p: Readonly<Pick<PlayerState, "cheats" | "skills" | "bookSkill" | "mushSkills">>, title: TitleId): boolean {
  if(p.cheats.includes("freeHacking")){
    return true;
  }
  else if(title === "neron_admin" && hasSkill(p, "neron_access")){
    return true;
  }
  return false;
}

/**
 * Whether a player's state/view marks `equipmentId` as currently hacked.
 */
export function hasHackedEquipment(p: Readonly<Pick<PlayerState, "hackedEquipment">>, equipmentId: string): boolean {
  return p.hackedEquipment?.includes(equipmentId) ?? false;
}

/**
 * Whether a player may use something locked to a title: they hold it, they bypass titles, or they have
 * an active hack on a working, enabled equipment in their current room that requires that title.
 * Every title-locked action checks this, not `state.titles`.
 */
export function hasTitleAccess(state: Readonly<GameState>, p: Readonly<PlayerState>, title: TitleId): boolean {
  if (state.titles[title] === p.id || bypassesTitles(p, title)) return true;
  if (!p.hackedEquipment?.length) return false;
  return (state.equipment[p.room] ?? []).some(
    (e) =>
      p.hackedEquipment!.includes(e.id) &&
      !e.broken &&
      isEquipmentEnabled(state, e) &&
      EQUIPMENT_TYPES[e.type]?.title === title,
  );
}

/**
 * Who should hold a title now: the holder while they are eligible, otherwise the first eligible
 * person in the line, or null. Pure: `eligible` decides, so the order rules are tested on their own.
 */
export function successor<P extends { id: PlayerId; character: string }>(
  line: readonly string[],
  people: readonly P[],
  holder: PlayerId | null,
  eligible: (p: P) => boolean,
): PlayerId | null {
  const current = people.find((p) => p.id === holder);
  if (current && eligible(current)) return current.id;
  for (const character of line) {
    const p = people.find((q) => q.character === character);
    if (p && eligible(p)) return p.id;
  }
  return null;
}

/** Every title unheld: a ship in pre-selection, before they are issued. */
export function noTitles(): Record<TitleId, PlayerId | null> {
  return Object.fromEntries(TITLE_IDS.map((id) => [id, null])) as Record<TitleId, PlayerId | null>;
}

/** Every launch key out (#480): at the start, and in pre-selection. */
export function noLaunchKeys(): Record<TitleId, boolean> {
  return Object.fromEntries(TITLE_IDS.map((id) => [id, false])) as Record<TitleId, boolean>;
}

/** Whether all three launch keys are in at the Command terminal (#480): travel to Sol or Eden needs every one. */
export function allLaunchKeysIn(state: Readonly<Pick<GameState, "launchKeys">>): boolean {
  return TITLE_IDS.every((id) => state.launchKeys[id]);
}

/** Who the crew sees holding a title: its holder, or a dead one whose death is unknown (`deathHolds`, #466). */
export function shownHolder(state: Readonly<GameState>, id: TitleId): Readonly<PlayerState> | undefined {
  const holder = state.titles[id];
  return state.players.find((p) => (holder !== null ? p.id === holder : p.deathHolds?.titles?.includes(id)));
}

/** Closes the holder's open tenure in `titleHistory` (#751), if anyone holds the title. */
function closeTenure(state: GameState, id: TitleId): void {
  const holder = state.titles[id];
  if (holder === null) return;
  const open = state.titleHistory.filter((e) => e.title === id && e.holder === holder && e.to === undefined).at(-1);
  if (open) open.to = state.cycle;
}

/** Nobody holds the title, but the crew sees `ghost`, whose death is unknown, hold it (owner, 2026-12-06, #466). */
function showHeldBy(state: GameState, id: TitleId, ghost: PlayerState): void {
  closeTenure(state, id);
  state.titles[id] = null;
  ((ghost.deathHolds ??= {}).titles ??= []).push(id);
}

/**
 * Gives a title to a new holder (or leaves it vacant). Its launch key goes off whenever the title changes hands, with no
 * log line: the change itself is announced in crew chat (owner, 2026-11-22, #480). Every change of holder goes through
 * here, closing the previous holder's open tenure in `titleHistory` and opening the new one (#751). A holder whose death
 * is unknown only seems to get it (`showHeldBy`).
 */
export function setTitleHolder(state: GameState, id: TitleId, holder: PlayerId | null): void {
  if ((shownHolder(state, id)?.id ?? null) === holder) return;
  closeTenure(state, id);
  for (const p of state.players) if (p.deathHolds?.titles) p.deathHolds.titles = p.deathHolds.titles.filter((t) => t !== id);
  state.titles[id] = null;
  state.launchKeys[id] = false;
  const to = state.players.find((p) => p.id === holder);
  if (!to) return;
  if (!to.alive) {
    showHeldBy(state, id, to);
    return;
  }
  state.titles[id] = to.id;
  state.titleHistory.push({ title: id, holder: to.id, from: state.cycle });
  // Anyone who holds Comms Officer while Hangman runs can never win or guess the whole word (#745).
  const officers = state.minigame.running?.hangman?.officers;
  if (id === "comms_officer" && officers && !officers.includes(to.id)) officers.push(to.id);
  ambitiousGlory(state);
}

/** Starting `titleHistory` entries for titles just issued at `cycle` (#751). */
export function initialTitleHistory(titles: Readonly<Record<TitleId, PlayerId | null>>, cycle: number): TitleTenure[] {
  const history: TitleTenure[] = [];
  for (const id of TITLE_IDS) {
    const holder = titles[id];
    if (holder !== null) history.push({ title: id, holder, from: cycle });
  }
  return history;
}

/**
 * Every title a seat held during the game, for `CrewReveal.titles` (#751). In `TITLE_IDS` order; games started before
 * `titleHistory` existed fall back to the titles held at the end, with `held: []`.
 */
export function crewTitlesFor(state: Readonly<GameState>, id: PlayerId): CrewTitle[] {
  const toWhen = (cycle: number) => {
    const { day, cycleOfDay } = dayOf({ cycle, config: state.config });
    return { day, cycle: cycleOfDay };
  };
  const result: CrewTitle[] = [];
  for (const title of TITLE_IDS) {
    const held: CrewTitleSpan[] = [];
    for (const entry of state.titleHistory) {
      if (entry.title !== title || entry.holder !== id) continue;
      held.push({ from: toWhen(entry.from), ...(entry.to !== undefined && { to: toWhen(entry.to) }) });
    }
    if (held.length > 0 || state.titles[title] === id) result.push({ id: title, held });
  }
  return result;
}

/**
 * Stephen's `AMBITIOUS` glory (#548; owner, 2026-12-03): once a game for each title he holds, a starting one included.
 * Call after titles change hands, and once they are first issued. Mutates a state the caller already cloned.
 */
export function ambitiousGlory(state: GameState): void {
  if (state.phase !== "playing" || state.preselection) return;
  for (const id of TITLE_IDS) {
    const holder = state.players.find((p) => p.id === state.titles[id]);
    if (holder?.character !== "stephen" || state.ambitiousTitles.includes(id)) continue;
    state.ambitiousTitles.push(id);
    grantGlory(state, "AMBITIOUS", holder.id);
  }
}

/** Hands out every title at the start, with Mush selection. Not announced: the holders are in every view. */
export function assignTitles(players: readonly PlayerState[]): Record<TitleId, PlayerId | null> {
  const titles = {} as Record<TitleId, PlayerId | null>;
  for (const id of TITLE_IDS) titles[id] = successor(SUCCESSION[id], players, null, eligibleForTitle);
  return titles;
}

/**
 * Passes on each title whose holder is no longer eligible, and gives a vacant one to the first
 * eligible person. Call after anything that changes eligibility (death, inactivity, a Transfer). Each
 * change is announced in crew chat only, not in a room log (owner, 2026-10-20). `displaced` (a player just made an
 * Outcast) gives up whatever titles they hold to the reordered lines (owner, 2026-11-25). It all goes by what the crew
 * knows (#466): an unknown death keeps its titles, and one next in line is announced as the new holder (owner,
 * 2026-12-28), though nobody really holds the title until that death is known.
 */
export function refreshTitles(state: GameState, displaced?: PlayerId): void {
  if (state.preselection) return; // not issued yet: selectMush does it
  for (const id of TITLE_IDS) {
    const before = shownHolder(state, id)?.id ?? null;
    // A displaced holder (a new Outcast) loses the title to the first eligible person in the reordered line, which is
    // still them only when nobody else is eligible.
    const after = successor(successionLine(state, id), state.players, before === displaced ? null : before, seemsEligible);
    if (after === before) {
      // The holder just died, unknown to the crew: nobody holds it, its launch key stays in, and nothing is announced.
      const ghost = state.players.find((p) => p.id === state.titles[id] && !p.alive);
      if (ghost) showHeldBy(state, id, ghost);
      continue;
    }
    setTitleHolder(state, id, after);
    const holder = state.players.find((p) => p.id === after);
    if (holder) {
      neronAnnounce(state, "titlePassed", { name: holder.character, title: id });
      recordPublicMoment(state, "titlePassed", { character: holder.character, title: id });
    } else neronAnnounce(state, "titleVacant", { title: id });
  }
}

/** Ship titles and their succession lines (`PlayerView.titles`). Vacant to a viewer who knows the shown holder is dead (#466). */
export function titlesView(state: Readonly<GameState>, knowsDeath: (p: Readonly<PlayerState>) => boolean): TitleView[] {
  return TITLE_IDS.map((id) => {
    const shown = shownHolder(state, id);
    const holder = shown && (shown.alive || !knowsDeath(shown)) ? shown : undefined;
    return {
      id,
      holder: holder?.character ?? null,
      line: successionLine(state, id).flatMap((c) => state.players.filter((p) => p.character === c).map((p) => p.character)),
    };
  });
}
