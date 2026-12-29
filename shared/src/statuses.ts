// Status effects. `dirty` is stored in `PlayerState.statuses`; `full_belly`, `hungry`,
// `immune`, `immunity`, `pacifist`, `hyperactive`, `antisocial`, `germaphobe`, `first_time`, `chronic_vertigo`, `mankind_only_hope`, `wheelchair`, `accommodated`, `inactive`, `super_inactive`, `unclaimed`, `focused` and `hopeless` are derived each time they are asked for (from satiety, skills
// and traits), so they can't drift out of step with it. Public statuses show on the Inspect panel for
// everyone in the room; private ones appear only in your own view.
// Names and icons live in the client (i18n keys `status.<id>`).

import { seemsAlive } from "./helpers.ts";
import { CURSE_IDS, isCurseId } from "./curses.ts";
import { EXPO_PLAN_STATUS_IDS, expoPlanStatuses } from "./expoPlan.ts";
import { inactivityOf } from "./inactivity.ts";
import type { GameConfig, GameState, PlayerState } from "./types.ts";
import { MUSH_ONLY, PRIVATE, PUBLIC, type ConfidentialGroup, type Visibility } from "./visibility.ts";

export type StatusPolarity = "buff" | "debuff" | "neutral";

interface StatusMeta {
  polarity: StatusPolarity;
  public: boolean;
  overhead: boolean;
  trait?: true;
  showCountdown?: true;
}

