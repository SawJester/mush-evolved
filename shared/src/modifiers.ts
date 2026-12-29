// Rule modifiers: the extension point for items, skills, and statuses that
// change how the rules work. A player's state lists modifier ids; the code for
// each id lives in this registry, so state stays plain JSON and rules stay pure.
//
// To add one (e.g. a skill that makes conversions yield 4 MP), put a file in
// the right modifiers/ subfolder (skills/, traits/, status/...) exporting a Modifier, register it in that folder's index.ts, and put its id in the
// player's `modifiers`. A skill is a modifier too: its id goes in the player's
// `skills` instead. A new numeric hook is one line in `FoldHooks` plus a one-line
// accessor below; `fold` does the looping.

import { astroPrioritySectors } from "./bios.ts";
import { logPrivate } from "./log.ts";
import { spreadAtCycle, spreadOnEncounter } from "./diseases.ts";
import { isBrokenIn } from "./equipment.ts";
import { carriesHeavy } from "./items.ts";
import { ITEM_TYPES, type ItemType } from "./itemTypes.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { ITEM_MODIFIERS } from "./modifiers/items/index.ts";
import { SKILL_MODIFIERS } from "./modifiers/skills/index.ts";
import { gravityBroken, noGravity } from "./gravity.ts";
import { projectActive, projectDone } from "./projects.ts";
import { RESEARCH_COMPLETE } from "./research.ts";
import { hasSkill, skillsOf, withoutSkill } from "./skills.ts";
import type { SkillStatId } from "./statIds.ts";
import { recordStat } from "./stats.ts";
import { TRAIT_MODIFIERS } from "./modifiers/traits/index.ts";
import { wheelchairHelpers } from "./modifiers/traits/wheelchair.ts";
import { activeProjectModifiers } from "./modifiers/projects.ts";
import { STATUS_MODIFIERS } from "./modifiers/status/index.ts";
import { activeBuffIds } from "./modifiers/status/buffs/index.ts";
import { clampedChange } from "./adjustStats.ts";
import { catCarriedIn } from "./modifiers/status/disease/cat_allergy_disease.ts";
import { isCurseId } from "./curses.ts";
import type { ActionCost } from "./actions.ts";
import type { ActionTag } from "./actions/action.ts";
import type { DeepReadonly, WeaponStats } from "./types/config.ts";
import type { Action, GameState, ItemState, MovementRules, PlayerState, RoomId } from "./types.ts";

/** A numeric hook: takes the running value and returns the adjusted one. Must be pure. */
type FoldHook = (value: number, player: Readonly<PlayerState>, state: Readonly<GameState>) => number;

/** The numeric hooks `fold` can run, each documented by the accessor that folds it. */
type FoldHooks = Record<
  | "apPerCycle"
  | "mpPerCycle"
  | "inventorySlots"
  | "channelLimit"
  | "contaminationCapacity"
  | "sporesPerDay"
  | "healAmount"
  | "satietyPerCycle"
  | "mealAp"
  | "punchDamage"
  | "turretDamage"
  | "hullRepairAmount"
  | "carePointsPerDay"
  | "computerPointsPerDay"
  | "designerPointsPerDay"
  | "engineerPointsPerDay"
  | "shootPointsPerDay"
  | "computerPointsCap"
  | "failureStreakMultiplier"
  | "analysisSectors"
  | "neronProgress"
  | "rebelGain"
  | "pilgredPointsPerDay"
  | "gardenPointsPerDay"
  | "cookPointsPerDay"
  | "heavyMpPenalty"
  | "cleanManoeuvreChance"
  | "maxAp"
  | "maxMp"
  | "maxMorale"
  | "maxHp"
  | "damageTaken"
  | "missionAp"
  | "ownMoraleLoss"
  | "moraleLoss"
  | "dropAp",
  FoldHook
>;

/** The actions a broken Stellar antenna makes dearer: contacting Sol, decoding a rebel base, contacting Xyloph and updating NERON. */
const COMMS_ACTIONS: readonly string[] = ["contact_sol", "decode_rebel", "contact_xyloph", "update_neron"];

/** What kind of combat damage `combatDamage` is reducing. */
export type CombatSource = "hit" | "expedition";

/** What is being priced, for cost hooks. */
export interface CostContext {
  state: Readonly<GameState>;
  actor: Readonly<PlayerState>;
  action: Action;
  tags: readonly ActionTag[];
}

/**
 * What the hooks of someone other than the actor see (the room's `roomActionCost`, the target's `targetedSuccessRate`):
 * the actor is a player, or null when a hostile NPC acts (hostiles.ts, owner 2026-11-23: Pacifist, Bodyguard, Elusive
 * and the like apply to them too). A hostile's actions share a player action's shape (`{ type: "punch", target }`).
 */
export interface OthersContext extends Omit<CostContext, "actor"> {
  actor: Readonly<PlayerState> | null;
  /** The room the action is done in: the actor's. */
  room: RoomId;
  holder: Readonly<PlayerState>;
}

/** What is being weighted, for weapon outcome hooks. */
export interface WeaponOutcomeContext {
  state: Readonly<GameState>;
  player: Readonly<PlayerState>;
  weapon: DeepReadonly<WeaponStats>;
  kind: "hit" | "miss";
  critical: boolean;
  fumble: boolean;
}

/**
 * What an onEnterRoom hook may call from the actions layer. The move action passes them in, because a modifier cannot
 * import an action (the actions import the modifiers, and a cycle breaks their classes).
 */
export interface EnterRoomTools {
  /** The player strikes a random other player in the room with a weapon they carry, at no AP cost (actions/attack.ts). */
  attackWithHeldWeapon: (state: GameState, player: PlayerState) => void;
}

const NO_TOOLS: EnterRoomTools = { attackWithHeldWeapon: () => {} };

/** What onCycle hooks may need from modules that import this one (passed in, as `EnterRoomTools`, to avoid an import cycle). */
export interface CycleTools {
  /** Space Rabies' bite: a melee attack on a random other in the room (rabiesBite.ts). */
  rabiesBite: (state: GameState, player: PlayerState) => void;
}

const NO_CYCLE_TOOLS: CycleTools = { rabiesBite: () => {} };

/** A skill's own stats (#760) that shared code records for it. `SKILL_STATS` (statIds.ts) lists them for display. */
export interface SkillStatIds {
  /** AP its `actionCost` saves on the holder's actions (`recordApSaved`). */
  apSaved?: SkillStatId;
  /** Its share of the AP refill at a cycle change (`recordRefillStats`). */
  refillAp?: SkillStatId;
  /** Its share of the MP refill at a cycle change (`recordRefillStats`). */
  refillMp?: SkillStatId;
  /** Points of each kind its daily point hook adds, after the cap (`grantDailyPoints`, `skillPicked`). */
  pointsGranted?: Readonly<Partial<Record<PointResource, SkillStatId>>>;
  /** AP its `roomActionCost` adds to someone else's action in the holder's room (`recordRoomApAdded`, #761). */
  othersApAdded?: SkillStatId;
  /** Action successes tipped by its better success odds (`skillOdds` / `recordSkillOdds`, #763). */
  oddsSuccess?: SkillStatId;
  /** Actions where its higher dirt odds made the holder dirty (`skillOdds` / `recordSkillOdds`, #763). */
  oddsDirty?: SkillStatId;
  /** Actions where its higher injury odds injured the holder (`skillOdds` / `recordSkillOdds`, #763). */
  oddsInjury?: SkillStatId;
}

