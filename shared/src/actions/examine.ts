import { Action, type ActionVisibility } from "./action.ts";
import { recordStat } from "../stats.ts";
import { itemParams, itemsIn, visibleItemsIn } from "../items.ts";
import { logPrivate } from "../log.ts";
import { examineFlavourKey } from "../names.ts";
import type { GameState, PlayerState, Target } from "../types.ts";

export type ExamineActionData = { type: "examine"; target: Target };

const isTarget = (value: unknown): value is Target => {
  if (typeof value !== "object" || value === null) return false;
  const { kind, id } = value as Record<string, unknown>;
  return (kind === "equipment" || kind === "item") && typeof id === "string";
};

export class ExamineAction extends Action<ExamineActionData> {
  // Allowed on a planet (owner, 2026-12-01; action.ts `refusedOnPlanet`).
  override allowedOnPlanet = true;

  override visibility: ActionVisibility = "private";

  // Left out of the action history, as in eMush (owner, 2026-10-24).
  override recorded = false;

  constructor() {
    super("examine", { target: isTarget });
  }

  /** Copies the target afresh, so nothing extra in it reaches the queue. */
  override parse(raw: Readonly<Record<string, unknown>>): ExamineActionData | null {
    const action = super.parse(raw);
    return action && { type: "examine", target: { kind: action.target.kind, id: action.target.id } as Target };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ExamineActionData[] {
    return visibleTargets(state, player).map((target) => ({ type: "examine", target }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ExamineActionData): string | null {
    return visibleTargets(state, player).some((t) => t.kind === target.target.kind && t.id === target.target.id) ? null : "cant_see";
  }

  override apply(state: GameState, player: PlayerState, target: ExamineActionData): void {
    recordStat(state, player, "things_examined");
    switch (target.target.kind) {
      case "equipment": {
        const equipment = state.equipment[player.room]?.find((eq) => eq.id === target.target.id);
        const type = equipment?.type ?? target.target.id;
        // The type's flavour text (#574), shown after the line.
        logPrivate(state, player.id, "examineEquipment", { equipment: type, flavour: examineFlavourKey("equipment", type) });
        return;
      }
      case "item": {
        const item = state.items.find((entry) => entry.id === target.target.id);
        const type = item?.type ?? target.target.id;
        logPrivate(state, player.id, "examineItem", { item: type, ...(item && itemParams(state, item)), flavour: examineFlavourKey("item", type) });
        return;
      }
      case "player":
      case "door":
        return;
    }
  }
}

function visibleTargets(state: Readonly<GameState>, player: Readonly<PlayerState>): Target[] {
  return [
    ...(state.equipment[player.room] ?? []).map((e): Target => ({ kind: "equipment", id: e.id })),
    ...itemsIn(state, { kind: "player", id: player.id }).map((i): Target => ({ kind: "item", id: i.id })),
    ...visibleItemsIn(state, { kind: "room", id: player.room }, player).map((i): Target => ({ kind: "item", id: i.id })),
  ];
}