const FIXED_STATUS_META = {
  dirty: { polarity: "debuff", public: true, overhead: true },
  full_belly: { polarity: "neutral", public: false, overhead: false },
  hungry: { polarity: "debuff", public: false, overhead: true },
  immune: { polarity: "buff", public: false, overhead: true, showCountdown: true },
  // Owner, 2026-10-18: every character trait is public.
  immunity: { polarity: "buff", public: true, overhead: false, trait: true },
  // Owner, 2026-10-18: roommates see Ian's Pacifist as a status icon.
  pacifist: { polarity: "neutral", public: true, overhead: false, trait: true },
  // Owner, 2026-11-08: Chao's Hyperactive is shown like Pacifist.
  hyperactive: { polarity: "neutral", public: true, overhead: false, trait: true },
  // Owner, 2026-11-19 (#470): Raluca's Antisocial trait is public, like every trait.
  antisocial: { polarity: "debuff", public: true, overhead: false, trait: true },
  // Owner, 2026-11-21: Finola's Germaphobe trait is public, like every trait.
  germaphobe: { polarity: "debuff", public: true, overhead: false, trait: true },
  // Owner, 2026-12-04: Derek's First Time trait is public until it is used.
  first_time: { polarity: "buff", public: true, overhead: false, trait: true },
  // Owner, 2026-11-22: Eleesha's Chronic Vertigo trait is public, like every trait.
  chronic_vertigo: { polarity: "debuff", public: true, overhead: false, trait: true },
  mankind_only_hope: { polarity: "buff", public: true, overhead: false, trait: true },
  wheelchair: { polarity: "debuff", public: true, overhead: false, trait: true },
  // Owner, 2026-10-19: roommates see that Terrence's wheelchair is being pushed.
  accommodated: { polarity: "neutral", public: true, overhead: true },
  // Owner, 2026-10-24: the Outcast status is public to the room (who cursed them is not).
  outcast: { polarity: "debuff", public: true, overhead: true },
  // Owner, 2026-11-14: Bodyguard's Protect gives both the bodyguard and the VIP public statuses in the room.
  protecting: { polarity: "neutral", public: true, overhead: true },
  protected: { polarity: "buff", public: true, overhead: true },
  // Owner, 2026-11-06: guarding is public to the room.
  guardian: { polarity: "neutral", public: true, overhead: true },
  // Owner, 2026-11-05: Genius is private to its holder.
  genius: { polarity: "buff", public: false, overhead: true },
  // Owner, 2026-10-31 (#145): both are public to everyone and float over the head.
  inactive: { polarity: "debuff", public: true, overhead: true },
  super_inactive: { polarity: "debuff", public: true, overhead: true },
  // Owner, 2026-11-07 (#192): at a terminal, sitting or standing, shown to the room. Cosmetic: no rule reads it.
  focused: { polarity: "neutral", public: true, overhead: true },
  // Owner, 2026-11-11: at 0 morale; private, Mush included (a Mush never dies of it, so no one else may see it).
  hopeless: { polarity: "debuff", public: false, overhead: true },
  // Owner, 2026-12-20: Determination (Determined skill, actions/become_determined.ts); private to its holder, until used.
  determination: { polarity: "buff", public: false, overhead: true },
  // Owner, 2026-11-14: Nimble mode (Nimble Fingers); private to its holder.
  nimble: { polarity: "neutral", public: false, overhead: true },
  // Owner, 2026-11-22: acting as a ninja (Ninja); private to its holder.
  ninja: { polarity: "neutral", public: false, overhead: true },
  // Owner, 2026-12-03: Bacteriophilia's symptoms switched off; private to its holder.
  hidden_symptoms: { polarity: "neutral", public: false, overhead: true },
  // Owner, 2026-11-21: public to roommates and floated overhead; permanent on the body.
  pregnant: { polarity: "neutral", public: true, overhead: true },
  // Owner, 2026-11-23 (#489): public to roommates and floated overhead; 2 cycles after RFS vaccination.
  coma: { polarity: "debuff", public: true, overhead: true },
  // Owner, 2026-11-28 (#529): a body whose player left during pre-selection; public to everyone and floated overhead.
  unclaimed: { polarity: "neutral", public: true, overhead: true },
  // Owner, 2026-11-30: an alien fruit's buffs other than Resistance (shown as `immune`) are private statuses too.
  treat_disease: { polarity: "buff", public: false, overhead: true, showCountdown: true },
  energize: { polarity: "buff", public: false, overhead: true, showCountdown: true },
  perception: { polarity: "buff", public: false, overhead: true, showCountdown: true },
  cold_blooded: { polarity: "buff", public: false, overhead: true },
  // Owner, 2026-12-11: Independent's stacks (`unconcerned`); private to its holder.
  independent: { polarity: "buff", public: false, overhead: true },
  // Owner, 2026-12-20: Premonition's Terrible visions stacks (`PlayerState.statusStacks`); private to its holder.
  terrible_visions: { polarity: "debuff", public: false, overhead: true },
  // Owner, 2026-12-27 (#917): an alpha Mush's Clean extraction stacks (cleanExtraction.ts); private to its holder, other Mush included.
  clean_extraction: { polarity: "buff", public: false, overhead: true },
  // Owner, 2026-12-16: a Tracker's THE List size (theList.ts `trackerListSize`, count in `you.listSize`); private, never overhead.
  the_list: { polarity: "neutral", public: false, overhead: false },
  // Owner, 2026-12-18: an Expo Plan per skill (expoPlan.ts); private, never overhead.
  expo_plan_fast_backward: { polarity: "neutral", public: false, overhead: false },
  expo_plan_traitor: { polarity: "neutral", public: false, overhead: false },
  expo_plan_rebel: { polarity: "neutral", public: false, overhead: false },
} as const satisfies Record<string, StatusMeta>;

const STATUS_META: Readonly<Record<string, StatusMeta>> = FIXED_STATUS_META;

/** Fixed-duration injuries whose remaining cycles are shown as a corner badge on the holder's own status icon. */
const TIMED_INJURY_COUNTDOWN_IDS: readonly StatusId[] = ["stiff_neck_injury", "stunned_injury"];

export const STATUS_IDS = ["dirty", "full_belly", "hungry", "immune", "immunity", "pacifist", "hyperactive", "antisocial", "germaphobe", "first_time", "chronic_vertigo", "mankind_only_hope", "wheelchair", "accommodated", "outcast", "protecting", "protected", "guardian", "genius", "determination", "inactive", "super_inactive", "focused", "hopeless", "nimble", "ninja", "hidden_symptoms", "pregnant", "coma", "unclaimed", "treat_disease", "energize", "perception", "cold_blooded", "independent", "terrible_visions", "clean_extraction", "the_list", "expo_plan_fast_backward", "expo_plan_traitor", "expo_plan_rebel"] as const;
export type StatusId = string;
/**
 * The fixed statuses plus the ship's configured diseases, disorders and injuries (`config.diseases.allDiseases`,
 * `allDisorders` and `allInjuries`), and the curses (curses.ts). Those aren't listed above: they are private, since `STATUS_PUBLIC` has no
 * entry for them (a curse is more than private: hidden from its holder, shown only to Mush, `curseStatusesSeenBy`).
 */