export interface Modifier extends Partial<FoldHooks> {
  /** A skill's stats that shared code records for it (#760). Data only. */
  skillStats?: SkillStatIds;
  /** Adjusts what one of the holder's own actions costs. Must be pure. */
  actionCost?: (cost: ActionCost, ctx: CostContext) => ActionCost;
  /** Adjusts what one of the holder's own actions success rates. Must be pure. */
  actionSucessRate?: (successRate: number, ctx: CostContext) => number;
  /**
   * Adjusts the success rate of an action aimed at the holder (Escape), after the actor's own hooks. `ctx.actor` is the
   * one acting; the hook sees only actions whose `target` names the holder. Must be pure.
   */
  targetedSuccessRate?: (successRate: number, ctx: OthersContext) => number;
  /** Adjusts what one of the holder's own actions injury rates. Must be pure. */
  actionInjuryRate?: (cost: number, ctx: CostContext) => number;
  /** Adjusts what one of the holder's own actions dirtiness chance. Must be pure. */
  actionDirtRate?: (cost: number, ctx: CostContext) => number;
  /** Adjusts the weight of a weapon hit or miss outcome entry. Must be pure. */
  weaponOutcomeWeight?: (weight: number, ctx: WeaponOutcomeContext) => number;
  /**
   * Adjusts what anyone's action costs in the room where the holder is, the holder's own included (Pacifist).
   * Read when a price is asked for, so nothing is stored when people come and go. Holders stack. Must be pure.
   * Only for a holder the actor can see, since the price itself tells them the effect is there.
   */
  roomActionCost?: (cost: ActionCost, ctx: OthersContext) => ActionCost;
  /** Adjusts the morale every living player loses when a day ends, while the holder is alive (Mankind's Only Hope). Must be pure. */
  crewMoraleLoss?: (loss: number, holder: Readonly<PlayerState>, state: Readonly<GameState>) => number;
  /** Adjusts the points the hunter pool gains each cycle change, while the holder is alive (for Space Tactics; none yet). Must be pure. */
  crewHunterPoints?: (points: number, holder: Readonly<PlayerState>, state: Readonly<GameState>) => number;
  /** Adjusts the share of hunters that follow the ship when it jumps, while the holder is alive (for Space Tactics; none yet). Must be pure. The hunter count after a jump is public, so only a public modifier may have it. */
  crewFollowingHunters?: (share: number, holder: Readonly<PlayerState>, state: Readonly<GameState>) => number;
  /**
   * Adjusts the chance that a hunter wave comes smaller, while the holder is alive (Space Tactics). Must be pure.
   * The wave size is public, so it hints that some living player has the skill (as in the original), but not who.
   */
  crewWaveShrinkChance?: (chance: number, holder: Readonly<PlayerState>, state: Readonly<GameState>) => number;
  /** Adjusts how a player's moves are paid for. Must be pure. */
  movement?: (rules: MovementRules, player: Readonly<PlayerState>, state: Readonly<GameState>) => MovementRules;
  /**
   * Runs after one of the player's actions fails its success roll, with the AP it cost. Unlike the folds above,
   * it mutates a state the caller already cloned; randomness goes through `next.rng`.
   */
  onActionFailed?: (next: GameState, player: PlayerState, apSpent: number) => void;
  /**
   * Runs after each of the player's actions has resolved (success or failure, its dirt and injury rolls included).
   * Mutates a state the caller already cloned. The player may already be dead.
   */
  onActionDone?: (next: GameState, player: PlayerState) => void;
  /** Runs when the player becomes dirty (not when they already were). Mutates a state the caller already cloned. */
  onDirty?: (next: GameState, player: PlayerState) => void;
  /**
   * Adjusts the AP a player is about to gain at a cycle change's refill (`gain`, already folded through apPerCycle).
   * Unlike the folds it runs once, at the refill, so it may roll (`next.rng`). Never reaches a Mush's diseases.
   */
  onApRefill?: (gain: number, next: GameState, player: PlayerState) => number;
  /**
   * At a cycle change's refill spent lying down: whether this modifier spoils the rest, so the bed adds no AP (the bed's
   * +1 and Lethargy's bonus). May roll (`next.rng`). However many say so, the bonus is lost once (`apRefill`). Reaches
   * a Mush's diseases too, so a disease hook guards itself with `diseaseAffects`.
   */
  spoilsRest?: (next: GameState, player: PlayerState) => boolean;
  /** Runs for each living player at a cycle change, after the AP refill. Mutates a state the caller already cloned. */
  /** (A disease hook also reaches a Mush: it guards its own stat effects with `diseaseAffects`, diseases.ts.) */
  onCycle?: (next: GameState, player: PlayerState, tools: CycleTools) => void;
  /**
   * Runs after an item the player carried was lost (an expedition's lost-item event), once it is gone. Mutates a state
   * the caller already cloned.
   */
  onItemLost?: (next: GameState, player: PlayerState, item: ItemState) => void;
  /** Runs after the player showers. Mutates a state the caller already cloned. */
  onShower?: (next: GameState, player: PlayerState) => void;
  /** Runs after a move that converted AP into MP (actions/move.ts). Mutates a state the caller already cloned. */
  onConvert?: (next: GameState, player: PlayerState) => void;
  /** Runs after the player consumes an item, once its own AP and satiety are applied. Mutates a state the caller already cloned. */
  onConsume?: (next: GameState, player: PlayerState, item: ItemState) => void;
  /** Runs when the player takes a drug, before its effects (Addiction calms first, so the drug's morale loss isn't raised). Mutates a state the caller already cloned. */
  onDrug?: (next: GameState, player: PlayerState) => void;
  /** Runs after the player heals someone (heal or use_bandage), once HP is restored. Mutates a state the caller already cloned. */
  onHeal?: (next: GameState, player: PlayerState, patient: PlayerState) => void;
  /**
   * Runs at the end of `contaminate` (infection.ts), once the player's contamination rose by `amount` or converted them
   * (then they are already Mush). Not when it was refused (immune, not a living human) or only carried (Immunity trait). Mutates a state
   * the caller already cloned.
   */
  onContaminate?: (next: GameState, player: PlayerState, amount: number) => void;
  /** Runs once when the player picks this skill (not for other modifiers). Mutates a state the caller already cloned. */
  onPick?: (next: GameState, player: PlayerState) => void;
  /** Damaged or Destroyed Ears: other players' chat posted meanwhile never reaches the holder (`pushChat`, `heardBy`). */
  deaf?: boolean;
  /** Torn Tongue, Punctured Lung: no `talking`-tagged action (Action.check), no chat post (`sendChat`), no new private channel (`createChannel`). */
  mute?: boolean;
  /** Missing Teeth: rewrites the text of every chat message the holder posts (`sendChat`). Must be pure. */
  speech?: (text: string) => string;
  /** Bad Luck: the Metal Plate and Tremor incidents always deal the top of their damage range (`incidentDamage`). */
  worstDamage?: boolean;
  /** Aquaphobia: no second shower in a day (`PlayerState.showeredToday`, actions/shower.ts). */
  oneShowerADay?: boolean;
  /** Broken Shoulder: can't take a heavy item (TransferAction), and drops any held when it starts. */
  noHeavy?: boolean;
  /**
   * Extra cycles taken off one of the holder's disease trackers (`diseaseId`, any kind) at a cycle change, beyond the
   * usual one (Treat Disease). Runs once per tracker per cycle change (`diseaseRecovery`). Must be pure.
   */
  diseaseRecovery?: (extra: number, next: Readonly<GameState>, player: Readonly<PlayerState>, diseaseId: string) => number;
  /**
   * Adds to the damage the holder's protection takes off a combat hit (`combatDamage`): `source` is "hit" for a
   * non-critical punch or weapon hit, "expedition" for an expedition fight. Must be pure.
   */
  combatAbsorb?: (absorb: number, state: Readonly<GameState>, player: Readonly<PlayerState>, source: CombatSource) => number;
  /** Runs whenever the ship moves */
  onShipMovement?: (next: GameState, player: PlayerState) => void;
  /** Runs after the holder moves into a room, whoever is there (a move action). Mutates a state the caller already cloned. */
  onEnterRoom?: (next: GameState, player: PlayerState, tools: EnterRoomTools) => void;
  /** Runs when a player enters a room with another player */
  onEncounter?: (next: GameState, player: PlayerState, other: PlayerState) => void;
}

export type ModifierRegistry = Readonly<Record<string, Modifier>>;

/** Skills, statuses and items (modifiers/items/). When a skill gains rules, update its entry in SKILL_STATUS (skills.ts). */
export const MODIFIERS: Record<string, Modifier> = {
  // Items (modifiers/items/), keyed `<itemType>_item`.
  ...ITEM_MODIFIERS,
  // Skills (modifiers/skills/).
  ...SKILL_MODIFIERS,
  // Character traits (modifiers/traits/).
  ...TRAIT_MODIFIERS,
  // Statuses, diseases, disorders, curses and injuries (modifiers/status/).
  ...STATUS_MODIFIERS,
};

