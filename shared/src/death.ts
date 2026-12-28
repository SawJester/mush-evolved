// ---- Damage and death -------------------------------------------------------
// Death rules (decided 2026-10-16, see Death in docs/rules/rules-design.md): reaching
// 0 HP from any source kills at once, death is permanent, and the body becomes a
// corpse item in the room. Every HP loss goes through `damage` and every HP gain through `heal`, so no source can
// leave someone alive at 0 HP (a test enforces it).

import { grantDeathGlory, grantGlory, grantGlorySplit, unsealDeathGlory } from "./glory.ts";
import { endAccommodationOnDeath } from "./accommodation.ts";
import { gainMorale } from "./adjustStats.ts";
import { shipInvincible } from "./cheats.ts";
import type { CharacterId } from "./characters.ts";
import { neronAnnounce, removeFromChannel, pushChat, roomChannel } from "./chat.ts";
import { CORPSE_ITEM, FORGOTTEN_SOUL_ITEM } from "./itemIds.ts";
import { sameContainer, spawnInRoom } from "./items.ts";
import { isDefaced, logPrivate, logPublic, seesLine, withoutActor } from "./log.ts";
import { damageTaken } from "./modifiers.ts";
import { coldBloodDeath } from "./modifiers/skills/cold_blood.ts";
import { isLostPlace, PATROL_SHIPS } from "./patrol.ts";
import { bodySpot } from "./spot.ts";
import { recordHumansMoment } from "./humansLeft.ts";
import { recordDeathMoment } from "./moments.ts";
import { removeStatus, wouldBeHungry } from "./statuses.ts";
import type { PureShipStatId } from "./statIds.ts";
import { recordShipStat, recordStat } from "./stats.ts";
import { strikeSlots } from "./plans.ts";
import { closeSessions } from "./projectRelay.ts";
import { refreshTitles } from "./titles.ts";
import { humanDeathKnown, humanDeathWitnessed } from "./sanity.ts";
import { allLivingInactive, endGame, noHumansLeft } from "./victory.ts";
import type { ChannelId, GameState, PlayerState } from "./types.ts";
import { stopWatching } from "./watching.ts";

/**
 * How someone died (owner, 2026-11-11, #177), with upstream eMush's end-cause ids. The death messages carry it; the
 * killer is never named. A Mush's fatal shower is `injury`, so the room line doesn't give the role away.
 */
export const DEATH_CAUSES = [
  "assassinated",
  "injury",
  "starvation",
  "burnt",
  "metal_plate",
  "electrocuted",
  "asphyxia",
  "depression",
  "patrol_ship_explosion",
  "space_battle",
  "abandoned",
  "exploration",
  "exploration_combat",
  "exploration_lost",
  "daedalus_destroyed",
  // Traded away to a merchant ship (merchants.ts, #143): no corpse and no room line, but NERON announces it with its
  // own line and the role, whatever the BIOS or a Defacer (owner, 2026-12-27, #464). A traded Mush still counts as a dead
  // Mush and fills the Sick Bay's human tank (`hasMushDied`), so the trade can reveal the role (owner, 2026-11-15).
  "traded",
  // A failed surgery's sepsis (owner, 2026-11-17).
  "sepsis",
  // Bleeding out from Haemorrhage or Critical Haemorrhage (owner, 2026-11-18).
  "bled",
  // Quarantined by NERON after a moderator's kick (quarantine.ts, #616; owner, 2026-12-05): a corpse, the inventory on the
  // floor and a Soul of the Forgotten beside it, but no room line; NERON always announces it with the role, even with
  // death announcements off; and, as with a trade, nobody loses morale or sanity and Cold Blooded doesn't trigger.
  "quarantined",
] as const;
export type DeathCause = (typeof DEATH_CAUSES)[number];

/**
 * The one way HP goes down. Floors at 0, and 0 kills, of `cause`. Mutates a state the
 * caller already cloned. The infiniteHp cheat (test tooling) keeps HP full. `killer`: who dealt the blow (a punch, an
 * attack or an interrogation), for sanity (sanity.ts). `unmodified`: skip the `damageTaken` hooks (Space Rabies' own
 * cycle loss, which its +1 doesn't raise).
 */
