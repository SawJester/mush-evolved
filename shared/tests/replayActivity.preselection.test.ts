import { describe, it } from "vitest";
import { preselectionSetup } from "./randomGame.ts";
import { expectActivityMatches } from "./replayActivityMeasure.ts";

describe("stepActivity accuracy (measured)", () => {
  it("matches recorded input actors on a seeded pre-selection game", () => {
    expectActivityMatches(preselectionSetup, 1500, 2);
  });
});
