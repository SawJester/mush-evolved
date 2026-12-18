import { describe, it } from "vitest";
import { bigSetup, expectActivityMatches } from "./replayActivityMeasure.ts";

describe("stepActivity accuracy (measured)", () => {
  it("matches recorded input actors on a seeded 16-seat game", () => {
    expectActivityMatches(bigSetup, 2000, 1);
  });
});