export function statusIdsFor(diseases: readonly string[], injuries: readonly string[] = [], disorders: readonly string[] = []): string[] {
  return [...new Set([...STATUS_IDS, ...diseases, ...disorders, ...injuries, ...CURSE_IDS])];
}

/** Confirmed 2026-10-14: dirty is public; full belly and hungry are private. */
export const STATUS_PUBLIC: Readonly<Record<string, boolean>> = Object.fromEntries(
  Object.entries(FIXED_STATUS_META).map(([id, meta]) => [id, meta.public]),
);

/** Statuses that are character traits (permanent, innate): public, but shown on Inspect only, never over the head. */
export const TRAIT_STATUS_IDS: readonly StatusId[] = Object.entries(FIXED_STATUS_META)
  .filter(([, meta]) => "trait" in meta && meta.trait)
  .map(([id]) => id);

/**
 * Statuses that can never be removed (#603): the traits but First Time, which goes once used. Pregnant stays on the
 * body but isn't counted here (owner, 2026-12-05).
 */
export const PERMANENT_STATUS_IDS: readonly StatusId[] = TRAIT_STATUS_IDS.filter((id) => id !== "first_time");

/**
 * Polarity of a status (`buff`, `debuff`, or `neutral`), for UI styling (#732, owner 2026-12-17). Diseases, injuries,
 * disorders, and curses default to `debuff`; unknown statuses default to `neutral`.
 */
export function statusPolarity(config: Readonly<Pick<GameConfig, "diseases">>, id: StatusId): StatusPolarity {
  const fixed = STATUS_META[id];
  if (fixed) return fixed.polarity;
  if (isCurseId(id) || statusKind(config, id) !== undefined) return "debuff";
  return "neutral";
}

/** Whether `id` is a fixed-duration timed status whose remaining cycles are projected to its holder (`statusCounts`). */
export function showsStatusCountdown(id: StatusId): boolean {
  return STATUS_META[id]?.showCountdown === true || TIMED_INJURY_COUNTDOWN_IDS.includes(id);
}

/** Whether `p` currently has a positive countdown for timed status `id`. */
export function hasTimedStatus(p: Readonly<Pick<PlayerState, "statusCycles">>, id: StatusId): boolean {
  return (p.statusCycles[id] ?? 0) > 0;
}

/** Grants a timed buff for `cycles` cycles without ever shortening a longer active countdown (`Math.max`). */
export function grantTimedBuff(p: PlayerState, id: StatusId, cycles: number): void {
  if (cycles > 0) p.statusCycles[id] = Math.max(p.statusCycles[id] ?? 0, cycles);
}

/** Sets (or clears, if `<= 0`) a timed status's remaining cycles. */
export function setStatusCycles(p: PlayerState, id: StatusId, cycles: number): void {
  if (cycles > 0) p.statusCycles[id] = cycles;
  else delete p.statusCycles[id];
}

/** `p`'s stacks of stacking status `id`: 0 without it. The status shows while this is above 0 (`statusesOf`). */
export function stacksOf(p: Readonly<Pick<PlayerState, "statusStacks">>, id: StatusId): number {
  return p.statusStacks[id] ?? 0;
}

/** Adds one stack of `id`. Mutates a state that the caller already cloned. */
export function addStack(p: PlayerState, id: StatusId): void {
  p.statusStacks[id] = stacksOf(p, id) + 1;
}

/** Takes one stack of `id` away, if there is one; the status goes with the last. Mutates a state that the caller already cloned. */
export function removeStack(p: PlayerState, id: StatusId): void {
  const left = stacksOf(p, id) - 1;
  if (left > 0) p.statusStacks[id] = left;
  else delete p.statusStacks[id];
}

/** Ends every stack of `id`. Mutates a state that the caller already cloned. */
export function clearStacks(p: PlayerState, id: StatusId): void {
  delete p.statusStacks[id];
}

/**
 * Who can see a status on its holder (#603), the one source for the view and the client's pills: curses are Mush-only
 * (never their holder, `curseStatusesSeenBy`); `STATUS_PUBLIC` ones public; everything else, diseases, disorders and
 * injuries included, private.
 */
