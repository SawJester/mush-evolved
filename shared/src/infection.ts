// ---- Infection --------------------------------------------------------------
// Contamination and conversion (confirmed 2026-10-15). A human whose
// contamination reaches capacity converts to Mush at once. The anti-Mush serum cures (`cure`).

import { updateMaxValues } from "./adjustStats.ts";
import { pushChat } from "./chat.ts";
import { CLEAN_EXTRACTION } from "./cleanExtraction.ts";
import { grantGlory, grantGlorySplit } from "./glory.ts";
import { recordHumansMoment } from "./humansLeft.ts";
import { logPrivate } from "./log.ts";
import { bodyOf } from "./mind.ts";
import { recordRoleMoment } from "./moments.ts";
import { contaminated, contaminationCapacity } from "./modifiers.ts";
import { rollFloat } from "./rng.ts";
import { hasSkill } from "./skills.ts";
import { clearStacks, hasImmunityTrait, hasTimedStatus, removeStatus } from "./statuses.ts";
import { recordShipStat, recordStat } from "./stats.ts";
import { endGame, noHumansLeft } from "./victory.ts";
import { MUSH_CHANNEL, type GameState, type PlayerId, type PlayerState } from "./types.ts";

/**
 * The one way contamination rises (spikes, DTT with a Mush). Reaching capacity converts the human. `givers` are the
 * minds (`PlayerState.mind`) that gave each of the `amount` spores, in order, where one is known: each earns `INFECT`
 * glory, and the giver of the spore that converts is the converter, who gets `NEW_MUSH`'s leftover (owner,
 * 2026-11-30 and 2026-12-02, #541, #543). Converting the last living human ends the game at once, as their death would
 * (owner, 2026-12-27). Returns whether the contamination landed (false when immune or resisted).
 * Someone with the Immunity trait carries the spores instead, without limit (owner, 2026-12-28): they never convert, and
 * nothing else a contamination causes (glory, the Mush channel's notice, `onContaminate`) happens.
 * Mutates a state that the caller already cloned.
 */
export function contaminate(
  state: GameState,
  human: PlayerState,
  amount = 1,
  givers: readonly (PlayerId | undefined)[] = [],
  opts: { spikedFood?: boolean } = {},
): boolean {
  if (human.role !== "human" || !human.alive) return false;
  if (hasTimedStatus(human, "immune")) {
    // #761: a shower's immunity is Antique Perfume's (a fruit's resistance gives the same status, so it counts too).
    if (hasSkill(human, "antic_perfume")) recordStat(state, human, "skill_antic_perfume_spores_blocked", amount);
    return false;
  }
  if (hasSkill(human, "strong_skin") && rollFloat(state) < state.config.strongSkin.resistOdds) {
    recordStat(state, human, "skill_strong_skin_spores_blocked", amount);
    return false;
  }
  const before = state.contamination[human.id] ?? 0;
  const level = before + amount;
  if (hasImmunityTrait(human)) {
    state.contamination[human.id] = level;
    return true;
  }
  const capacity = contaminationCapacity(state, human);
  for (let i = 0; i < amount; i++) {
    const giver = giverBody(state, givers[i]);
    if (giver) grantGlory(state, "INFECT", giver.id);
  }
  if (opts.spikedFood) {
    const landed = Math.min(amount, Math.max(0, capacity - before));
    for (let i = 0; i < landed; i++) {
      const spikerMind = givers[i];
      const spiker = spikerMind === undefined ? undefined : state.players.find((p) => p.id === bodyOf(state, spikerMind));
      if (spiker) recordStat(state, spiker, "skill_fungus_cook_contaminations");
    }
  }
  if (level >= capacity) {
    // Split among the Mush who were Mush before this conversion, so before `convert`.
    const converterMind = givers[Math.min(amount - 1, Math.max(0, capacity - before - 1))];
    const converter = giverBody(state, converterMind);
    grantGlorySplit(state, "NEW_MUSH", state.players.filter((p) => p.role === "mush"), converter);
    const converterStatBody = converterMind === undefined ? undefined : state.players.find((p) => p.id === bodyOf(state, converterMind));
    if (converterStatBody) {
      recordStat(state, converterStatBody, "conversions");
      if (opts.spikedFood) recordStat(state, converterStatBody, "skill_fungus_cook_conversions");
    }
    convert(state, human);
    tellMush(state, "mushConverted", { name: human.character });
  } else {
    state.contamination[human.id] = level;
    tellMush(state, "mushContaminated", { name: human.character, level, capacity });
  }
  contaminated(state, human, amount);
  // Last, so the conversion's own glory, lines and stats are in before the game ends.
  if (noHumansLeft(state)) endGame(state, "mush", "humans_dead");
  return true;
}

/**
 * STT or DTT between a human with the Immunity trait and another human (owner, 2026-12-28): one spore the first carries
 * moves to the second. The carrier keeps it if the partner is immune or resists. Silent, and no Mush gets the credit.
 */
