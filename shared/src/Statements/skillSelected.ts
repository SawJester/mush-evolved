import type { GameState, LogParams, PlayerState } from "../types.ts";
import { anySkillSelected, pickMushSkill } from "./mushSkills.ts";
import { Statement, type StatementLine } from "./statement.ts";

/** "At least one living Mush has S selected." */
export class SkillSelectedStatement extends Statement {
  override readonly id = "skill_selected";

  override available(state: Readonly<GameState>): boolean {
    return anySkillSelected(state);
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean, other?: LogParams): StatementLine | null {
    const skill = pickMushSkill(state, truthful, other?.skill);
    return skill === null ? null : { key: "statementSkillSelected", params: { skill } };
  }
}
