import { Action, IN_PRESELECTION, type ActionVisibility } from "./action.ts";
import { logPrivate } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { addStatus, removeStatus } from "../statuses.ts";
import type { GameState, PlayerState } from "../types.ts";

export type HideSymptomsActionData = { type: "hide_symptoms" };
export type ShowSymptomsActionData = { type: "show_symptoms" };

/** The private status a Bacteriophilia Mush carries while their faked symptoms are switched off. */
export const HIDDEN_SYMPTOMS = "hidden_symptoms";

const mimics = (p: Readonly<PlayerState>): boolean => p.role === "mush" && hasSkill(p, "bacterial_contact");

/**
 * Bacteriophilia (`bacterial_contact`) switches its symptoms off and on (owner, 2026-12-03): 0 AP, instant, a private
 * log line, and left out of the action history (`recorded = false`) so Interrogate and Chitchat never reveal it. The
 * symptoms start on; the switch is the private `hidden_symptoms` status (`canHaveSpecialLogs`, diseases.ts).
 */
export class HideSymptomsAction extends Action<HideSymptomsActionData> {
  override mushOnly = true;
  override visibility: ActionVisibility = "private";
  override instant = true;
  override recorded = false;

  constructor() {
    super("hide_symptoms");
  }

  override getCandidates(_state: Readonly<GameState>, player: Readonly<PlayerState>): HideSymptomsActionData[] {
    return mimics(player) && !player.statuses.includes(HIDDEN_SYMPTOMS) ? [{ type: "hide_symptoms" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (state.preselection) return IN_PRESELECTION;
    if (player.role !== "mush") return "not_mush";
    if (!hasSkill(player, "bacterial_contact")) return "no_skill";
    return player.statuses.includes(HIDDEN_SYMPTOMS) ? "symptoms_hidden" : null;
  }

  override apply(state: GameState, player: PlayerState): void {
    addStatus(player, HIDDEN_SYMPTOMS);
    logPrivate(state, player.id, "hidSymptoms", { name: player.character });
  }
}

/** Switches Bacteriophilia's symptoms back on (owner, 2026-12-03): 0 AP, instant, private, unrecorded. */
export class ShowSymptomsAction extends Action<ShowSymptomsActionData> {
  override mushOnly = true;
  override visibility: ActionVisibility = "private";
  override instant = true;
  override recorded = false;

  constructor() {
    super("show_symptoms");
  }

  override getCandidates(_state: Readonly<GameState>, player: Readonly<PlayerState>): ShowSymptomsActionData[] {
    return mimics(player) && player.statuses.includes(HIDDEN_SYMPTOMS) ? [{ type: "show_symptoms" }] : [];
  }

  override validate(_state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (!mimics(player)) return "no_skill";
    return player.statuses.includes(HIDDEN_SYMPTOMS) ? null : "symptoms_shown";
  }

  override apply(state: GameState, player: PlayerState): void {
    removeStatus(player, HIDDEN_SYMPTOMS);
    logPrivate(state, player.id, "showedSymptoms", { name: player.character });
  }
}