export function passCarriedSpore(state: GameState, carrier: PlayerState, partner: PlayerState): void {
  const carried = state.contamination[carrier.id] ?? 0;
  const canPass = carrier.role === "human" && hasImmunityTrait(carrier) && carried > 0;
  if (!canPass || hasImmunityTrait(partner)) return;
  if (!contaminate(state, partner)) return;
  if (carried === 1) delete state.contamination[carrier.id];
  else state.contamination[carrier.id] = carried - 1;
}

/** The living Mush body a giver mind plays now, if any: a giver cured or dead since earns nothing. */
function giverBody(state: GameState, mind: PlayerId | undefined): PlayerState | undefined {
  if (mind === undefined) return undefined;
  const id = bodyOf(state, mind);
  const body = state.players.find((p) => p.id === id);
  return body?.alive && body.role === "mush" ? body : undefined;
}

/**
 * Lowers a living human's contamination by `amount` (floor 0), deleting the entry when it reaches 0.
 * Silent: neither the human nor the Mush channel is told (Mycologist, confirmed 2026-11-14).
 * Credits `by` (defaults to `player`) with `spores_removed` for the spores actually removed.
 */
export function removeContamination(state: GameState, player: PlayerState, amount = 1, by: PlayerState = player): number {
  if (player.role !== "human" || !player.alive) return 0;
  const level = state.contamination[player.id] ?? 0;
  if (level <= 0) return 0;
  const removed = Math.min(level, amount);
  const next = level - amount;
  if (next <= 0) delete state.contamination[player.id];
  else state.contamination[player.id] = next;
  if (removed > 0) recordStat(state, by, "spores_removed", removed);
  return removed;
}

/** A system message in the Mush channel (decided 2026-10-16). Names the human and the level, never the Mush responsible. */
function tellMush(state: GameState, key: string, params: Record<string, string | number>): void {
  pushChat(state, MUSH_CHANNEL, { from: null, isBot: false, text: "", system: { key, params } });
}

/**
 * The contamination `viewer` sees on `target`: only a Mush looking at a living
 * human with some contamination (added 2026-10-15 to help debug infection). A
 * human never sees anyone's, their own included. Undefined means show nothing.
 */
export function contaminationSeenBy(state: Readonly<GameState>, viewer: Readonly<PlayerState>, target: Readonly<PlayerState>): number | undefined {
  if (viewer.role !== "mush" || target.role !== "human" || !target.alive) return undefined;
  const level = state.contamination[target.id] ?? 0;
  return level > 0 ? level : undefined;
}

/**
 * Turns a human into a (beta) Mush. Skills, HP, morale, satiety and the empty-stomach count stay (the last two:
 * owner, 2026-12-28; Mush never get hungry). Spore extraction is ready at once (no cooldown entry). The caps are recomputed, since
 * the folds skip a Mush's diseases (owner, 2026-11-22, #267).
 * Only the convert is told, privately; nobody learns who caused it.
 */
export function convert(state: GameState, player: PlayerState): void {
  player.role = "mush";
  player.alpha = false;
  recordShipStat(state, "total_conversions");
  if (player.alive) {
    recordHumansMoment(state, player, "converted");
    recordRoleMoment(state, player, "converted");
  }
  delete state.contamination[player.id];
  updateMaxValues(state, player);
  player.convertedNotice = true; // the pop-up with their new goal (web hud/ConvertedDialog.tsx)
  logPrivate(state, player.id, "converted");
}

/**
 * The anti-Mush serum's effect (owner, 2026-10-25). A Mush becomes human again: spores and Mush skills go.
 * Satiety and the empty-stomach count stay, so they can be hungry at once (owner, 2026-12-28). A human with some contamination loses it. Returns whether anything was cured; a
 * healthy human is untouched. `by` gave it, and learns that it worked. Mutates a state that the caller already cloned. Choosing human skills again is not built.
 */
export function cure(state: GameState, player: PlayerState, by?: Readonly<PlayerState>): boolean {
  if (player.role === "mush") {
    player.role = "human";
    player.alpha = false;
    recordShipStat(state, "total_mush_cured");
    if (player.alive) {
      recordHumansMoment(state, player, "cured");
      recordRoleMoment(state, player, "cured", by);
    }
    player.spores = 0;
    player.mushSkills = [];
    delete player.convertedNotice; // its goal no longer holds
    delete state.spikedOn[player.id];
    delete state.spikeCount[player.id];
    removeStatus(player, "nimble");
    removeStatus(player, "ninja");
    removeStatus(player, "hidden_symptoms");
    clearStacks(player, CLEAN_EXTRACTION);
    updateMaxValues(state, player); // their diseases count again (#267)
    logPrivate(state, player.id, "cured");
    return true;
  }
  if ((state.contamination[player.id] ?? 0) > 0) {
    delete state.contamination[player.id];
    logPrivate(state, player.id, "cured");
    return true;
  }
  return false;
}