/**
 * The ids every numeric (fold) and cost hook runs over: the player's skills (book slot last), then their other
 * modifiers. A Mush's diseases are left out, so they never change a Mush's numbers (diseases.ts).
 */
export function modifierIds(player: Readonly<PlayerState>): string[] {
  // A disorder does nothing to a Mush, nor while a Shrink's Comfort has it calmed (owner, 2026-11-25).
  const all = [...skillsOf(player), ...player.modifiers];
  const ids = player.modifiers.some(isDisorderId) ? all.filter((id) => !isDisorderId(id) || (player.role !== "mush" && !calmed(player, id))) : all;
  return player.role === "mush" ? ids.filter((id) => !isDiseaseId(id)) : ids;
}

/** The registry id of an item type's modifier (modifiers/items/). */
export const itemModifierId = (type: ItemTypeId): string => `${type}_item`;

/** Item types that declare a modifier; while empty, `itemModifierIds` never scans the items. */
const MODIFIER_ITEM_TYPES: ReadonlySet<string> = new Set(Object.entries(ITEM_TYPES).filter(([, t]) => t.modifier).map(([id]) => id));

/**
 * The modifier ids of the working items `player` carries, and of the `where: "floor"` ones on their room's floor, in item order: one per copy for a `stacks` type, else one
 * per type. `types` is for tests; the hooks always use `ITEM_TYPES`.
 */
