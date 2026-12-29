// The base hostile NPC (owner, 2026-11-22). A hostile is a creature aboard with HP, AP and MP like a player's, kept in
// `GameState.hostiles` (never `players`, so nothing that counts the crew counts it). Its state is plain JSON; what it
// does lives in a class: `HostileNpc` is the base, and each kind (intruder.ts, ...) extends it and is registered by
// `kind` in `hostileKinds()` (hostiles.ts), as actions are in `ACTIONS`. Players hit it with Punch, Attack and Throw Out.
//
// Its turn comes at each cycle change: it regains AP and MP like a player, then spends AP on its own actions
// (`HostileAction`, actions/) until none is affordable or it has taken `actionsPerTurn`. Its actions so far are Move
// and Punch. Pure: every roll draws from the game's seeded `rng`.

import type { HostileAction, HostileOption } from "./actions/action.ts";
import { HOSTILE_MOVE } from "./actions/move.ts";
import { hostileAimFactor } from "./gear.ts";
import { HOSTILE_PUNCH } from "./actions/punch.ts";
import { wasAttacked } from "../preoccupation.ts";
import { logPublic, withLogAggressive } from "../log.ts";
import { escapeOdds, recordDodge, roomActionCost, targetedSuccessRate } from "../modifiers.ts";
import { rollFloat, rollInt } from "../rng.ts";
import type { Action, DeepReadonly, FloorSpot, GameState, HostileStats, PlayerState, RoomId } from "../types.ts";

/** A hostile NPC as stored. `kind` names its class in `hostileKinds()` and its stats in `config.hostiles.kinds`. */
export interface HostileState {
  /** `hostile:<n>`: never a player's id, so an action's `target` says which it is (`isHostileId`). */
  id: string;
  kind: string;
  /** Its own name, for a kind with `HostileStats.names` (the pirate, owner 2026-12-06): "Pirate (Steve)" in logs. */
  name?: string;
  room: RoomId;
  hp: number;
  maxHp: number;
  ap: number;
  maxAp: number;
  mp: number;
  maxMp: number;
  /** Actions it has yet to lose to Stun Stick stuns (owner, 2026-12-05): each cancels its next action, one per stun. Unset: none. */
  stunned?: number;
  /** A vermin spiked by a Mush, or born to a Mush mother (owner, 2026-12-08). Shown to Mush players only. Unset: not Mush. */
  mush?: true;
  /** A vermin's Full status (owner, 2026-12-08): cycle changes left, counted down before its turn. Hidden from players. Unset: hungry. */
  full?: number;
  /** A vermin's Pregnant status (owner, 2026-12-08). Hidden from players. Unset: not pregnant. */
  pregnant?: true;
  /** The cycle a Mush vermin last gave a spore (or was born Mush), for its spore cooldown (owner, 2026-12-08). Unset: never. */
  sporedOn?: number;
  /** The room it came in from by a door (its own Move, or being thrown out); unset if it came another way. A guardian reads it (actions/move.ts). */
  enteredFrom?: RoomId;
  /** Every room it has been in (owner, 2026-12-11): its spawn room, then each room it moved or was thrown into. A random move prefers one not in it. Hidden from players. Unset (stored before): only `room`. */
  visited?: RoomId[];
  /** Its cell in `room` (spot.ts `settleSpots`), shown to the room (`HostileView.cell`). Unset until the input that brought it there is done. */
  spot?: FloorSpot;
}

/** Records that a hostile is entering `room` (`visited`). Every place that moves a hostile calls it, before changing `room`. */
export function markVisited(self: HostileState, room: RoomId): void {
  const visited = (self.visited ??= [self.room]);
  if (!visited.includes(room)) visited.push(room);
}

export const HOSTILE_ID_PREFIX = "hostile:";

export const isHostileId = (id: string): boolean => id.startsWith(HOSTILE_ID_PREFIX);

/**
 * Who a hostile is in a log line's params: `hostile`, its kind, `hostileName`, its own name if it has one (the
 * client writes "Pirate (Steve)" from both), and `hostileId`, which hostile it is (#708: the client flashes that one
 * when it is hit; the id is already public to the room in `view.hostiles`). Every log line that names a hostile spreads
 * this. Lines recorded before #708 have no `hostileId`.
 */
export const hostileWho = (h: Readonly<HostileState>): { hostile: string; hostileName?: string; hostileId: string } =>
  h.name === undefined ? { hostile: h.kind, hostileId: h.id } : { hostile: h.kind, hostileName: h.name, hostileId: h.id };

/** The highest odds a roll can have, as for a player's action (`actionSuccessRate`). */
const MAX_CHANCE = 0.99;