export function damage(
  state: GameState,
  player: PlayerState,
  amount: number,
  cause: DeathCause,
  killer?: Readonly<PlayerState>,
  opts: { unmodified?: boolean; disease?: boolean } = {},
): void {
  if (!player.alive || shipInvincible(state)) return;
  if (player.cheats.includes("infiniteHp")) {
    player.hp = player.maxHp;
    return;
  }
  // Modifiers can make a loss bigger (Space Rabies), never turn a zero into a loss.
  const before = player.hp;
  const dealt = amount > 0 && !opts.unmodified ? damageTaken(state, player, amount) : amount;
  player.hp = Math.max(0, player.hp - dealt);
  const lost = before - player.hp;
  if (lost > 0) {
    logPrivate(state, player.id, "loseHp", { amount: lost });
    recordStat(state, player, "hp_lost", lost);
    const attacker = killer && killer.id !== player.id ? state.players.find((p) => p.id === killer.id) : undefined;
    if (attacker) {
      recordStat(state, attacker, "damage_dealt_to_crew", lost);
      recordStat(state, attacker, player.role === "human" ? "damage_dealt_to_humans" : "damage_dealt_to_mush", lost);
    }
  }
  if (player.hp === 0) killPlayer(state, player, cause, killer, opts.disease ? { disease: true } : undefined);
}

/**
 * The one way HP goes up. Only raises HP: a negative amount does nothing, the dead stay dead, and HP caps at the
 * player's max. Mutates a state the caller already cloned.
 */
export function heal(state: GameState, player: PlayerState, amount: number): void {
  if (!player.alive) return;
  const before = player.hp;
  player.hp = Math.min(player.maxHp, player.hp + Math.max(0, amount));
  const gained = player.hp - before;
  if (gained > 0) {
    logPrivate(state, player.id, "gainHp", { amount: gained });
    recordStat(state, player, "hp_healed", gained);
  }
}

/** Day-start healing: a living player regains `dailyHeal` HP, up to their max. */
export function healDaily(state: GameState, player: PlayerState): void {
  heal(state, player, state.config.dailyHeal);
}

/** True inside `withEndDeferred`: deaths don't end the game. */
let endDeferred = false;

/**
 * Runs `fn` with deaths not ending the game, so the caller decides the ending once after several deaths (launch.ts:
 * NERON destroys the ship rather than `humans_dead`, and `endGame` runs once).
 */
export function withEndDeferred<T>(fn: () => T): T {
  const prev = endDeferred;
  endDeferred = true;
  try {
    return fn();
  } finally {
    endDeferred = prev;
  }
}

/** Maps a death's cause (and whether a disease dealt the fatal blow) to its ship-wide cause counter (#759). */
function deathCauseStat(cause: DeathCause, disease?: boolean): PureShipStatId | undefined {
  if (disease || cause === "sepsis") return "deaths_disease";
  switch (cause) {
    case "assassinated": return "deaths_combat";
    case "burnt": return "deaths_fire";
    case "asphyxia": return "deaths_asphyxiation";
    case "exploration":
    case "exploration_combat":
    case "exploration_lost": return "deaths_expedition";
    case "starvation": return "deaths_starvation";
    case "quarantined": return "deaths_quarantine";
    default: return undefined;
  }
}

/**
 * Kills a player at once, of `cause` (#177), by `killer`'s blow if anyone's (sanity.ts). Ends the game if that leaves
 * no living human or only inactive players, except inside `withEndDeferred`. Mutates a state the caller already cloned.
 */