export function itemModifierIds(state: Readonly<GameState>, player: Readonly<PlayerState>, types: Readonly<Record<string, ItemType>> = ITEM_TYPES): string[] {
  if (types === ITEM_TYPES && MODIFIER_ITEM_TYPES.size === 0) return [];
  const ids: string[] = [];
  for (const item of state.items) {
    const modifier = types[item.type]?.modifier;
    if (!modifier || item.broken) continue;
    const counts = modifier.where === "floor" ? item.at.kind === "room" && item.at.id === player.room : item.at.kind === "player" && item.at.id === player.id;
    if (!counts) continue;
    const id = itemModifierId(item.type);
    if (modifier.stacks || !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** While set, each player's item modifier ids, computed once (`withItemsFrozen`). */
let frozenItemIds: WeakMap<Readonly<PlayerState>, string[]> | null = null;

/**
 * Runs `fn`, which must not change the state's items, computing each player's item modifier ids once instead of on
 * every hook call (a view runs about 2,000). For read-only passes only: `seatViewFor` and `legalActions`.
 */
export function withItemsFrozen<T>(fn: () => T): T {
  if (frozenItemIds) return fn();
  frozenItemIds = new WeakMap();
  try {
    return fn();
  } finally {
    frozenItemIds = null;
  }
}

/** `modifierIds` plus the carried items' modifiers, after them. Every hook that can see the state runs over these. */
export function allModifierIds(state: Readonly<GameState>, player: Readonly<PlayerState>): string[] {
  const own = modifierIds(player);
  // Alien fruit buffs (modifiers/status/buffs/) while their timers run, after the player's own modifiers.
  const buffs = activeBuffIds(player);
  if (buffs.length > 0) own.push(...buffs);
  let items = frozenItemIds?.get(player);
  if (!items) {
    items = itemModifierIds(state, player);
    frozenItemIds?.set(player, items);
  }
  return items.length === 0 ? own : [...own, ...items];
}

const isDisorderId = (id: string): boolean => id.endsWith("_disorder");
const calmed = (player: Readonly<PlayerState>, id: string): boolean => (player.calmedDisorders?.[id] ?? 0) > 0;

// Curses count as diseases here: like a disease, a curse does nothing to a Mush (owner, 2026-11-22).
const isDiseaseId = (id: string): boolean => id.endsWith("_disease") || isCurseId(id);

/** The diseases a Mush has, which `modifierIds` leaves out. Empty for anyone else. */
function mushDiseaseIds(player: Readonly<PlayerState>): string[] {
  return player.role === "mush" ? player.modifiers.filter(isDiseaseId) : [];
}

/**
 * The ids the event hooks (onCycle, onShipMovement, onEnterRoom, onEncounter) run over: `modifierIds` plus a Mush's
 * diseases. A disease's event hook can do three things at once, so it decides for itself: stat effects only when
 * `diseaseAffects(player)` (diseases.ts), special logs only when `canHaveSpecialLogs(player)`, spreading always.
 * Fold and cost hooks never reach a Mush's diseases.
 */
function eventIds(state: Readonly<GameState>, player: Readonly<PlayerState>): string[] {
  return [...allModifierIds(state, player), ...mushDiseaseIds(player)];
}

/**
 * Folds `base` through the named hook of each of the player's modifiers, in list order. With `trace`, it also records
 * each modifier that changed the value and by how much (its real change at that step, so a clamped step shows less).
 */
function fold(
  hook: keyof FoldHooks,
  base: number,
  state: Readonly<GameState>,
  player: Readonly<PlayerState>,
  registry: ModifierRegistry,
  trace?: CapSource[],
): number {
  let value = base;
  for (const id of allModifierIds(state, player)) {
    const fn = registry[id]?.[hook];
    if (!fn) continue;
    const before = value;
    value = fn(value, player, state);
    if (trace && value !== before) trace.push({ kind: "modifier", id, delta: value - before });
  }
  return value;
}

/**
 * `cost` through the `roomActionCost` hooks of everyone living in `ctx.room`, in seat order (Pacifist, Bodyguard, Black
 * Bite). Players' actions (`actionCost`) and hostile NPCs' (hostiles/hostile.ts) both go through it.
 */
export function roomActionCost(cost: ActionCost, ctx: Omit<OthersContext, "holder">, registry: ModifierRegistry = MODIFIERS): ActionCost {
  let result = { ...cost };
  for (const holder of roomHolders(ctx.state, ctx.room)) {
    for (const id of allModifierIds(ctx.state, holder)) {
      const hook = registry[id]?.roomActionCost;
      if (hook) result = hook(result, { ...ctx, holder });
    }
  }
  return result;
}

/** `chance` through the `targetedSuccessRate` hooks of the player the action is aimed at, if any (Elusive). Players' and hostile NPCs' actions both go through it. */
export function targetedSuccessRate(chance: number, ctx: Omit<OthersContext, "holder">, registry: ModifierRegistry = MODIFIERS): number {
  const aimed = (ctx.action as { target?: unknown }).target;
  const holder = typeof aimed === "string" ? ctx.state.players.find((o) => o.id === aimed) : undefined;
  if (!holder) return chance;
  let result = chance;
  for (const id of allModifierIds(ctx.state, holder)) {
    const hook = registry[id]?.targetedSuccessRate;
    if (hook) result = hook(result, { ...ctx, holder });
  }
  return result;
}

/** An Elusive target and the odds an attack on them would have had without the skill (`escapeOdds`). */
export type EscapeOdds = { holder: string; chance: number };

/**
 * Elusive's dodges (#762): when `action` is aimed at a player with the `escape` skill, the odds `chanceIn` gives on a
 * state where that player lacks it. Read before the roll; a miss whose roll is under these odds is a dodge (`recordDodge`).
 */
export function escapeOdds(state: Readonly<GameState>, action: object, chanceIn: (state: Readonly<GameState>) => number): EscapeOdds | undefined {
  const aimed = (action as { target?: unknown }).target;
  const holder = typeof aimed === "string" ? state.players.find((p) => p.id === aimed) : undefined;
  if (!holder || !hasSkill(holder, "escape")) return undefined;
  const without = withoutSkill(holder, "escape");
  return { holder: holder.id, chance: chanceIn({ ...state, players: state.players.map((p) => (p.id === holder.id ? without : p)) }) };
}

/** Counts a dodge for the Elusive target when the attack missed with a `roll` that would have hit without the skill. */
export function recordDodge(state: GameState, odds: EscapeOdds | undefined, roll: number): void {
  const holder = odds && roll < odds.chance ? state.players.find((p) => p.id === odds.holder) : undefined;
  if (holder) recordStat(state, holder, "skill_escape_attacks_dodged");
}

/** Which counterfactual odds stat a skill declares on `SkillStatIds` (#763). */
export type SkillOddsKind = "oddsSuccess" | "oddsDirty" | "oddsInjury";

/** One held skill's counterfactual chance without that skill alone (`skillOdds`). */
export type SkillOddsEntry = { stat: SkillStatId; chance: number };

/**
 * Counterfactual odds for each skill `actor` holds that declares `kind` (#763): the chance `chanceFor` gives when
 * removing that one skill alone. Read before the roll and before the action mutates state (e.g. clearing streaks or
 * Independent stacks), so stacked skills each measure removing themselves alone without extra RNG draws.
 */
export function skillOdds(
  actor: Readonly<PlayerState>,
  kind: SkillOddsKind,
  chanceFor: (p: PlayerState) => number,
  registry: ModifierRegistry = MODIFIERS,
): SkillOddsEntry[] {
  const entries: SkillOddsEntry[] = [];
  for (const id of skillsOf(actor)) {
    const stat = registry[id]?.skillStats?.[kind];
    if (stat) entries.push({ stat, chance: chanceFor(withoutSkill(actor, id)) });
  }
  return entries;
}

/** Counts each skill in `odds` whose removal alone would have flipped a triggered `roll` to not triggering (#763). */
export function recordSkillOdds(state: GameState, actor: PlayerState, odds: readonly SkillOddsEntry[], roll: number): void {
  for (const entry of odds) {
    if (roll >= entry.chance) recordStat(state, actor, entry.stat);
  }
}

/** Who brings room effects into `room`: every living player there, in seat order. */
function roomHolders(state: Readonly<GameState>, room: string): readonly Readonly<PlayerState>[] {
  return state.players.filter((p) => p.alive && p.room === room);
}

/**
 * What an action costs once modifiers have had their say: `base` (the action's own `getCost`) through the actor's
 * `actionCost` hooks in list order, then the `roomActionCost` hooks of everyone in the actor's room in seat order,
 * then the active NERON projects' (modifiers/projects.ts) and a broken Stellar antenna's surcharge.
 * `Action.cost` is the only caller.
 */
export function actionCost(base: ActionCost, ctx: CostContext, registry: ModifierRegistry = MODIFIERS): ActionCost {
  let cost = { ...base };
  for (const id of allModifierIds(ctx.state, ctx.actor)) {
    const hook = registry[id]?.actionCost;
    if (hook) cost = hook(cost, ctx);
  }
  cost = roomActionCost(cost, { ...ctx, room: ctx.actor.room }, registry);
  for (const project of activeProjectModifiers(ctx.state)) {
    if (project.actionCost) cost = project.actionCost(cost, ctx);
  }
  // A broken Stellar antenna makes the four Comms terminal actions cost more (owner, 2026-11-08); other actions at the terminal don't.
  if (COMMS_ACTIONS.includes(ctx.action.type) && isBrokenIn(ctx.state, "MOTOR_ROOM", "MOTOR_ROOM:STELLAR_ANTENNA")) {
    cost.ap += ctx.state.config.antenna.brokenApSurcharge;
  }
  // A skill point pays the whole AP price, surcharges included (owner, 2026-12-03); MP is still paid.
  if (base.paidBy) cost.ap = 0;
  // Hooks can't make a price negative. A move's MP is a net change and can already be negative (a conversion
  // gives more than the move spends), so the floor is 0 or the base, whichever is lower.
  return { ap: Math.max(Math.min(0, base.ap), cost.ap), mp: Math.max(Math.min(0, base.mp), cost.mp), ...(base.paidBy && { paidBy: base.paidBy }) };
}

/**
 * What an action's success rate is once modifiers have had their say: `base` (the action's own `getSuccessChance`) through the actor's
 * `actionSuccessRate` hooks in list order.
 * `Action.cost` is the only caller.
 */
/** The highest odds a roll that can fail ever gets, whatever raises it. */
export const MAX_ROLLED_CHANCE = 0.99;

export function actionSuccessRate(base: number, ctx: CostContext, registry: ModifierRegistry = MODIFIERS): number {
  let chance = base;
  if(chance == 1){
    return 1;
  }
  for (const id of allModifierIds(ctx.state, ctx.actor)) {
    const hook = registry[id]?.actionSucessRate;
    if (hook) chance = hook(chance, ctx);
  }
  // Whoever the action is aimed at gets a say too (Escape).
  chance = targetedSuccessRate(chance, { ...ctx, room: ctx.actor.room }, registry);
  for (const project of activeProjectModifiers(ctx.state)) {
    if (project.actionSucessRate) chance = project.actionSucessRate(chance, ctx);
  }
  // Hooks can't make a price negative. A move's MP is a net change and can already be negative (a conversion
  // gives more than the move spends), so the floor is 0 or the base, whichever is lower.
  // An Outcast (anathema.ts) loses a fifth of their chance on every action that rolls one (owner, 2026-10-24).
  if (ctx.actor.outcastBy !== undefined) chance *= ctx.state.config.anathema.successFactor;
  if(chance > MAX_ROLLED_CHANCE){
    chance = MAX_ROLLED_CHANCE;
  }
  return chance;
}

export function actionInjuryRate(base: number, ctx: CostContext, registry: ModifierRegistry = MODIFIERS): number {
  let chance = base;
  for (const id of allModifierIds(ctx.state, ctx.actor)) {
    const hook = registry[id]?.actionInjuryRate;
    if (hook) chance = hook(chance, ctx);
  }
  for (const project of activeProjectModifiers(ctx.state)) {
    if (project.actionInjuryRate) chance = project.actionInjuryRate(chance, ctx);
  }
  // Hooks can't make a price negative. A move's MP is a net change and can already be negative (a conversion
  // gives more than the move spends), so the floor is 0 or the base, whichever is lower.
  return chance;
}

export function actionDirtRate(base: number, ctx: CostContext, registry: ModifierRegistry = MODIFIERS): number {
  let chance = base;
  for (const id of allModifierIds(ctx.state, ctx.actor)) {
    const hook = registry[id]?.actionDirtRate;
    if (hook) chance = hook(chance, ctx);
  }
  // Hooks can't make a price negative. A move's MP is a net change and can already be negative (a conversion
  // gives more than the move spends), so the floor is 0 or the base, whichever is lower.
  return chance;
}

/** Weight of one weapon outcome entry once the attacker's modifiers have had their say; never below 0. */
export function weaponOutcomeWeight(
  base: number,
  ctx: WeaponOutcomeContext,
  registry: ModifierRegistry = MODIFIERS,
): number {
  let weight = base;
  for (const id of allModifierIds(ctx.state, ctx.player)) {
    const hook = registry[id]?.weaponOutcomeWeight;
    if (hook) weight = hook(weight, ctx);
  }
  return Math.max(0, weight);
}

/**
 * Morale `player` loses when a day ends: `moralePerDay` through every living player's `crewMoraleLoss` hooks, in seat
 * order, then the player's own `ownMoraleLoss` hooks (none yet); never below 0.
 */
export function dailyMoraleLoss(state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): number {
  return Math.max(0, fold("ownMoraleLoss", crewMoraleLoss(state, registry), state, player, registry));
}

/** The morale `player` actually loses when something takes `loss` (above 0) from them: through their `moraleLoss` hooks (Addiction); never below 0. */
export function moraleLoss(state: Readonly<GameState>, player: Readonly<PlayerState>, loss: number, registry: ModifierRegistry = MODIFIERS): number {
  return Math.max(0, fold("moraleLoss", loss, state, player, registry));
}

/** The crew-wide part of the daily morale loss: `moralePerDay` through every living player's `crewMoraleLoss` hooks. */
function crewMoraleLoss(state: Readonly<GameState>, registry: ModifierRegistry): number {
  let loss = state.config.moralePerDay;
  for (const holder of state.players) {
    if (!holder.alive) continue;
    for (const id of allModifierIds(state, holder)) {
      const hook = registry[id]?.crewMoraleLoss;
      if (hook) loss = hook(loss, holder, state);
    }
  }
  return Math.max(0, loss);
}

/** Points the hunter pool gains at a cycle change: `base` through every living player's `crewHunterPoints` hooks, in seat order; never below 0. */
export function hunterPointsPerCycle(base: number, state: Readonly<GameState>, registry: ModifierRegistry = MODIFIERS): number {
  let points = base;
  for (const holder of state.players) {
    if (!holder.alive) continue;
    for (const id of allModifierIds(state, holder)) {
      const hook = registry[id]?.crewHunterPoints;
      if (hook) points = hook(points, holder, state);
    }
  }
  return Math.max(0, points);
}

/** The share of hunters that follow a jump: `base` through every living player's `crewFollowingHunters` hooks, in seat order, then halved by Trail Reducer (`TRAIL_REDUCER`); between 0 and 1. */
export function followingHuntersShare(base: number, state: Readonly<GameState>, registry: ModifierRegistry = MODIFIERS): number {
  let share = base;
  for (const holder of state.players) {
    if (!holder.alive) continue;
    for (const id of allModifierIds(state, holder)) {
      const hook = registry[id]?.crewFollowingHunters;
      if (hook) share = hook(share, holder, state);
    }
  }
  if (projectActive(state, "TRAIL_REDUCER")) share *= state.config.project.trailReducer.followMultiplier;
  return Math.min(1, Math.max(0, share));
}

/** Runs every onActionDone hook the player has. Mutates a state the caller already cloned. */
export function actionDone(next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onActionDone?.(next, player);
}

/** Runs every onDirty hook the player has, once they have just become dirty. Mutates a state the caller already cloned. */
export function becameDirty(next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onDirty?.(next, player);
}

/** Runs every onActionFailed hook the player has. Mutates a state the caller already cloned. */
export function actionFailed(next: GameState, player: PlayerState, apSpent: number, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onActionFailed?.(next, player, apSpent);
}

/** A cycle change's refill (`rollRefill`): the AP it gives and whether a disease spoiled the rest (rolled once). */
export interface Refill {
  ap: number;
  restSpoiled: boolean;
}

/**
 * The AP a player gains at this cycle change's refill: `apGain`, each modifier's onApRefill, then a spoiled rest
 * (Rejuvenation, Migraine, Rubella: the first that spoils it takes the bed's bonus, once; owner, 2026-11-18). The rest
 * is rolled once here, so callers read `restSpoiled` instead of rolling again. Mutates `next.rng`.
 */
export function rollRefill(next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): Refill {
  let gain = apGain(next, player, registry);
  for (const id of allModifierIds(next, player)) {
    const hook = registry[id]?.onApRefill;
    if (hook) gain = hook(gain, next, player);
  }
  const spoiled = restSpoiled(next, player, registry);
  if (spoiled) gain -= bedBonus(next, player, registry);
  return { ap: gain, restSpoiled: spoiled };
}

/** The AP of `rollRefill`. Mutates `next.rng`. */
export const apRefill = (next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): number => rollRefill(next, player, registry).ap;

/** The part of `refill` that lying down added (`bedBonus`), or 0 when not lying down or the rest was spoiled. */
export function restApBonus(state: Readonly<GameState>, player: Readonly<PlayerState>, refill: Refill, registry: ModifierRegistry = MODIFIERS): number {
  return player.modifiers.includes("lying_down") && !refill.restSpoiled ? bedBonus(state, player, registry) : 0;
}

/**
 * Records each held skill's share of a cycle change's refill (#760), once `refill` AP and `mp` MP were applied from
 * `before`: what they added less what they would have added without that skill, under the same caps. A skill's AP share
 * is its `apGain` share, less its `bedBonus` share when the rest was spoiled, so a bonus that comes from lying down
 * (Lethargy's) is lost with a spoiled rest like the bed's. Pure folds only: nothing rolls again.
 */
export function recordRefillStats(
  next: GameState,
  player: PlayerState,
  before: { ap: number; mp: number },
  refill: Refill,
  mp: number,
  registry: ModifierRegistry = MODIFIERS,
): void {
  if (!player.alive) return;
  for (const id of skillsOf(player)) {
    const stats = registry[id]?.skillStats;
    if (!stats?.refillAp && !stats?.refillMp) continue;
    const without = withoutSkill(player, id);
    if (stats.refillAp) {
      const spoiledShare = refill.restSpoiled ? bedBonus(next, player, registry) - bedBonus(next, without, registry) : 0;
      const share = apGain(next, player, registry) - apGain(next, without, registry) - spoiledShare;
      const added = clampedChange(before.ap, refill.ap, player.maxAp) - clampedChange(before.ap, refill.ap - share, player.maxAp);
      recordStat(next, player, stats.refillAp, added);
    }
    if (stats.refillMp) {
      const share = mpGain(next, player, registry) - mpGain(next, without, registry);
      const added = clampedChange(before.mp, mp, player.maxMp) - clampedChange(before.mp, mp - share, player.maxMp);
      recordStat(next, player, stats.refillMp, added);
    }
  }
}

/** Records the AP each held skill with an `apSaved` stat saved on an action (#760): `costFor` the holder without it, less `paid`. */
export function recordApSaved(
  next: GameState,
  player: PlayerState,
  paid: ActionCost,
  costFor: (p: PlayerState) => ActionCost,
  registry: ModifierRegistry = MODIFIERS,
): void {
  for (const id of skillsOf(player)) {
    const stat = registry[id]?.skillStats?.apSaved;
    if (stat) recordStat(next, player, stat, costFor(withoutSkill(player, id)).ap - paid.ap);
  }
}

/**
 * Records the AP each other living player in the actor's room with an `othersApAdded` stat added to the actor's action
 * (#761, Bodyguard): `paid` less `costIn` a state where that holder lacks the skill.
 */
export function recordRoomApAdded(
  next: GameState,
  actor: PlayerState,
  paid: ActionCost,
  costIn: (state: GameState) => ActionCost,
  registry: ModifierRegistry = MODIFIERS,
): void {
  for (const holder of next.players) {
    if (holder.id === actor.id || !holder.alive || holder.room !== actor.room) continue;
    for (const id of skillsOf(holder)) {
      const stat = registry[id]?.skillStats?.othersApAdded;
      if (!stat) continue;
      const without = withoutSkill(holder, id);
      recordStat(next, holder, stat, paid.ap - costIn({ ...next, players: next.players.map((p) => (p.id === holder.id ? without : p)) }).ap);
    }
  }
}

/** Whether a lying player's bed bonus is cancelled by Rejuvenation, Migraine or Rubella (`apRefill`). */
function restSpoiled(next: GameState, player: PlayerState, registry: ModifierRegistry): boolean {
  return player.alive && player.modifiers.includes("lying_down") && allModifierIds(next, player).some((id) => registry[id]?.spoilsRest?.(next, player));
}

/** What lying down adds to the player's AP refill now: the bed's +1 and Lethargy's bonus. */
export function bedBonus(state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): number {
  const awake = { ...player, modifiers: player.modifiers.filter((m) => m !== "lying_down"), lyingSince: undefined };
  return Math.max(0, apGain(state, player, registry) - apGain(state, awake, registry));
}

/** Base movement rules folded through the player's modifiers, in list order, plus the heavy-item penalty. */
export function movementRules(
  state: Readonly<GameState>,
  player: Readonly<PlayerState>,
  registry: ModifierRegistry = MODIFIERS,
): MovementRules {
  let rules = { ...state.config.movement, mpCap: player.maxMp };
  for (const id of allModifierIds(state, player)) {
    const hook = registry[id]?.movement;
    if (hook) rules = hook(rules, player, state);
  }
  // Broken or restarting (gravity.ts): conversions give less, and a heavy item weighs nothing (owner, 2026-11-22, eMush's Burdened).
  if (noGravity(state)) rules.mpPerConversion = Math.max(0, rules.mpPerConversion - state.config.gravitySimulator.brokenMpPenalty);
  else if (carriesHeavy(state, player)) rules.mpPerMove += fold("heavyMpPenalty", state.config.heavy.mpPenalty, state, player, registry);
  // Terrence's wheelchair (owner, 2026-11-24): leaving a room with a qualifying helper is free (0 MP), waiving heavy/injury MP costs too.
  if (wheelchairHelpers(state, player).length > 0) rules.mpPerMove = 0;
  return rules;
}

/** Extra cycles a disease tracker loses at a cycle change, beyond the usual one: 0 folded through the player's `diseaseRecovery` hooks. */
export function diseaseRecovery(next: Readonly<GameState>, player: Readonly<PlayerState>, diseaseId: string, registry: ModifierRegistry = MODIFIERS): number {
  let extra = 0;
  for (const id of allModifierIds(next, player)) {
    const hook = registry[id]?.diseaseRecovery;
    if (hook) extra = hook(extra, next, player, diseaseId);
  }
  return extra;
}

/** AP gained at the start of a cycle: the base gain folded through the player's modifiers. */
export const apGain = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("apPerCycle", state.config.apPerCycle, state, player, registry);

/**
 * MP gained at the start of a cycle: the base gain folded through the player's modifiers, less the broken-gravity penalty; never below 0.
 * Only a broken simulator: a restarting one is back by then (gravity.ts).
 */
export const mpGain = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  Math.max(0, fold("mpPerCycle", state.config.mpPerCycle, state, player, registry) - (gravityBroken(state) ? state.config.gravitySimulator.brokenMpPenalty : 0));

/** Inventory slots: the configured count folded through the player's modifiers. */
export const inventorySlots = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("inventorySlots", state.config.inventorySlots, state, player, registry);

/** Private channels a player may belong to: the configured count folded through the player's modifiers. */
export const channelLimit = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("channelLimit", state.config.channelLimit, state, player, registry);

/** Contamination a player can take before converting: the configured capacity folded through their modifiers. */
export const contaminationCapacity = (
  state: Readonly<GameState>,
  player: Readonly<PlayerState>,
  registry: ModifierRegistry = MODIFIERS,
) => {
  const bonus = (state.research.MUSHOPHAGE_BACTERIA ?? 0) >= RESEARCH_COMPLETE ? state.config.infection.mushophageBonus : 0;
  return fold("contaminationCapacity", state.config.infection.capacity + bonus, state, player, registry);
};

/**
 * What a move would cost: AP spent and MP afterwards, or null if the player
 * can't afford it. If MP is short, converts AP once (1 AP -> 3 MP by default),
 * then spends MP. Conversion never pushes MP past the cap.
 */
export function moveCost(
  rules: MovementRules,
  player: Readonly<Pick<PlayerState, "ap" | "mp" >>,
): { ap: number; mpAfter: number } | null {
  if (player.mp >= rules.mpPerMove) return { ap: 0, mpAfter: player.mp - rules.mpPerMove };
  if (player.ap < rules.apPerConversion) return null;
  const converted = Math.min(rules.mpCap, player.mp + rules.mpPerConversion);
  if (converted < rules.mpPerMove) return null;
  return { ap: rules.apPerConversion, mpAfter: converted - rules.mpPerMove };
}

/**
 * Spores the Mush faction may extract per day: the configured count, plus `myceliumSpirit.grow.capBonus` (1) per Fairy Ring (owner, 2026-12-19),
 * less ANTISPORE_GAZ, folded through the extracting player's modifiers.
 */
export const sporesPerDay = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) => {
  const reduction = (state.research.ANTISPORE_GAZ ?? 0) >= RESEARCH_COMPLETE ? state.config.spores.antisporeReduction : 0;
  return Math.max(0, fold("sporesPerDay", state.config.spores.perDay + state.fairyRings.length * state.config.myceliumSpirit.grow.capBonus - reduction, state, player, registry));
};

/** Spores the Mush faction may still extract today, by `player`'s own cap; never negative (the cap can drop below what was already extracted). */
export const sporesLeftToday = (state: Readonly<GameState>, player: Readonly<PlayerState>) => Math.max(0, sporesPerDay(state, player) - state.sporesToday);

/** Extra HP heal and bandage restore once the Ultra-healing ointment research completes (owner, 2026-11-14). */
const ointmentHealBonus = (state: Readonly<GameState>): number =>
  (state.research.HEALING_OINTMANT ?? 0) >= RESEARCH_COMPLETE ? state.config.heal.effect.ointmentBonusHp : 0;

/** HP a heal restores: the configured amount folded through the healer's modifiers, plus HEALING_OINTMANT if complete. */
export const healAmount = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("healAmount", state.config.heal.effect.hp, state, player, registry) + ointmentHealBonus(state);

/** HP a bandage restores (owner, 2026-11-07, #397): the configured amount folded through the same `healAmount` hook, plus HEALING_OINTMANT if complete. */
export const bandageHealAmount = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("healAmount", state.config.bandage.effect.hp, state, player, registry) + ointmentHealBonus(state);

/**
 * #761: the HP Medic added to a heal or bandage that took `patient` from `hpBefore` to their HP now: what it healed less
 * what `amountFor` would have given the healer without Medic, under the same max HP.
 */
export function recordMedicHeal(
  state: GameState,
  healer: PlayerState,
  patient: Readonly<PlayerState>,
  hpBefore: number,
  amountFor: (state: Readonly<GameState>, player: Readonly<PlayerState>) => number,
): void {
  if (!hasSkill(healer, "medic")) return;
  const without = Math.min(patient.maxHp, hpBefore + Math.max(0, amountFor(state, withoutSkill(healer, "medic")))) - hpBefore;
  recordStat(state, healer, "skill_medic_hp_healed_extra", patient.hp - hpBefore - Math.max(0, without));
}

/** Satiety a human loses each cycle: the configured loss folded through the player's modifiers. */
export const satietyLoss = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("satietyPerCycle", state.config.hunger.satietyPerCycle, state, player, registry);

/** AP a human gains from eating food (satiety above 0), before the AP cap: the meal's AP folded through the player's modifiers. */
export const mealApGain = (state: Readonly<GameState>, player: Readonly<PlayerState>, ap: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("mealAp", ap, state, player, registry);

/** Most Computer points a player can hold: the configured cap folded through their modifiers (for Polymath). */
export const computerPointsCap = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("computerPointsCap", state.config.computer.capPoints, state, player, registry);

/** The per-miss multiplier of an action's failure streak: `base` folded through the player's modifiers (for Persistent). */
export const failureStreakMultiplier = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("failureStreakMultiplier", base, state, player, registry);

/** Sectors one remote planet analysis reveals: one, plus what the astrophysician skill brings, Quantum Sensors (while the Planet Scanner is unbroken), and BIOS Astronavigation CPU priority. */
export const analysisSectors = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("analysisSectors", 1, state, player, registry) +
  (projectActive(state, "QUANTUM_SENSORS") && !isBrokenIn(state, "MOTOR_ROOM", "MOTOR_ROOM:PLANET_SCANNER")
    ? state.config.project.quantumSensors.extraSectors
    : 0) +
  astroPrioritySectors(state);

/** NERON update progress one update action adds: `base` (`rollNeronGain`) folded (Migraine halves it). */
export const neronProgress = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("neronProgress", base, state, player, registry);

/** Progress one rebel decode adds: the rolled `base` (comms.ts, `rollRebelGain`) folded (Migraine halves it). */
export const rebelGain = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("rebelGain", base, state, player, registry);

/** The chance a hunter wave comes smaller: nothing by default, plus what each living holder of Space Tactics brings (they don't stack). */
export function waveShrinkChance(state: Readonly<GameState>, registry: ModifierRegistry = MODIFIERS): number {
  let chance = 0;
  for (const holder of state.players) {
    if (!holder.alive) continue;
    for (const id of allModifierIds(state, holder)) {
      const hook = registry[id]?.crewWaveShrinkChance;
      if (hook) chance = hook(chance, holder, state);
    }
  }
  return Math.min(1, Math.max(0, chance));
}

/** HP a punch removes: the rolled base damage folded through the puncher's modifiers. */
export const punchDamage = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("punchDamage", base, state, player, registry);

/**
 * Max AP: `base` folded through the player's modifiers, then the Noise Reducer's bonus once that project is done. The bonus
 * comes after the fold so Lethargy doubles only the base (owner, 2026-11-01: 12 + 2 = 14, or 24 + 2 = 26 with Lethargy).
 */
export const maxAp = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("maxAp", base, state, player, registry) + noiseReducerBonus(state);

const noiseReducerBonus = (state: Readonly<GameState>): number => (projectDone(state, "NOISE_REDUCER") ? state.config.project.noiseReducer.maxAp : 0);

/** AP a crewmate gains when given a Commander mission: the configured base folded through the recipient's modifiers (for Devotion). */
export const missionAp = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("missionAp", state.config.commanderMission.apGranted, state, player, registry);

/** Max MP */
export const maxMp = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("maxMp", base, state, player, registry);

/** Max Morale */
export const maxMorale = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("maxMorale", base, state, player, registry);

/** One thing that changes a stat's cap: a modifier (skill, disease, injury, …) or a finished project, and its real change. */
export interface CapSource {
  kind: "modifier" | "project";
  id: string;
  delta: number;
}

/** A stat's cap and why: the configured `base`, each source that changed it in the order applied, and the resulting `max`. */
export interface CapBreakdown {
  base: number;
  max: number;
  sources: CapSource[];
}

export type CapStat = "ap" | "mp" | "hp" | "morale";

/**
 * Each cap the way `updateMaxValues` (adjustStats.ts) computes it, with the steps that got it there. `max` equals the
 * matching accessor (`maxAp`, `maxMp`, `maxHp`, `maxMorale`) on the same base; a Mush's diseases are left out, as in
 * every fold. Derived, never stored.
 */
export function capBreakdown(
  state: Readonly<GameState>,
  player: Readonly<PlayerState>,
  registry: ModifierRegistry = MODIFIERS,
): Record<CapStat, CapBreakdown> {
  const traced = (hook: "maxAp" | "maxMp" | "maxHp" | "maxMorale", base: number): CapBreakdown => {
    const sources: CapSource[] = [];
    return { base, max: fold(hook, base, state, player, registry, sources), sources };
  };
  const ap = traced("maxAp", state.config.maxAp);
  const bonus = noiseReducerBonus(state);
  if (bonus !== 0) {
    ap.max += bonus;
    ap.sources.push({ kind: "project", id: "NOISE_REDUCER", delta: bonus });
  }
  return {
    ap,
    mp: traced("maxMp", state.config.movement.mpCap),
    hp: traced("maxHp", state.config.maxHp),
    morale: traced("maxMorale", state.config.maxMorale),
  };
}

/** HP damage the player is about to take (Space Rabies adds 1); `damage` (death.ts) applies it to every loss. */
export const damageTaken = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("damageTaken", base, state, player, registry);

/** HP a loss of `amount` would really cost `player` now: raised by `damageTaken`, capped at the HP they have, 0 if dead. For stats. */
export const hpLoss = (state: Readonly<GameState>, player: Readonly<PlayerState>, amount: number): number =>
  player.alive && amount > 0 ? Math.min(player.hp, damageTaken(state, player, amount)) : 0;

/**
 * Combat damage after the target's protection (Plastenite Armor, Hard-boiled): `amount` less the sum of their
 * `combatAbsorb` hooks, never below `combatDamageFloor` (1; owner, 2026-11-22) and never raised by it. The callers
 * leave out crits, instant kills, self-damage and every non-combat damage.
 */
export function combatDamage(
  state: Readonly<GameState>,
  target: Readonly<PlayerState>,
  amount: number,
  source: CombatSource,
  registry: ModifierRegistry = MODIFIERS,
): number {
  if (amount <= 0) return amount;
  let absorb = 0;
  for (const id of allModifierIds(state, target)) {
    const hook = registry[id]?.combatAbsorb;
    if (hook) absorb = hook(absorb, state, target, source);
  }
  if (absorb <= 0) return amount;
  return Math.max(Math.min(amount, state.config.combatDamageFloor), amount - absorb);
}

/**
 * The damage a real combat hit deals `victim`: `combatDamage`, or all of `amount` on a critical, which goes through
 * protection. Every punch, bite, weapon hit and blast on a player goes through here, just before `damage`, so what
 * Hard-boiled (`tough`) blocked is counted in this one place (#765). `combatDamage` itself is pure, for "what if" sums.
 */
export function absorbHit(state: GameState, victim: PlayerState, amount: number, critical: boolean): number {
  if (critical) return amount;
  const dealt = combatDamage(state, victim, amount, "hit");
  if (hasSkill(victim, "tough")) {
    const without = combatDamage(state, withoutSkill(victim, "tough"), amount, "hit");
    const blocked = hpLoss(state, victim, without) - hpLoss(state, victim, dealt);
    if (blocked > 0) recordStat(state, victim, "skill_tough_damage_blocked", blocked);
  }
  return dealt;
}

/** Max Hp */
export const maxHp = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("maxHp", base, state, player, registry);

/**
 * Damage a turret shot does to a hunter: the rolled base folded through the shooter's modifiers (Gunner), then the
 * Invertebrate Shells on the floor of the turret's room, which is the shooter's (modifiers/items/insectoid_shell.ts).
 */
export const turretDamage = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("turretDamage", base, state, player, registry);

/** Hull a successful repair restores: the base folded through the repairer's modifiers (for the Vaguoscope; none yet). */
export const hullRepairAmount = (state: Readonly<GameState>, player: Readonly<PlayerState>, base: number, registry: ModifierRegistry = MODIFIERS) =>
  fold("hullRepairAmount", base, state, player, registry);

/**
 * The base AP of the player's drop, before the `actionCost` surcharges: 0 folded through the `dropAp` hooks
 * (Kleptophobia). In the base price so surcharges on AP-costing actions (Agoraphobia, Burnt Hand) add to it whatever
 * the modifiers' order.
 */
export const dropAp = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  fold("dropAp", 0, state, player, registry);

/** Runs every onItemLost hook of the player's modifiers. Mutates a state the caller already cloned. */
export function itemLost(next: GameState, player: PlayerState, item: ItemState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onItemLost?.(next, player, item);
}

/** Runs every onShower hook of the player's modifiers. Mutates a state the caller already cloned. */
export function showered(next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onShower?.(next, player);
}

/** Runs every onConvert hook of the player's modifiers, after a move that converted AP into MP. Mutates a state the caller already cloned. */
export function convertedAp(next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onConvert?.(next, player);
}

/**
 * A Mush's meal has no effects (consume.ts), so only their diseases' onConsume hooks run, and each of those must keep
 * to special logs (`canHaveSpecialLogs`), never stats. The Mush's skills' onConsume hooks do not run.
 */
export function consumedByMush(next: GameState, player: PlayerState, item: ItemState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of mushDiseaseIds(player)) registry[id]?.onConsume?.(next, player, item);
}

/** Runs every onDrug hook of the player's modifiers, before the drug's effects (`applyDrug`). Mutates a state the caller already cloned. */
export function drugTaken(next: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onDrug?.(next, player);
}

/** Runs every onConsume hook of the player's modifiers. Mutates a state the caller already cloned. */
export function consumed(next: GameState, player: PlayerState, item: ItemState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, player)) registry[id]?.onConsume?.(next, player, item);
}

