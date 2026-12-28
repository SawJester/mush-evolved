// ---- Infection --------------------------------------------------------------
// Contamination and conversion (confirmed 2026-10-15). A human whose
// contamination reaches capacity converts to Mush at once. The anti-Mush serum cures (`cure`).

import { updateMaxValues } from "./adjustStats.ts";
import { pushChat } from "./chat.ts";
import { grantGlory, grantGlorySplit } from "./glory.ts";
import { recordHumansMoment } from "./humansLeft.ts";
import { logPrivate } from "./log.ts";
import { bodyOf } from "./mind.ts";
import { recordRoleMoment } from "./moments.ts";
import { contaminated, contaminationCapacity } from "./modifiers.ts";
import { rollFloat, rollShuffle, type HasRng } from "./rng.ts";
import { hasSkill } from "./skills.ts";
import { hasImmunityTrait, isImmune, removeStatus } from "./statuses.ts";
import { recordShipStat, recordStat } from "./stats.ts";
import { endGame, noHumansLeft } from "./victory.ts";
import { MUSH_CHANNEL, type GameState, type PlayerId, type PlayerState } from "./types.ts";

/**
 * The one way contamination rises (spikes, DTT with a Mush). Reaching capacity converts the human. `givers` are the
 * minds (`PlayerState.mind`) that gave each of the `amount` spores, in order, where one is known: each earns `INFECT`
 * glory, and the giver of the spore that converts is the converter, who gets `NEW_MUSH`'s leftover (owner,
 * 2026-11-30 and 2026-12-02, #541, #543). Converting the last living human ends the game at once, as their death would
 * (owner, 2026-12-27). Returns whether the contamination landed (false when immune or resisted).
 * Mutates a state that the caller already cloned.
 */
export function contaminate(state: GameState, human: PlayerState, amount = 1, givers: readonly (PlayerId | undefined)[] = []): boolean {
  if (human.role !== "human" || !human.alive) return false;
  if (isImmune(human)) {
    // #761: a shower's immunity is Antique Perfume's (a fruit's resistance gives the same status, so it counts too).
    if (!hasImmunityTrait(human) && hasSkill(human, "antic_perfume")) recordStat(state, human, "skill_antic_perfume_spores_blocked", amount);
    return false;
  }
  if (hasSkill(human, "strong_skin") && rollFloat(state) < state.config.strongSkin.resistOdds) {
    recordStat(state, human, "skill_strong_skin_spores_blocked", amount);
    return false;
  }
  const before = state.contamination[human.id] ?? 0;
  const level = before + amount;
  const capacity = contaminationCapacity(state, human);
  for (let i = 0; i < amount; i++) {
    const giver = giverBody(state, givers[i]);
    if (giver) grantGlory(state, "INFECT", giver.id);
  }
  if (level >= capacity) {
    // Split among the Mush who were Mush before this conversion, so before `convert`.
    const converterMind = givers[Math.min(amount - 1, Math.max(0, capacity - before - 1))];
    const converter = giverBody(state, converterMind);
    grantGlorySplit(state, "NEW_MUSH", state.players.filter((p) => p.role === "mush"), converter);
    const converterStatBody = converterMind === undefined ? undefined : state.players.find((p) => p.id === bodyOf(state, converterMind));
    if (converterStatBody) recordStat(state, converterStatBody, "conversions");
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

/** The living Mush body a giver mind plays now, if any: a giver cured or dead since earns nothing. */
function giverBody(state: GameState, mind: PlayerId | undefined): PlayerState | undefined {
  if (mind === undefined) return undefined;
  const id = bodyOf(state, mind);
  const body = state.players.find((p) => p.id === id);
  return body?.alive && body.role === "mush" ? body : undefined;
}

/**
 * At Mush selection (owner, 2026-11-26): `infection.startingContaminated` random living humans without the Immunity
 * trait start at contamination `infection.startingLevel`. Set directly, not through `contaminate`: no Strong Skin
 * roll, no Mush-channel message, no log line. If fewer humans are eligible than wanted, nobody is contaminated.
 * Who they were stays in `startingSpores`, for Fungal Vision.
 * `rng` is the caller's own stream, so this never moves `state.rng`. Mutates a state the caller already cloned.
 */
export function contaminateAtSelection(state: GameState, rng: HasRng): void {
  const { startingContaminated: wanted, startingLevel: level } = state.config.infection;
  if (wanted <= 0 || level <= 0) return;
  const eligible = state.players.filter((p) => p.alive && p.role === "human" && !hasImmunityTrait(p));
  if (eligible.length < wanted) return;
  const chosen = rollShuffle(rng, eligible).slice(0, wanted);
  for (const p of chosen) state.contamination[p.id] = level;
  state.startingSpores = chosen.map((p) => p.id);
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
 * Turns a human into a (beta) Mush. Skills, HP, and morale stay; satiety and hunger
 * are human-only, so they go. Spore extraction is ready at once (no cooldown entry). The caps are recomputed, since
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
  player.satiety = 0;
  player.satietyZeroSince = state.cycle; // shown on the satiety card; Mush never get hungry
  delete state.contamination[player.id];
  updateMaxValues(state, player);
  player.convertedNotice = true; // the pop-up with their new goal (web hud/ConvertedDialog.tsx)
  logPrivate(state, player.id, "converted");
}

/**
 * The anti-Mush serum's effect (owner, 2026-10-25). A Mush becomes human again: spores and Mush skills go, and human
 * satiety restarts at 0 from now. A human with some contamination loses it. Returns whether anything was cured; a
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
    player.satiety = 0;
    player.satietyZeroSince = state.cycle;
    delete state.spikedOn[player.id];
    delete state.spikeCount[player.id];
    removeStatus(player, "nimble");
    removeStatus(player, "ninja");
    removeStatus(player, "hidden_symptoms");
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