export function killPlayer(state: GameState, player: PlayerState, cause: DeathCause, killer?: Readonly<PlayerState>, opts: { disease?: boolean } = {}): void {
  if (!player.alive) return;
  player.alive = false;
  player.deathCause = cause;
  closeSessions(state);
  recordShipStat(state, "total_deaths");
  if (player.role === "human") recordHumansMoment(state, player, "died");
  recordDeathMoment(state, player, cause);
  const causeStat = deathCauseStat(cause, opts.disease);
  if (causeStat) recordShipStat(state, causeStat);
  const attacker = killer && killer.id !== player.id ? state.players.find((p) => p.id === killer.id) : undefined;
  if (attacker) recordStat(state, attacker, player.role === "human" ? "humans_killed" : "mush_killed");
  removeStatus(player, "guardian");
  removeStatus(player, "nimble");
  removeStatus(player, "ninja");
  removeStatus(player, "hidden_symptoms");
  // The dead never get hungry: whoever wasn't yet stops counting; whoever was stays so (owner, 2026-12-28, #466).
  if (!wouldBeHungry(state, player)) player.satietyZeroSince = null;
  player.hp = 0;
  player.ready = false;
  player.current = null;
  player.queue = [];
  delete player.boardedIcarus; // the body lies in the Icarus Bay (#469)
  delete player.statusCycles.coma;

  // What they carry drops into the room, iTrackies included (owner, 2026-12-27, #916), then the body.
  const mine = { kind: "player", id: player.id } as const;
  for (const item of state.items) if (sameContainer(item.at, mine)) item.at = { kind: "room", id: player.room };
  const traded = cause === "traded";
  const quarantined = cause === "quarantined";
  // A trade and a quarantine spare the crew the death's toll (morale, sanity, Cold Blooded; owner, 2026-12-05, #616).
  const spared = traded || quarantined;
  const lies = bodySpot(state, player);
  if (!traded) spawnInRoom(state, player.room, CORPSE_ITEM, 1, { of: player.id, ...(lies && { spot: lies }) });
  if (quarantined) spawnInRoom(state, player.room, FORGOTTEN_SOUL_ITEM, 1);

  delete state.contamination[player.id];
  endAccommodationOnDeath(state, player);
  delete player.hackedEquipment;
  stopWatching(player);
  delete player.radioHack; // their own Radio Piracy hack ends; one on an iTrackie they carried stays on it (owner, 2026-12-27)

  // The room always gets a line, without the role; NERON's crew-wide announcement (`deathBecameKnown`) reveals it.
  // Both give the cause, never the killer (#177).
  loseShipOnPlanet(state, player);
  if (isLostPlace(player.room)) (player.deathHolds ??= {}).lost = true;
  const logCountBeforeDeath = state.log.length;
  if (!spared) withoutActor(() => logPublic(state, player.room, "died", { name: player.character, cause }));
  // Freeze the death room's log and chat right after the death line (owner, 2026-12-05, #605).
  player.deathCutoff = {
    room: player.room,
    log: state.nextLogId,
    chat: state.chatSeq[roomChannel(player.room)] ?? 0,
  };
  // `pushLog` saw `player.alive === false` before `deathCutoff` was set, so count the death line if it is visible.
  if (state.log.length > logCountBeforeDeath && seesLine(state, state.log.at(-1)!, player)) player.logSeen += 1;
  // Cold Blooded (owner, 2026-12-05): a Mush's death gives the holders in its room AP, announced or not.
  if (!spared && player.role === "mush") coldBloodDeath(state, player.room);
  // Every living roommate who sees the death (human or Mush, not traded/quarantined/ship destroyed) witnesses it.
  if (!spared && cause !== "daedalus_destroyed") {
    for (const other of state.players) {
      if (other.alive && other.room === player.room) recordStat(state, other, "deaths_witnessed");
    }
  }
  // Owner, 2026-11-25: a human's death costs its witnesses and killer sanity (sanity.ts); someone killing themselves isn't their own killer.
  if (!spared && cause !== "daedalus_destroyed" && player.role === "human") humanDeathWitnessed(state, player, killer?.id === player.id ? undefined : killer);
  deathGlory(state, player, killer);
  // What the crew learns, and what it costs them, waits until the death is known (#464), and so do their ties to the
  // living (`endTies`, #465) and what `deathHolds` keeps up: their titles, their lost place and their ship (#466).
  player.deathUnknown = true;
  if (deathAnnounced(state, player, cause)) deathBecameKnown(state, player);
  refreshTitles(state);
  if (endDeferred) return;
  if (noHumansLeft(state)) endGame(state, "mush", "humans_dead");
  else endIfAllInactive(state);
}