/** Runs every onHeal hook of the healer's modifiers. Mutates a state the caller already cloned. */
export function healed(next: GameState, healer: PlayerState, patient: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of allModifierIds(next, healer)) registry[id]?.onHeal?.(next, healer, patient);
}

/** Each daily skill-point hook and the resource it fills. */
const POINT_HOOKS = [
  ["carePointsPerDay", "heal"],
  ["computerPointsPerDay", "comp"],
  ["shootPointsPerDay", "shoot"],
  ["designerPointsPerDay", "core"],
  ["engineerPointsPerDay", "eng"],
  ["pilgredPointsPerDay", "pilgred"],
  ["gardenPointsPerDay", "garden"],
  ["cookPointsPerDay", "cook"],
] as const;

type PointResource = (typeof POINT_HOOKS)[number][1];

/** Most of a skill-point resource a player can hold. */
function pointsCap(state: Readonly<GameState>, player: Readonly<PlayerState>, resource: PointResource, registry: ModifierRegistry): number {
  const { config } = state;
  switch (resource) {
    case "heal": return config.heal.capPoints;
    case "comp": return computerPointsCap(state, player, registry);
    case "shoot": return config.gunman.capPoints;
    case "core": return config.designer.capPoints;
    case "eng": return config.engineer.capPoints;
    case "pilgred": return config.pilgred.capPoints;
    case "garden": return config.botany.capPoints;
    case "cook": return config.cook.capPoints;
  }
}