/** A turn never runs more actions than this, so a kind with a free action can't loop forever. */
const MAX_ACTIONS_PER_TURN = 50;

/**
 * The base of every hostile kind. A subclass sets `kind` and overrides what differs: which actions it has
 * (`actions`), how it picks one (`choose`), and what happens when it dies (`onDeath`).
 */
export abstract class HostileNpc {
  abstract readonly kind: string;

  /** This kind's numbers, from config so they stay tunable. */
  stats(state: Readonly<GameState>): DeepReadonly<HostileStats> {
    const stats = state.config.hostiles.kinds[this.kind];
    if (!stats) throw new Error(`No config for hostile kind ${this.kind}`);
    return stats;
  }

  /**
   * A new one of this kind in `room`, with its starting stats, and a name if its kind has `names` (owner, 2026-12-06):
   * a seeded pick among those no living one of its kind has, or among all of them once every name is taken.
   */
  create(state: GameState, id: string, room: RoomId): HostileState {
    const s = this.stats(state);
    const hostile: HostileState = { id, kind: this.kind, room, hp: s.hp, maxHp: s.hp, ap: s.startAp, maxAp: s.maxAp, mp: s.startMp, maxMp: s.maxMp, visited: [room] };
    if (s.names && s.names.length > 0) {
      const taken = new Set(state.hostiles.filter((h) => h.kind === this.kind).map((h) => h.name));
      const free = s.names.filter((n) => !taken.has(n));
      const pool = free.length > 0 ? free : s.names;
      hostile.name = pool[rollInt(state, pool.length)]!;
    }
    return hostile;
  }

  /** How many items it can hold (owner, 2026-12-06): its kind's `inventorySlots`, from config. */
  inventorySlots(state: Readonly<GameState>): number {
    return this.stats(state).inventorySlots;
  }

  /** How many actions it may take in one turn; AP permitting. The base has no limit but `MAX_ACTIONS_PER_TURN`. */
  readonly actionsPerTurn: number = MAX_ACTIONS_PER_TURN;

  /** The actions this kind can take: Move and Punch in the base. A kind adds its own, or leaves one out. */
  actions(): readonly HostileAction[] {
    return [HOSTILE_PUNCH, HOSTILE_MOVE];
  }

  /**
   * Moves out of a burning room (owner, 2026-12-09; the vermin and the pirate use it): the move options to a room not on
   * fire, or every move when each exit leads to fire. None outside a fire, or when it can't move.
   */
  protected fireEscapes(state: Readonly<GameState>, self: Readonly<HostileState>, options: readonly HostileOption[]): HostileOption[] {
    if (!state.fires.includes(self.room)) return [];
    const moves = options.filter((o) => o.data.type === "move");
    const safe = moves.filter((o) => o.data.type === "move" && !state.fires.includes(o.data.to));
    return safe.length > 0 ? safe : moves;
  }

  /**
   * Picks one of the affordable options, or null to end the turn early. The base picks uniformly at random; when every
   * option is a move, among the moves to rooms it hasn't been in yet if there are any (owner, 2026-12-11).
   */
  choose(state: GameState, self: Readonly<HostileState>, options: readonly HostileOption[]): HostileOption | null {
    const visited = self.visited ?? [self.room];
    const fresh = options.every((o) => o.data.type === "move") ? options.filter((o) => o.data.type === "move" && !visited.includes(o.data.to)) : [];
    const pool = fresh.length > 0 ? fresh : options;
    return pool.length === 0 ? null : pool[rollInt(state, pool.length)]!;
  }

  /** Its regain at a cycle change, as a player's (`apPerCycle`, `mpPerCycle`), capped at its max. */
  regen(state: Readonly<GameState>, self: HostileState): void {
    const s = this.stats(state);
    self.ap = Math.min(self.maxAp, self.ap + s.apPerCycle);
    self.mp = Math.min(self.maxMp, self.mp + s.mpPerCycle);
  }

  /**
   * What an option costs once the room has had its say, as a player's action does: the `roomActionCost` hooks of
   * everyone in its room (Pacifist, Bodyguard). Its own `actionCost` hooks don't exist: a hostile has no modifiers.
   */
  price(state: Readonly<GameState>, self: Readonly<HostileState>, { action, data }: HostileOption): { ap: number; mp: number } {
    const cost = roomActionCost(action.cost(state, self, data), this.context(state, self, { action, data }));
    return { ap: Math.max(0, cost.ap), mp: Math.max(0, cost.mp) };
  }