/**
 * `player`'s death becomes known to the crew (#464): NERON announces it as it happens, someone reports the body
 * (`report_body`, #643), or the BIOS turns death announcements back on (`announceUnknownDeaths`). Their ties to the living
 * end (`endTies`), NERON posts its line, whoever is alive now pays the crew-wide morale and sanity, and the glory sealed for this death is released. Does nothing if it is already known. Mutates a state the
 * caller already cloned.
 */
export function deathBecameKnown(state: GameState, player: PlayerState): void {
  if (!player.deathUnknown) return;
  delete player.deathUnknown;
  endTies(state, player);
  const cause = player.deathCause;
  const mush = player.role === "mush";
  // Owner, 2026-12-28 (#466): the ship lost with them is announced with the death, whenever that is.
  if (player.deathHolds?.ship !== undefined) neronAnnounce(state, "patrolLeftOnPlanet", { room: player.deathHolds.ship });
  // Each line gives the role and the cause, never the killer (#177). A trade and a quarantine have their own.
  if (cause === "quarantined") neronAnnounce(state, mush ? "quarantinedMush" : "quarantinedHuman", { name: player.character });
  else if (cause === "traded") neronAnnounce(state, mush ? "tradedMush" : "tradedHuman", { name: player.character });
  else neronAnnounce(state, mush ? "diedMush" : "diedHuman", { name: player.character, ...(cause !== undefined && { cause }) });
  if (cause !== "traded" && cause !== "quarantined") {
    const living = state.players.filter((p) => p.alive);
    // Owner, 2026-11-24: every non-traded death (human or Mush) costs every living crewmember morale
    // (`death.moraleLoss`, or `death.chunMoraleLoss` when Chun dies). Replaces the old Hopeless-only loss and
    // stacks with the pregnant death loss below.
    if (cause !== "daedalus_destroyed") {
      const loss = player.character === "chun" ? state.config.death.chunMoraleLoss : state.config.death.moraleLoss;
      if (loss > 0) for (const other of living) gainMorale(state, other, -loss);
    }
    // Owner, 2026-11-21: if a pregnant crewmember dies, every living crewmember (human or Mush) loses morale.
    const pregnancyLoss = state.config.share.pregnancy.deathMoraleLoss;
    if (player.statuses.includes("pregnant") && pregnancyLoss > 0) {
      for (const other of living) gainMorale(state, other, -pregnancyLoss, "pregnantDeathMoraleLoss");
    }
    if (cause !== "daedalus_destroyed" && !mush) humanDeathKnown(state);
  }
  unsealDeathGlory(state, player);
  refreshTitles(state); // before `deathHolds` goes: it says which titles they seemed to hold
  delete player.deathHolds;
}

/**
 * Ends what ties a dead player to others, all of which would show someone that they died, so it waits until the death is
 * known (owner, 2026-12-06 and 2026-12-28, #465): bonds and flirts, curses and protection both ways, private channels
 * with the plan claims in them, and the task slots aimed at them. Mutates a state the caller already cloned.
 */
function endTies(state: GameState, player: PlayerState): void {
  for (const links of [state.bonds, state.flirts]) {
    delete links[player.id];
    for (const [id, partners] of Object.entries(links)) links[id] = partners.filter((b) => b !== player.id);
  }
  delete player.outcastBy;
  delete player.protectedBy;
  for (const other of state.players) {
    if (other.protectedBy === player.id) delete other.protectedBy;
    if (other.outcastBy !== player.id) continue;
    delete other.outcastBy;
    if (other.alive) logPrivate(state, other.id, "outcastEndedDeath");
  }
  for (const channel of state.channels.filter((c) => c.members.includes(player.id))) {
    if (removeFromChannel(state, channel.id, player.id)) systemMessage(state, channel.id, "leftThisWorld", { name: player.character });
  }
  strikeSlots(state);
}

/**
 * The BIOS turned death announcements back on (owner, 2026-12-27, #464): every unknown death becomes known, in the order
 * they died. `deathCutoff.log` is the next log id at each death, so it orders them. Mutates a state the caller already cloned.
 */