/** Each skill-point resource's private gain line: one key per resource, since a log line's icons come only from its template. */
const POINTS_GAINED_KEYS: Readonly<Record<PointResource, string>> = {
  heal: "gainHealPoints",
  comp: "gainCompPoints",
  shoot: "gainShootPoints",
  core: "gainCorePoints",
  eng: "gainEngPoints",
  pilgred: "gainPilgredPoints",
  garden: "gainGardenPoints",
  cook: "gainCookPoints",
};

/** Adds `amount` of a skill-point resource, up to its cap, logs the points actually gained privately, and returns how many were added. Mutates a state the caller already cloned. */
export function addPoints(state: GameState, player: PlayerState, resource: PointResource, amount: number, registry: ModifierRegistry = MODIFIERS): number {
  const before = player.resources[resource];
  player.resources[resource] = Math.min(pointsCap(state, player, resource, registry), before + amount);
  const gained = player.resources[resource] - before;
  if (gained > 0) logPrivate(state, player.id, POINTS_GAINED_KEYS[resource], { amount: gained });
  return gained;
}

/**
 * Day-start skill points for one living player: each kind gets its fold total, up to the cap (`addPoints`). The points
 * actually added are then split among the skills that granted them, the larger daily grant first and ties in modifier
 * order (owner, 2026-12-20, #760), and each skill's share goes to its `pointsGranted` stat.
 */