export function statusVisibility(id: StatusId): Visibility {
  if (isCurseId(id)) return MUSH_ONLY;
  return STATUS_PUBLIC[id] ? PUBLIC : PRIVATE;
}

const isPublicStatus = (id: StatusId): boolean => statusVisibility(id).some((tag) => tag.kind === "public");

/** Whether `viewer` belongs to a `confidential` visibility group. */
export function inConfidentialGroup(viewer: Readonly<Pick<PlayerState, "role">>, group: ConfidentialGroup): boolean {
  return group === "mush" && viewer.role === "mush";
}

/** A health status's kind (#603), so a player sees which kind of cure applies; undefined for the rest. */
export function statusKind(config: Readonly<Pick<GameConfig, "diseases">>, id: StatusId): "disease" | "disorder" | "injury" | undefined {
  const { allDiseases, allDisorders, allInjuries } = config.diseases;
  if (allDisorders.includes(id)) return "disorder";
  if (allInjuries.includes(id)) return "injury";
  if (allDiseases.includes(id)) return "disease";
  return undefined;
}

/**
 * Statuses never floated over the head, whatever their visibility (owner, 2026-11-05: full belly is Inspect-only;
 * 2026-11-22: so are curses; 2026-12-16: so is a Tracker's THE List size; 2026-12-18: so are Expo Plans).
 */
const NO_OVERHEAD_STATUS_IDS: readonly StatusId[] = ["full_belly", "the_list", ...EXPO_PLAN_STATUS_IDS, ...CURSE_IDS];

/** The statuses worth floating over a character's head: everything but traits. */
export function overheadStatuses(statuses: readonly string[]): string[] {
  return statuses.filter((id) => !TRAIT_STATUS_IDS.includes(id) && !NO_OVERHEAD_STATUS_IDS.includes(id));
}

/** Anyone (Mush too, who gain satiety from fake meals) at or above `fullBellyAt` satiety can't eat. */
export function isFullBelly(state: Readonly<Pick<GameState, "config">>, p: Readonly<PlayerState>): boolean {
  return p.satiety >= state.config.hunger.fullBellyAt;
}

/**
 * Hungry once satiety has stayed at 0 for `hungryAfterCycles` cycles (`tapewormHungryAfterCycles` with a tapeworm); the
 * count restarts whenever satiety reaches 0 again.
 */
export function isHungry(state: Readonly<Pick<GameState, "config" | "cycle">>, p: Readonly<PlayerState>): boolean {
  return p.role === "human" && wouldBeHungry(state, p);
}

/**
 * Whether the player's satiety has sat at 0 long enough to be hungry, whatever their role. Mush never get hungry, but
 * the famine alert counts them as if they did, so it can't tell them apart from starving humans.
 */
export function wouldBeHungry(state: Readonly<Pick<GameState, "config" | "cycle">>, p: Readonly<PlayerState>): boolean {
  return (
    p.satiety === 0 &&
    p.satietyZeroSince !== null &&
    state.cycle - p.satietyZeroSince >=
      (p.modifiers.includes("tapeworm_disease") ? state.config.hunger.tapewormHungryAfterCycles : state.config.hunger.hungryAfterCycles)
  );
}

/** Can't be converted: the Immunity trait, or while `statusCycles.immune` runs (granted by `antic_perfume` or fruit `resistance`). */
export function isImmune(p: Readonly<PlayerState>): boolean {
  return hasImmunityTrait(p) || hasTimedStatus(p, "immune");
}

/** Immunity is a permanent trait (Chun's): the holder carries spores without limit but never converts (`contaminate`). */
export function hasImmunityTrait(p: Readonly<PlayerState>): boolean {
  return p.modifiers.includes("immunity");
}

/** Comatose: knocked out by a Retro-Fungal Serum while `statusCycles.coma` runs (#489). Ends on wake or death. */
export function isComatose(p: Readonly<Pick<PlayerState, "alive" | "statusCycles">>): boolean {
  return p.alive && hasTimedStatus(p, "coma");
}

/** Hopeless: alive at 0 morale (owner, 2026-11-11). Any morale gain ends it; a human still Hopeless when a cycle ends dies (morale.ts). */
export function isHopeless(p: Readonly<PlayerState>): boolean {
  return p.alive && p.morale === 0;
}

