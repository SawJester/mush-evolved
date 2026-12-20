import type { Action, ActionOption, PlayerView } from "@mush2/shared";
import { keyFromSelector, type TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { disabledReason } from "./actionText.ts";

const stubT = ((key: string | (($: never) => unknown), opts?: Record<string, unknown>) => {
  const resolved = typeof key === "function" ? keyFromSelector(key as never) : key;
  return opts ? `${resolved}:${JSON.stringify(opts)}` : resolved;
}) as unknown as TFunction;
const stubView = { you: { ap: 2, mp: 1 } } as PlayerView;

function option(overrides: Partial<Omit<ActionOption, "action">> & { lacks: ActionOption["lacks"]; actionType?: Action["type"] }): ActionOption {
  const { actionType = "search", ...rest } = overrides;
  return {
    action: { type: actionType } as Action,
    cost: { ap: 3, mp: 2 },
    chance: 1,
    dirt: 0,
    injury: 0,
    tags: [],
    ...rest,
  };
}

describe("disabledReason", () => {
  it("prefers offline over any lack", () => {
    expect(disabledReason(stubT, stubView, option({ lacks: ["ap"] }), true)).toBe("actions.offline");
  });

  it("formats AP, MP, and both-point shortages", () => {
    expect(disabledReason(stubT, stubView, option({ lacks: ["ap"] }), false)).toBe('actions.lacksAp:{"need":3,"have":2}');
    expect(disabledReason(stubT, stubView, option({ lacks: ["mp"] }), false)).toBe('actions.lacksMp:{"need":2,"have":1}');
    expect(disabledReason(stubT, stubView, option({ lacks: ["ap", "mp"] }), false)).toBe(
      'actions.lacksBoth:{"needAp":3,"needMp":2,"haveAp":2,"haveMp":1}',
    );
  });

  it("formats cooldown with default count of 1", () => {
    expect(disabledReason(stubT, stubView, option({ lacks: ["cooldown"], cooldown: 3 }), false)).toBe('actions.onCooldown:{"count":3}');
    expect(disabledReason(stubT, stubView, option({ lacks: ["cooldown"] }), false)).toBe('actions.onCooldown:{"count":1}');
  });

  it("picks action-specific keys for preselection, reactor, and capacity", () => {
    expect(disabledReason(stubT, stubView, option({ actionType: "take_oxygen", lacks: ["preselection"] }), false)).toBe(
      "actions.lacksPreselectionOxygen",
    );
    expect(disabledReason(stubT, stubView, option({ lacks: ["preselection"] }), false)).toBe("actions.lacksPreselection");

    expect(disabledReason(stubT, stubView, option({ actionType: "travel", lacks: ["reactor"] }), false)).toBe("actions.lacksReactorTravel");
    expect(disabledReason(stubT, stubView, option({ lacks: ["reactor"] }), false)).toBe("actions.lacksReactorTurn");

    expect(disabledReason(stubT, stubView, option({ actionType: "tell_joke", lacks: ["capacity"] }), false)).toBe("actions.usedToday");
    expect(disabledReason(stubT, stubView, option({ lacks: ["capacity"] }), false)).toBe("actions.atCapacity");
  });

  it("maps static lacks to their translation keys", () => {
    expect(disabledReason(stubT, stubView, option({ lacks: ["debris"] }), false)).toBe("patrol.noDebris");
    expect(disabledReason(stubT, stubView, option({ lacks: ["broken", "ap"] }), false)).toBe("actions.lacksBroken");
    expect(disabledReason(stubT, stubView, option({ lacks: ["ceasefire", "ap"] }), false)).toBe("actions.lacksCeasefire");
    expect(disabledReason(stubT, stubView, option({ lacks: ["space"] }), false)).toBe("actions.lacksSpace");
  });
});