  /**
   * Its odds once its own gear (a Sniper Helmet's and an NCC Lens's aim, gear.ts) and then the target (Elusive) have had
   * their say, as a player's, capped at 99% as a player's; a sure thing stays sure.
   */
  chance(state: Readonly<GameState>, self: Readonly<HostileState>, { action, data }: HostileOption): number {
    const base = action.successChance(state, self, data);
    if (base >= 1) return 1;
    const aimed = base * hostileAimFactor(state, self, data as Action, action.tagsFor(state, data));
    return Math.min(MAX_CHANCE, targetedSuccessRate(aimed, this.context(state, self, { action, data })));
  }

  /** What room and target hooks see of a hostile's action: no player actor, its room, and its data (a player action's shape). */
  private context(state: Readonly<GameState>, self: Readonly<HostileState>, { action, data }: HostileOption) {
    return { state, actor: null, room: self.room, action: data as Action, tags: action.tagsFor(state, data) };
  }

  /** Every option it can afford now, from each of its actions' candidates. No aggressive one while a Ceasefire holds its room. */
  options(state: Readonly<GameState>, self: Readonly<HostileState>): HostileOption[] {
    const ceasefire = (state.ceasefires[self.room] ?? 0) > 0;
    return this.actions()
      .flatMap((action) => action.candidates(state, self).map((data) => ({ action, data })))
      .filter((option) => !(ceasefire && option.action.tagsFor(state, option.data).includes("aggressive")))
      .filter((option) => {
        const cost = this.price(state, self, option);
        return cost.ap <= self.ap && cost.mp <= self.mp;
      });
  }

  /**
   * Its turn at a cycle change: regain, then act until it can't afford anything, `choose` ends it, it dies, or the game
   * ends. Mutates a state the caller already cloned.
   */
  turn(state: GameState, id: string): void {
    const start = state.hostiles.find((h) => h.id === id);
    if (!start) return;
    this.regen(state, start);
    for (let i = 0; i < Math.min(this.actionsPerTurn, MAX_ACTIONS_PER_TURN); i++) {
      // Looked up again each time: an action may kill or remove it.
      const self = state.hostiles.find((h) => h.id === id);
      if (!self || state.phase !== "playing" || state.preselection) return;
      const pick = this.choose(state, self, this.options(state, self));
      if (!pick) return;
      this.perform(state, self, pick);
    }
  }

  /** Pays for an option and does it: one roll against its `chance`, then `apply` or `fail`. The caller checked it is affordable. */
  perform(state: GameState, self: HostileState, option: HostileOption): void {
    if (self.stunned) {
      // Stunned (owner, 2026-12-05): this action is cancelled, unpaid, and the stun is used up. A counter-punch counts.
      if (--self.stunned <= 0) delete self.stunned;
      logPublic(state, self.room, "hostileStunned", hostileWho(self));
      return;
    }
    const cost = this.price(state, self, option);
    self.ap -= cost.ap;
    self.mp -= cost.mp;
    const chance = this.chance(state, self, option);
    const dodge = chance < 1 ? escapeOdds(state, option.data, (s) => this.chance(s, self, option)) : undefined;
    const roll = chance >= 1 ? 0 : rollFloat(state);
    const aggressive = option.action.tagsFor(state, option.data).includes("aggressive");
    withLogAggressive(aggressive, () => {
      if (roll < chance) option.action.apply(state, self, option.data);
      else {
        recordDodge(state, dodge, roll);
        option.action.fail(state, self, option.data);
      }
    });
    if (aggressive) {
      const target = (option.data as { target?: unknown }).target;
      const victim = typeof target === "string" ? state.players.find((p) => p.id === target) : undefined;
      if (victim) wasAttacked(state, victim); // an area attack does it itself (hostiles/actions/attack.ts)
    }
  }

  /**
   * After a player's action against it is resolved, hit or miss, while it is still alive (hostiles.ts `hostileAttacked`).
   * `melee` is a blow in person (Punch, a melee weapon). Nothing for the base; a kind may answer.
   */
  onAttacked(_state: GameState, _self: HostileState, _attacker: Readonly<PlayerState>, _melee: boolean): void {}

  /** Whether it takes its turn before the others at this cycle change (`hostileCycle`). No for the base. */
  actsEarly(_self: Readonly<HostileState>): boolean {
    return false;
  }

  /** What happens once it is spawned and stored (`spawnHostile`): nothing for the base; a kind may hand it its starting gear. */
  onSpawn(_state: GameState, _self: HostileState): void {}

  /** What else happens when it dies, after it is removed and its death is logged. Nothing for the base. */
  onDeath(_state: GameState, _self: Readonly<HostileState>): void {}
}