/** Pacifist is a permanent modifier (Ian's), shown as a status so it can be inspected; it can never be removed. */
export function isPacifist(p: Readonly<PlayerState>): boolean {
  return p.modifiers.includes("pacifist");
}

/** Every status the player has, stored and derived. */
export function statusesOf(state: Readonly<Pick<GameState, "config" | "cycle" | "players">>, p: Readonly<PlayerState>): string[] {
  const inactivity = inactivityOf(p);
  const protecting = p.alive && state.players.some((o) => seemsAlive(o) && o.protectedBy === p.id);
  return [
    ...p.statuses,
    ...(isFullBelly(state, p) ? ["full_belly"] : []),
    ...(isHungry(state, p) ? ["hungry"] : []),
    ...(hasImmunityTrait(p) ? ["immunity"] : isImmune(p) ? ["immune"] : []),
    ...(isPacifist(p) ? ["pacifist"] : []),
    ...(p.modifiers.includes("hyperactive") ? ["hyperactive"] : []),
    ...(p.modifiers.includes("antisocial") ? ["antisocial"] : []),
    ...(p.modifiers.includes("germaphobe") ? ["germaphobe"] : []),
    ...(p.modifiers.includes("first_time") ? ["first_time"] : []),
    ...(p.modifiers.includes("chronic_vertigo") ? ["chronic_vertigo"] : []),
    ...(p.modifiers.includes("mankind_only_hope") ? ["mankind_only_hope"] : []),
    ...(p.modifiers.includes("wheelchair") ? ["wheelchair"] : []),
    ...(p.pushedBy !== undefined ? ["accommodated"] : []),
    ...(p.alive && p.outcastBy !== undefined ? ["outcast"] : []),
    ...(protecting ? ["protecting"] : []),
    ...(p.alive && p.protectedBy !== undefined ? ["protected"] : []),
    ...(p.unclaimed ? ["unclaimed"] : []),
    ...(inactivity !== null ? [inactivity] : []),
    // At a terminal with its window open (spot.ts, #192).
    ...(p.spot?.kind === "occupancy" ? ["focused"] : []),
    ...(isHopeless(p) ? ["hopeless"] : []),
    // An alien fruit's buffs while they last (fruits.ts `applyFruit`; Resistance is `immune` above).
    ...(hasTimedStatus(p, "treat_disease") ? ["treat_disease"] : []),
    ...(hasTimedStatus(p, "energize") ? ["energize"] : []),
    ...(hasTimedStatus(p, "perception") ? ["perception"] : []),
    ...(isComatose(p) ? ["coma"] : []),
    // Stacking statuses: Cold Blooded, Independent, Terrible visions, Clean extraction.
    ...Object.keys(p.statusStacks).filter((id) => stacksOf(p, id) > 0),
    // Expo Plans with at least one sector, for a skill still held (expoPlan.ts).
    ...expoPlanStatuses(p),
  ];
}

/** The statuses anyone may see on this player. */
export function publicStatusesOf(state: Readonly<Pick<GameState, "config" | "cycle" | "players">>, p: Readonly<PlayerState>): string[] {
  return statusesOf(state, p).filter((id) => !state.config.diseases.allDiseases.includes(id) && isPublicStatus(id));
}

/**
 * The curses `viewer` sees on `p`, someone else in their room (owner, 2026-11-22): all of them for a Mush, none for a
 * human. Nobody ever sees their own (`viewFor` strips them).
 */
export function curseStatusesSeenBy(viewer: Readonly<PlayerState>, p: Readonly<PlayerState>): string[] {
  if (viewer.id === p.id) return [];
  return p.statuses.filter((id) => statusVisibility(id).some((tag) => tag.kind === "confidential" && inConfidentialGroup(viewer, tag.group)));
}

/** Mutates a state that the caller already cloned. */
export function removeStatus(p: PlayerState, id: StatusId): void {
  p.statuses = p.statuses.filter((s) => s !== id);
}

/** Mutates a state that the caller already cloned. */
export function addStatus(p: PlayerState, id: StatusId): void {
  if (!p.statuses.includes(id)) p.statuses.push(id);
}