export function grantDailyPoints(state: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  const ids = allModifierIds(state, player);
  for (const [hook, resource] of POINT_HOOKS) {
    let left = addPoints(state, player, resource, fold(hook, 0, state, player, registry), registry);
    const grants = ids
      .map((id) => ({ id, amount: registry[id]?.[hook]?.(0, player, state) ?? 0 }))
      .filter((g) => g.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    for (const { id, amount } of grants) {
      if (left <= 0) break;
      const credited = Math.min(amount, left);
      left -= credited;
      const stat = registry[id]?.skillStats?.pointsGranted?.[resource];
      if (stat) recordStat(state, player, stat, credited);
    }
  }
}

/**
 * Runs the picked skill's onPick hook, then grants `config.pickPointsDays` days' worth of each kind of point the skill
 * grants daily (owner, 2026-12-01: double the daily amount), up to the caps, crediting the skill's stat (#760).
 * Mutates a state the caller already cloned.
 */
export function skillPicked(next: GameState, player: PlayerState, skill: string, registry: ModifierRegistry = MODIFIERS): void {
  const modifier = registry[skill];
  if (!modifier) return;
  modifier.onPick?.(next, player);
  for (const [hook, resource] of POINT_HOOKS) {
    const daily = modifier[hook]?.(0, player, next) ?? 0;
    if (daily > 0) {
      const gained = addPoints(next, player, resource, daily * next.config.pickPointsDays, registry);
      const stat = modifier.skillStats?.pointsGranted?.[resource];
      if (stat) recordStat(next, player, stat, gained);
    }
  }
}

/** Whether the player can't speak right now (a `mute` modifier: Torn Tongue, Punctured Lung): no `talking` action, no chat post. */
/** Whether the player may shower only once a day (Aquaphobia). */
export function oneShowerADay(player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): boolean {
  return modifierIds(player).some((id) => registry[id]?.oneShowerADay === true);
}

/** Whether the player is compelled to start a fire right now: Pyromania acts and its compulsion is running (actions/ignite.ts). */
export function compelledToBurn(player: Readonly<PlayerState>): boolean {
  return player.compelledCycles !== undefined && modifierIds(player).includes("pyromania_disorder");
}

export function isMute(player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): boolean {
  return modifierIds(player).some((id) => registry[id]?.mute === true);
}

/** A chat message's text as the player actually says it: folded through every `speech` modifier (Missing Teeth). */
export function spokenText(player: Readonly<PlayerState>, text: string, registry: ModifierRegistry = MODIFIERS): string {
  return modifierIds(player).reduce((said, id) => registry[id]?.speech?.(said) ?? said, text);
}

/** Whether the player can't carry heavy items right now (a `noHeavy` modifier: Broken Shoulder). */
export function cantCarryHeavy(player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): boolean {
  return modifierIds(player).some((id) => registry[id]?.noHeavy === true);
}

/** Whether incident damage always rolls its maximum for this player (a `worstDamage` modifier: Bad Luck). */
export function takesWorstDamage(player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): boolean {
  return modifierIds(player).some((id) => registry[id]?.worstDamage === true);
}

/** Whether the player can't hear other players' chat right now (a `deaf` modifier: Damaged or Destroyed Ears). */
export function isDeaf(player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS): boolean {
  return modifierIds(player).some((id) => registry[id]?.deaf === true);
}

/**
 * Spreads each living player's diseases in their room, then runs their onCycle hooks, in seat order. Whoever was in bed
 * when it began gets the bed's hook (a Shrink's morale), even if a bite drags them out before their turn: they slept
 * through the cycle, as their bed AP says (owner, 2026-12-26, #861). Mutates a state the caller already cloned.
 */
export function cycleChanged(next: GameState, tools: CycleTools = NO_CYCLE_TOOLS, registry: ModifierRegistry = MODIFIERS): void {
  const slept = new Set(next.players.filter((p) => p.modifiers.includes("lying_down")).map((p) => p.id));
  for (const player of next.players) {
    if (!player.alive) continue;
    spreadAtCycle(next, player);
    const ids = eventIds(next, player);
    if (slept.has(player.id) && !ids.includes("lying_down")) ids.push("lying_down");
    for (const id of ids) registry[id]?.onCycle?.(next, player, tools);
  }
}

/** Runs every onContaminate hook of the player's modifiers. Mutates a state the caller already cloned. */
export function contaminated(next: GameState, player: PlayerState, amount: number, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of eventIds(next, player)) registry[id]?.onContaminate?.(next, player, amount);
}