export function announceUnknownDeaths(state: GameState): void {
  const unknown = state.players.filter((p) => p.deathUnknown);
  unknown.sort((a, b) => (a.deathCutoff?.log ?? 0) - (b.deathCutoff?.log ?? 0));
  for (const p of unknown) deathBecameKnown(state, p);
}

/**
 * Glory for a death (owner, 2026-11-30 and 2026-12-02, #541, #543): any human's, whatever the cause, splits
 * `HUMAN_DEAD` among the living Mush, and Chun's splits `CHUN_DEAD` on top; a human's killing blow on a Mush earns
 * them `MUSHICIDE`. What a Mush's death earns would reveal its role, so it stays sealed until the death is known
 * (`deathBecameKnown`). Runs before the ending check, so the death that wins the game still pays.
 */
function deathGlory(state: GameState, dead: PlayerState, killer: Readonly<PlayerState> | undefined): void {
  const mush = state.players.filter((p) => p.role === "mush");
  if (dead.role === "human") grantGlorySplit(state, "HUMAN_DEAD", mush);
  if (dead.character === "chun") grantGlorySplit(state, "CHUN_DEAD", mush);
  if (dead.role === "mush" && killer?.role === "human") grantDeathGlory(state, dead, "MUSHICIDE", killer.id);
  // #548: Gioele's per Mush death, Chao's per killing blow on anyone else.
  if (dead.role === "mush") grantDeathGlory(state, dead, "MUSH_FEAR", "all");
  if (killer && killer.id !== dead.id) grantGlory(state, "PSYCHOPAT", killer.id);
}

/**
 * Whether NERON announces this death as it happens: unless the BIOS has death announcements off or a Defacer cleared the
 * room this cycle (eMush; owner, 2026-11-22). A quarantine (#616) and a trade (owner, 2026-12-27, #464) always.
 */
function deathAnnounced(state: Readonly<GameState>, dead: Readonly<PlayerState>, cause: DeathCause): boolean {
  return cause === "quarantined" || cause === "traded" || (state.bios.death_announcements && !isDefaced(state, dead.room));
}

/**
 * When every living player is inactive (while playing, not in pre-selection), NERON destroys the ship and the Mush
 * win (#484, owner 2026-11-22). Ends the game first so `killPlayer` doesn't re-enter or end it as `humans_dead`.
 */
export function endIfAllInactive(state: GameState): boolean {
  if (!allLivingInactive(state)) return false;
  neronAnnounce(state, "shipDestroyedInactive");
  endGame(state, "mush", "ship_destroyed");
  for (const p of state.players) killPlayer(state, p, "daedalus_destroyed");
  return true;
}

/**
 * A patrol ship its pilot landed on a planet is lost for good when they die before it docks (owner, 2026-11-09, #359),
 * with everything in it (their body too, if they died aboard). NERON tells everyone once the death is known (owner,
 * 2026-12-28, #466): before, the line would give it away.
 */
function loseShipOnPlanet(state: GameState, player: PlayerState): void {
  for (const ship of PATROL_SHIPS) {
    const shipState = state.patrolShips[ship.id]!;
    if (shipState.onPlanet !== player.id) continue;
    shipState.onPlanet = null;
    shipState.destroyed = true;
    shipState.armor = 0;
    state.items = state.items.filter((i) => !sameContainer(i.at, { kind: "room", id: ship.id }));
    (player.deathHolds ??= {}).ship = ship.id;
  }
}

/**
 * Whether a Mush has died on the ship at any point in the game.
 * Public to everyone: the sick bay's human_tank shows a person in it, an unknown death
 * included (an accepted leak for now; owner, 2026-12-06, #466).
 */
export function hasMushDied(state: Readonly<{ players: readonly PlayerState[] }>): boolean {
  return state.players.some((p) => p.role === "mush" && !p.alive);
}

function systemMessage(state: GameState, channel: ChannelId, key: string, params: { name: CharacterId; cause?: DeathCause }): void {
  pushChat(state, channel, { from: null, isBot: false, text: "", system: { key, params } });
}
