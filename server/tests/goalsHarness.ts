// Shared setup for the GoalBot tests (goals.test.ts, goals.legality.test.ts): a fresh game, an edited seat, and a bot
// played turn by turn with every action checked for legality.
import { DEFAULT_CONFIG, applyAction, applyInput, legalIn, newCycle, startGame, viewFor, type Action, type GameState, type PlayerView } from "@mush2/shared";
import { expect } from "vitest";
import type { GoalBot } from "../src/bots.ts";
import { seats } from "../src/testing/fakes.ts";

// End cycle on, as on the dev server, so a bot with nothing to do ends its cycle instead of waiting for the clock.
export const config = { ...DEFAULT_CONFIG, manualCycles: true, startBrokenEquipment: [], startBrokenDoors: 0, hunters: { ...DEFAULT_CONFIG.hunters, openingWave: 0 } };

/** A fresh game and a human seat in it (one seat is Mush). */
export function setup(seed = 1, cfg: typeof config = config): { game: GameState; id: string } {
  const game = startGame({ seats: seats(0), config: cfg, seed, rulesVersion: "test" });
  return { game, id: game.players.find((p) => p.role === "human")!.id };
}

/** The game with one player's state changed. */
export function edit(game: GameState, id: string, change: (p: GameState["players"][number]) => void): GameState {
  const next = structuredClone(game);
  change(next.players.find((p) => p.id === id)!);
  return next;
}

export function plainEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => plainEqual(v, b[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keysA = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const keysB = Object.keys(rb).filter((k) => rb[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => Object.hasOwn(rb, k) && plainEqual(ra[k], rb[k]));
}

export const isLegal = (view: PlayerView, action: Action) => legalIn(view).some((a) => plainEqual(a, action));

/**
 * Plays one bot for `turns` turns: each action it returns must be legal and is applied; `ready` or null starts a new
 * cycle. Returns the final state and every action taken.
 */
export async function play(game: GameState, id: string, bot: GoalBot, turns: number, stop?: (game: GameState) => boolean): Promise<{ game: GameState; taken: Action[] }> {
  const taken: Action[] = [];
  for (let t = 0; t < turns; t++) {
    const me = game.players.find((p) => p.id === id)!;
    if (game.phase !== "playing" || !me.alive || stop?.(game)) break;
    const view = viewFor(game, id);
    const action = await bot.decideAction(view);
    const social = bot.takeSocial();
    if (social) {
      const r = applyInput(game, { ...social, by: id });
      expect(r.ok, JSON.stringify(social)).toBe(true);
      if (r.ok) game = r.state;
      continue;
    }
    if (action === null || action.type === "ready") {
      const next = newCycle(game);
      if (!next.ok) break;
      game = next.state;
      continue;
    }
    expect(isLegal(view, action), JSON.stringify(action)).toBe(true);
    const result = applyAction(game, id, action);
    expect(result.ok).toBe(true);
    if (result.ok) game = result.state;
    taken.push(action);
  }
  return { game, taken };
}