export function shipMoved(next: GameState, registry: ModifierRegistry = MODIFIERS): void {
  for (const player of next.players) {
    if (!player.alive) continue;
    for (const id of eventIds(next, player)) registry[id]?.onShipMovement?.(next, player);
  }
}
/** Runs every onEnterRoom hook of the player's modifiers, once they are in the new room. Mutates a state the caller already cloned. */
export function enteredRoom(next: GameState, player: PlayerState, tools: EnterRoomTools = NO_TOOLS, registry: ModifierRegistry = MODIFIERS): void {
  for (const id of eventIds(next, player)) registry[id]?.onEnterRoom?.(next, player, tools);
  // Carrying Schrödinger in sets off any Cat Allergy already in the room (owner, 2026-11-21).
  catCarriedIn(next, player);
}

/**
 * A player has just moved into a room: diseases spread both ways with each living player already there
 * (`spreadOnEncounter`), then each modifier of theirs and of the other's gets its onEncounter hook, carrier first,
 * with the other as the one it may reach. A Mush's diseases still spread.
 */
export function enterRoom(state: GameState, player: PlayerState, registry: ModifierRegistry = MODIFIERS): void {
  for (const other of roomHolders(state, player.room)) {
    if (other.id === player.id) continue;
    spreadOnEncounter(state, other, player);
    for (const id of eventIds(state, other)) registry[id]?.onEncounter?.(state, other, player);
    for (const id of eventIds(state, player)) registry[id]?.onEncounter?.(state, player, other);
  }
}

/** Chance a patrol ship's takeoff or landing is clean (patrol.ts): 1 once XXL bay doors is complete, else the configured chance folded through the pilot's modifiers. */
export const cleanManoeuvreChance = (state: Readonly<GameState>, player: Readonly<PlayerState>, registry: ModifierRegistry = MODIFIERS) =>
  projectActive(state, "BAY_DOOR_XXL") ? 1 : fold("cleanManoeuvreChance", state.config.patrol.cleanChance, state, player, registry);
